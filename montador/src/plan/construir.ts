import {clasificar, esVideo, resolverSolapes, TIPOS_ADMITIDOS, vaAntesDeLaVoz} from './carriles';
import {aIntervalos, codigoCercado, lenguajeDe, lineasDeNota, versionDeCodigo} from './codigo';
import {
  aSinPresentador,
  ALIAS_SIN_PRESENTADOR,
  anticiparTransiciones,
  SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S,
  sinPresentadorSiZoomsJuntos,
  composicionBase,
  composicionDePieza,
  esCaptura,
  ESQUINAS,
  mueveTarjeta,
  repartirCuadro,
  tramosDeComposicion,
} from './composicion';
import {aRegion, marcasDe, TIPOS_MARCA, taparSinRegion} from './regiones';
import {enRecorte, intervaloTapar, planDeClip, tramoDeClip} from './clip';
import {construirRitmo, cortesDePausas, fotogramaEnRitmo, resolverAcelerar} from './ritmo';
import {buscarEnDicho, buscarFraseAprox} from './dicho';
import type {TramoAcelerado} from './ritmo';
import {tiemposEstimados} from './estimar';
import {abreFrase, casarPalabras, presentar} from './palabras';
import {normalizar} from './texto';
import type {
  AccionPlan,
  ClipPlan,
  CodigoLeido,
  CodigoPlan,
  Composicion,
  MarcaPlan,
  PantallaPlan,
  Region,
  PiezaMontaje,
  TaparMontaje,
  TaparPlan,
  TipoMarca,
  EntradaToma,
  FraseTiempos,
  Montaje,
  OpcionesPlan,
  PiezaPlan,
  Plan,
  Plano,
  Segmento,
  Tiempos,
  TomaMontaje,
  TramoFondo,
  ParteClip,
  CorteTrozo,
  TramoComposicion,
} from './tipos';

export const OPCIONES_POR_DEFECTO = {
  fps: 30,
  ancho: 1920,
  alto: 1080,
  margen_antes_s: 0.25,
  margen_despues_s: 0.25,
  maqueta: true,
  duracion_portada_s: 3,
  palabras_por_segundo: 2.4,
  subtitulos: false,
  /** Pausa más larga que se deja dentro de una toma; lo que pase se corta, disimulado (null en la hoja: no se corta). */
  pausa_max_s: 0.4,
} as const;

/** Fotogramas que dura el cambio de plano si no lo dice el tema (TEMA_POR_DEFECTO.planos.transicion). */
const TRANSICION_PLANOS = 18;
/** Una pieza que queda con menos de esto no se pinta. */
/** Hueco máximo entre dos piezas a pantalla completa que se rellena alargando la primera. */
const HUECO_PANTALLA_S = 1;
const MINIMO_PIEZA_S = 0.4;
/** Lo mínimo que tiene que quedar de una pieza que se parte o se ajusta para no pisar otra. */
const MINIMO_TROZO_S = 1.5;
/** Lo que dura una pieza sin duración cuando otra del mismo carril entra a la vez. */
const PIEZA_POR_DEFECTO_S = 4;
/** Tope de lo que se enseña una acción en la animática. */
const ACCION_MAXIMO_S = 6;

/** ¿Es el nombre antiguo del plano `sin_presentador` («completa»)? Se acepta como alias, con aviso en las notas. */
const esAlias = (plano: unknown): boolean => normalizar(String(plano ?? '')) === ALIAS_SIN_PRESENTADOR;

/** ¿Pide el plano `sin_presentador` (la pantalla a todo el cuadro, sin presentador)? */
const esSinPresentador = (plano: unknown): boolean => normalizar(String(plano ?? '')) === 'sin_presentador' || esAlias(plano);

const aPlano = (plano: string, avisar: (m: string) => void): Plano => {
  const p = normalizar(plano).replace('á', 'a');
  if (p === 'camara' || p === 'pantalla' || p === 'demo') return p;
  // `sin_presentador` es la pantalla de la toma a todo el cuadro: de fondo, la pantalla.
  if (p === 'sin_presentador' || p === ALIAS_SIN_PRESENTADOR) return 'pantalla';
  avisar(`plano «${plano}» desconocido: se trata como cámara`);
  return 'camara';
};

/**
 * Tiempos de cada frase de la hoja. Si el procesador devolvió las mismas frases, se usan tal cual;
 * si no cuadran (variante dicha en directo, guion cambiado), se casan por texto y lo que no case
 * se reparte en proporción a las palabras.
 */
const frasesDeLaToma = (toma: TomaMontaje, tiempos: Tiempos, avisar: (m: string) => void): FraseTiempos[] => {
  const completar = (f: FraseTiempos, i: number, texto: string): FraseTiempos => ({
    i,
    texto,
    inicio: f.inicio,
    fin: Math.max(f.fin, f.inicio),
    // Lo que se dijo de verdad (si el procesador lo trae): subtítulos y texto en pantalla con sus palabras. Si no,
    // las palabras del guion, con el reloj del procesador.
    palabras: f.dicho?.length
      ? f.dicho.filter((w) => Number.isFinite(w.inicio) && Number.isFinite(w.fin)).map((w) => ({w: w.w, inicio: w.inicio, fin: w.fin}))
      : casarPalabras(texto, f.palabras, f.inicio, Math.max(f.fin, f.inicio)),
    ...(f.dicho?.length ? {dicho: f.dicho} : {}),
    ...(f.omitida ? {omitida: true} : {}),
  });
  if (tiempos.frases.length === toma.texto.length) {
    return toma.texto.map((texto, i) => {
      const f = tiempos.frases[i];
      if (normalizar(f.texto) !== normalizar(texto)) {
        avisar(`la frase ${i + 1} de tiempos.json no es la de la hoja («${f.texto}» / «${texto}»)`);
      }
      return completar(f, i, texto);
    });
  }
  // Guion del prompter y hoja con distinto número de frases (p. ej. una línea que se añadió al prompter): se casan
  // por texto, con tolerancia y en orden; una frase de la hoja que no casa va, sin duración, donde empieza la
  // siguiente que sí (o acaba la anterior), como una frase no dicha.
  avisar(`tiempos.json trae ${tiempos.frases.length} frases y la hoja ${toma.texto.length}: se casan por texto`);
  const usadas = new Set<number>();
  let desde = 0;
  const casadas = toma.texto.map((texto) => {
    const libres = tiempos.frases.map((f, j) => (j >= desde && !usadas.has(j) ? f.texto : '\u0000'));
    const k = buscarFraseAprox(libres, texto);
    if (k < 0) return null;
    usadas.add(k);
    desde = k + 1;
    return k;
  });
  const salida: Array<FraseTiempos | null> = casadas.map((k, i) => (k === null ? null : completar(tiempos.frases[k], i, toma.texto[i])));
  return salida.map((f, i) => {
    if (f) return f;
    const sig = salida.slice(i + 1).find((x) => x && !x.omitida);
    const ant = [...salida.slice(0, i)].reverse().find((x) => x && !x.omitida);
    const t = sig ? sig.inicio : ant ? ant.fin : tiempos.voz.inicio;
    avisar(`la frase ${i + 1} de la hoja («${toma.texto[i]}») no está en tiempos.json: se trata como no dicha`);
    return {i, texto: toma.texto[i], inicio: t, fin: t, omitida: true, palabras: casarPalabras(toma.texto[i], [], t, t)};
  });
};

