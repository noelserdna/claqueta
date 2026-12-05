// Busca en disco lo que hay de cada toma: intento bueno, clips, ficha y tiempos.
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {esImagen, esVideo} from '../plan';
import type {EntradaToma, FichaToma, Montaje, Tiempos} from '../plan';

const leerJson = <T>(ruta: string): T | null => {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8')) as T;
  } catch {
    return null;
  }
};

const dos = (n: number) => String(n).padStart(2, '0');

/** Acepta tanto la carpeta general como la del vídeo (`…/tomas` o `…/tomas/<vídeo>`). */
export const carpetaDelVideo = (carpeta: string | undefined, video: string): string | null => {
  if (!carpeta) return null;
  const dentro = join(carpeta, video);
  if (existsSync(dentro)) return dentro;
  return existsSync(carpeta) ? carpeta : null;
};

const intentosDe = (carpeta: string, patron: RegExp): number[] =>
  existsSync(carpeta)
    ? readdirSync(carpeta)
        .map((n) => patron.exec(n)?.[1])
        .filter((n): n is string => Boolean(n))
        .map(Number)
        .sort((a, b) => b - a)
    : [];

export interface Hallazgo {
  entradas: EntradaToma[];
  avisos: string[];
}

/**
 * @param tomasVideo   carpeta `tomas/<vídeo>` (contrato §2) o null
 * @param tiemposVideo carpeta `hecho/<vídeo>` (contrato §3) o null
 * @param prefijo      cómo se llega a `tomasVideo` desde la carpeta pública del render
 */
export const descubrir = (
  montaje: Montaje,
  video: string,
  tomasVideo: string | null,
  tiemposVideo: string | null,
  proyecto: string,
  prefijo = 'tomas',
): Hallazgo => {
  const avisos: string[] = [];
  const entradas = montaje.tomas.map((toma): EntradaToma => {
    const entrada: EntradaToma = {n: toma.n};
    // Recursos de pieza que existen como fichero de imagen o vídeo dentro del proyecto.
    for (const p of toma.piezas ?? []) {
      const r = p.recurso?.trim();
      if (r && (esImagen(r) || esVideo(r)) && !r.includes('..') && existsSync(join(proyecto, r))) {
        (entrada.recursos ??= {})[String(p.id)] = `proyecto/${r}`;
      }
    }
    const carpetaToma = tomasVideo ? join(tomasVideo, `toma-${dos(toma.n)}`) : null;
    const grabados = carpetaToma ? intentosDe(carpetaToma, /^intento-(\d+)$/) : [];
    const conTiempos = tiemposVideo
      ? intentosDe(tiemposVideo, new RegExp(`^toma-${dos(toma.n)}-intento-(\\d+)$`)).filter((i) =>
          existsSync(join(tiemposVideo, `toma-${dos(toma.n)}-intento-${i}`, 'tiempos.json')),
        )
      : [];

    // El intento bueno: el último marcado «buena»; si no hay fichas, el último con tiempos.
    const fichas = new Map<number, FichaToma & {estado?: string}>();
    for (const i of grabados) {
      const f = leerJson<FichaToma & {estado?: string}>(join(carpetaToma!, `intento-${i}`, 'toma.json'));
      if (f) fichas.set(i, f);
    }
    let intento = grabados.find((i) => fichas.get(i)?.estado === 'buena');
    if (intento === undefined && conTiempos.length) intento = conTiempos[0];
    if (intento === undefined) {
      if (grabados.length) avisos.push(`toma ${toma.n}: hay ${grabados.length} intento(s) y ninguno marcado como buena`);
      return entrada;
    }

    if (tiemposVideo) {
      const t = leerJson<Tiempos>(join(tiemposVideo, `toma-${dos(toma.n)}-intento-${intento}`, 'tiempos.json'));
      if (t) entrada.tiempos = t;
      else avisos.push(`toma ${toma.n}: el intento ${intento} no tiene tiempos.json`);
    }
    if (carpetaToma && grabados.includes(intento)) {
      const carpeta = join(carpetaToma, `intento-${intento}`);
      const ficha = fichas.get(intento) ?? null;
      entrada.ficha = ficha;
      const ruta = (porDefecto: string, enFicha?: string) => {
        const nombre = enFicha || porDefecto;
        return existsSync(join(carpeta, nombre)) ? `${prefijo}/toma-${dos(toma.n)}/intento-${intento}/${nombre}` : null;
      };
      entrada.clips = {
        camara: ruta('camara.mov', ficha?.pistas?.camara?.fichero),
        pantalla: ruta('pantalla.mov', ficha?.pistas?.pantalla?.fichero),
        voz: ruta('voz.wav', ficha?.pistas?.voz?.fichero),
      };
    }

    return entrada;
  });
  return {entradas, avisos};
};
