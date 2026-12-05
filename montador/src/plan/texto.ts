// Utilidades de texto, sin dependencias.

/** Compara frases sin fijarse en mayúsculas, espacios repetidos ni tipo de comillas. */
export const normalizar = (s: string): string =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[«»“”"']/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

export const contarPalabras = (s: string): number => {
  const n = s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return Math.max(1, n);
};

export const palabrasDe = (s: string): string[] => s.split(/\s+/).filter((w) => w.length > 0);

/** Índice de `frase` en `texto`: primero literal, luego normalizada. -1 si no está. */
export const buscarFrase = (texto: string[], frase: string): number => {
  const literal = texto.indexOf(frase);
  if (literal >= 0) return literal;
  const n = normalizar(frase);
  return texto.findIndex((t) => normalizar(t) === n);
};
