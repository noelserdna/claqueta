// Salidas para publicar en la web, a partir del plan (ya con la línea de tiempo final: recortes, portadas, acelerar,
// pausas quitadas): subtítulos WebVTT y capítulos. Funciones puras. Ver docs/MONTAJE.md §5.
import {abreFrase, casarPalabras, presentar} from './palabras';
import {palabrasDe as trocear} from './texto';
import type {Montaje, Plan} from './tipos';

export interface OpcionesSubtitulos {
  /** Caracteres por línea (42). */
  caracteres?: number;
  /** Líneas por subtítulo (2). */
  lineas?: number;
  /** Lo más que dura un subtítulo, en segundos (7). */
  maximo_s?: number;
  /** Un silencio más largo que esto (s) corta el subtítulo (0,8). */
  pausa_s?: number;
  /** Lo menos que dura un subtítulo en pantalla, si hay sitio hasta el siguiente (1). */
  minimo_s?: number;
}

export interface Subtitulo {
  desde_s: number;
  hasta_s: number;
  lineas: string[];
}

export interface Palabra {
  w: string;
  desde_s: number;
  hasta_s: number;
  /** Acaba frase (o toma): el subtítulo se corta aquí. */
  fin: boolean;
}

/**
 * Palabras del vídeo, en segundos del vídeo final, con el TEXTO DEL GUION (su puntuación y sus mayúsculas; las de
 * énfasis, en minúscula) y el reloj de lo que se dijo: cada palabra del guion se casa con la dicha (normalizadas, sin
 * tildes, signos ni mayúsculas) y la que no casa (el ASR la oyó distinta, o no hay palabras) se reparte entre sus
 * vecinas casadas o, si no casa ninguna, por toda la frase. Las frases no dichas (sin duración) no cuentan, ni las
 * palabras dichas que quedaron fuera (recortes, pausas quitadas).
 */
export const palabrasDe = (plan: Plan): Palabra[] => {
  const salida: Palabra[] = [];
  const seg = (s: Plan['segmentos'][number], f: number) => (s.desde + f) / plan.fps;
  for (const s of plan.segmentos) {
    for (const f of s.frases) {
      if (!(f.hasta > f.desde)) continue;
      const reloj = f.palabras.filter((w) => w.hasta > w.desde && w.w.trim()).map((w) => ({w: w.w, inicio: seg(s, w.desde), fin: seg(s, w.hasta)}));
      const guion = trocear(f.texto ?? '');
      const ws = guion.length
        ? casarPalabras(f.texto, reloj, seg(s, f.desde), seg(s, f.hasta)).map((w, k) => ({...w, w: presentar(w.w, abreFrase(guion, k)).w}))
        : reloj;
      ws.forEach((w, k) => salida.push({w: w.w, desde_s: w.inicio, hasta_s: Math.max(w.fin, w.inicio), fin: k === ws.length - 1}));
    }
  }
  return salida;
};

