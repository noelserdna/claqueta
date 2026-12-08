// Salidas para publicar en la web, a partir del plan (ya con la línea de tiempo final: recortes, portadas, acelerar,
// pausas quitadas): subtítulos WebVTT y capítulos. Funciones puras. Ver docs/MONTAJE.md §5.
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

interface Palabra {
  w: string;
  desde_s: number;
  hasta_s: number;
  /** Acaba frase (o toma): el subtítulo se corta aquí. */
  fin: boolean;
}

/** Palabras dichas del vídeo, en segundos del vídeo final. Las de duración cero (frases no dichas) no cuentan. */
const palabrasDe = (plan: Plan): Palabra[] => {
  const salida: Palabra[] = [];
  for (const s of plan.segmentos) {
    for (const f of s.frases) {
      const ws = f.palabras.filter((w) => w.hasta > w.desde && w.w.trim());
      ws.forEach((w, k) =>
        salida.push({w: w.w.trim(), desde_s: (s.desde + w.desde) / plan.fps, hasta_s: (s.desde + w.hasta) / plan.fps, fin: k === ws.length - 1}),
      );
    }
  }
  return salida;
};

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
 * Subtítulos de 1-2 líneas de ≤ 42 caracteres, con los tiempos por palabra de lo que se dijo. Un subtítulo se corta al
 * acabar la frase, en una pausa, si no cabe o si dura demasiado; si queda una línea casi vacía, se equilibran.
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
      grupos.push(g);
      g = [];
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

/** Dos líneas de largo parecido (la de arriba, la más corta si no se puede igualar) en vez de una llena y otra corta. */
const equilibrar = (palabras: string[], max: number, n: number): string[] => {
  const voraz = enLineas(palabras, max);
  if (voraz.length !== 2 || n < 2) return voraz;
  let mejor = voraz;
  let peor = Math.abs(voraz[0].length - voraz[1].length);
  for (let k = 1; k < palabras.length; k++) {
    const a = palabras.slice(0, k).join(' ');
    const b = palabras.slice(k).join(' ');
    if (a.length > max || b.length > max) continue;
    const d = Math.abs(a.length - b.length);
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
