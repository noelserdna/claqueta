// Salida para la web: el MP4 final en H.264 1080p30 con faststart y audio AAC mono, más subtítulos y capítulos.
import {spawn} from 'node:child_process';
import {renameSync, rmSync, writeFileSync} from 'node:fs';
import type {Montaje, Plan} from '../plan/tipos';
import {capitulosDe, vttCapitulos, vttSubtitulos} from '../plan/web';
import {buscarFfmpeg} from './normalizar';

const ejecutar = (bin: string, args: string[]): Promise<void> =>
  new Promise((ok, mal) => {
    const p = spawn(bin, args, {stdio: ['ignore', 'ignore', 'pipe']});
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', mal);
    p.on('close', (c) => (c === 0 ? ok() : mal(new Error(`ffmpeg salió con código ${c}\n${err.slice(-2000)}`))));
  });

/** `<base>.vtt`, `<base>.capitulos.json` y `<base>.capitulos.vtt` junto al vídeo. Devuelve las rutas. */
export const escribirTextosWeb = (plan: Plan, hoja: Montaje, base: string): string[] => {
  const caps = capitulosDe(plan, hoja);
  const ficheros: Array<[string, string]> = [
    [`${base}.vtt`, vttSubtitulos(plan)],
    [`${base}.capitulos.json`, JSON.stringify({video: plan.video, titulo: plan.titulo, duracion_s: plan.duracion_s, capitulos: caps}, null, 2) + '\n'],
    [`${base}.capitulos.vtt`, vttCapitulos(caps)],
  ];
  for (const [f, texto] of ficheros) writeFileSync(f, texto);
  return ficheros.map(([f]) => f);
};

/**
 * Deja `fichero` como lo quiere la web: H.264 1920×1080 a 30 fps (si el render ya lo es, el vídeo se copia sin
 * recodificar), audio AAC mono a 48 kHz y `faststart` (el índice al principio, para empezar a verlo sin bajarlo entero).
 */
export const paraWeb = async (fichero: string, render: {ancho: number; alto: number; fps: number}): Promise<{recodificado: boolean}> => {
  const {bin, previos} = buscarFfmpeg();
  const yaVale = render.ancho === 1920 && render.alto === 1080 && render.fps === 30;
  const video = yaVale
    ? ['-c:v', 'copy']
    : ['-vf', 'scale=1920:1080:flags=lanczos,fps=30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high'];
  const temporal = `${fichero}.web.mp4`;
  await ejecutar(bin, [...previos, '-hide_banner', '-nostats', '-y', '-i', fichero, ...video, '-c:a', 'aac', '-ac', '1', '-ar', '48000', '-b:a', '128k', '-movflags', '+faststart', temporal]).catch(
    (e) => {
      rmSync(temporal, {force: true});
      throw e;
    },
  );
  renameSync(temporal, fichero);
  return {recodificado: !yaVale};
};

/**
 * El último paso de `--web` (claqueta-montar y claqueta-render-repartido): con el MP4 ya hecho y normalizado, lo deja
 * para la web con `paraWeb`. `escala` es la del render (`--escala`); los textos los escribe `escribirTextosWeb` con el plan.
 */
export const acabarParaWeb = async (salida: string, plan: Pick<Plan, 'ancho' | 'alto' | 'fps'>, escala = 1): Promise<{recodificado: boolean}> => {
  process.stdout.write('Para la web (H.264 1080p30, AAC mono, faststart)… ');
  const r = await paraWeb(salida, {ancho: Math.round(plan.ancho * escala), alto: Math.round(plan.alto * escala), fps: plan.fps});
  console.log(r.recodificado ? 'hecho (recodificado a 1920×1080 a 30 fps)' : 'hecho');
  return r;
};