/** La palabra acaba en signo de puntuación (con su cierre de comillas o paréntesis): buen sitio para cortar. */
const acabaEnSigno = (w: string): boolean => /[.,;:!?…»”")\]—]$/.test(w);

/** Parte `palabras` en líneas de como mucho `max` caracteres (una palabra más larga va sola). */
const enLineas = (palabras: string[], max: number): string[] => {
  const lineas: string[] = [];
  for (const w of palabras) {
    const u = lineas[lineas.length - 1];
    if (u !== undefined && u.length + 1 + w.length <= max) lineas[lineas.length - 1] = `${u} ${w}`;
    else lineas.push(w);
  }
  return lineas;
};

/**
 * Subtítulos de 1-2 líneas de ≤ 42 caracteres, con el texto del guion y los tiempos por palabra de lo que se dijo. Un
 * subtítulo se corta al acabar la frase, en una pausa, si no cabe o si dura demasiado (mejor tras un signo de
 * puntuación); si queda una línea casi vacía, se equilibran.
 */
export const subtitulosDe = (plan: Plan, o: OpcionesSubtitulos = {}): Subtitulo[] => {
  const max = o.caracteres ?? 42;
  const nLineas = o.lineas ?? 2;
  const maximo = o.maximo_s ?? 7;
  const pausa = o.pausa_s ?? 0.8;
  const minimo = o.minimo_s ?? 1;
  const ws = palabrasDe(plan);
  const grupos: Palabra[][] = [];
  let g: Palabra[] = [];
  for (const w of ws) {
    const u = g[g.length - 1];
    const cabe = enLineas([...g, w].map((x) => x.w), max).length <= nLineas;
    if (u && (!cabe || w.desde_s - u.hasta_s > pausa || w.hasta_s - g[0].desde_s > maximo)) {
      // Si no cabe (o dura demasiado), mejor cortar tras el último signo de puntuación, si no deja el subtítulo
      // casi vacío: lo que sigue al signo pasa al siguiente.
      const k = w.desde_s - u.hasta_s > pausa || acabaEnSigno(u.w) ? -1 : ultimoSigno(g, max * nLineas);
      if (k >= 0) {
        grupos.push(g.slice(0, k + 1));
        g = g.slice(k + 1);
      } else {
        grupos.push(g);
        g = [];
      }
    }
    g.push(w);
    if (w.fin) {
      grupos.push(g);
      g = [];
    }
  }
  if (g.length) grupos.push(g);
  const subs = grupos.map((x): Subtitulo => ({desde_s: x[0].desde_s, hasta_s: x[x.length - 1].hasta_s, lineas: equilibrar(x.map((p) => p.w), max, nLineas)}));
  // Un mínimo en pantalla (sin pisar al siguiente).
  subs.forEach((s, k) => {
    const sig = subs[k + 1]?.desde_s ?? Infinity;
    if (s.hasta_s - s.desde_s < minimo) s.hasta_s = Math.min(s.desde_s + minimo, sig);
    s.hasta_s = Math.min(s.hasta_s, sig);
  });
  return subs.filter((s) => s.hasta_s > s.desde_s);
};

/** Índice de la última palabra de `g` que acaba en signo, si lo que llega hasta ella ocupa al menos un tercio de `cabida`; si no, −1. */
const ultimoSigno = (g: Palabra[], cabida: number): number => {
  for (let k = g.length - 2; k >= 0; k--) {
    if (!acabaEnSigno(g[k].w)) continue;
    return g.slice(0, k + 1).map((p) => p.w).join(' ').length >= cabida / 3 ? k : -1;
  }
  return -1;
};

/**
 * Dos líneas de largo parecido (la de arriba, la más corta si no se puede igualar) en vez de una llena y otra corta;
 * si se puede, partidas tras un signo de puntuación.
 */
const equilibrar = (palabras: string[], max: number, n: number): string[] => {
  const voraz = enLineas(palabras, max);
  if (voraz.length !== 2 || n < 2) return voraz;
  // Cortar tras un signo de puntuación vale como 12 caracteres de diferencia entre las líneas.
  const coste = (a: string, b: string) => Math.abs(a.length - b.length) - (acabaEnSigno(a) ? 12 : 0);
  let mejor = voraz;
  let peor = coste(voraz[0], voraz[1]);
  for (let k = 1; k < palabras.length; k++) {
    const a = palabras.slice(0, k).join(' ');
    const b = palabras.slice(k).join(' ');
    if (a.length > max || b.length > max) continue;
    const d = coste(a, b);
    if (d < peor) [mejor, peor] = [[a, b], d];
  }
  return mejor;
};

/** «00:01:02.345» */
export const relojVtt = (s: number): string => {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const sg = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sg).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

/** Fichero WebVTT con los subtítulos. */
export const vttSubtitulos = (plan: Plan, o: OpcionesSubtitulos = {}): string =>
  ['WEBVTT', '', ...subtitulosDe(plan, o).flatMap((s, k) => [String(k + 1), `${relojVtt(s.desde_s)} --> ${relojVtt(s.hasta_s)}`, ...s.lineas, ''])].join('\n');

export interface Capitulo {
  inicio_s: number;
  fin_s: number;
  titulo: string;
  /** Tomas que abarca. */
  tomas: number[];
}

/**
 * Capítulos: uno por toma, con el título de su `bloque` (o `etiqueta`) de la hoja; las tomas seguidas con el mismo
 * título van en un solo capítulo. Una toma sin título se suma al capítulo anterior (la primera: «Inicio»).
 */
export const capitulosDe = (plan: Plan, hoja?: Pick<Montaje, 'tomas'> | null): Capitulo[] => {
  const caps: Capitulo[] = [];
  for (const s of plan.segmentos) {
    const t = hoja?.tomas.find((x) => x.n === s.toma) as ({etiqueta?: unknown; bloque?: unknown} | undefined);
    const titulo = String(t?.bloque ?? '').trim() || String(t?.etiqueta ?? '').trim() || s.bloque.trim();
    const inicio = s.desde / plan.fps;
    const fin = (s.desde + s.duracion) / plan.fps;
    const u = caps[caps.length - 1];
    if (u && (!titulo || titulo === u.titulo)) {
      u.fin_s = fin;
      u.tomas.push(s.toma);
    } else caps.push({inicio_s: inicio, fin_s: fin, titulo: titulo || 'Inicio', tomas: [s.toma]});
  }
  return caps.map((c) => ({...c, inicio_s: Math.round(c.inicio_s * 1000) / 1000, fin_s: Math.round(c.fin_s * 1000) / 1000}));
};

/** Capítulos en WebVTT (`kind="chapters"`). */
export const vttCapitulos = (caps: Capitulo[]): string =>
  ['WEBVTT', '', ...caps.flatMap((c, k) => [`capitulo-${k + 1}`, `${relojVtt(c.inicio_s)} --> ${relojVtt(c.fin_s)}`, c.titulo, ''])].join('\n');
