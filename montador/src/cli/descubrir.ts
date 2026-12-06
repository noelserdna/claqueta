// Busca en disco lo que hay de cada toma: intento bueno, clips, ficha y tiempos.
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {citaDeCodigo, componerTrozos, esImagen, esVideo, lenguajeDe} from '../plan';
import type {CodigoLeido, EntradaToma, FichaToma, Montaje, PiezaMontaje, Tiempos, TrozoFicha} from '../plan';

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

type FichaConEstado = FichaToma & {estado?: string; trozo?: TrozoFicha | null; inicio_reloj?: string};

/**
 * Toma grabada por trozos (contrato §1b): `toma-NN/trozo-T/intento-K`. Vale el último reparto que tenga todos sus
 * trozos con un intento «buena»; de cada trozo, ese intento. Devuelve null si no hay trozos completos.
 */
const trozosBuenos = (
  carpetaToma: string,
  n: number,
  tiemposVideo: string | null,
): {trozos: Array<{k: number; intento: number; ficha: FichaConEstado; tiempos: Tiempos | null}>; falta: string | null} | null => {
  if (!existsSync(carpetaToma)) return null;
  const ks = intentosDe(carpetaToma, /^trozo-(\d+)$/);
  if (!ks.length) return null;
  // reparto → trozo → intento bueno (el último)
  const porReparto = new Map<string, {de: number; reloj: string; trozos: Map<number, {intento: number; ficha: FichaConEstado}>}>();
  for (const k of ks) {
    for (const i of intentosDe(join(carpetaToma, `trozo-${k}`), /^intento-(\d+)$/)) {
      const f = leerJson<FichaConEstado>(join(carpetaToma, `trozo-${k}`, `intento-${i}`, 'toma.json'));
      if (f?.estado !== 'buena' || !f.trozo) continue;
      const id = f.trozo.reparto ?? '?';
      const r = porReparto.get(id) ?? {de: f.trozo.de, reloj: '', trozos: new Map()};
      if (!r.trozos.has(k)) r.trozos.set(k, {intento: i, ficha: f});
      if ((f.inicio_reloj ?? '') > r.reloj) r.reloj = f.inicio_reloj ?? '';
      porReparto.set(id, r);
    }
  }
  const completos = [...porReparto.values()].filter((r) => r.de > 1 && Array.from({length: r.de}, (_, j) => j + 1).every((k) => r.trozos.has(k)));
  if (!completos.length) {
    const mejor = [...porReparto.values()].sort((a, b) => b.trozos.size - a.trozos.size)[0];
    return mejor ? {trozos: [], falta: `toma ${n}: grabada por trozos, con ${mejor.trozos.size} de ${mejor.de} buenos`} : null;
  }
  const r = completos.sort((a, b) => (a.reloj < b.reloj ? 1 : -1))[0];
  const trozos = Array.from({length: r.de}, (_, j) => {
    const {intento, ficha} = r.trozos.get(j + 1)!;
    const tiempos = tiemposVideo ? leerJson<Tiempos>(join(tiemposVideo, `toma-${dos(n)}-trozo-${j + 1}-intento-${intento}`, 'tiempos.json')) : null;
    return {k: j + 1, intento, ficha, tiempos};
  });
  const sin = trozos.filter((t) => !t.tiempos).map((t) => t.k);
  return {trozos, falta: sin.length ? `toma ${n}: los trozos ${sin.join(', ')} no tienen tiempos.json` : null};
};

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
  proxies = true,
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

    // Grabada por trozos: se compone uniendo los trozos buenos en orden (manda sobre una toma entera más antigua).
    const porTrozos = carpetaToma ? trozosBuenos(carpetaToma, toma.n, tiemposVideo) : null;
    if (porTrozos?.trozos.length && !porTrozos.falta) {
      const c = componerTrozos(
        toma.n,
        porTrozos.trozos.map((t) => ({k: t.k, carpeta: `${prefijo}/toma-${dos(toma.n)}/trozo-${t.k}/intento-${t.intento}`, ficha: t.ficha, tiempos: t.tiempos!})),
      );
      avisos.push(...c.avisos);
      entrada.tiempos = c.tiempos;
      entrada.ficha = c.ficha;
      entrada.clips = c.clips;
      entrada.partes = c.partes;
      entrada.cortes = c.cortes;
      const pantalla = c.partes.pantalla?.[0];
      const pista = c.ficha.pistas?.pantalla;
      if (pantalla && !(pista?.ancho && pista.alto)) enDisco[pantalla.src] = join(tomasVideo!, pantalla.src.slice(prefijo.length + 1));
      return entrada;
    }
    if (porTrozos?.falta) avisos.push(porTrozos.falta);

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
  // Proxy de cámara (lo hace el procesador al llegar el clip: camara.proxy.mp4, H.264 ligero con los mismos instantes):
  // si existe y no es más viejo que el original, se monta con él; si no, con el original.
  if (proxies && tomasVideo) {
    const conProxy = (src: string | null | undefined): string | null | undefined => {
      if (!src || !src.startsWith(`${prefijo}/`) || !/\.mov$/i.test(src)) return src;
      const disco = join(tomasVideo, src.slice(prefijo.length + 1));
      const proxy = join(dirname(disco), PROXY);
      try {
        if (existsSync(proxy) && (!existsSync(disco) || statSync(proxy).mtimeMs >= statSync(disco).mtimeMs)) return src.replace(/[^/]+$/, PROXY);
      } catch {
        /* sin proxy */
      }
      return src;
    };
    let con = 0;
    let total = 0;
    for (const e of entradas) {
      if (e.clips?.camara) {
        total++;
        const n = conProxy(e.clips.camara);
        if (n !== e.clips.camara) con++;
        e.clips.camara = n ?? null;
      }
      for (const parte of e.partes?.camara ?? []) {
        const n = conProxy(parte.src);
        if (n && n !== parte.src) parte.src = n;
      }
    }
    if (total && con < total) avisos.push(`cámara: ${total - con} de ${total} tomas sin proxy (se monta con el original, más lento)`);
  }
  return {entradas, avisos, enDisco};
};

/** Nombre del proxy de cámara que deja el procesador al lado del clip. */
export const PROXY = 'camara.proxy.mp4';
