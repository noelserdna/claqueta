// La conversión para la web (paraWeb / acabarParaWeb) con un MP4 sintético corto. Necesita un ffmpeg con lavfi.
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {buscarFfmpeg} from './normalizar';
import {acabarParaWeb, paraWeb} from './web';

const ff = (() => {
  try {
    return buscarFfmpeg();
  } catch {
    return null;
  }
})();
const conLavfi = ff !== null && spawnSync(ff.bin, [...ff.previos, '-hide_banner', '-f', 'lavfi', '-i', 'testsrc=d=0.1', '-f', 'null', '-'], {stdio: 'ignore'}).status === 0;

/** Un MP4 de `s` segundos con imagen de prueba y audio estéreo. */
const sintetico = (dir: string, nombre: string, ancho: number, alto: number, fps: number, s = 1): string => {
  const f = join(dir, nombre);
  const r = spawnSync(ff!.bin, [
    ...ff!.previos, '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=${ancho}x${alto}:rate=${fps}:duration=${s}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${s}`,
    '-ac', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f,
  ]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  return f;
};

/** Lo que dice `ffmpeg -i` del fichero (sin ffprobe). */
const info = (f: string) => {
  const t = String(spawnSync(ff!.bin, [...ff!.previos, '-hide_banner', '-i', f], {encoding: 'utf8'}).stderr);
  const v = /Video: (\w+).*?, (\d+)x(\d+).*?, ([\d.]+) fps/.exec(t);
  const a = /Audio: (\w+).*?, (\d+) Hz, (\w+)/.exec(t);
  const bytes = readFileSync(f);
  return {
    video: v ? {codec: v[1], ancho: Number(v[2]), alto: Number(v[3]), fps: Number(v[4])} : null,
    audio: a ? {codec: a[1], hz: Number(a[2]), canales: a[3]} : null,
    // faststart: el índice (moov) va antes de los datos (mdat).
    faststart: bytes.indexOf('moov') >= 0 && bytes.indexOf('moov') < bytes.indexOf('mdat'),
  };
};

describe.skipIf(!conLavfi)('conversión para la web', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claqueta-web-'));

  it('un render que no es 1080p30 se recodifica a H.264 1920×1080 a 30 fps, AAC mono 48 kHz y faststart', async () => {
    const f = sintetico(dir, 'pequeno.mp4', 640, 360, 25);
    const r = await paraWeb(f, {ancho: 640, alto: 360, fps: 25});
    expect(r.recodificado).toBe(true);
    const i = info(f);
    expect(i.video).toEqual({codec: 'h264', ancho: 1920, alto: 1080, fps: 30});
    expect(i.audio).toEqual({codec: 'aac', hz: 48000, canales: 'mono'});
    expect(i.faststart).toBe(true);
  }, 60_000);

  it('acabarParaWeb (lo de claqueta-montar y del repartido): con la escala del render; si ya es 1080p30, copia el vídeo', async () => {
    const f = sintetico(dir, 'bueno.mp4', 1920, 1080, 30);
    const r = await acabarParaWeb(f, {ancho: 3840, alto: 2160, fps: 30}, 0.5);
    expect(r.recodificado).toBe(false);
    const i = info(f);
    expect(i.video).toEqual({codec: 'h264', ancho: 1920, alto: 1080, fps: 30});
    expect(i.audio?.canales).toBe('mono');
    expect(i.faststart).toBe(true);
  }, 60_000);
});