const construirSegmento = (
  toma: TomaMontaje,
  entrada: EntradaToma | undefined,
  o: Required<Pick<OpcionesPlan, 'fps' | 'margen_antes_s' | 'margen_despues_s' | 'duracion_portada_s' | 'palabras_por_segundo'>> & {
    variante: string | null;
    esquinas?: OpcionesPlan['esquinas'];
    transicion?: number;
    pausa_max_s?: number | null;
    /** false: vídeo sin presentador. */
    presentador?: boolean;
    sin_presentador_si_zooms_juntos_s?: number | null;
  },
  avisarPlan: (m: string) => void,
): Omit<Segmento, 'desde'> => {
  const avisar = (m: string) => avisarPlan(`toma ${toma.n}: ${m}`);
  const fps = o.fps;
  const reales = Boolean(entrada?.tiempos);
  const tiempos = entrada?.tiempos ?? tiemposEstimados(toma, o.palabras_por_segundo);
  const plano = aPlano(String(toma.plano), avisar);
  const notas: string[] = [];
  // Nombre antiguo del plano: «completa» se acepta como `sin_presentador`, con aviso.
  const conAlias = [
    ...(esAlias(toma.plano) ? ['plano'] : []),
    ...(toma.cambios_plano ?? []).flatMap((c, k) => (esAlias(c.plano) ? [`cambios_plano[${k}].plano`] : [])),
    ...(toma.piezas ?? []).flatMap((p) => (esAlias(p.plano) ? [`pieza ${p.id}: plano`] : [])),
  ];
  for (const donde of conAlias) notas.push(`${donde} «${ALIAS_SIN_PRESENTADOR}» ahora se llama «sin_presentador» (se acepta el nombre antiguo)`);

  // El veredicto solo informa: lo que el presentador marca como bueno es bueno (no frena ni descarta nada).
  if (reales && tiempos.veredicto && tiempos.veredicto !== 'ok') notas.push(`el procesador la dejó como «${tiempos.veredicto}» (solo informa)`);

  // 1. Recorte: de la primera palabra a la última, con un poco de aire.
  const margenAntes = reales ? o.margen_antes_s : 0;
  const margenDespues = reales ? o.margen_despues_s : 0;
  let t0 = Math.max(0, tiempos.voz.inicio - margenAntes);
  let t1 = Math.min(tiempos.duracion_s, tiempos.voz.fin + margenDespues);
  // margen_final_s: la imagen sigue estos segundos tras la última palabra (aunque la voz se acabe: silencio).
  if (reales && typeof toma.margen_final_s === 'number' && toma.margen_final_s > 0) t1 = Math.max(t1, tiempos.voz.fin + Math.min(toma.margen_final_s, 10));
  if (!(t1 > t0)) {
    avisar('la voz no tiene duración: se usa la toma entera');
    t0 = 0;
    t1 = Math.max(tiempos.duracion_s, 1 / fps);
  }
  // Frases en segundos de la toma, y tramos acelerados (solo con tiempos reales: en maqueta no hay esperas).
  const frasesT = frasesDeLaToma(toma, tiempos, avisar);
  for (const n of tiempos.notas ?? []) notas.push(`procesador: ${n}`);
  let acelerados: TramoAcelerado[] = [];
  if (toma.acelerar?.length) {
    if (reales) {
      const r = resolverAcelerar(toma.acelerar, toma.texto, frasesT, t0, t1);
      acelerados = r.tramos;
      notas.push(...r.notas);
    } else {
      for (const a of toma.acelerar) notas.push(`acelerar desde «${a.desde_frase ?? 'inicio de toma'}»: ${a.motivo ?? ''}`.trim());
    }
  }
  // Lo que se dijo de verdad, palabra a palabra (para anclar piezas a lo dicho): todo lo de tiempos.json, también lo
  // de frases que la hoja no tiene.
  const dichas = (entrada?.tiempos?.frases ?? []).flatMap((f) => f.dicho ?? []).filter((w) => Number.isFinite(w.inicio));
  // Salidas en falso que se quitan: de su primera palabra a la que la sigue.
  let cortesPausa: number[] = [];
  for (const q of reales ? toma.quitar ?? [] : []) {
    const r = dichas.length ? buscarEnDicho(dichas, q.dicho, -Infinity, 0.9) : null;
    const sigue = r ? dichas.find((w) => w.inicio >= r.fin - 1e-6) : undefined;
    if (!r || !sigue) {
      avisar(`quitar «${q.dicho}»: no lo encuentro en lo dicho`);
      continue;
    }
    const desde = r.inicio - 0.04;
    const hasta = sigue.inicio - 0.04;
    if (acelerados.some((x) => desde < x.hasta_s && hasta > x.desde_s)) {
      avisar(`quitar «${q.dicho}»: pisa un tramo acelerado; no se quita`);
      continue;
    }
    acelerados = [...acelerados, {desde_s: desde, hasta_s: hasta, factor: Infinity}].sort((x, y) => x.desde_s - y.desde_s);
    cortesPausa.push(desde);
    notas.push(`quitado «${q.dicho}» (${(hasta - desde).toFixed(1)} s)${q.motivo ? `: ${q.motivo}` : ''}`);
  }
  // Pausas largas dentro de la toma: se dejan en `pausa_max_s` (el corte se disimula como el de los trozos).
  const pausaMax = toma.pausa_max_s !== undefined ? toma.pausa_max_s : o.pausa_max_s;
  if (reales && typeof pausaMax === 'number' && pausaMax > 0 && tiempos.silencios?.length) {
    const cp = cortesDePausas(tiempos.silencios, t0, t1, pausaMax, acelerados);
    if (cp.length) {
      acelerados = [...acelerados, ...cp].sort((a, b) => a.desde_s - b.desde_s);
      cortesPausa = [...cortesPausa, ...cp.map((c) => c.desde_s)];
      const quitado = cp.reduce((x, c) => x + c.hasta_s - c.desde_s, 0);
      notas.push(`${cp.length} pausa(s) recortada(s) a ${pausaMax} s: ${quitado.toFixed(1)} s menos`);
    }
  }

  // 2. Piezas que van antes de la voz: alargan el segmento por delante.
  // Una pieza con `clip` cuyo fichero no está se sustituye por su `respaldo` (si lo trae).
  const conRespaldo = (toma.piezas ?? []).map((p): PiezaMontaje => {
    if (!p.clip?.fichero || entrada?.recursos?.[String(p.id)] || !p.respaldo) return p;
    notas.push(`pieza ${p.id}: falta el clip «${p.clip.fichero}»; va su respaldo (${p.respaldo.tipo ?? p.tipo})`);
    const {clip: _c, respaldo, ...resto} = p;
    return {...resto, ...respaldo, recurso: respaldo.recurso ?? null, pantalla: respaldo.pantalla ?? null, id: p.id} as PiezaMontaje;
  });
  const piezasHoja = conRespaldo.filter((p) => {
    if (p.solo_variante && p.solo_variante !== o.variante) {
      notas.push(`pieza ${p.id}: solo en la variante ${p.solo_variante}; no se monta`);
      return false;
    }
    if (p.duracion_s === 0) {
      notas.push(`pieza ${p.id} (${p.tipo}): nota de montaje sin pieza en pantalla. ${p.montaje ?? ''}`.trim());
      return false;
    }
    return true;
  });
  const fotogramasDe = (s: number) => Math.max(1, Math.round(s * fps));
  // Las portadas («antes de la voz») abren la toma, una detrás de otra, ya con el presentador hablando: el vídeo
  // nunca se queda sin él (ESTILO: sale siempre en imagen). No alargan el segmento.
  const antes = 0;
  const entradasAntes = new Map<number, number>();
  let colaPortadas = 0;
  piezasHoja.forEach((p, k) => {
    if (!vaAntesDeLaVoz(p)) return;
    entradasAntes.set(k, colaPortadas);
    colaPortadas += fotogramasDe(p.duracion_s && p.duracion_s > 0 ? p.duracion_s : o.duracion_portada_s);
  });
  const ritmo = construirRitmo(t0, t1, acelerados, fps, antes);
  const cuerpo = Math.max(1, ritmo.reduce((n, r) => n + r.duracion, 0));
  const duracion = antes + cuerpo;
  const fotograma = (t: number) => Math.min(antes + cuerpo, Math.max(antes, fotogramaEnRitmo(ritmo, t, fps)));

  // 3. Frases y palabras, en fotogramas del segmento.
  const frases = frasesT.map((f) => ({
    i: f.i,
    texto: f.texto,
    desde: fotograma(f.inicio),
    hasta: fotograma(f.fin),
    palabras: (f.palabras ?? []).map((w, k, todas) => ({
      ...presentar(w.w, abreFrase(todas.map((x) => x.w), k)),
      desde: fotograma(w.inicio),
      hasta: fotograma(w.fin),
    })),
  }));
  /**
   * Fotograma de un ancla: lo que dijo de verdad (`dicho`, si viene) o su frase del guion, buscada con tolerancia.
   * Si la frase no se dijo: donde la diga con otras palabras en otro sitio o, si no, en el sitio equivalente (donde
   * empieza la siguiente frase dicha), con aviso. null si no hay ancla.
   */
  const anclaDe = (frase: string | null | undefined, dicho: string | null | undefined, que: string, alFinal = false): {f: number | null; aviso?: string} => {
    let aviso: string | undefined;
    if (dicho) {
      const r = dichas.length ? buscarEnDicho(dichas, dicho) : null;
      if (r) return {f: fotograma(alFinal ? r.fin : r.inicio)};
      aviso = `${que}: no encuentro «${dicho}» en lo que se dijo`;
      if (!frase) return {f: null, aviso};
    }
    if (frase === null || frase === undefined) return {f: null};
    const i = buscarFraseAprox(toma.texto, frase);
    if (i < 0) return {f: null, aviso: `${que}: la frase «${frase}» no está en el texto de la toma`};
    if (frasesT[i]?.omitida) {
      const r = dichas.length ? buscarEnDicho(dichas, frase) : null;
      if (r) {
        notas.push(`${que}: «${frase}» se dijo en otro orden; entra donde se dice`);
        return {f: fotograma(alFinal ? r.fin : r.inicio), aviso};
      }
      return {
        f: alFinal ? frases[i].hasta : frases[i].desde,
        aviso: `${que}: la frase ancla «${frase}» no se dijo; va en el sitio equivalente (${(frases[i].desde / fps).toFixed(1)} s de la toma). Revísalo`,
      };
    }
    return {f: alFinal ? frases[i].hasta : frases[i].desde, aviso};
  };
  const entradaDeFrase = (frase: string | null, que: string, alFinal = false, dicho?: string | null): number => {
    const r = anclaDe(frase, dicho, que, alFinal);
    if (r.aviso) avisar(r.f === null ? `${r.aviso}; entra al inicio` : r.aviso);
    return r.f ?? antes;
  };

  // 4. Piezas: entrada en su frase, salida por duración o por la siguiente de su carril.
  type Borrador = Omit<PiezaPlan, 'duracion'> & {duracion: number | null};
  const pantallaToma = entrada?.clips?.pantalla ?? null;
  const pistaPantalla = entrada?.ficha?.pistas?.pantalla;
  const aspectoDe = (src: string | null, ancho?: number, alto?: number): number => {
    const m = src ? entrada?.medios?.[src] : undefined;
    const w = m?.ancho ?? ancho;
    const h = m?.alto ?? alto;
    return w && h ? Math.round((w / h) * 10000) / 10000 : 16 / 9;
  };
  const aspectoPantalla = aspectoDe(pantallaToma, pistaPantalla?.ancho, pistaPantalla?.alto);
  const aspectoRecortado = (src: string | null, recorte: unknown): number => {
    const r = aRegion(recorte as never);
    const base = aspectoDe(src);
    return r ? Math.round(((base * r[2]) / r[3]) * 10000) / 10000 : base;
  };
  const especiales = new Map<Borrador, {hoja: PiezaMontaje; codigo: CodigoLeido | null}>();
  const borradores = piezasHoja.map((p, k): Borrador => {
    const recursoSrc = entrada?.recursos?.[String(p.id)] ?? null;
    const fuente = elegirFuente(p, recursoSrc, entrada?.codigos?.[String(p.id)] ?? null, Boolean(pantallaToma));
    const {carril, escena} = fuente.escena ? {carril: 'slide' as const, escena: fuente.escena} : clasificar(p, null);
    if (!(TIPOS_ADMITIDOS as readonly string[]).includes(p.tipo)) {
      avisar(`pieza ${p.id}: tipo «${p.tipo}» desconocido; se deja un marcador`);
    }
    if (escena === 'marcador' && (p.tipo === 'captura_señalada' || p.tipo === 'inserto')) {
      avisar(
        `pieza ${p.id} (${p.tipo}): no hay recurso${p.recurso ? ` «${p.recurso.slice(0, 50)}»` : ''} ni pantalla.mov; solo sale como marcador en la maqueta`,
      );
    }
    const esAntes = entradasAntes.has(k);
    const ancla = esAntes ? null : anclaDe(p.entra_en_frase, p.entra_en_dicho, `pieza ${p.id}`);
    if (ancla?.aviso) avisar(ancla.f === null ? `${ancla.aviso}; entra al inicio` : ancla.aviso);
    const desde = esAntes ? entradasAntes.get(k)! : ancla?.f ?? antes;
    const conDuracion = typeof p.duracion_s === 'number' && p.duracion_s > 0;
    let duracionPropia = esAntes
      ? fotogramasDe(conDuracion ? p.duracion_s! : o.duracion_portada_s)
      : conDuracion
        ? fotogramasDe(p.duracion_s!)
        : null;
    if (!esAntes && (p.sale_en_frase || p.sale_en_dicho)) {
      const sale = anclaDe(p.sale_en_frase, p.sale_en_dicho, `pieza ${p.id} (salida)`, true);
      if (sale.aviso) avisar(sale.aviso);
      if (sale.f !== null) duracionPropia = Math.max(1, sale.f - desde);
    }
    // Un recurso de vídeo sin `clip` no dura más que el propio fichero (con `clip`, se congela al acabar).
    const largo =
      !p.clip && fuente.tipo === 'recurso' && recursoSrc && esVideo(recursoSrc) ? entrada?.medios?.[recursoSrc]?.duracion_s : undefined;
    if (largo) {
      const tope = fotogramasDe(Math.max(0.5, largo - (p.pantalla?.inicio_s ?? 0)));
      duracionPropia = Math.min(duracionPropia ?? tope, tope);
    }
    const borrador: Borrador = {
      id: p.id,
      tipo: p.tipo,
      carril,
      escena,
      desde,
      duracion: duracionPropia,
      t_s: 0,
      texto: p.texto ?? '',
      glosario_n: p.glosario_n ?? null,
      recurso: p.recurso ?? null,
      recurso_src: recursoSrc,
      montaje: p.montaje ?? '',
      antes_de_la_voz: esAntes,
      ...(p.sin_logo ? {sin_logo: true} : {}),
      ...(ancla?.aviso ? {ancla_aviso: ancla.aviso} : {}),
      ...(fuente.tipo === 'toma' || fuente.tipo === 'recurso'
        ? {
            pantalla: {
              fuente: fuente.tipo,
              aspecto: fuente.tipo === 'toma' ? aspectoPantalla : aspectoRecortado(recursoSrc, p.clip?.recorte),
              inicio_s: Math.max(0, p.clip && fuente.tipo === 'recurso' ? (p.clip.desde ?? 0) : (p.pantalla?.inicio_s ?? 0)),
              zoom: null,
              marcas: [],
            },
          }
        : {}),
    };
    if (fuente.tipo) especiales.set(borrador, {hoja: p, codigo: fuente.codigo});
    return borrador;
  });
  const piezas = (
    resolverSolapes(borradores, duracion, {
      minimo: Math.round(MINIMO_PIEZA_S * fps),
      porDefecto: Math.round(PIEZA_POR_DEFECTO_S * fps),
      alDescartar: (p, motivo) => avisar(`pieza ${p.id} (${p.tipo}) no se monta: ${motivo}`),
    }) as PiezaPlan[]
  ).sort((x, y) => x.desde - y.desde);

  // 4b. Escenas de pantalla y de código: zoom, marcas, tapar y versiones, ya con la entrada definitiva de cada pieza.
  const tapar: TaparPlan[] = [];
  const frameDeFrase = (frase: string | null | undefined, que: string): number | null => {
    if (!frase) return null;
    const r = anclaDe(frase, null, que);
    if (r.aviso) avisar(r.aviso);
    return r.f;
  };
  const aTapar = (t: TaparMontaje, desde: number, hasta: number, que: string): TaparPlan | null => {
    const region = aRegion(t.region);
    if (!region) {
      avisar(`${que}: región no válida`);
      return null;
    }
    const a = frameDeFrase(t.desde_frase, que) ?? (typeof t.desde_s === 'number' ? fotograma(t.desde_s) : desde);
    const fin = t.hasta_frase ? (anclaDe(t.hasta_frase, null, que, true).f ?? hasta) : typeof t.hasta_s === 'number' ? fotograma(t.hasta_s) : hasta;
    const b = Math.min(fin, duracion);
    return b > a ? {region, modo: t.modo === 'bloque' ? 'bloque' : 'desenfoque', desde: a, duracion: b - a} : null;
  };
  for (const p of piezas) {
    const extra = especiales.get(p as unknown as Borrador);
    if (!extra) continue;
    const spec = extra.hoja.pantalla ?? {};
    const que = `pieza ${p.id}`;
    const clip = p.pantalla?.fuente === 'recurso' ? extra.hoja.clip ?? null : null;
    const recorte = clip?.recorte ? aRegion(clip.recorte) : null;
    if (clip?.recorte && !recorte) avisar(`${que}: el recorte del clip no es una región válida`);
    const aqui = (r: Region | null) => enRecorte(r, recorte);
    if (p.pantalla) {
      p.pantalla.zoom = spec.zoom ? aqui(aRegion(spec.zoom)) : null;
      if (spec.zoom && !p.pantalla.zoom) avisar(`${que}: el zoom no es una región válida`);
      p.pantalla.marcas = marcasDe(spec)
        .map((m): MarcaPlan | null => {
          const region = aqui(aRegion(m.region));
          const tipo = String(m.tipo) as TipoMarca;
          if (!region || !(TIPOS_MARCA as readonly string[]).includes(tipo)) {
            avisar(`${que}: marca «${m.tipo}» sin región válida; se ignora`);
            return null;
          }
          const absoluto = frameDeFrase(m.en_frase, `${que}, marca`);
          const d = Math.min(
            Math.max(0, absoluto !== null ? absoluto - p.desde : typeof m.desde_s === 'number' ? Math.round(m.desde_s * fps) : 0),
            Math.max(0, p.duracion - 1),
          );
          const dur = typeof m.duracion_s === 'number' && m.duracion_s > 0 ? Math.round(m.duracion_s * fps) : p.duracion - d;
          const lado = String(m.lado ?? '').toLowerCase();
          return {
            tipo,
            region,
            desde: d,
            duracion: Math.max(1, Math.min(dur, p.duracion - d)),
            color: m.color ?? null,
            etiqueta: m.etiqueta ?? null,
            lado: (['izquierda', 'derecha', 'arriba', 'abajo'] as const).find((x) => x === lado) ?? null,
          };
        })
        .filter((m): m is MarcaPlan => m !== null);
    }
    for (const t of spec.tapar ?? []) {
      const enClip = recorte && aRegion(t.region) ? aqui(aRegion(t.region)) : null;
      if (recorte && aRegion(t.region) && !enClip) continue; // queda fuera del recorte: ya no se ve
      const r = aTapar(enClip ? {...t, region: enClip} : t, p.desde, p.desde + p.duracion, `${que}, tapar`);
      if (r) tapar.push(r);
    }
    if (clip && p.pantalla && p.recurso_src) {
      const medio = entrada?.medios?.[p.recurso_src];
      const imagen = !esVideo(p.recurso_src);
      const pc = planDeClip(clip, p.duracion, fps, medio?.duracion_s, imagen);
      const {b} = imagen ? {b: Infinity} : tramoDeClip(clip, medio?.duracion_s);
      if (!imagen) {
        if (!medio?.duracion_s && typeof clip.hasta !== 'number') avisar(`${que}: no sé lo que dura «${clip.fichero}» y el clip no trae «hasta»`);
        p.pantalla.tramos = pc.tramos;
        p.pantalla.reproduce = pc.reproduce;
        p.pantalla.congelar_s = Math.round(pc.congelar_s * 1000) / 1000;
        if (pc.ajuste > 1 && typeof clip.velocidad !== 'number') notas.push(`pieza ${p.id}: el clip va a ×${pc.ajuste} para caber en la pieza`);
      }
      p.pantalla.recorte = recorte;
      for (const t of clip.tapar ?? []) {
        const region = aqui(aRegion(t.region));
        if (!region) {
          if (!aRegion(t.region)) avisar(`${que}, tapar del clip: región no válida`);
          continue;
        }
        const i = intervaloTapar(t, pc, p.duracion, b);
        if (i) tapar.push({region, modo: t.modo === 'bloque' ? 'bloque' : 'desenfoque', desde: p.desde + i[0], duracion: i[1] - i[0]});
      }
    }
    if (p.escena === 'codigo' && extra.codigo) p.codigo = planDeCodigo(extra.hoja, extra.codigo, p, (f) => frameDeFrase(f, `${que}, código`), fps);
  }
  for (const t of toma.tapar ?? []) {
    if (typeof t === 'object' && t !== null) {
      const r = aTapar(t, 0, duracion, `tapar${t.que ? ` «${t.que}»` : ''}`);
      if (r) tapar.push(r);
    }
  }

  // 5. Fondo: el plano de la toma y sus cambios. Una toma de pantalla o demo grabada sin pantalla.mov a propósito
  // (`grabar_pantalla: false`, o la ficha trae cámara y no pantalla) va sobre la cámara: lo de pantalla lo ponen las piezas.
  const pistasFicha = entrada?.ficha?.pistas;
  const sinPantalla =
    plano !== 'camara' &&
    (toma.grabar_pantalla === false || (reales && Boolean(pistasFicha?.camara) && !pistasFicha?.pantalla && !entrada?.clips?.pantalla));
  if (sinPantalla) notas.push('toma sin grabación de pantalla: de fondo, la cámara; la pantalla sale de los clips de las piezas');
  const sinPresentador = o.presentador === false;
  const cambios = (toma.cambios_plano ?? [])
    .map((c) => ({
      desde: entradaDeFrase(c.tras_frase, 'cambio de plano', true, c.tras_dicho),
      plano: aPlano(String(c.plano), avisar),
      ...(esSinPresentador(c.plano) ? {sin_presentador: true as const} : {}),
    }))
    .filter((c) => c.desde > 0 && c.desde < duracion)
    .sort((a, b) => a.desde - b.desde);
  const cortes: Array<{desde: number; plano: Plano; sin_presentador?: true}> = [
    {desde: 0, plano: sinPantalla ? ('camara' as Plano) : plano, ...(esSinPresentador(toma.plano) ? {sin_presentador: true as const} : {})},
    ...cambios.map((c) => (sinPantalla && c.plano !== 'camara' ? {...c, plano: 'camara' as Plano} : c)),
  ];
  const fondo: TramoFondo[] = cortes
    .map((c, k) => ({desde: c.desde, duracion: (cortes[k + 1]?.desde ?? duracion) - c.desde, plano: c.plano, ...(c.sin_presentador ? {sin_presentador: c.sin_presentador} : {})}))
    .filter((t) => t.duracion > 0)
    // Vídeo sin presentador: todo el fondo es la pantalla de la toma a todo el cuadro (también en tomas de cámara).
    .map((t) => (sinPresentador ? {...t, plano: t.plano === 'camara' ? ('pantalla' as Plano) : t.plano, sin_presentador: true as const} : t));

  // 6. Clips: cada pista empieza donde le toca según su desfase (contrato §6).
  const pistas = entrada?.ficha?.pistas;
  const vozInicio = pistas?.voz?.inicio_s ?? 0;
  if (reales && entrada?.clips && !entrada.ficha) {
    avisar('no hay toma.json: se supone que las pistas empiezan a la vez');
  }
  const clip = (src: string | null | undefined, inicioPista: number, partes?: ParteClip[] | null): ClipPlan | null => {
    if (!src) return null;
    // Segundo de la pista que corresponde al inicio del recorte.
    const desfase = vozInicio - inicioPista;
    const s = t0 + desfase;
    const entra = s < 0 ? fotograma(-desfase) : antes;
    if (antes + cuerpo - entra <= 0) return null;
    return {
      src,
      desde: entra,
      duracion: antes + cuerpo - entra,
      saltar: s > 0 ? Math.round(s * fps) : 0,
      desfase_s: redondear(desfase),
      // Toma grabada por trozos: cada fichero en su tramo (la toma compuesta tiene todas las pistas a desfase 0).
      ...(partes?.length ? {partes: partes.map((p) => ({...p}))} : {}),
    };
  };
  const clips = {
    camara: clip(entrada?.clips?.camara, pistas?.camara?.inicio_s ?? 0, entrada?.partes?.camara),
    pantalla: clip(entrada?.clips?.pantalla, pistas?.pantalla?.inicio_s ?? 0, entrada?.partes?.pantalla),
    voz: clip(entrada?.clips?.voz, vozInicio, entrada?.partes?.voz),
  };
  // Grabada solo con voz (la ficha no trae pista de vídeo): la animática es el fondo previsto.
  const soloVoz = reales && Boolean(pistas?.voz) && !pistas?.camara && !pistas?.pantalla && Boolean(clips.voz);
  if (soloVoz) notas.push('grabada solo con voz: el fondo es la animática');
  const sinCamara = reales && Boolean(pistas) && !pistas?.camara;

  // 7. Acciones del presentador (solo se enseñan en la animática).
  const accionesBase = (toma.acciones ?? []).map((a) => ({
    desde: entradaDeFrase(a.tras_frase, `acción «${a.accion}»`, true),
    accion: a.accion,
    detalle: a.detalle ?? '',
  }));
  const acciones: AccionPlan[] = accionesBase
    .map((a) => {
      const siguiente = accionesBase.map((b) => b.desde).filter((d) => d > a.desde);
      const tope = Math.min(duracion, ...siguiente);
      return {...a, duracion: Math.min(tope - a.desde, Math.round(ACCION_MAXIMO_S * fps))};
    })
    .filter((a) => a.duracion > 0);

  // 8. Lo que la hoja pide y no se puede hacer solo.
  const taparPiezas = (toma.piezas ?? []).flatMap((p) => [...(p.pantalla?.tapar ?? []), ...(p.clip?.tapar ?? [])].filter((t) => t.que));
  for (const t of taparSinRegion([...(toma.tapar ?? []), ...(taparPiezas as TaparMontaje[])])) {
    notas.push(`tapar: ${t}`);
    if (reales && clips.pantalla) avisar(`hay que tapar «${t}» y no tiene región: ponla en regiones/<vídeo>.json`);
  }

  // 9. Plano de composición en cada momento.
  const baseEn = (f: number): Composicion => composicionBase(fondo.find((t) => t.desde <= f && f < t.desde + t.duracion) ?? {plano});
  for (const p of piezas) {
    const c = composicionDePieza(p, especialesHoja(p, piezasHoja)?.plano, baseEn(p.desde));
    // Sin presentador, lo que pedía cámara, dividido, dato o pantalla va en sin_presentador (sin tarjeta).
    p.composicion = sinPresentador ? aSinPresentador(c) : c;
  }
  // Dos piezas a pantalla completa separadas por un hueco corto: la primera aguanta hasta la segunda,
  // para que no asome el fondo un instante entre ambas.
  const aPantalla = piezas.filter(esCaptura).sort((x, y) => x.desde - y.desde);
  for (let k = 0; k + 1 < aPantalla.length; k++) {
    const a = aPantalla[k];
    const hueco = aPantalla[k + 1].desde - (a.desde + a.duracion);
    if (hueco > 0 && hueco <= Math.round(HUECO_PANTALLA_S * fps)) {
      // Lo que se tapaba hasta el final de la pieza se sigue tapando mientras aguanta.
      const fin = a.desde + a.duracion;
      for (const t of tapar) if (t.desde >= a.desde && t.desde < fin && t.desde + t.duracion === fin) t.duracion += hueco;
      a.duracion += hueco;
    }
  }
  // El cuadro se reparte: el glosario va de ficha sobre la captura o grande en el hueco, y en el hueco no caben dos.
  const reparto = repartirCuadro(
    piezas,
    (f) => {
      const c = composicionBase(fondo.find((t) => t.desde <= f && f < t.desde + t.duracion) ?? {plano});
      return c === 'pantalla' || c === 'sin_presentador';
    },
    Math.round(MINIMO_TROZO_S * fps),
  );
  piezas.splice(0, piezas.length, ...reparto.piezas);
  notas.push(...reparto.notas);
  // Sin presentador, el glosario grande del hueco también va en sin_presentador.
  if (sinPresentador) for (const p of piezas) p.composicion = aSinPresentador(p.composicion ?? null);
  let composicion = tramosDeComposicion(duracion, fondo, piezas, o.esquinas?.length ? o.esquinas : ESQUINAS);
  // Regla automática (encendida por defecto a 2,5 s; null la apaga): cambios de la tarjeta muy seguidos → lo de en medio, en sin_presentador.
  const umbralZooms = o.sin_presentador_si_zooms_juntos_s;
  if (!sinPresentador && typeof umbralZooms === 'number' && umbralZooms > 0) {
    const r = sinPresentadorSiZoomsJuntos(composicion, piezas, Math.round(umbralZooms * fps));
    composicion = r.tramos;
    notas.push(...r.notas);
  }
  // La tarjeta del presentador cambia de sitio antes de que entre el contenido, no encima de él.
  notas.push(...anticiparTransiciones(composicion, piezas, o.transicion ?? TRANSICION_PLANOS));
  // 10. Toma grabada por trozos: el corte de cámara entre trozos se disimula.
  const cortesTrozos = reales
    ? disimularCortes(entrada?.cortes ?? [], fotograma, antes, duracion, composicion, clips.camara, o.transicion ?? TRANSICION_PLANOS, fps, cortesPausa, piezas)
    : [];
  const deTrozo = cortesTrozos.filter((c) => c.por !== 'pausa');
  if (deTrozo.length) {
    notas.push(
      `grabada en ${deTrozo.length + 1} trozos: ${deTrozo.map((c) => `${(c.desde / fps).toFixed(1)} s ${c.disimulo === 'plano' ? 'con el cambio de plano' : 'con zoom'}`).join(', ')}`,
    );
  }
  if (toma.variantes?.length) notas.push(`la toma tiene ${toma.variantes.length} variante(s): revisa cuál se grabó`);
  for (const p of toma.pendientes ?? []) notas.push(`pendiente: ${p}`);

  return {
    toma: toma.n,
    bloque: toma.bloque ?? '',
    plano,
    duracion,
    antes,
    tiempos: reales ? 'reales' : 'estimados',
    recorte: {inicio_s: redondear(t0), fin_s: redondear(t1)},
    fondo,
    clips,
    ...(soloVoz ? {solo_voz: true} : {}),
    ...(sinCamara ? {sin_camara: true} : {}),
    ...(sinPresentador ? {sin_presentador: true} : {}),
    frases,
    piezas,
    acciones,
    ritmo,
    ...(cortesTrozos.length ? {cortes: cortesTrozos} : {}),
    tapar,
    aspecto_pantalla: aspectoPantalla,
    composicion,
    notas,
  };
};

