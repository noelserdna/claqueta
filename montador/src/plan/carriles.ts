import type {Carril, Escena, PiezaMontaje} from './tipos';

/** Tipos de pieza que el montador sabe pintar. */
export const TIPOS_ADMITIDOS = [
  'rotulo_inferior',
  'slide',
  'tabla',
  'glosario',
  'aviso',
  'captura_señalada',
  'analogia',
  'inserto',
] as const;

const EXT_IMAGEN = /\.(png|jpe?g|webp|avif|gif|svg)$/i;
const EXT_VIDEO = /\.(mp4|mov|webm|mkv|m4v)$/i;
export const esImagen = (ruta: string) => EXT_IMAGEN.test(ruta);
export const esVideo = (ruta: string) => EXT_VIDEO.test(ruta);

/** ¿El texto es una tabla markdown? Dos o más líneas y todas empiezan y acaban por «|». */
export const esTablaMarkdown = (texto: string): boolean => {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  return lineas.length >= 2 && lineas.every((l) => l.startsWith('|') && l.endsWith('|'));
};

/** Una slide «va antes de la voz» si entra al inicio de la toma y su nota de montaje dice portada o antes. */
export const vaAntesDeLaVoz = (p: PiezaMontaje): boolean =>
  p.tipo === 'slide' && p.entra_en_frase === null && /\bportada\b|\bantes\b/i.test(p.montaje ?? '');

/**
 * Carril (dónde va y con quién se pisa) y escena (cómo se pinta) de una pieza.
 * - Con recurso que existe como fichero: se enseña el recurso a pantalla completa.
 * - captura_señalada e inserto sin recurso, o cualquier pieza sin texto: marcador de «falta recurso».
 * - Tipo desconocido: marcador.
 */
export const clasificar = (
  p: PiezaMontaje,
  recursoSrc: string | null,
): {carril: Carril; escena: Escena} => {
  const sinTexto = !(p.texto ?? '').trim();
  if (recursoSrc) return {carril: 'slide', escena: 'recurso'};
  switch (p.tipo) {
    case 'slide':
      if (sinTexto) return {carril: 'marcador', escena: 'marcador'};
      // Una slide escrita como tabla markdown (todas sus líneas «| … |») se pinta como tabla, no con los palotes.
      return {carril: 'slide', escena: esTablaMarkdown(p.texto ?? '') ? 'tabla' : 'slide'};
    case 'tabla':
      return sinTexto ? {carril: 'marcador', escena: 'marcador'} : {carril: 'slide', escena: 'tabla'};
    case 'analogia':
      return sinTexto ? {carril: 'marcador', escena: 'marcador'} : {carril: 'slide', escena: 'analogia'};
    case 'rotulo_inferior':
      return sinTexto ? {carril: 'marcador', escena: 'marcador'} : {carril: 'rotulo', escena: 'rotulo'};
    case 'glosario':
      return sinTexto ? {carril: 'marcador', escena: 'marcador'} : {carril: 'glosario', escena: 'glosario'};
    case 'aviso':
      return sinTexto ? {carril: 'marcador', escena: 'marcador'} : {carril: 'aviso', escena: 'aviso'};
    default:
      return {carril: 'marcador', escena: 'marcador'};
  }
};

interface Tramo {
  carril: Carril;
  desde: number;
  /** null = sin duración propia: dura hasta la siguiente pieza del carril o el final. */
  duracion: number | null;
}

/**
 * Resuelve los solapes dentro de cada carril. Modifica `piezas` (desde y duracion) y
 * devuelve las que caben. Reglas:
 * 1. Dos piezas del mismo carril que entran en el mismo fotograma (o con menos de `minimo` entre las dos: p. ej. una
 *    al inicio de la toma y otra en su primera frase) se ponen en fila (la segunda espera a que acabe la primera).
 * 2. Una pieza acaba cuando entra la siguiente del mismo carril: la nueva sustituye.
 * 3. Ninguna pieza pasa del final (`fin`).
 * 4. Lo que queda con menos de `minimo` fotogramas se descarta.
 */
export const resolverSolapes = <T extends Tramo>(
  piezas: T[],
  fin: number,
  opciones: {minimo: number; porDefecto: number; alDescartar?: (p: T, motivo: string) => void},
): T[] => {
  const carriles = new Map<Carril, T[]>();
  for (const p of piezas) {
    const lista = carriles.get(p.carril) ?? [];
    lista.push(p);
    carriles.set(p.carril, lista);
  }
  const vivas = new Set<T>();
  for (const lista of carriles.values()) {
    // Orden estable: por entrada y, a igualdad, por orden de la hoja.
    const orden = lista.map((p, k) => ({p, k})).sort((a, b) => a.p.desde - b.p.desde || a.k - b.k);
    for (let k = 1; k < orden.length; k++) {
      const anterior = orden[k - 1].p;
      const actual = orden[k].p;
      if (actual.desde < anterior.desde + opciones.minimo) {
        actual.desde = anterior.desde + (anterior.duracion ?? opciones.porDefecto);
      }
    }
    orden.sort((a, b) => a.p.desde - b.p.desde || a.k - b.k);
    for (let k = 0; k < orden.length; k++) {
      const p = orden[k].p;
      const siguiente = k + 1 < orden.length ? orden[k + 1].p.desde : fin;
      const tope = Math.min(siguiente, fin);
      const propia = p.duracion === null ? tope - p.desde : p.duracion;
      p.duracion = Math.min(propia, tope - p.desde);
      if (p.duracion >= opciones.minimo) vivas.add(p);
      else opciones.alDescartar?.(p, p.desde >= fin ? 'entra después del final de la toma' : 'la pisa la siguiente pieza de su carril');
    }
  }
  return piezas.filter((p) => vivas.has(p));
};
