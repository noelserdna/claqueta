// Planos de composición: en cada momento, cómo se reparte el cuadro entre el presentador y el contenido.
// Funciones puras. Ver docs/MONTAJE.md §3.
import type {Composicion, Esquina, MarcaPlan, PiezaPlan, Region, TramoComposicion, TramoFondo} from './tipos';

export const COMPOSICIONES: readonly Composicion[] = ['camara', 'dividido', 'pantalla', 'dato'];
export const ESQUINAS: readonly Esquina[] = ['abajo-derecha', 'abajo-izquierda', 'arriba-derecha', 'arriba-izquierda'];

/** «49 % · no ha comenzado», «3× · más rápido», «1,2 M · tokens»: una línea de dato. */
export const LINEA_DATO = /^\s*[~≈+-]?\d[\d.,]*\s*(%|×|x|k|K|M|€|\$|s|ms)?\s*[·:—–-]\s+\S/;

/** ¿Es una slide de datos? Alguna línea, después del título, es «cifra · etiqueta» (el título «1.2 · Algo» no cuenta). */
export const esDato = (texto: string): boolean => {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  return lineas.slice(1).some((l) => LINEA_DATO.test(l));
};

const aComposicion = (v: unknown): Composicion | null => {
  const s = String(v ?? '').toLowerCase().replace('á', 'a');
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

/** Plano de partida de cada tramo de fondo: la toma de cámara, en cámara; la de pantalla o demo, en pantalla. */
export const composicionBase = (t: Pick<TramoFondo, 'plano'>): Composicion => (t.plano === 'camara' ? 'camara' : 'pantalla');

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