const especialesHoja = (p: PiezaPlan, hoja: PiezaMontaje[]): PiezaMontaje | undefined => hoja.find((h) => h.id === p.id);

/** Zoom de la cámara tras un corte entre trozos (punch-in); en el corte siguiente vuelve al encuadre normal. */
export const ZOOM_CORTE = 1.12;
/** Un cambio de plano (la tarjeta del presentador se mueve) hasta este tiempo después del corte se adelanta para coincidir. */
const ADELANTAR_PLANO_S = 0.7;

/**
 * Disimula el corte de cámara entre dos trozos grabados por separado:
 * - si cerca del corte la tarjeta del presentador cambia de sitio o de tamaño (cambio de plano, entra una pieza o una
 *   captura), el cambio se hace coincidir con el corte: el salto queda dentro del movimiento;
 * - si no, el corte va con un cambio de zoom de la cámara (punch-in, y en el corte siguiente, vuelta).
 * Ajusta `composicion` y la `escala` de las partes de la cámara; devuelve los cortes.
 */
export const disimularCortes = (
  cortes_s: number[],
  fotograma: (t: number) => number,
  antes: number,
  duracion: number,
  composicion: TramoComposicion[],
  camara: ClipPlan | null,
  transicion: number,
  fps: number,
  pausas_s: number[] = [],
  piezas: Array<Pick<PiezaPlan, 'desde' | 'duracion' | 'composicion'>> = [],
): CorteTrozo[] => {
  const salida: CorteTrozo[] = [];
  let zoom = false;
  const escalas = [1];
  const zooms: Array<{desde: number; escala: number}> = [{desde: 0, escala: 1}];
  // Los cortes de trozo y los de pausa, en orden; uno de pausa que cae en el mismo sitio que uno de trozo, sobra.
  const todos = [...cortes_s.map((t) => ({t, por: 'trozo' as const})), ...pausas_s.map((t) => ({t, por: 'pausa' as const}))]
    .map((x) => ({...x, c: fotograma(x.t)}))
    .sort((a, b) => a.c - b.c || (a.por === 'trozo' ? -1 : 1))
    .filter((x, k, arr) => x.por === 'trozo' || !arr.some((y, j) => j !== k && y.por === 'trozo' && Math.abs(y.c - x.c) <= 2));
  for (const {c, por} of todos) {
    if (c <= antes || c >= duracion) {
      if (por === 'trozo') escalas.push(zoom ? ZOOM_CORTE : 1);
      continue;
    }
    // El salto cae dentro del movimiento de la tarjeta si el cambio empezó hace menos de 2/3 de la transición…
    const mueve = (k: number) => k > 0 && mueveTarjeta(composicion[k - 1], composicion[k]);
    const k = composicion.findIndex((tr, j) => mueve(j) && c - tr.desde >= 0 && c - tr.desde <= Math.round((transicion * 2) / 3));
    // … o se adelanta un cambio que llega poco después.
    const k2 = k >= 0 ? -1 : composicion.findIndex((tr, j) => mueve(j) && tr.desde > c && tr.desde - c <= Math.round(ADELANTAR_PLANO_S * fps));
    if (k2 > 0) {
      const objetivo = Math.max(composicion[k2 - 1].desde + 1, c - Math.round(transicion / 3));
      const viejo = composicion[k2].desde;
      const delta = viejo - objetivo;
      composicion[k2 - 1].duracion -= delta;
      composicion[k2].desde = objetivo;
      composicion[k2].duracion += delta;
      // Lo que salía con el cambio (slide, captura…) sale ahora con él: si no, quedaría en pantalla con el plano
      // nuevo, bajo la tarjeta que ya se mueve.
      for (const p of piezas) {
        const fin = p.desde + p.duracion;
        if (p.composicion && p.desde < objetivo && fin > objetivo && fin <= viejo) p.duracion = objetivo - p.desde;
      }
    }
    if (k >= 0 || k2 > 0) {
      zoom = false;
      salida.push({desde: c, disimulo: 'plano', por});
    } else {
      zoom = !zoom;
      salida.push({desde: c, disimulo: 'zoom', por});
    }
    if (por === 'trozo') escalas.push(zoom ? ZOOM_CORTE : 1);
    zooms.push({desde: c, escala: zoom ? ZOOM_CORTE : 1});
  }
  if (camara?.partes) camara.partes.forEach((p, j) => (p.escala = escalas[j] ?? 1));
  if (camara && pausas_s.length && zooms.length > 1) camara.zooms = zooms;
  return salida;
};

