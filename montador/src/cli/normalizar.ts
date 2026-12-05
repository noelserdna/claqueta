// Normalización de sonoridad en dos pasadas con el filtro loudnorm de ffmpeg (EBU R128).
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, renameSync, rmSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** ffmpeg del sistema si lo hay (o el de $FFMPEG); si no, el que trae Remotion. */
export const buscarFfmpeg = (): {bin: string; previos: string[]} => {
  const propio = process.env.FFMPEG || 'ffmpeg';
  if (spawnSync(propio, ['-version'], {stdio: 'ignore'}).status === 0) return {bin: propio, previos: []};
  const remotion = join(RAIZ, 'node_modules', '.bin', 'remotion');
  if (existsSync(remotion)) return {bin: remotion, previos: ['ffmpeg']};
  throw new Error('No encuentro ffmpeg: instálalo o indica su ruta en la variable FFMPEG.');
};

const ejecutar = (bin: string, args: string[]): Promise<string> =>
  new Promise((ok, mal) => {
    const p = spawn(bin, args, {stdio: ['ignore', 'pipe', 'pipe']});
    let salida = '';
    p.stdout.on('data', (d) => (salida += d));
    p.stderr.on('data', (d) => (salida += d));
    p.on('error', mal);
    p.on('close', (codigo) => (codigo === 0 ? ok(salida) : mal(new Error(`ffmpeg salió con código ${codigo}\n${salida.slice(-2000)}`))));
  });

export interface ResultadoNormalizar {
  hecho: boolean;
  motivo?: string;
  medido_lufs?: number;
  objetivo_lufs: number;
}

/**
 * Deja `entrada` a `lufs` (por defecto −16 LUFS, pico real −1,5 dBTP). No toca el vídeo (se copia).
 * Si `salida` es la misma ruta o no se da, sustituye el fichero.
 */
export const normalizar = async (
  entrada: string,
  salida: string = entrada,
  opciones: {lufs?: number; pico?: number; lra?: number} = {},
): Promise<ResultadoNormalizar> => {
  const {lufs = -16, pico = -1.5, lra = 11} = opciones;
  const {bin, previos} = buscarFfmpeg();
  const objetivo = `I=${lufs}:TP=${pico}:LRA=${lra}`;

  const medida = await ejecutar(bin, [
    ...previos, '-hide_banner', '-nostats', '-i', entrada, '-vn', '-af', `loudnorm=${objetivo}:print_format=json`, '-f', 'null', '-',
  ]);
  const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(medida)?.[0];
  if (!json) return {hecho: false, motivo: 'el fichero no tiene audio que medir', objetivo_lufs: lufs};
  const m = JSON.parse(json) as Record<string, string>;
  const medido = Number(m.input_i);
  if (!Number.isFinite(medido) || medido < -60) {
    return {hecho: false, motivo: 'el audio es silencio', objetivo_lufs: lufs};
  }

  const temporal = `${salida}.normalizando.mp4`;
  await ejecutar(bin, [
    ...previos, '-hide_banner', '-nostats', '-y', '-i', entrada,
    '-af',
    `loudnorm=${objetivo}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`,
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', temporal,
  ]).catch((e) => {
    rmSync(temporal, {force: true});
    throw e;
  });
  renameSync(temporal, salida);
  return {hecho: true, medido_lufs: medido, objetivo_lufs: lufs};
};
