// Voz existente: la toma se graba sin micro, con la voz de un MP3 que ya existe (grabador simulado).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desfaseVoz, rutaVozExistente } from '../voz.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '../..');
const PUERTO = 46000 + Math.floor(Math.random() * 900);
const URL_BASE = `http://127.0.0.1:${PUERTO}`;
const V = 'a01-prueba';
const HAY_FFMPEG = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
let proc, dir, tomas, compartida, proyecto;

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (ruta, cuerpo = {}) => {
  const r = await fetch(`${URL_BASE}${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const d = await r.json();
  if (!r.ok) throw new Error(`${ruta}: ${d.error}`);
  return d;
};
const get = async (ruta) => (await fetch(`${URL_BASE}${ruta}`)).json();
const leer = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const GUION = `=== TOMA 1 · Gancho · pantalla ===
Primera frase de la voz.
Segunda frase de la voz.

=== TOMA 2 · Cierre · cámara ===
Una frase de cierre.

=== TOMA 3 · Con micro · cámara ===
Esta se graba como siempre.
`;

test('rutaVozExistente y desfaseVoz', () => {
  assert.deepEqual(rutaVozExistente('/p', 'voz/a01/toma-{nn}.mp3', 3), { rel: 'voz/a01/toma-03.mp3', ruta: '/p/voz/a01/toma-03.mp3' });
  assert.equal(rutaVozExistente('/p', 'voz/{n}.mp3', 12).rel, 'voz/12.mp3');
  assert.ok(rutaVozExistente('/p', '../fuera/{nn}.mp3', 1).error);
  assert.ok(rutaVozExistente('/p', '/etc/{nn}.mp3', 1).error);
  assert.deepEqual(desfaseVoz('2026-12-08T10:00:00.000+01:00', Date.parse('2026-12-08T09:00:00.250Z')), { inicio_s: 0.25 });
  assert.equal(desfaseVoz('2026-12-08T10:00:00.000+01:00', NaN).inicio_s, 0);
  assert.match(desfaseVoz('x', 1).nota, /no se pudo medir/);
});

before(async () => {
  if (!HAY_FFMPEG) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claqueta-voz-'));
  proyecto = path.join(dir, 'proyecto');
  tomas = path.join(dir, 'tomas');
  compartida = path.join(dir, 'compartida');
  for (const d of ['prompter', 'montaje', 'voz/a01']) fs.mkdirSync(path.join(proyecto, d), { recursive: true });
  fs.writeFileSync(path.join(proyecto, 'prompter', `${V}.txt`), GUION);
  fs.writeFileSync(path.join(proyecto, 'montaje', `${V}.json`), JSON.stringify({
    presentador: false,
    voz_existente: 'voz/a01/toma-{nn}.mp3',
    tomas: [{ n: 1, plano: 'pantalla', texto: [] }, { n: 2, plano: 'camara', texto: [] }, { n: 3, plano: 'camara', texto: [], voz_existente: null }],
  }));
  for (const n of [1, 2]) {
    spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '1', '-ac', '2', path.join(proyecto, 'voz/a01', `toma-0${n}.mp3`)]);
  }
  proc = spawn(process.execPath, [path.join(RAIZ, 'prompter/servidor.mjs'),
    '--proyecto', proyecto, '--tomas', tomas, '--compartida', compartida, '--simulado', '--puerto', String(PUERTO)],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/estado')).grabador?.preparado?.micro) return; } catch { /* aún no */ }
    await espera(100);
  }
  throw new Error('el servidor no arrancó');
});
after(async () => {
  proc?.kill('SIGTERM');
  await espera(200);
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Cabecera WAV: canales, Hz y bits. */
const formatoWav = (f) => {
  const b = fs.readFileSync(f);
  return { canales: b.readUInt16LE(22), hz: b.readUInt32LE(24), bits: b.readUInt16LE(34) };
};

test('web: graba solo la pantalla, suena la voz y al parar queda voz.wav con su desfase', { skip: !HAY_FFMPEG && 'sin ffmpeg' }, async () => {
  const s = await post('/api/entrar', { video: V, toma: 1 });
  assert.equal(s.voz_existente.fichero, 'voz/a01/toma-01.mp3');
  assert.equal(s.voz_existente.existe, true);
  // El audio se sirve a la página.
  const audio = await fetch(`${URL_BASE}${s.voz_existente.url}`);
  assert.equal(audio.status, 200);
  assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
  await audio.arrayBuffer();
  const { ventanas } = await get('/api/ventanas');
  await post('/api/ventana', { id: ventanas[0].id });
  await espera(200);
  const g = await post('/api/grabar');
  const carpeta = g.dir;
  const ficha0 = leer(path.join(carpeta, 'toma.json'));
  assert.equal(ficha0.voz_existente, 'voz/a01/toma-01.mp3');
  // La página dice cuándo empezó a sonar: 250 ms después del cero de la toma.
  await post('/api/voz-arranque', { t_ms: Date.parse(ficha0.inicio_reloj) + 250, intento: g.intento });
  await espera(300);
  const ficha = await post('/api/parar');
  assert.deepEqual(ficha.pistas.voz, { fichero: 'voz.wav', inicio_s: 0.25, hz: 48000, origen: 'existente' });
  assert.ok(ficha.pistas.pantalla, 'graba la pantalla');
  assert.equal(ficha.pistas.camara, undefined, 'sin presentador: no graba la cámara');
  assert.ok(fs.existsSync(path.join(carpeta, 'pantalla.mov')));
  assert.ok(!fs.existsSync(path.join(carpeta, 'camara.mov')));
  assert.deepEqual(formatoWav(path.join(carpeta, 'voz.wav')), { canales: 1, hz: 48000, bits: 24 });
  assert.deepEqual(ficha.texto, ['Primera frase de la voz.', 'Segunda frase de la voz.']);
  // Buena: a la cola del procesador con su voz-16k.wav, como siempre.
  await post('/api/buena');
  const cola = path.join(compartida, 'entrada', V, 'toma-01-intento-1');
  for (let i = 0; i < 40 && !fs.existsSync(path.join(cola, 'toma.json')); i++) await espera(100);
  assert.deepEqual(formatoWav(path.join(cola, 'voz-16k.wav')), { canales: 1, hz: 16000, bits: 16 });
  assert.equal(leer(path.join(cola, 'toma.json')).pistas.voz.origen, 'existente');
});

test('sin medir el arranque: inicio_s 0 y una nota', { skip: !HAY_FFMPEG && 'sin ffmpeg' }, async () => {
  await post('/api/entrar', { video: V, toma: 2 });
  await espera(200);
  const g = await post('/api/grabar');
  await espera(200);
  const ficha = await post('/api/parar');
  assert.equal(ficha.pistas.voz.inicio_s, 0);
  assert.match(ficha.pistas.voz.nota, /no se pudo medir/);
  assert.ok(fs.existsSync(path.join(g.dir, 'voz.wav')));
  await post('/api/repetir');
});

test('sin interfaz: claqueta-grabar-voz graba, para y marca buena', { skip: !HAY_FFMPEG && 'sin ffmpeg' }, async () => {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'prompter/claqueta-grabar-voz.mjs'), V, '2', '--puerto', String(PUERTO), '--reproduccion', 'ninguna', '--margen', '0.1', '--buena'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const ficha = JSON.parse(r.stdout);
  assert.equal(ficha.estado, 'buena');
  assert.equal(ficha.pistas.voz.origen, 'existente');
  assert.ok(Math.abs(ficha.pistas.voz.inicio_s) < 0.05, `inicio_s ${ficha.pistas.voz.inicio_s}`);
  assert.ok(ficha.duracion_s >= 1, 'deja sonar la voz entera');
  assert.equal(leer(path.join(tomas, V, 'toma-02', `intento-${ficha.intento}`, 'toma.json')).estado, 'buena');
});

test('una toma sin voz existente se graba como siempre, con micro', { skip: !HAY_FFMPEG && 'sin ffmpeg' }, async () => {
  const s = await post('/api/entrar', { video: V, toma: 3 });
  assert.equal(s.voz_existente, undefined);
  await espera(200);
  const g = await post('/api/grabar');
  await espera(200);
  const ficha = await post('/api/parar');
  assert.equal(ficha.pistas.voz.origen, undefined);
  assert.equal(ficha.pistas.voz.hz, 48000);
  assert.ok(fs.existsSync(path.join(g.dir, 'voz.wav')));
});