/**
 * De dónde sale una pieza que enseña algo:
 * - recurso que existe como fichero → `recurso` (salvo que `pantalla.fuente` pida otra cosa);
 * - `pantalla.fuente`: `toma` o `codigo`, si existen;
 * - captura_señalada: la pantalla de la toma y, si no hay, el código; inserto: al revés;
 * - cualquier pieza con el texto entre ``` → código.
 * Sin fuente: null (la pieza se clasifica como siempre; una captura queda de marcador).
 */
const elegirFuente = (
  p: PiezaMontaje,
  recursoSrc: string | null,
  leido: CodigoLeido | null,
  hayPantalla: boolean,
): {tipo: 'toma' | 'recurso' | 'codigo' | null; escena: 'pantalla' | 'codigo' | null; codigo: CodigoLeido | null} => {
  const spec = p.pantalla ?? {};
  const enLinea = spec.codigo?.texto
    ? {fichero: spec.codigo.fichero ?? '', texto: spec.codigo.texto, lenguaje: spec.codigo.lenguaje ?? lenguajeDe(spec.codigo.fichero ?? '')}
    : null;
  const cercado = codigoCercado(p.texto);
  const codigo = leido ?? enLinea ?? (cercado ? {fichero: '', texto: cercado.texto, lenguaje: cercado.lenguaje} : null);
  const forzada = (spec.fuente ?? '').toLowerCase();
  const de = (tipo: 'toma' | 'recurso' | 'codigo') =>
    ({tipo, escena: tipo === 'codigo' ? ('codigo' as const) : ('pantalla' as const), codigo: tipo === 'codigo' ? codigo : null});
  if (forzada === 'codigo' && codigo) return de('codigo');
  if (forzada === 'toma' && hayPantalla) return de('toma');
  if (recursoSrc) return de('recurso');
  const deCaptura = p.tipo === 'captura_señalada' || p.tipo === 'inserto' || Boolean(spec.zoom || spec.marcas || spec.recuadro);
  if (deCaptura) {
    const orden: Array<'toma' | 'codigo'> = p.tipo === 'inserto' ? ['codigo', 'toma'] : ['toma', 'codigo'];
    for (const t of orden) if (t === 'toma' ? hayPantalla : codigo) return de(t);
  }
  if (cercado || (enLinea && forzada !== 'toma')) return de('codigo');
  return {tipo: null, escena: null, codigo: null};
};

