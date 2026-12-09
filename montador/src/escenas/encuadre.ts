// Geometría de las escenas: dónde va cada capa en cada plano y cómo se mueve el encuadre. Funciones puras.
import type {Composicion, Esquina, Region, TramoComposicion} from '../plan/tipos';
import type {Tema} from './tema';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Escala y desplazamiento: un punto P del área pasa a P·s + (tx, ty). */
export interface Encuadre {
  s: number;
  tx: number;
  ty: number;
}

export const IDENTIDAD: Encuadre = {s: 1, tx: 0, ty: 0};
/** Zoom máximo, para que la captura no se pixele. */
export const ZOOM_MAXIMO = 3;
/** Cuánto crece el «ken burns» de una captura sin región. */
export const KEN_BURNS = 0.05;

export const suavizar = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const mezcla = (a: number, b: number, t: number) => a + (b - a) * t;
export const mezclarRect = (a: Rect, b: Rect, t: number): Rect => ({x: mezcla(a.x, b.x, t), y: mezcla(a.y, b.y, t), w: mezcla(a.w, b.w, t), h: mezcla(a.h, b.h, t)});
export const mezclarEncuadre = (a: Encuadre, b: Encuadre, t: number): Encuadre => ({s: mezcla(a.s, b.s, t), tx: mezcla(a.tx, b.tx, t), ty: mezcla(a.ty, b.ty, t)});

/** Caja de una fuente de proporción `aspecto` encajada (contain) en un área de w×h. */
export const contener = (aspecto: number, w: number, h: number): Rect => {
  const a = aspecto > 0 ? aspecto : 16 / 9;
  return a > w / h ? {x: 0, y: (h - w / a) / 2, w, h: w / a} : {x: (w - h * a) / 2, y: 0, w: h * a, h};
};

/** Región de la fuente → rectángulo del área, sin encuadre. */
export const regionEnCaja = (r: Region, caja: Rect): Rect => ({x: caja.x + r[0] * caja.w, y: caja.y + r[1] * caja.h, w: r[2] * caja.w, h: r[3] * caja.h});

/** Región de la fuente → rectángulo del área, con el encuadre aplicado. */
export const regionEnArea = (r: Region, caja: Rect, e: Encuadre): Rect => {
  const b = regionEnCaja(r, caja);
  return {x: b.x * e.s + e.tx, y: b.y * e.s + e.ty, w: b.w * e.s, h: b.h * e.s};
};

/** Desplazamiento en un eje para que la caja escalada no deje huecos (o quede centrada si es más pequeña que el área). */
const ajustarEje = (t: number, inicio: number, largo: number, s: number, area: number): number => {
  if (largo * s <= area) return (area - largo * s) / 2 - inicio * s;
  return Math.min(-inicio * s, Math.max(area - (inicio + largo) * s, t));
};

/** Encuadre que acerca la región `r` (de la fuente) al centro del área, con aire alrededor. */
export const encuadreDeZoom = (r: Region, caja: Rect, w: number, h: number): Encuadre => {
  const b = regionEnCaja(r, caja);
  const s = Math.min(ZOOM_MAXIMO, Math.max(1, Math.min((w * 0.84) / b.w, (h * 0.78) / b.h)));
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return {s, tx: ajustarEje(w / 2 - cx * s, caja.x, caja.w, s, w), ty: ajustarEje(h / 2 - cy * s, caja.y, caja.h, s, h)};
};

/** Ken burns: crece del 100 % al 105 % desde el centro a lo largo de `avance` (0 → 1). */
export const encuadreKenBurns = (avance: number, w: number, h: number, cuanto = KEN_BURNS): Encuadre => {
  const s = 1 + cuanto * Math.min(1, Math.max(0, avance));
  return {s, tx: (w * (1 - s)) / 2, ty: (h * (1 - s)) / 2};
};

export interface Efecto {
  desde: number;
  hasta: number;
  zoom: Region | null;
  /** Caja de la fuente de este efecto. */
  caja: Rect;
  kenBurns: boolean;
  /** Cuánto crece (por defecto, KEN_BURNS). */
  kenBurnsCuanto?: number;
}

