// Clips estructurados de las piezas (docs/MONTAJE.md §6.5): qué trozo del fichero se ve, a qué velocidad,
// cuándo se congela y en qué fotogramas cae cada región tapada. Funciones puras.
import {aRegion} from './regiones';
import type {ClipMontaje, Region, TaparClip, TramoRitmo} from './tipos';

/** Tope por defecto de `velocidad: "ajustar"`. */
export const VELOCIDAD_MAXIMA = 6;
/** Factor de un tramo de `acelerar` sin velocidad. */
export const ACELERAR_CLIP = 4;

export interface PlanClip {
  /** Trozos que se reproducen, seguidos desde el fotograma 0 de la pieza. */
  tramos: TramoRitmo[];
  /** Fotogramas en que el clip se mueve (≤ la pieza). */
  reproduce: number;
  /** Segundo del fichero que se queda quieto después. */
  congelar_s: number;
  /** Multiplicador global que puso `ajustar` (1 si no hizo falta). */
  ajuste: number;
  /** Segundo del fichero → fotograma de la pieza (redondeado; `Math.floor`/`Math.ceil` para cubrir de más). */
  fotograma: (s: number, redondeo?: (x: number) => number) => number;
}

interface Trozo {
  o: number;
  e: number;
  f: number;
}

/** El tramo útil del fichero: `desde`–`hasta`, sin pasarse de lo que dura (si se sabe). */
export const tramoDeClip = (c: Pick<ClipMontaje, 'desde' | 'hasta'>, largo_s?: number | null): {a: number; b: number} => {
  const tope = largo_s && largo_s > 0 ? largo_s : Infinity;
  const a = Math.max(0, Math.min(c.desde ?? 0, tope));
  let b = typeof c.hasta === 'number' ? Math.min(c.hasta, tope) : tope;
  if (!Number.isFinite(b)) b = a;
  return {a, b: Math.max(a, b)};
};

/** Trozos de [a, b] a su factor: los de `acelerar` (los cortes se quitan) y lo demás a ×1. */
const trozosDe = (a: number, b: number, acelerar: ClipMontaje['acelerar']): Trozo[] => {
  const acel = (acelerar ?? [])
    .map((x) => ({o: Math.max(a, x.desde), e: Math.min(b, x.hasta), f: x.velocidad === 'corte' ? Infinity : x.velocidad && x.velocidad > 0 ? x.velocidad : ACELERAR_CLIP}))
    .filter((x) => x.e > x.o)
    .sort((x, y) => x.o - y.o);
  const salida: Trozo[] = [];
  let t = a;
  for (const x of acel) {
    const o = Math.max(x.o, t);
    if (x.e <= o) continue;
    if (o > t) salida.push({o: t, e: o, f: 1});
    salida.push({o, e: x.e, f: x.f});
    t = x.e;
  }
  if (b > t) salida.push({o: t, e: b, f: 1});
  return salida;
};

/**
 * Cómo se reproduce un clip dentro de una pieza de `duracion` fotogramas.
 * - Sin `velocidad` o con `ajustar`: si el tramo (con sus `acelerar`) dura más que la pieza, todo va más rápido lo justo
 *   para que quepa, hasta `velocidad_max`; si dura menos, va a ×1 y se congela en el último fotograma.
 * - Con un número: a esa velocidad; lo que no quepa se corta y, si sobra pieza, se congela.
 * Una imagen (`largo_s` 0 o `imagen`) no tiene tramos: el reloj de sus regiones es el de la pieza.
 */
export const planDeClip = (c: ClipMontaje, duracion: number, fps: number, largo_s?: number | null, imagen = false): PlanClip => {
  if (imagen) {
    return {tramos: [], reproduce: 0, congelar_s: 0, ajuste: 1, fotograma: (s, r = Math.round) => Math.max(0, Math.min(duracion, r(s * fps)))};
  }
  const {a, b} = tramoDeClip(c, largo_s);
  const trozos = trozosDe(a, b, c.acelerar).filter((t) => Number.isFinite(t.f));
  const natural = trozos.reduce((n, t) => n + ((t.e - t.o) / t.f) * fps, 0);
  const max = c.velocidad_max && c.velocidad_max >= 1 ? c.velocidad_max : VELOCIDAD_MAXIMA;
  const ajuste =
    typeof c.velocidad === 'number' && c.velocidad > 0
      ? c.velocidad
      : natural > duracion && duracion > 0
        ? Math.min(max, natural / duracion)
        : 1;
  const tramos: TramoRitmo[] = [];
  let desde = 0;
  for (const t of trozos) {
    if (desde >= duracion) break;
    const factor = Math.round(t.f * ajuste * 1000) / 1000;
    const largo = Math.max(1, Math.round(((t.e - t.o) / factor) * fps));
    tramos.push({desde, duracion: Math.min(largo, duracion - desde), origen_s: t.o, factor});
    desde += largo;
  }
  const reproduce = Math.min(duracion, desde);
  // Segundo del fichero → fotograma: dentro de un trozo, a su ritmo; en un corte, al principio del trozo siguiente.
  const fotograma = (s: number, redondeo: (x: number) => number = Math.round): number => {
    if (s <= a) return 0;
    if (s >= b) return duracion;
    for (const t of tramos) {
      const fin = t.origen_s + (t.duracion / fps) * t.factor;
      if (s < t.origen_s) return t.desde;
      if (s < fin) return Math.min(duracion, t.desde + redondeo(((s - t.origen_s) / t.factor) * fps));
    }
    return reproduce;
  };
  return {tramos, reproduce, congelar_s: Math.max(a, b - 1 / fps), ajuste: Math.round(ajuste * 100) / 100, fotograma};
};

/** Una región del fichero entero, pasada al recorte (null si queda fuera). */
export const enRecorte = (r: Region | null, recorte: Region | null | undefined): Region | null => {
  if (!r) return null;
  if (!recorte) return r;
  const [rx, ry, rw, rh] = recorte;
  const x0 = Math.max(r[0], rx);
  const y0 = Math.max(r[1], ry);
  const x1 = Math.min(r[0] + r[2], rx + rw);
  const y1 = Math.min(r[1] + r[3], ry + rh);
  if (x1 <= x0 || y1 <= y0) return null;
  return aRegion([(x0 - rx) / rw, (y0 - ry) / rh, (x1 - x0) / rw, (y1 - y0) / rh]);
};

/** Al revés: una región del recorte, en fracciones del fichero entero. */
export const desdeRecorte = (r: Region, recorte: Region | null | undefined): Region => {
  if (!recorte) return r;
  const [rx, ry, rw, rh] = recorte;
  return [rx + r[0] * rw, ry + r[1] * rh, r[2] * rw, r[3] * rh];
};

/**
 * Intervalo de un `tapar` del clip en fotogramas de la pieza, o null si no cae dentro. Redondea hacia fuera: tapa
 * todo fotograma que enseñe un segundo de [desde, hasta) aunque caiga entre dos (con el clip acelerado, un fotograma
 * de menos deja ver el dato).
 */
export const intervaloTapar = (t: TaparClip, p: PlanClip, duracion: number, b_s: number): [number, number] | null => {
  const a = typeof t.desde === 'number' ? p.fotograma(t.desde, Math.floor) : 0;
  const fin = typeof t.hasta === 'number' && t.hasta < b_s ? p.fotograma(t.hasta, Math.ceil) : duracion;
  return fin > a ? [a, Math.min(fin, duracion)] : null;
};
