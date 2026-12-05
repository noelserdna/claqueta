// Tamaño (y duración) de los medios: de la cabecera en imágenes PNG/JPEG; con Remotion en vídeos.
import {closeSync, openSync, readSync} from 'node:fs';
import {esImagen, esVideo} from '../plan';

/** Ancho y alto de un PNG o JPEG leyendo solo la cabecera, o null. */
export const tamanoImagen = (ruta: string): {ancho: number; alto: number} | null => {
  const fd = openSync(ruta, 'r');
  try {
    const b = Buffer.alloc(64 * 1024);
    const n = readSync(fd, b, 0, b.length, 0);
    if (n > 24 && b.readUInt32BE(0) === 0x89504e47) return {ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20)};
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < n) {
        if (b[i] !== 0xff) return null;
        const marca = b[i + 1];
        const largo = b.readUInt16BE(i + 2);
        if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) return {alto: b.readUInt16BE(i + 5), ancho: b.readUInt16BE(i + 7)};
        i += 2 + largo;
      }
    }
    return null;
  } finally {
    closeSync(fd);
  }
};

/** Medidas de cada medio (ruta pública → disco). Lo que no se pueda medir se queda fuera (se supone 16:9). */
export const medirMedios = async (
  enDisco: Record<string, string>,
): Promise<Record<string, {ancho?: number; alto?: number; duracion_s?: number}>> => {
  const salida: Record<string, {ancho?: number; alto?: number; duracion_s?: number}> = {};
  const {getVideoMetadata} = await import('@remotion/renderer');
  for (const [publica, disco] of Object.entries(enDisco)) {
    try {
      if (esImagen(disco)) {
        const t = tamanoImagen(disco);
        if (t) salida[publica] = t;
      } else if (esVideo(disco)) {
        const m = await getVideoMetadata(disco, {logLevel: 'error'});
        salida[publica] = {ancho: m.width, alto: m.height, duracion_s: m.durationInSeconds ?? undefined};
      }
    } catch {
      // Sin medidas: el montador supone 16:9 y no recorta la duración.
    }
  }
  return salida;
};