/** Encuadre al que se quiere llegar en el fotograma `f` (sin transición). */
const objetivo = (f: number, efectos: Efecto[], w: number, h: number): Encuadre => {
  const e = efectos.find((x) => x.desde <= f && f < x.hasta);
  if (!e) return IDENTIDAD;
  if (e.zoom) return encuadreDeZoom(e.zoom, e.caja, w, h);
  if (e.kenBurns) return encuadreKenBurns((f - e.desde) / Math.max(1, e.hasta - e.desde), w, h, e.kenBurnsCuanto);
  return IDENTIDAD;
};

/**
 * Encuadre en el fotograma `f`: el de la pieza activa, con una transición suave de `transicion` fotogramas
 * cada vez que entra o sale una pieza (de lo que había justo antes a lo nuevo, sin saltos).
 */
export const encuadreEn = (f: number, efectos: Efecto[], w: number, h: number, transicion: number): Encuadre => {
  const cambios = efectos.flatMap((e) => [e.desde, e.hasta]).filter((c) => c <= f && c > f - transicion);
  if (cambios.length === 0 || transicion <= 0) return objetivo(f, efectos, w, h);
  const c = Math.max(...cambios);
  const antes = encuadreEn(c - 1, efectos, w, h, transicion);
  return mezclarEncuadre(antes, objetivo(f, efectos, w, h), suavizar((f - c + 1) / transicion));
};

// --- planos de composición ------------------------------------------------------------

export interface Tarjeta extends Rect {
  radio: number;
  /** 0 = sin borde ni sombra (cámara a pantalla completa), 1 = tarjeta. */
  marco: number;
  /** Cuánto se ve (0 a 1): 0 en el plano `sin_presentador`; entre medias mientras sale o entra con un fundido. Sin él, 1. */
  opacidad?: number;
}

/** Cuánto encoge la tarjeta mientras sale (o entra) con un fundido al plano `sin_presentador`: un poco, sin zoom brusco. */
export const ENCOGE_FUNDIDO = 0.94;

/** La tarjeta `t`, algo más pequeña sobre su centro y sin verse: de dónde sale o adónde va en un fundido. */
const desvanecida = (t: Tarjeta): Tarjeta => {
  const k = ENCOGE_FUNDIDO;
  return {...t, x: t.x + (t.w * (1 - k)) / 2, y: t.y + (t.h * (1 - k)) / 2, w: t.w * k, h: t.h * k, opacidad: 0};
};

/** ¿Se ve la tarjeta del presentador? (no, en el plano sin_presentador) */
export const seVe = (t: Pick<Tarjeta, 'opacidad'>): number => t.opacidad ?? 1;

const ANCHO = 1920;
const ALTO = 1080;

/** Dónde va la tarjeta del presentador en un plano. */
export const tarjetaDe = (c: Composicion, esquina: Esquina, tema: Tema, w = ANCHO, h = ALTO): Tarjeta => {
  const p = tema.planos;
  if (c === 'camara') return {x: 0, y: 0, w, h, radio: 0, marco: 0};
  // Sin presentador: no hay tarjeta (la de su esquina de pantalla, sin verse, para que las cuentas tengan un sitio).
  if (c === 'sin_presentador') return desvanecida(tarjetaDe('pantalla', esquina, tema, w, h));
  if (c === 'pantalla') {
    const tw = p.pantalla.tarjeta.ancho * w;
    const th = tw / p.pantalla.tarjeta.aspecto;
    const m = p.pantalla.tarjeta.margen;
    return {
      x: esquina.endsWith('derecha') ? w - m - tw : m,
      y: esquina.startsWith('abajo') ? h - m - th : m,
      w: tw,
      h: th,
      radio: p.tarjeta.radio * 0.75,
      marco: 1,
    };
  }
  const [x, y, tw, th] = p.dividido.tarjeta;
  return {x: x * w, y: y * h, w: tw * w, h: th * h, radio: p.tarjeta.radio, marco: 1};
};

/**
 * Área del contenido en cada plano: el hueco que deja el presentador. En `sin_presentador` no hay presentador: el cuadro
 * entero, con los márgenes de seguridad del tema (para slides, tablas, código…; la captura usa `areaCapturaDe`).
 */
