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
import {readFileSync, readdirSync, renameSync, rmSync, mkdirSync, statSync, createReadStream} from 'node:fs';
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

const {ensureBrowser, openBrowser, renderFrames, renderMedia, selectComposition} = await import('@remotion/renderer');
const {spawnSync} = await import('node:child_process');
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
      const t = Date.now();
      if (p.fotogramas) {
        // Muestras (borrador rápido): un JPEG por fotograma pedido, de vuelta en un tar («NNNNNN.jpg»).
        const dir = join(tramos, `muestras-${p.id}`);
        mkdirSync(dir, {recursive: true});
        // renderFrames con everyNthFrame: las mismas pestañas para todas las fotos (renderStill abre una por foto).
        const paso = p.fotogramas.length > 1 ? p.fotogramas[1] - p.fotogramas[0] : 1;
        await renderFrames({composition, serveUrl, inputProps, puppeteerInstance: navegador, outputDir: dir, frameRange: [p.fotogramas[0], p.fotogramas.at(-1)], everyNthFrame: paso, imageFormat: 'jpeg', jpegQuality: 80, scale: opciones.scale, concurrency: opciones.concurrencia, onStart: () => undefined, onFrameUpdate: () => undefined, logLevel: 'error'});
        const hechas = readdirSync(dir).filter((f) => /\.jpe?g$/.test(f)).sort();
        if (hechas.length !== p.fotogramas.length) throw new Error(`renderFrames dio ${hechas.length} fotos de ${p.fotogramas.length}`);
        hechas.forEach((f, i) => renameSync(join(dir, f), join(dir, `${String(p.fotogramas[i]).padStart(6, '0')}.jpg`)));
        const tar = join(tramos, `${p.id}.tar`);
        const r = spawnSync('tar', ['-C', dir, '-cf', tar, '.']);
        if (r.status !== 0) throw new Error(`tar: ${r.stderr}`);
        rmSync(dir, {recursive: true, force: true});
        await decir({id: p.id, bytes: statSync(tar).size, s: (Date.now() - t) / 1000});
        await enviar(tar);
        rmSync(tar, {force: true});
        return;
      }
      if (p.audio) {
        // Solo el audio de ese tramo (borrador de muestras), en WAV.
        const wav = join(tramos, `${p.id}.wav`);
        await renderMedia({composition, serveUrl, inputProps, puppeteerInstance: navegador, codec: 'wav', outputLocation: wav, frameRange: [p.desde, p.hasta], concurrency: opciones.concurrencia, logLevel: 'error', overwrite: true});
        await decir({id: p.id, bytes: statSync(wav).size, s: (Date.now() - t) / 1000});
        await enviar(wav);
        rmSync(wav, {force: true});
        return;
      }
      const fichero = join(tramos, `${p.id}.mkv`);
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