/** Versión (o versiones) del código que se pinta, con la ventana de líneas y los resaltados. */
const planDeCodigo = (
  hoja: PiezaMontaje,
  leido: CodigoLeido,
  p: PiezaPlan,
  frameDeFrase: (f: string | null | undefined) => number | null,
  fps: number,
): CodigoPlan => {
  const spec = hoja.pantalla?.codigo ?? {};
  const resaltar = spec.resaltar ? aIntervalos(spec.resaltar) : lineasDeNota(hoja.montaje);
  const antes = versionDeCodigo(leido.texto, leido.fichero, leido.lenguaje, resaltar, spec.lineas ?? null);
  let despues = null;
  let cambia: number | null = null;
  const d = leido.despues ?? (spec.despues?.texto ? {fichero: spec.despues.fichero ?? leido.fichero, texto: spec.despues.texto, lenguaje: spec.despues.lenguaje ?? leido.lenguaje} : null);
  if (d) {
    despues = versionDeCodigo(d.texto, d.fichero, d.lenguaje, aIntervalos(spec.despues?.resaltar), spec.despues?.lineas ?? spec.lineas ?? null);
    const absoluto = frameDeFrase(spec.cambia_en_frase);
    cambia =
      absoluto !== null
        ? absoluto - p.desde
        : typeof spec.cambia_s === 'number'
          ? Math.round(spec.cambia_s * fps)
          : Math.round(p.duracion / 2);
    cambia = Math.max(0, Math.min(cambia, p.duracion - 1));
  }
  return {antes, despues, cambia};
};

