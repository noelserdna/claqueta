// Palabras del guion con los tiempos del procesador. Funciones puras.
import type {PalabraTiempos} from './tipos';
import {palabrasDe} from './texto';

/** Clave para comparar una palabra: minúsculas, sin tildes ni signos. */
export const clave = (w: string): string =>
  w
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

const peso = (w: string) => Math.max(1, clave(w).length);

/**
 * Tiempos de cada palabra del guion (`texto` partido por espacios, con su puntuación).
 * Las palabras del procesador solo ponen el reloj: se casan por palabra normalizada, en orden
 * (alineación de mínima edición), y las que no casan se interpolan entre las casadas vecinas,
 * en proporción a sus letras. Sin palabras del procesador, se reparte [inicio, fin].
 */
export const casarPalabras = (
  texto: string,
  dichas: PalabraTiempos[] | undefined,
  inicio: number,
  fin: number,
): PalabraTiempos[] => {
  const guion = palabrasDe(texto);
  const n = guion.length;
  if (n === 0) return [];
  const cg = guion.map(clave);
  const d = (dichas ?? []).filter((w) => clave(w.w));
  const cd = d.map((w) => clave(w.w));
  const m = d.length;

  // Alineación: tabla de mínima edición entre las dos listas de claves.
  const coste: number[][] = Array.from({length: n + 1}, (_, i) => Array.from({length: m + 1}, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const igual = cg[i - 1] !== '' && cg[i - 1] === cd[j - 1];
      coste[i][j] = Math.min(
        coste[i - 1][j - 1] + (igual ? 0 : 1),
        coste[i - 1][j] + (cg[i - 1] === '' ? 0 : 1),
        coste[i][j - 1] + 1,
      );
    }
  }
  const casada: (PalabraTiempos | null)[] = new Array(n).fill(null);
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const igual = cg[i - 1] !== '' && cg[i - 1] === cd[j - 1];
    if (igual && coste[i][j] === coste[i - 1][j - 1]) {
      casada[i - 1] = d[j - 1];
      i--;
      j--;
    } else if (coste[i][j] === coste[i - 1][j] + (cg[i - 1] === '' ? 0 : 1)) i--;
    else if (coste[i][j] === coste[i][j - 1] + 1) j--;
    else {
      i--;
      j--;
    }
  }

  // Interpolación de los huecos entre anclas (o los extremos de la frase).
  const salida: PalabraTiempos[] = guion.map((w, k) => ({w, inicio: casada[k]?.inicio ?? NaN, fin: casada[k]?.fin ?? NaN}));
  let k = 0;
  while (k < n) {
    if (casada[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e < n && !casada[e]) e++;
    const a = k > 0 ? salida[k - 1].fin : inicio;
    const b = e < n ? salida[e].inicio : fin;
    const desde = Math.min(a, b);
    const hasta = Math.max(desde, b);
    const pesos = guion.slice(k, e).map((w) => (clave(w) ? peso(w) : 0.25));
    const total = pesos.reduce((x, y) => x + y, 0);
    let acc = 0;
    for (let q = k; q < e; q++) {
      salida[q].inicio = desde + ((hasta - desde) * acc) / total;
      acc += pesos[q - k];
      salida[q].fin = desde + ((hasta - desde) * acc) / total;
    }
    k = e;
  }
  return salida;
};

/** Siglas: van en mayúsculas sin ser énfasis. */
export const SIGLAS = new Set([
  'IA', 'AI', 'API', 'APIS', 'MCP', 'SDK', 'JSON', 'HTML', 'CSS', 'URL', 'URLS', 'PDF', 'CLI', 'IDE', 'LLM', 'LLMS',
  'VS', 'SQL', 'HTTP', 'HTTPS', 'SSH', 'GPU', 'CPU', 'RAM', 'USB', 'PC', 'TV', 'OK', 'UI', 'UX', 'XML', 'CSV',
  'NPM', 'GIT', 'AWS', 'EEUU', 'UE', 'DNI', 'IVA', 'FAQ', 'RAG', 'KWH', 'ID', 'OS', 'MAC',
]);

/**
 * Cómo se enseña una palabra del guion: las MAYÚSCULAS de énfasis pasan a minúscula normal
 * (con mayúscula inicial si abre frase) y se marcan para pintarlas en negrita.
 */
export const presentar = (w: string, abreFrase: boolean): {w: string; enfasis?: true} => {
  const letras = w.replace(/[^\p{L}]/gu, '');
  if (letras.length < 2 || letras !== letras.toUpperCase() || letras === letras.toLowerCase() || SIGLAS.has(letras)) {
    return {w};
  }
  let fuera = w.toLowerCase();
  if (abreFrase) fuera = fuera.replace(/\p{L}/u, (c) => c.toUpperCase());
  return {w: fuera, enfasis: true};
};

/** ¿La palabra `k` de la frase abre oración? */
export const abreFrase = (palabras: string[], k: number): boolean => k === 0 || /[.!?…:]["»”)]?$/.test(palabras[k - 1]);
