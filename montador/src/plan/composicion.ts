// Planos de composición: en cada momento, cómo se reparte el cuadro entre el presentador y el contenido.
// Funciones puras. Ver docs/MONTAJE.md §3.
import type {Composicion, Esquina, MarcaPlan, PiezaPlan, Region, TramoComposicion, TramoFondo} from './tipos';

export const COMPOSICIONES: readonly Composicion[] = ['camara', 'dividido', 'pantalla', 'dato', 'sin_presentador'];
/**
 * Regla de los zooms juntos (segundos): viene encendida a 2,5 s. Un tema la apaga con
 * `transiciones.sin_presentador_si_zooms_juntos_s: null`; en `construirPlan`, la opción a null.
 */
export const SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S = 2.5;

/** Nombre antiguo del plano `sin_presentador`: se acepta en la hoja como alias (con aviso en las notas). */
export const ALIAS_SIN_PRESENTADOR = 'completa';

export const ESQUINAS: readonly Esquina[] = ['abajo-derecha', 'abajo-izquierda', 'arriba-derecha', 'arriba-izquierda'];

/** «49 % · no ha comenzado», «3× · más rápido», «1,2 M · tokens»: una línea de dato. */
export const LINEA_DATO = /^\s*[~≈+-]?\d[\d.,]*\s*(%|×|x|k|K|M|€|\$|s|ms)?\s*[·:—–-]\s+\S/;

/** ¿Es una slide de datos? Alguna línea, después del título, es «cifra · etiqueta» (el título «1.2 · Algo» no cuenta). */
export const esDato = (texto: string): boolean => {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  return lineas.slice(1).some((l) => LINEA_DATO.test(l));
};

const aComposicion = (v: unknown): Composicion | null => {
  const s = String(v ?? '').trim().toLowerCase().replace('á', 'a');
  if (s === ALIAS_SIN_PRESENTADOR) return 'sin_presentador';
  return (COMPOSICIONES as readonly string[]).includes(s) ? (s as Composicion) : null;
};

/**
 * Plano de composición que pide una pieza, o null si va encima sin cambiar el plano (rótulo, aviso, marcador).
 * - `plano` en la pieza (hoja o regiones) manda.
 * - pantalla → `pantalla`; slide, tabla, analogía, código → `dividido` (una slide con líneas de dato → `dato`).
 * - glosario → `dividido` sobre cámara; sobre pantalla va como ficha, sin cambiar el plano.
 */
export const composicionDePieza = (p: Pick<PiezaPlan, 'escena' | 'tipo' | 'texto'>, forzada: unknown, base: Composicion): Composicion | null => {
  const f = aComposicion(forzada);
  if (f) return f;
  switch (p.escena) {
    case 'pantalla':
    case 'recurso':
      return 'pantalla';
    case 'slide':
      return esDato(p.texto) ? 'dato' : 'dividido';
    case 'tabla':
    case 'analogia':
    case 'codigo':
      return 'dividido';
    case 'glosario':
      return base === 'camara' ? 'dividido' : null;
    default:
      return null;
  }
};

/** Hueco de la tarjeta pequeña en cada esquina, en fracciones del cuadro (aproximado: sirve para elegir esquina). */
const HUECO: Record<Esquina, Region> = {
  'abajo-derecha': [0.74, 0.56, 0.26, 0.44],
  'abajo-izquierda': [0, 0.56, 0.26, 0.44],
  'arriba-derecha': [0.74, 0, 0.26, 0.44],
  'arriba-izquierda': [0, 0, 0.26, 0.44],
};

