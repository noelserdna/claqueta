// Voz existente (docs/CONTRATO.md §2): una toma cuya voz ya está grabada o generada (voz/a01/toma-{nn}.mp3) se graba
// sin micro; el audio suena mientras se graba y se anota cuándo empezó a sonar. Funciones puras.
import path from 'node:path';

/** Ruta de la voz de la toma `n` según el patrón de la hoja (`{nn}` = dos cifras, `{n}` = sin ceros), dentro del proyecto. */
export function rutaVozExistente(proyecto, patron, n) {
  const rel = String(patron).replaceAll('{nn}', String(Number(n)).padStart(2, '0')).replaceAll('{n}', String(Number(n)));
  const ruta = path.resolve(proyecto, rel);
  if (path.isAbsolute(rel) || path.relative(proyecto, ruta).startsWith('..')) return { rel, ruta, error: `voz_existente «${rel}» tiene que estar dentro del proyecto` };
  return { rel, ruta };
}

/**
 * Desfase (s) entre el arranque de la reproducción (ms desde 1970) y el cero de la toma (`inicio_reloj` de «grabando»,
 * ISO 8601 con milisegundos): es el `inicio_s` de la pista de voz. 0 y una nota si no se pudo medir.
 */
export function desfaseVoz(inicioReloj, arranqueMs) {
  const cero = Date.parse(inicioReloj);
  if (!Number.isFinite(cero) || !Number.isFinite(arranqueMs)) return { inicio_s: 0, nota: 'no se pudo medir cuándo empezó a sonar la voz: se supone 0' };
  return { inicio_s: Math.round(arranqueMs - cero) / 1000 };
}
