// Busca en disco lo que hay de cada toma: intento bueno, clips, ficha y tiempos.
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import {citaDeCodigo, esImagen, esVideo, lenguajeDe} from '../plan';
import type {CodigoLeido, EntradaToma, FichaToma, Montaje, PiezaMontaje, Tiempos} from '../plan';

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
  /** Ruta pública → ruta en disco de cada medio encontrado (para medirlo). */
  enDisco: Record<string, string>;
}

const esMedio = (n: string) => esImagen(n) || esVideo(n);
const seguro = (r: string) => !r.includes('..') && !r.startsWith('/');

/**
 * Busca el fichero de un recurso citado con texto libre:
 * 1. una ruta del proyecto con extensión de imagen o vídeo que exista («capturas/a.png»);
 * 2. un fichero de `recursos/<vídeo>/` que se llame así, con cualquier extensión de imagen o vídeo
 *    («clip-3» → recursos/<vídeo>/clip-3.mov). Vale también el principio del texto («clip-3 · plan B…»).
 * Devuelve la ruta relativa al proyecto, o null.
 */
export const buscarRecurso = (texto: string | null | undefined, proyecto: string, video: string): string | null => {
  const r = texto?.trim();
  if (!r) return null;
  if (esMedio(r) && seguro(r) && existsSync(join(proyecto, r))) return r;
  const carpeta = join(proyecto, 'recursos', video);
  if (!existsSync(carpeta)) return null;
  const inicio = /^[\p{L}\p{N}_.-]+/u.exec(r)?.[0];
  const nombres = [...new Set([r, inicio].filter((n): n is string => Boolean(n)))];
  const ficheros = readdirSync(carpeta).filter(esMedio);
  for (const n of nombres) {
    const f = ficheros.find((x) => x === n || x.replace(/\.[^.]+$/, '') === n);
    if (f) return `recursos/${video}/${f}`;
  }
  return null;
};

const MAXIMO_CODIGO = 200_000;

/**
 * Lee el código que cita una pieza («repo@ref:ruta.ext» o «ruta.ext»):
 * 1. `recursos/<vídeo>/<ruta>` o `recursos/<vídeo>/<nombre del fichero>`;
 * 2. con `repos` (carpeta con los clones), `git show <ref>:<ruta>` en `<repos>/<repo>` (ref por defecto: HEAD).
 */
export const leerCodigo = (
  cita: string | null | undefined,
  proyecto: string,
  video: string,
  repos: string | null,
): {fichero: string; texto: string; lenguaje: string} | {error: string} | null => {
  const c = citaDeCodigo(cita);
  if (!c) return null;
  const carpeta = join(proyecto, 'recursos', video);
  for (const ruta of [join(carpeta, c.ruta), join(carpeta, basename(c.ruta))]) {
    if (seguro(c.ruta) && existsSync(ruta) && statSync(ruta).isFile() && statSync(ruta).size < MAXIMO_CODIGO) {
      return {fichero: c.ruta, texto: readFileSync(ruta, 'utf8'), lenguaje: lenguajeDe(c.ruta)};
    }
  }
  if (repos && c.repo) {
    const repo = join(repos, c.repo);
    if (!existsSync(repo)) return {error: `no está el clon ${repo}`};
    const r = spawnSync('git', ['-C', repo, 'show', `${c.ref ?? 'HEAD'}:${c.ruta}`], {encoding: 'utf8', maxBuffer: MAXIMO_CODIGO * 2});
    if (r.status === 0) return {fichero: c.ruta, texto: r.stdout, lenguaje: lenguajeDe(c.ruta)};
    return {error: `git show ${c.ref ?? 'HEAD'}:${c.ruta} en ${c.repo} falló (${r.stderr.trim().split('\n')[0]})`};
  }
  return null;
};

/** El código de una pieza: lo que diga `pantalla.codigo.fichero` o, si no, el `recurso`. */
const codigoDePieza = (p: PiezaMontaje, proyecto: string, video: string, repos: string | null, avisar: (m: string) => void): CodigoLeido | null => {
  const spec = p.pantalla?.codigo;
  const puede = p.tipo === 'captura_señalada' || p.tipo === 'inserto' || Boolean(spec?.fichero);
  if (!puede) return null;
  const leer = (cita: string | null | undefined) => {
    const r = leerCodigo(cita, proyecto, video, repos);
    if (r && 'error' in r) {
      avisar(`pieza ${p.id}: ${r.error}`);
      return null;
    }
    return r;
  };
  const antes = leer(spec?.fichero ?? p.recurso);
  if (!antes) return null;
  const despues = spec?.despues?.fichero ? leer(spec.despues.fichero) : null;
  return {...antes, ...(despues ? {despues} : {})};
};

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
  repos: string | null = null,
): Hallazgo => {
  const avisos: string[] = [];
  const enDisco: Record<string, string> = {};
  const entradas = montaje.tomas.map((toma): EntradaToma => {
    const entrada: EntradaToma = {n: toma.n};
    for (const p of toma.piezas ?? []) {
      // Recurso: el fichero de `clip`; si no hay clip, el que pida `pantalla.fuente` (si es una ruta) o el `recurso` de la hoja.
      const fuente = p.pantalla?.fuente;
      if (p.clip?.fichero) {
        const f = p.clip.fichero.trim();
        if (esMedio(f) && seguro(f) && existsSync(join(proyecto, f))) {
          (entrada.recursos ??= {})[String(p.id)] = `proyecto/${f}`;
          enDisco[`proyecto/${f}`] = join(proyecto, f);
        } else if (!p.respaldo) avisos.push(`toma ${toma.n}, pieza ${p.id}: no está el clip «${f}» y la pieza no trae respaldo`);
      } else {
        const pedido = fuente && !['toma', 'codigo', 'recurso'].includes(fuente) ? fuente : p.recurso;
        const r = buscarRecurso(pedido, proyecto, video);
        if (r) {
          (entrada.recursos ??= {})[String(p.id)] = `proyecto/${r}`;
          enDisco[`proyecto/${r}`] = join(proyecto, r);
        } else if (fuente && pedido === fuente) avisos.push(`toma ${toma.n}, pieza ${p.id}: no encuentro el recurso «${fuente}»`);
      }
      const codigo = codigoDePieza(p, proyecto, video, repos, (m) => avisos.push(`toma ${toma.n}, ${m}`));
      if (codigo) (entrada.codigos ??= {})[String(p.id)] = codigo;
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
      const pantalla = entrada.clips.pantalla;
      if (pantalla && !(ficha?.pistas?.pantalla?.ancho && ficha.pistas.pantalla.alto)) {
        enDisco[pantalla] = join(carpeta, ficha?.pistas?.pantalla?.fichero || 'pantalla.mov');
      }
    }

    return entrada;
  });
  return {entradas, avisos, enDisco};
};
