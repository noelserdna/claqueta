// Montar con lo que se dijo, no con el guion: buscar una frase (del guion o de lo dicho) entre lo que el presentador
// dijo de verdad, con tolerancia (otras terminaciones, erratas del ASR, palabras de más o de menos). Funciones puras.
import {clave} from './palabras';
import type {PalabraTiempos} from './tipos';
import {normalizar} from './texto';

/** Palabras que no llevan contenido: casan solo si son idénticas y valen menos. */
const VACIAS = new Set(
  `a al algo ante antes aqui asi aun aunque bien bueno cada casi como con de del desde donde e eh el ella en entonces
  entre era es esa ese eso esta este esto ha han hay he la las le les lo los mas me mi mis muy no nos o os otra otro
  para pero por porque pues que se si sin son su sus tan te todo tu un una uno unos unas va vale vamos y ya yo`.split(/\s+/),
);

const vacia = (c: string) => c.length < 3 || VACIAS.has(c);

/** Claves de un texto: minúsculas, sin tildes ni signos. */
export const clavesDe = (texto: string): string[] => texto.split(/\s+/).map(clave).filter(Boolean);

/** 2 iguales · 1,5 la misma palabra con otra terminación o una errata · 0 distintas. */
export const parecido = (a: string, b: string): number => {
  if (a === b) return 2;
  if (vacia(a) || vacia(b) || a.length < 4 || b.length < 4) return 0;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  if (p >= 5 || (p >= 4 && p >= Math.min(a.length, b.length) - 2)) return 1.5;
  return 0;
};

const peso = (c: string) => (vacia(c) ? 0.5 : 1);

/**
 * Alineación local (Smith-Waterman) de `q` dentro de `d`: el tramo de `d` que mejor dice `q`.
 * → índices [primero, último] de `d` y la fracción del contenido de `q` que se encontró (0-1).
 */
export const alinearLocal = (q: string[], d: string[]): {a: number; b: number; cobertura: number} | null => {
  const n = q.length;
  const m = d.length;
  if (!n || !m) return null;
  // La cobertura cuenta las palabras de contenido (si la frase no tiene ninguna, todas).
  const conContenido = q.some((c) => !vacia(c));
  const cuenta = (c: string) => (!conContenido || !vacia(c) ? 1 : 0);
  const total = q.reduce((x, c) => x + cuenta(c), 0);
  const H: number[][] = Array.from({length: n + 1}, () => new Array(m + 1).fill(0));
  const C: number[][] = Array.from({length: n + 1}, () => new Array(m + 1).fill(0)); // contenido casado
  const A: number[][] = Array.from({length: n + 1}, () => new Array(m + 1).fill(-1)); // inicio en d
  let mejor = {h: 0, i: 0, j: 0};
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const s = parecido(q[i - 1], d[j - 1]) || (q[i - 1] === d[j - 1] ? 1 : 0);
      const cand: Array<[number, number, number]> = [[0, 0, -1]];
      if (s > 0) {
        const base = H[i - 1][j - 1];
        cand.push([base + s * peso(q[i - 1]), C[i - 1][j - 1] + cuenta(q[i - 1]), A[i - 1][j - 1] >= 0 && base > 0 ? A[i - 1][j - 1] : j - 1]);
      } else if (H[i - 1][j - 1] > 0) cand.push([H[i - 1][j - 1] - 1, C[i - 1][j - 1], A[i - 1][j - 1]]);
      if (H[i - 1][j] > 0) cand.push([H[i - 1][j] - 0.6 * peso(q[i - 1]), C[i - 1][j], A[i - 1][j]]); // falta en lo dicho
      if (H[i][j - 1] > 0) cand.push([H[i][j - 1] - 0.3, C[i][j - 1], A[i][j - 1]]); // dicho de más
      const [h, c, a] = cand.reduce((x, y) => (y[0] > x[0] ? y : x));
      H[i][j] = h;
      C[i][j] = h > 0 ? c : 0;
      A[i][j] = h > 0 ? a : -1;
      if (h > mejor.h) mejor = {h, i, j};
    }
  }
  if (mejor.h <= 0) return null;
  const a = A[mejor.i][mejor.j];
  return {a: Math.max(0, a), b: mejor.j - 1, cobertura: C[mejor.i][mejor.j] / total};
};

/** Cobertura mínima para dar por encontrada una frase. */
export const COBERTURA_MINIMA = 0.6;

/**
 * Dónde dijo el presentador `texto` (un trozo de lo dicho, o una frase del guion dicha a su manera).
 * `desde`: solo se busca a partir de ese segundo (para no casar con una vez anterior).
 */
export const buscarEnDicho = (
  dichas: PalabraTiempos[],
  texto: string,
  desde = -Infinity,
  minimo = COBERTURA_MINIMA,
): {inicio: number; fin: number; cobertura: number} | null => {
  const lista = dichas.filter((w) => clave(w.w) && Number.isFinite(w.inicio) && w.inicio >= desde - 1e-6);
  const r = alinearLocal(clavesDe(texto), lista.map((w) => clave(w.w)));
  if (!r || r.cobertura < minimo) return null;
  return {inicio: lista[r.a].inicio, fin: lista[r.b].fin, cobertura: Math.round(r.cobertura * 100) / 100};
};

/**
 * La frase del guion que más se parece a `frase` (para anclas escritas a mano con otra puntuación o alguna palabra
 * distinta). Primero literal y normalizada; si no, por contenido. -1 si ninguna llega al mínimo.
 */
export const buscarFraseAprox = (texto: string[], frase: string, minimo = COBERTURA_MINIMA): number => {
  const n = normalizar(frase);
  const literal = texto.findIndex((t) => t === frase || normalizar(t) === n);
  if (literal >= 0) return literal;
  let mejor = -1;
  let cob = minimo;
  texto.forEach((t, i) => {
    const r = alinearLocal(clavesDe(frase), clavesDe(t));
    if (r && r.cobertura >= cob + (mejor >= 0 ? 1e-9 : 0)) [mejor, cob] = [i, r.cobertura];
  });
  return mejor;
};
