import type {FraseTiempos, Tiempos, TomaMontaje} from './tipos';
import {contarPalabras, palabrasDe} from './texto';

/** Reparte [inicio, fin] entre las palabras de una frase, en proporción a sus letras. */
export const repartirPalabras = (texto: string, inicio: number, fin: number) => {
  const palabras = palabrasDe(texto);
  const pesos = palabras.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const total = pesos.reduce((a, b) => a + b, 0) || 1;
  let acumulado = 0;
  return palabras.map((w, k) => {
    const a = inicio + ((fin - inicio) * acumulado) / total;
    acumulado += pesos[k];
    const b = inicio + ((fin - inicio) * acumulado) / total;
    return {w, inicio: a, fin: b};
  });
};

/** Reparte [inicio, fin] entre frases, en proporción a su número de palabras. */
export const repartirFrases = (texto: string[], inicio: number, fin: number): FraseTiempos[] => {
  const pesos = texto.map(contarPalabras);
  const total = pesos.reduce((a, b) => a + b, 0) || 1;
  let acumulado = 0;
  return texto.map((frase, i) => {
    const a = inicio + ((fin - inicio) * acumulado) / total;
    acumulado += pesos[i];
    const b = inicio + ((fin - inicio) * acumulado) / total;
    return {i, texto: frase, inicio: a, fin: b, palabras: repartirPalabras(frase, a, b)};
  });
};

/** Duración de una toma sin grabar: la de la hoja o, si no la trae, la que sale del ritmo de lectura. */
export const duracionEstimada = (toma: TomaMontaje, palabrasPorSegundo: number): number => {
  if (typeof toma.duracion_estimada_s === 'number' && toma.duracion_estimada_s > 0) {
    return toma.duracion_estimada_s;
  }
  const palabras = toma.texto.reduce((a, f) => a + contarPalabras(f), 0);
  return Math.max(1, palabras / palabrasPorSegundo);
};

/** Tiempos inventados para una toma sin grabar (modo maqueta). */
export const tiemposEstimados = (toma: TomaMontaje, palabrasPorSegundo: number): Tiempos => {
  const duracion = duracionEstimada(toma, palabrasPorSegundo);
  return {
    toma: toma.n,
    duracion_s: duracion,
    veredicto: 'maqueta',
    voz: {inicio: 0, fin: duracion},
    frases: repartirFrases(toma.texto, 0, duracion),
  };
};
