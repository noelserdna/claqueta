// Medida aproximada del texto, sin navegador: anchos de letra de la tipografía del tema y partición en líneas
// como la hace CSS (por palabras). Sirve para colocar las piezas sin que se pisen y para verificar el plan.
// Funciones puras.
import POPPINS from './anchos-poppins.json';
import type {Tema} from './tema';

type Tabla = Record<string, number>;
const TABLAS: Record<string, {400: Tabla; 600: Tabla}> = {poppins: POPPINS as unknown as {400: Tabla; 600: Tabla}};
/** Ancho medio (em) de una letra si la tipografía no está en las tablas: algo holgado, para no quedarse corto. */
const MEDIO = 0.6;

const tablaDe = (tema: Tema, peso: number): Tabla | null => {
  const familia = tema.tipografia.familia.split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
  const t = TABLAS[familia];
  if (!t) return null;
  return peso >= 500 ? t[600] : t[400];
};

/** Quita las marcas de las piezas (*clave*) y deja aparte los trozos de `código`. */
const trozos = (texto: string): Array<{t: string; codigo: boolean}> =>
  texto
    .replace(/\*([^*\n]+)\*/g, '$1')
    .split('`')
    .map((t, k) => ({t, codigo: k % 2 === 1}))
    .filter((x) => x.t.length > 0);

export interface OpcionesTexto {
  tam: number;
  peso: number;
  /** Espaciado entre letras, en em (el del tema si falta). */
  tracking?: number;
  mayusculas?: boolean;
}

/** Ancho en píxeles de un texto en una sola línea. */
export const anchoTexto = (texto: string, tema: Tema, o: OpcionesTexto): number => {
  const tabla = tablaDe(tema, o.peso);
  const tracking = o.tracking ?? tema.tipografia.tracking;
  let em = 0;
  for (const {t, codigo} of trozos(texto)) {
    const s = o.mayusculas ? t.toUpperCase() : t;
    let w = 0;
    for (const c of s) w += (tabla?.[c] ?? MEDIO) + tracking;
    // El código va a 0,86 em con 0,36 em de relleno a cada lado.
    em += codigo ? w * 0.86 + 0.72 : w;
  }
  return em * o.tam;
};

/** Líneas en que se parte un texto (por palabras) en un ancho dado. Una palabra que no cabe ocupa su línea. */
export const partir = (texto: string, ancho: number, tema: Tema, o: OpcionesTexto): string[] => {
  const salida: string[] = [];
  for (const parrafo of texto.split('\n')) {
    const palabras = parrafo.split(/\s+/).filter(Boolean);
    let linea = '';
    for (const p of palabras) {
      const prueba = linea ? `${linea} ${p}` : p;
      if (!linea || anchoTexto(prueba, tema, o) <= ancho) linea = prueba;
      else {
        salida.push(linea);
        linea = p;
      }
    }
    if (linea) salida.push(linea);
  }
  return salida.length ? salida : [''];
};

export interface Bloque {
  w: number;
  h: number;
  lineas: number;
}

/** Caja de un bloque de texto que se parte en `ancho` con un interlineado (múltiplo del tamaño). */
export const bloque = (texto: string, ancho: number, tema: Tema, o: OpcionesTexto & {interlineado: number}): Bloque => {
  const ls = partir(texto, ancho, tema, o);
  // Puede pasar de `ancho` si una palabra sola no cabe (en CSS se sale de la caja).
  const w = Math.max(0, ...ls.map((l) => anchoTexto(l, tema, o)));
  return {w, h: ls.length * o.tam * o.interlineado, lineas: ls.length};
};
