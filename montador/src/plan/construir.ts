import {clasificar, resolverSolapes, TIPOS_ADMITIDOS, vaAntesDeLaVoz} from './carriles';
import {repartirFrases, tiemposEstimados} from './estimar';
import {abreFrase, casarPalabras, presentar} from './palabras';
import {buscarFrase, normalizar} from './texto';
import type {
  AccionPlan,
  ClipPlan,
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
} as const;

/** Una pieza que queda con menos de esto no se pinta. */
const MINIMO_PIEZA_S = 0.4;
/** Lo que dura una pieza sin duración cuando otra del mismo carril entra a la vez. */
const PIEZA_POR_DEFECTO_S = 4;
/** Tope de lo que se enseña una acción en la animática. */
const ACCION_MAXIMO_S = 6;

const aPlano = (plano: string, avisar: (m: string) => void): Plano => {
  const p = normalizar(plano).replace('á', 'a');
  if (p === 'camara' || p === 'pantalla' || p === 'demo') return p;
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
    // Las palabras son las del guion; las del procesador solo ponen el reloj.
    palabras: casarPalabras(texto, f.palabras, f.inicio, Math.max(f.fin, f.inicio)),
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
  avisar(
    `tiempos.json trae ${tiempos.frases.length} frases y la hoja ${toma.texto.length}: se casan por texto y el resto se estima`,
  );
  const estimadas = repartirFrases(toma.texto, tiempos.voz.inicio, tiempos.voz.fin);
  const usadas = new Set<number>();
  return toma.texto.map((texto, i) => {
    const k = tiempos.frases.findIndex((f, j) => !usadas.has(j) && normalizar(f.texto) === normalizar(texto));
    if (k < 0) return estimadas[i];
    usadas.add(k);
    return completar(tiempos.frases[k], i, texto);
  });
};