const redondear = (n: number) => Math.round(n * 1000) / 1000;

/**
 * ¿Tiene el segmento todo lo que necesita para verse y oírse de verdad? Sin presentador no hace falta la cámara:
 * basta la voz y la pantalla (o solo la voz, si se grabó así).
 */
const completo = (s: Omit<Segmento, 'desde'>): boolean =>
  s.tiempos === 'reales' &&
  Boolean(s.clips.voz) &&
  (s.solo_voz === true || s.fondo.every((t) => (t.plano === 'camara' && !s.sin_presentador ? Boolean(s.clips.camara) : Boolean(s.clips.pantalla))));

/**
 * Calcula la línea de tiempo de un vídeo.
 * Función pura: no lee ficheros ni relojes; con las mismas entradas da el mismo plan.
 */
export const construirPlan = (montaje: Montaje, tomas: EntradaToma[] = [], opciones: OpcionesPlan = {}): Plan => {
  const o = {...OPCIONES_POR_DEFECTO, ...quitarIndefinidos(opciones)};
  const avisos: string[] = [];
  const avisar = (m: string) => avisos.push(m);
  if (!Array.isArray(montaje?.tomas)) throw new Error('La hoja de montaje no tiene «tomas».');

  const elegidas = montaje.tomas.filter(
    (t) => (o.desde_toma === undefined || t.n >= o.desde_toma) && (o.hasta_toma === undefined || t.n <= o.hasta_toma),
  );
  if (elegidas.length === 0) throw new Error('No hay ninguna toma en el intervalo pedido.');

  const porNumero = new Map(tomas.map((t) => [t.n, t]));
  if (!o.maqueta) {
    const sinTiempos = elegidas.filter((t) => !porNumero.get(t.n)?.tiempos).map((t) => t.n);
    if (sinTiempos.length) {
      throw new Error(
        `Faltan los tiempos de las tomas ${sinTiempos.join(', ')}. Grábalas y procésalas, o usa el modo maqueta.`,
      );
    }
  }

  // Vídeo sin presentador: lo dice la hoja y, si no, el tema (opciones). Por defecto, con presentador.
  const presentador = typeof montaje.presentador === 'boolean' ? montaje.presentador : opciones.presentador !== false;

  let cursor = 0;
  let maqueta = false;
  const segmentos: Segmento[] = elegidas.map((toma) => {
    const pausa_max_s = opciones.pausa_max_s !== undefined ? opciones.pausa_max_s : montaje.pausa_max_s !== undefined ? montaje.pausa_max_s : o.pausa_max_s;
    const s = construirSegmento(
      toma,
      porNumero.get(toma.n),
      {
        ...o,
        variante: opciones.variante ?? null,
        esquinas: opciones.esquinas,
        transicion: opciones.transicion,
        pausa_max_s,
        presentador,
        // Sin decirlo, la regla va encendida (SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S); null o 0 la apagan.
        sin_presentador_si_zooms_juntos_s:
          opciones.sin_presentador_si_zooms_juntos_s === undefined ? SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S : opciones.sin_presentador_si_zooms_juntos_s,
      },
      avisar,
    );
    if (!completo(s)) {
      maqueta = true;
      if (!o.maqueta) avisar(`toma ${toma.n}: falta algún clip o la voz; se pinta la animática`);
    }
    const segmento: Segmento = {...s, desde: cursor};
    for (const p of segmento.piezas) p.t_s = Math.round(((cursor + p.desde) / o.fps) * 100) / 100;
    cursor += s.duracion;
    return segmento;
  });

  return {
    version: 1,
    video: o.video ?? montaje.codigo ?? 'video',
    codigo: montaje.codigo ?? '',
    ...(typeof montaje.etiqueta === 'string' ? {etiqueta: montaje.etiqueta} : {}),
    titulo: montaje.titulo ?? '',
    fps: o.fps,
    ancho: o.ancho,
    alto: o.alto,
    duracion: cursor,
    duracion_s: Math.round((cursor / o.fps) * 100) / 100,
    maqueta,
    ...(presentador ? {} : {presentador: false as const}),
    marcadores: opciones.marcadores ?? maqueta,
    subtitulos: o.subtitulos,
    segmentos,
    avisos,
  };
};

const quitarIndefinidos = <T extends object>(obj: T): Partial<T> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;