export const areaDe = (c: Composicion, tema: Tema, w = ANCHO, h = ALTO): Rect => {
  const p = tema.planos;
  if (c === 'sin_presentador') return {x: tema.margen.x, y: tema.margen.y + 40, w: w - 2 * tema.margen.x, h: h - 2 * tema.margen.y - 80};
  if (c === 'pantalla') {
    const m = p.pantalla.margen;
    return {x: m, y: m, w: w - 2 * m, h: h - 2 * m};
  }
  if (c === 'camara') {
    const [x, y, aw, ah] = p.camara.hueco;
    return {x: x * w, y: y * h, w: aw * w, h: ah * h};
  }
  const t = tarjetaDe(c, 'abajo-derecha', tema, w, h);
  const izquierda = tema.margen.x;
  return {x: izquierda, y: tema.margen.y + 40, w: Math.min(p.dividido.contenido * w, t.x - 48) - izquierda, h: h - 2 * tema.margen.y - 80};
};

/** Área de la captura: en `sin_presentador`, todo el cuadro (con `planos.sin_presentador.margen`); si no, la del plano pantalla. */
export const areaCapturaDe = (c: Composicion, tema: Tema, w = ANCHO, h = ALTO): Rect => {
  const m = c === 'sin_presentador' ? tema.planos.sin_presentador.margen : tema.planos.pantalla.margen;
  const p = tema.planos.pantalla;
  if (c === 'pantalla' && p.reservar_tarjeta) {
    // La tarjeta va en su columna de la derecha (con su margen) y entre ella y la captura queda el mismo aire.
    const tw = p.tarjeta.ancho * w;
    return {x: m, y: m, w: Math.max(1, w - p.tarjeta.margen - tw - 2 * m), h: h - 2 * m};
  }
  return {x: m, y: m, w: w - 2 * m, h: h - 2 * m};
};

export interface EstadoComposicion {
  actual: TramoComposicion;
  /** Tramo de antes mientras dura la transición, o null. */
  anterior: TramoComposicion | null;
  /** Avance de la transición, de 0 a 1 (ya suavizado). */
  avance: number;
}

/** En qué plano estamos en el fotograma `f` y cuánto queda de la transición desde el anterior. */
export const estadoEn = (f: number, tramos: TramoComposicion[], transicion: number): EstadoComposicion => {
  let k = 0;
  for (let i = 0; i < tramos.length; i++) if (tramos[i].desde <= f) k = i;
  const actual = tramos[k];
  const anterior = k > 0 ? tramos[k - 1] : null;
  const pasado = f - actual.desde;
  if (!anterior || pasado >= transicion) return {actual, anterior: null, avance: 1};
  return {actual, anterior, avance: suavizar((pasado + 1) / transicion)};
};

/**
 * Tarjeta del presentador en el fotograma `f`: crece o encoge desde donde estaba. Al plano `sin_presentador` no va a ningún
 * sitio: se desvanece donde está, encogiendo un poco (y al volver, aparece donde le toca, creciendo un poco).
 */
export const tarjetaEn = (estado: EstadoComposicion, tema: Tema, w = ANCHO, h = ALTO): Tarjeta => {
  const {actual, anterior} = estado;
  const de = (t: TramoComposicion) => tarjetaDe(t.composicion, t.esquina, tema, w, h);
  let b = de(actual);
  if (!anterior) return b;
  let a = de(anterior);
  if (actual.composicion === 'sin_presentador' && anterior.composicion !== 'sin_presentador') b = desvanecida(a);
  else if (anterior.composicion === 'sin_presentador' && actual.composicion !== 'sin_presentador') a = desvanecida(b);
  const t = estado.avance;
  const mezclada: Tarjeta = {...mezclarRect(a, b, t), radio: mezcla(a.radio, b.radio, t), marco: mezcla(a.marco, b.marco, t)};
  if (a.opacidad === undefined && b.opacidad === undefined) return mezclada;
  return {...mezclada, opacidad: mezcla(seVe(a), seVe(b), t)};
};

/** Cuánto se ve una capa (0 a 1) que solo sale en los planos de `en`. */
export const visibilidad = (estado: EstadoComposicion, en: (c: TramoComposicion) => boolean): number => {
  const b = en(estado.actual) ? 1 : 0;
  if (!estado.anterior) return b;
  return mezcla(en(estado.anterior) ? 1 : 0, b, estado.avance);
};
