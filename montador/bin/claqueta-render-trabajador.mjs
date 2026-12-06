#!/usr/bin/env node
// Trabajador del render repartido (lo lanza claqueta-render-repartido.mjs, en este PC, en otro por SSH o en una VM de Colab).
//
//   node claqueta-render-trabajador.mjs --dir <trabajo> [--opciones <fichero.json>]
//
// <trabajo>/bundle/ es el bundle de Remotion (con public/ dentro), <trabajo>/props.json las props y
// <trabajo>/opciones.json las opciones de render (iguales en todas las máquinas: así los tramos se pueden
// unir sin recodificar). Por la entrada estándar llega un tramo por línea: {"id": 3, "desde": 900, "hasta": 1199}.
// Por la salida estándar sale, por cada tramo, una cabecera «@@CLAQUETA@@{json}\n» y, si fue bien, los bytes
// del tramo: MKV con H.264 (empieza en fotograma clave) y el audio en PCM (sin pérdida: al unir, el audio se pega
// muestra a muestra y se codifica en AAC una sola vez). Sale al cerrarse la entrada. Solo depende de @remotion/renderer.
import {readFileSync, rmSync, mkdirSync, statSync, createReadStream} from 'node:fs';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';

const MARCA = '@@CLAQUETA@@';
const salida = process.stdout;
// La salida estándar es del protocolo: lo que escriba cualquier otro va a la de error.
console.log = console.error;
console.info = console.error;

const {values: o} = parseArgs({options: {dir: {type: 'string'}, opciones: {type: 'string'}}});
if (!o.dir) {
  console.error('Uso: claqueta-render-trabajador.mjs --dir <trabajo>');
  process.exit(2);
}
const DIR = resolve(o.dir);
const decir = (d) => new Promise((ok) => salida.write(`${MARCA}${JSON.stringify(d)}\n`, ok));
const enviar = (fichero) =>
  new Promise((ok, mal) => {
    const r = createReadStream(fichero);
    r.on('error', mal);
    r.on('end', ok);
    r.pipe(salida, {end: false});
  });

const {ensureBrowser, openBrowser, renderMedia, selectComposition} = await import('@remotion/renderer');
const t0 = Date.now();
const opciones = JSON.parse(readFileSync(o.opciones ? resolve(o.opciones) : join(DIR, 'opciones.json'), 'utf8'));
const inputProps = JSON.parse(readFileSync(join(DIR, 'props.json'), 'utf8'));
const serveUrl = join(DIR, 'bundle');
const tramos = join(DIR, 'tramos');
mkdirSync(tramos, {recursive: true});
await ensureBrowser();
const navegador = await openBrowser('chrome', {logLevel: 'error', chromiumOptions: opciones.chromiumOptions ?? {}});
const composition = await selectComposition({serveUrl, id: opciones.composicion ?? 'Montaje', inputProps, puppeteerInstance: navegador, logLevel: 'error'});
await decir({listo: true, s: (Date.now() - t0) / 1000, fotogramas: composition.durationInFrames, hilos: (await import('node:os')).cpus().length});

let cola = Promise.resolve();
const rl = createInterface({input: process.stdin});
rl.on('line', (linea) => {
  if (!linea.trim()) return;
  cola = cola.then(async () => {
    let p = {};
    try {
      p = JSON.parse(linea);
      const fichero = join(tramos, `${p.id}.mkv`);
      const t = Date.now();
      await renderMedia({
        composition,
        serveUrl,
        inputProps,
        puppeteerInstance: navegador,
        codec: 'h264-mkv',
        audioCodec: 'pcm-16',
        enforceAudioTrack: true,
        outputLocation: fichero,
        frameRange: [p.desde, p.hasta],
        concurrency: opciones.concurrencia,
        crf: opciones.crf,
        pixelFormat: opciones.pixelFormat,
        imageFormat: opciones.imageFormat,
        jpegQuality: opciones.jpegQuality,
        scale: opciones.scale,
        x264Preset: opciones.x264Preset,
        logLevel: 'error',
        overwrite: true,
      });
      const bytes = statSync(fichero).size;
      await decir({id: p.id, bytes, s: (Date.now() - t) / 1000});
      await enviar(fichero);
      rmSync(fichero, {force: true});
    } catch (e) {
      await decir({id: p.id ?? null, error: String(e?.stack ?? e).slice(0, 2000)});
    }
  });
});
rl.on('close', async () => {
  await cola;
  await navegador.close({silent: true}).catch(() => undefined);
  rmSync(tramos, {recursive: true, force: true});
  process.exit(0);
});