const construirSegmento = (
  toma: TomaMontaje,
  entrada: EntradaToma | undefined,
  o: Required<Pick<OpcionesPlan, 'fps' | 'margen_antes_s' | 'margen_despues_s' | 'duracion_portada_s' | 'palabras_por_segundo'>> & {
    variante: string | null;
  },
  avisarPlan: (m: string) => void,
): Omit<Segmento, 'desde'> => {
  const avisar = (m: string) => avisarPlan(`toma ${toma.n}: ${m}`);
  const fps = o.fps;
  const reales = Boolean(entrada?.tiempos);
  const tiempos = entrada?.tiempos ?? tiemposEstimados(toma, o.palabras_por_segundo);
  const plano = aPlano(String(toma.plano), avisar);
  const notas: string[] = [];

  if (reales && tiempos.veredicto && tiempos.veredicto !== 'ok') {
    avisar(`el procesador la dejó como «${tiempos.veredicto}»`);
  }

  // 1. Recorte: de la primera palabra a la última, con un poco de aire.
  const margenAntes = reales ? o.margen_antes_s : 0;
  const margenDespues = reales ? o.margen_despues_s : 0;
  let t0 = Math.max(0, tiempos.voz.inicio - margenAntes);
  let t1 = Math.min(tiempos.duracion_s, tiempos.voz.fin + margenDespues);
  if (!(t1 > t0)) {
    avisar('la voz no tiene duración: se usa la toma entera');
    t0 = 0;
    t1 = Math.max(tiempos.duracion_s, 1 / fps);
  }
  const cuerpo = Math.max(1, Math.round((t1 - t0) * fps));

  // 2. Piezas que van antes de la voz: alargan el segmento por delante.
  const piezasHoja = (toma.piezas ?? []).filter((p) => {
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
  let antes = 0;
  const entradasAntes = new Map<number, number>();
  piezasHoja.forEach((p, k) => {
    if (!vaAntesDeLaVoz(p)) return;
    entradasAntes.set(k, antes);
    antes += fotogramasDe(p.duracion_s && p.duracion_s > 0 ? p.duracion_s : o.duracion_portada_s);
  });
  const duracion = antes + cuerpo;
  const fotograma = (t: number) => antes + Math.min(cuerpo, Math.max(0, Math.round((t - t0) * fps)));

  // 3. Frases y palabras, en fotogramas del segmento.
  const frasesT = frasesDeLaToma(toma, tiempos, avisar);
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
  const entradaDeFrase = (frase: string | null, que: string, alFinal = false): number => {
    if (frase === null || frase === undefined) return antes;
    const i = buscarFrase(toma.texto, frase);
    if (i < 0) {
      avisar(`${que}: la frase «${frase}» no está en el texto de la toma; entra al inicio`);
      return antes;
    }
    return alFinal ? frases[i].hasta : frases[i].desde;
  };

  // 4. Piezas: entrada en su frase, salida por duración o por la siguiente de su carril.
  type Borrador = Omit<PiezaPlan, 'duracion'> & {duracion: number | null};
  const borradores = piezasHoja.map((p, k): Borrador => {
    const recursoSrc = entrada?.recursos?.[String(p.id)] ?? null;
    const {carril, escena} = clasificar(p, recursoSrc);
    if (!(TIPOS_ADMITIDOS as readonly string[]).includes(p.tipo)) {
      avisar(`pieza ${p.id}: tipo «${p.tipo}» desconocido; se deja un marcador`);
    }
    const esAntes = entradasAntes.has(k);
    const desde = esAntes ? entradasAntes.get(k)! : entradaDeFrase(p.entra_en_frase, `pieza ${p.id}`);
    const conDuracion = typeof p.duracion_s === 'number' && p.duracion_s > 0;
    const duracionPropia = esAntes
      ? fotogramasDe(conDuracion ? p.duracion_s! : o.duracion_portada_s)
      : conDuracion
        ? fotogramasDe(p.duracion_s!)
        : null;
    return {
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
    };
  });
  const piezas = (
    resolverSolapes(borradores, duracion, {
      minimo: Math.round(MINIMO_PIEZA_S * fps),
      porDefecto: Math.round(PIEZA_POR_DEFECTO_S * fps),
      alDescartar: (p, motivo) => avisar(`pieza ${p.id} (${p.tipo}) no se monta: ${motivo}`),
    }) as PiezaPlan[]
  ).sort((x, y) => x.desde - y.desde);

  // 5. Fondo: el plano de la toma y sus cambios.
  const cambios = (toma.cambios_plano ?? [])
    .map((c) => ({desde: entradaDeFrase(c.tras_frase, 'cambio de plano', true), plano: aPlano(String(c.plano), avisar)}))
    .filter((c) => c.desde > 0 && c.desde < duracion)
    .sort((a, b) => a.desde - b.desde);
  const cortes = [{desde: 0, plano}, ...cambios];
  const fondo: TramoFondo[] = cortes
    .map((c, k) => ({desde: c.desde, duracion: (cortes[k + 1]?.desde ?? duracion) - c.desde, plano: c.plano}))
    .filter((t) => t.duracion > 0);

  // 6. Clips: cada pista empieza donde le toca según su desfase (contrato §6).
  const pistas = entrada?.ficha?.pistas;
  const vozInicio = pistas?.voz?.inicio_s ?? 0;
  if (reales && entrada?.clips && !entrada.ficha) {
    avisar('no hay toma.json: se supone que las pistas empiezan a la vez');
  }
  const clip = (src: string | null | undefined, inicioPista: number): ClipPlan | null => {
    if (!src) return null;
    // Segundo de la pista que corresponde al inicio del recorte.
    const s = t0 + vozInicio - inicioPista;
    const retraso = s < 0 ? Math.min(cuerpo, Math.round(-s * fps)) : 0;
    if (cuerpo - retraso <= 0) return null;
    return {src, desde: antes + retraso, duracion: cuerpo - retraso, saltar: s > 0 ? Math.round(s * fps) : 0};
  };
  const clips = {
    camara: clip(entrada?.clips?.camara, pistas?.camara?.inicio_s ?? 0),
    pantalla: clip(entrada?.clips?.pantalla, pistas?.pantalla?.inicio_s ?? 0),
    voz: clip(entrada?.clips?.voz, vozInicio),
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

  // 8. Lo que la hoja pide y esta versión no hace sola.
  for (const t of toma.tapar ?? []) notas.push(`tapar: ${t}`);
  for (const a of toma.acelerar ?? []) {
    notas.push(`acelerar desde «${a.desde_frase ?? 'inicio de toma'}»: ${a.motivo ?? ''}`.trim());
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
    frases,
    piezas,
    acciones,
    notas,
  };
};

const redondear = (n: number) => Math.round(n * 1000) / 1000;

/** ¿Tiene el segmento todo lo que necesita para verse y oírse de verdad? */
const completo = (s: Omit<Segmento, 'desde'>): boolean =>
  s.tiempos === 'reales' &&
  Boolean(s.clips.voz) &&
  (s.solo_voz === true || s.fondo.every((t) => (t.plano === 'camara' ? Boolean(s.clips.camara) : Boolean(s.clips.pantalla))));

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

  let cursor = 0;
  let maqueta = false;
  const segmentos: Segmento[] = elegidas.map((toma) => {
    const s = construirSegmento(toma, porNumero.get(toma.n), {...o, variante: opciones.variante ?? null}, avisar);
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
    titulo: montaje.titulo ?? '',
    fps: o.fps,
    ancho: o.ancho,
    alto: o.alto,
    duracion: cursor,
    duracion_s: Math.round((cursor / o.fps) * 100) / 100,
    maqueta,
    marcadores: opciones.marcadores ?? maqueta,
    subtitulos: o.subtitulos,
    segmentos,
    avisos,
  };
};

const quitarIndefinidos = <T extends object>(obj: T): Partial<T> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;