const solape = (a: Region, b: Region): number => {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Dónde queda una región de la fuente después de hacer zoom a `zoom` (aproximado: la fuente llena el cuadro). */
export const trasZoom = (r: Region, zoom: Region | null): Region => {
  if (!zoom) return r;
  const s = Math.max(1, Math.min(3, Math.min(0.86 / zoom[2], 0.8 / zoom[3])));
  const cx = zoom[0] + zoom[2] / 2;
  const cy = zoom[1] + zoom[3] / 2;
  return [(r[0] - cx) * s + 0.5, (r[1] - cy) * s + 0.5, r[2] * s, r[3] * s];
};

/** La esquina libre para la tarjeta: la que menos pisa las marcas (y lo enfocado); a igualdad, en el orden preferido. */
export const elegirEsquina = (marcas: Pick<MarcaPlan, 'region'>[], zoom: Region | null, preferidas: readonly Esquina[] = ESQUINAS): Esquina => {
  const zonas = [...marcas.map((m) => trasZoom(m.region, zoom)), ...(zoom ? [trasZoom(zoom, zoom)] : [])];
  if (zonas.length === 0) return preferidas[0];
  let mejor = preferidas[0];
  let menor = Infinity;
  for (const e of preferidas) {
    const s = zonas.reduce((n, z) => n + solape(HUECO[e], z), 0);
    if (s < menor - 1e-6) [mejor, menor] = [e, s];
  }
  return mejor;
};

/**
 * Plano de partida de cada tramo de fondo: la toma de cámara, en cámara; la de pantalla o demo, en pantalla; un tramo
 * marcado `sin_presentador` (cambio de plano a `sin_presentador` o vídeo sin presentador), en sin_presentador.
 */
export const composicionBase = (t: Pick<TramoFondo, 'plano'> & {sin_presentador?: boolean}): Composicion =>
  t.sin_presentador ? 'sin_presentador' : t.plano === 'camara' ? 'camara' : 'pantalla';

/**
 * ¿Enseña la pieza la captura (la pantalla de la toma o un recurso)? En `pantalla`, siempre; en `sin_presentador`, si es una
 * escena de pantalla o recurso (una slide en `sin_presentador` va en el hueco, que entonces es todo el cuadro).
 */
export const esCaptura = (p: {composicion?: Composicion | null; escena?: string}): boolean =>
  p.composicion === 'pantalla' || (p.composicion === 'sin_presentador' && (p.escena === 'pantalla' || p.escena === 'recurso'));

/** ¿Se pinta la slide como dato (cifra enorme + infografía)? En el plano dato o, en sin_presentador, si trae líneas de dato. */
export const pintaComoDato = (p: Pick<PiezaPlan, 'composicion' | 'escena' | 'texto'>): boolean =>
  p.escena === 'slide' && (p.composicion === 'dato' || (p.composicion === 'sin_presentador' && esDato(p.texto ?? '')));

/**
 * Tramos de composición de un segmento: el plano base de cada tramo de fondo, con encima el que pide cada pieza
 * mientras está en pantalla. Las piezas del carril slide mandan sobre el glosario.
 */
export const tramosDeComposicion = (
  duracion: number,
  fondo: TramoFondo[],
  piezas: Array<Pick<PiezaPlan, 'id' | 'carril' | 'desde' | 'duracion' | 'composicion' | 'pantalla'>>,
  preferidas: readonly Esquina[] = ESQUINAS,
): TramoComposicion[] => {
  type Celda = {composicion: Composicion; pieza: PiezaPlan['id'] | null; esquina: Esquina};
  const celdas: Celda[] = new Array(Math.max(0, duracion));
  for (const t of fondo) {
    for (let f = t.desde; f < Math.min(duracion, t.desde + t.duracion); f++) {
      celdas[f] = {composicion: composicionBase(t), pieza: null, esquina: preferidas[0]};
    }
  }
  for (let f = 0; f < duracion; f++) celdas[f] ??= {composicion: 'camara', pieza: null, esquina: preferidas[0]};
  const orden = [...piezas.filter((p) => p.carril !== 'slide'), ...piezas.filter((p) => p.carril === 'slide')];
  for (const p of orden) {
    if (!p.composicion) continue;
    const esquina = p.composicion === 'pantalla' ? elegirEsquina(p.pantalla?.marcas ?? [], p.pantalla?.zoom ?? null, preferidas) : preferidas[0];
    for (let f = Math.max(0, p.desde); f < Math.min(duracion, p.desde + p.duracion); f++) {
      celdas[f] = {composicion: p.composicion, pieza: p.id, esquina};
    }
  }
  const tramos: TramoComposicion[] = [];
  for (let f = 0; f < duracion; f++) {
    const c = celdas[f];
    const u = tramos[tramos.length - 1];
    if (u && u.composicion === c.composicion && u.pieza === c.pieza && u.esquina === c.esquina) u.duracion++;
    else tramos.push({desde: f, duracion: 1, ...c});
  }
  return tramos;
};

// --- transiciones entre planos -----------------------------------------------------------------------

/** Dónde va la tarjeta del presentador en un tramo: si dos tramos dan la misma, al pasar de uno a otro no se mueve. */
const sitioTarjeta = (t: Pick<TramoComposicion, 'composicion' | 'esquina'>): string =>
  t.composicion === 'pantalla' ? `pantalla ${t.esquina}` : t.composicion === 'dato' ? 'dividido' : t.composicion;

/** ¿Se mueve la tarjeta del presentador al pasar del tramo `a` al `b`? */
export const mueveTarjeta = (a: Pick<TramoComposicion, 'composicion' | 'esquina'>, b: Pick<TramoComposicion, 'composicion' | 'esquina'>): boolean =>
  sitioTarjeta(a) !== sitioTarjeta(b);

/**
 * El contenido nuevo no entra debajo de la tarjeta en movimiento (docs/MONTAJE.md §3): cuando un tramo trae contenido
 * (todo plano salvo la cámara a pantalla completa) y la tarjeta cambia de sitio, la transición empieza `transicion`
 * fotogramas antes, de modo que la tarjeta ya está quieta cuando el contenido aparece con su palabra. El tramo de antes
 * conserva al menos su propia transición y lo que salía con el cambio (slide, glosario) sale antes de que la tarjeta se
 * mueva. Si no da para adelantar entera, las piezas del hueco que entraban ahí se
 * retrasan lo que falte (la captura ya no se ve hasta que la tarjeta para: ver `opacidadPantalla`).
 * Al volver a la cámara no se adelanta nada: la tarjeta crece sobre lo que sale, que se desvanece.
 * Cambia `tramos` y `piezas` en su sitio. Devuelve notas de lo que haya tenido que retrasar.
 */
export const anticiparTransiciones = (
  tramos: TramoComposicion[],
  piezas: Array<Pick<PiezaPlan, 'id' | 'carril' | 'desde' | 'duracion' | 'composicion'> & {escena?: string}>,
  transicion: number,
): string[] => {
  const notas: string[] = [];
  if (transicion <= 0) return notas;
  for (let k = 1; k < tramos.length; k++) {
    const a = tramos[k - 1];
    const b = tramos[k];
    if (b.composicion === 'camara' || !mueveTarjeta(a, b)) continue;
    const minimoA = k - 1 > 0 ? transicion : 1;
    const adelanto = Math.max(0, Math.min(transicion, a.duracion - minimoA));
    const entrada = b.desde;
    a.duracion -= adelanto;
    b.desde -= adelanto;
    b.duracion += adelanto;
    // Lo que salía con el cambio de plano (slide, glosario, ficha) sale antes de que la tarjeta empiece a moverse.
    for (const p of piezas) {
      const fin = p.desde + p.duracion;
      if (esCaptura(p) || (p.carril !== 'slide' && p.carril !== 'glosario')) continue;
      if (fin > b.desde && fin <= entrada && p.desde < b.desde) p.duracion = b.desde - p.desde;
    }
    const falta = transicion - adelanto;
    if (falta <= 0) continue;
    for (const p of piezas) {
      if (p.desde !== entrada || !enHueco(p) || p.composicion !== b.composicion) continue;
      if (p.duracion - falta < transicion) continue;
      p.desde += falta;
      p.duracion -= falta;
      notas.push(`pieza ${p.id}: entra ${falta} fotograma(s) más tarde, cuando la tarjeta del presentador ya está quieta`);
    }
  }
  return notas;
};

/**
 * Regla automática (encendida por defecto a 2,5 s; se apaga con null): cambios de plano muy seguidos. Cada vez que la tarjeta del
 * presentador cambia de sitio o de tamaño es un «zoom» (crece, encoge, cambia de esquina); si dos o más caen a menos
 * de `umbral` fotogramas uno de otro, lo de en medio (salvo la cámara a pantalla completa) se monta en `sin_presentador`:
 * la tarjeta sale una vez con un fundido y el contenido se sucede a pantalla completa, en vez de encadenar zooms.
 * Cambia `tramos` y la composición de las piezas que mandan en ellos, en su sitio. Devuelve los tramos (fundidos los
 * que quedan iguales seguidos) y notas de lo que ha cambiado.
 */
export const sinPresentadorSiZoomsJuntos = (
  tramos: TramoComposicion[],
  piezas: Array<Pick<PiezaPlan, 'id' | 'composicion'>>,
  umbral: number,
): {tramos: TramoComposicion[]; notas: string[]} => {
  const notas: string[] = [];
  if (!(umbral > 0) || tramos.length < 3) return {tramos, notas};
  // Cambios de la tarjeta, por índice del tramo que empieza con el cambio.
  const cambios = tramos.map((_, k) => k).filter((k) => k > 0 && mueveTarjeta(tramos[k - 1], tramos[k]));
  // Grupos de cambios seguidos a menos de `umbral`.
  const grupos: number[][] = [];
  for (const k of cambios) {
    const g = grupos[grupos.length - 1];
    if (g && tramos[k].desde - tramos[g[g.length - 1]].desde < umbral) g.push(k);
    else grupos.push([k]);
  }
  const piezasASinPresentador = new Set<PiezaPlan['id']>();
  const tramosASinPresentador = new Set<TramoComposicion>();
  for (const g of grupos) {
    if (g.length < 2) continue;
    // Los tramos entre el primer cambio y el último (el último cambio es la salida del grupo).
    for (let k = g[0]; k < g[g.length - 1]; k++) {
      const t = tramos[k];
      if (t.composicion === 'camara' || t.composicion === 'sin_presentador') continue;
      tramosASinPresentador.add(t);
      if (t.pieza !== null) piezasASinPresentador.add(t.pieza);
    }
  }
  if (!tramosASinPresentador.size) return {tramos, notas};
  // Una pieza que pasa a sin_presentador, pasa entera (todos sus tramos), para que su plano y el del tramo cuadren.
  for (const t of tramos) if ((t.pieza !== null && piezasASinPresentador.has(t.pieza)) || tramosASinPresentador.has(t)) t.composicion = 'sin_presentador';
  for (const p of piezas) {
    if (!piezasASinPresentador.has(p.id) || !p.composicion) continue;
    notas.push(`pieza ${p.id}: cambios de plano muy seguidos; va en sin_presentador (${p.composicion} → sin_presentador)`);
    p.composicion = 'sin_presentador';
  }
  const fundidos: TramoComposicion[] = [];
  for (const t of tramos) {
    const u = fundidos[fundidos.length - 1];
    if (u && u.composicion === t.composicion && u.pieza === t.pieza && u.esquina === t.esquina) u.duracion += t.duracion;
    else fundidos.push(t);
  }
  return {tramos: fundidos, notas};
};

/**
 * Vídeo sin presentador: toda pieza que cambia el plano (cámara, dividido, dato, pantalla) va en `sin_presentador`, sin
 * tarjeta; las que van encima sin cambiar el plano (rótulos, fichas de glosario) se quedan como están.
 */
export const aSinPresentador = (c: Composicion | null): Composicion | null => (c ? 'sin_presentador' : null);

// --- reparto del cuadro entre piezas que se pisarían ------------------------------------------------

type Intervalo = [number, number];

const restar = (base: Intervalo, quitar: Intervalo[]): Intervalo[] => {
  let trozos: Intervalo[] = [base];
  for (const [a, b] of quitar) {
    trozos = trozos.flatMap(([x, y]): Intervalo[] => {
      if (b <= x || a >= y) return [[x, y]];
      return [...(a > x ? [[x, a] as Intervalo] : []), ...(b < y ? [[b, y] as Intervalo] : [])];
    });
  }
  return trozos;
};

/** ¿Va la pieza en el hueco de contenido de su plano? (slides, tablas, código, glosario grande…; no la captura) */
export const enHueco = (p: Pick<PiezaPlan, 'composicion' | 'carril'> & {escena?: string}): boolean =>
  Boolean(p.composicion) && !esCaptura(p) && (p.carril === 'slide' || p.carril === 'glosario');

type PiezaReparto = PiezaPlan;

/**
 * Reparte el cuadro para que dos piezas no se pinten una encima de otra (docs/MONTAJE.md §3):
 *
 * 1. Glosario. Si cuando entra se ve la captura (plano pantalla), va de ficha sobre ella y solo mientras se ve; si no,
 *    va grande al hueco del plano dividido y solo hasta que vuelve la captura. Si de eso queda menos de `minimo`, pasa
 *    al tramo siguiente; si no hay ninguno, no se monta.
 * 2. El hueco del contenido es de una sola pieza: un glosario que coincide con una slide (tabla, analogía, dato,
 *    código) va de ficha abajo, en la columna del contenido, y la slide pierde esa franja de su hueco.
 *
 * `fondoPantalla(f)` dice si el plano base del fotograma `f` es pantalla. Devuelve las piezas y notas de lo que ha movido.
 */
export const repartirCuadro = (piezas: PiezaReparto[], fondoPantalla: (f: number) => boolean, minimo: number): {piezas: PiezaReparto[]; notas: string[]} => {
  const notas: string[] = [];
  const fin = (p: PiezaReparto) => p.desde + p.duracion;
  const quitadas = new Set<PiezaReparto>();
  // Fotogramas con captura: las piezas de pantalla y el fondo de pantalla donde no hay una pieza en el hueco.
  const deHueco = piezas.filter((p) => p.carril === 'slide' && enHueco(p)).map((p): Intervalo => [p.desde, fin(p)]);
  const conPantalla: Intervalo[] = [];
  const total = Math.max(0, ...piezas.map(fin));
  let abierto: number | null = null;
  for (let f = 0; f <= total; f++) {
    const si = f < total && (piezas.some((p) => esCaptura(p) && p.desde <= f && f < fin(p)) || (fondoPantalla(f) && !deHueco.some(([a, b]) => a <= f && f < b)));
    if (si && abierto === null) abierto = f;
    if (!si && abierto !== null) {
      conPantalla.push([abierto, f]);
      abierto = null;
    }
  }

  const deHuecoSlide = piezas.filter((p) => p.carril === 'slide' && enHueco(p));
  // 1. Glosarios. Si cuando entra se ve la captura: ficha arriba sobre ella, mientras se vea. Si coincide con una
  //    slide del hueco: ficha abajo, junto a ella (la slide encoge su hueco; no se parte nada). Si no: grande en el
  //    hueco, hasta que vuelva la captura. Si de su tramo queda muy poco, el tramo siguiente.
  for (const g of piezas.filter((p) => p.carril === 'glosario' && p.escena === 'glosario')) {
    const propio: Intervalo = [g.desde, fin(g)];
    const sobre = conPantalla.map(([a, b]): Intervalo => [Math.max(a, propio[0]), Math.min(b, propio[1])]).filter(([a, b]) => b > a);
    const tramos = [...sobre.map((x) => ({x, ficha: true})), ...restar(propio, conPantalla).map((x) => ({x, ficha: false}))].sort((p, q) => p.x[0] - q.x[0]);
    const elegido = tramos.find((t) => t.x[1] - t.x[0] >= minimo);
    if (!elegido) {
      quitadas.add(g);
      notas.push(`glosario ${g.id}: entre la captura y el hueco no le queda el tiempo mínimo; no se monta`);
      continue;
    }
    // Tramo seguido de slides del hueco que empieza en la primera que coincide con `x`, recortado a `x`.
    const juntoASlide = (x: Intervalo): Intervalo => {
      const ss = deHuecoSlide.filter((q) => q.desde < x[1] && x[0] < fin(q)).sort((p, q) => p.desde - q.desde);
      const a = Math.max(x[0], ss[0].desde);
      let b = Math.min(x[1], fin(ss[0]));
      for (const q of ss.slice(1)) if (q.desde <= b) b = Math.min(x[1], Math.max(b, fin(q)));
      return [a, b];
    };
    const conSlide = (x: Intervalo) => deHuecoSlide.some((s) => s.desde < x[1] && x[0] < fin(s));
    if (!elegido.ficha && conSlide(elegido.x)) {
      // Junto a la slide, solo mientras se ve la slide (sin ella, la ficha abajo pisaría la cara o la captura).
      const junto = juntoASlide(elegido.x);
      if (junto[1] - junto[0] >= minimo) {
        if (junto[0] !== g.desde || junto[1] !== fin(g)) notas.push(`glosario ${g.id}: se ajusta a la slide (${g.duracion} → ${junto[1] - junto[0]} fotogramas)`);
        g.desde = junto[0];
        g.duracion = junto[1] - junto[0];
        g.composicion = null;
        g.lugar = 'abajo';
        notas.push(`glosario ${g.id}: de ficha abajo, junto a la slide`);
        continue;
      }
    }
    const {x: tramo, ficha} = elegido;
    if (tramo[0] !== g.desde || tramo[1] !== fin(g)) {
      notas.push(`glosario ${g.id}: ${ficha ? 'de ficha mientras se ve la captura' : 'en el hueco mientras no hay captura'} (${g.duracion} → ${tramo[1] - tramo[0]} fotogramas)`);
    }
    g.desde = tramo[0];
    g.duracion = tramo[1] - tramo[0];
    g.composicion = ficha ? null : g.composicion && !esCaptura(g) ? g.composicion : 'dividido';
    g.lugar = ficha ? 'arriba' : null;
  }

  // 2. Un glosario grande en el hueco que coincide con una slide que entra después: pasa a ficha abajo.
  const vivas = () => piezas.filter((p) => !quitadas.has(p));
  for (const g of vivas().filter((p) => p.carril === 'glosario' && enHueco(p))) {
    const s = deHuecoSlide.filter((q) => q.desde < fin(g) && g.desde < fin(q)).sort((p, q) => p.desde - q.desde)[0];
    if (!s) continue;
    // Grande hasta que entra la slide; si de eso queda poco, ficha abajo junto a ella.
    if (s.desde - g.desde >= minimo) {
      notas.push(`glosario ${g.id}: acaba al entrar ${s.id} (${g.duracion} → ${s.desde - g.desde} fotogramas)`);
      g.duracion = s.desde - g.desde;
    } else {
      const b = Math.min(fin(g), fin(s));
      g.desde = Math.max(g.desde, s.desde);
      g.duracion = b - g.desde;
      g.composicion = null;
      g.lugar = 'abajo';
      notas.push(`glosario ${g.id}: de ficha abajo, junto a la slide`);
      if (g.duracion < minimo) {
        quitadas.add(g);
        notas.push(`glosario ${g.id}: no le queda el tiempo mínimo; no se monta`);
      }
    }
  }
  return {piezas: vivas().sort((a, b) => a.desde - b.desde), notas};
};
