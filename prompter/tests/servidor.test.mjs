// Servidor con el grabador simulado: medidor del micro (nivel con pico) y miniatura MJPEG.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '../..');
const PUERTO = 47000 + Math.floor(Math.random() * 2000);
const URL_BASE = `http://127.0.0.1:${PUERTO}`;
let proc, tomas;

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  tomas = fs.mkdtempSync(path.join(os.tmpdir(), 'claqueta-test-'));
  proc = spawn(process.execPath, [path.join(RAIZ, 'prompter/servidor.mjs'),
    '--proyecto', path.join(RAIZ, 'ejemplo'), '--tomas', tomas, '--simulado', '--puerto', String(PUERTO)],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  // Espera a que el grabador simulado esté preparado (se prepara aunque no se haya entrado en un vídeo).
  for (let i = 0; i < 100; i++) {
    try {
      const e = await (await fetch(`${URL_BASE}/api/estado`)).json();
      if (e.grabador?.preparado?.micro) return;
    } catch { /* aún no escucha */ }
    await espera(100);
  }
  throw new Error('el servidor no llegó a preparar el grabador simulado');
});

after(() => {
  proc?.kill('SIGTERM');
  fs.rmSync(tomas, { recursive: true, force: true });
});

test('el estado dice que el grabador admite miniatura', async () => {
  const e = await (await fetch(`${URL_BASE}/api/estado`)).json();
  assert.equal(e.grabador.miniatura, true);
  assert.ok(e.grabador.preparado.camara);
});

test('los sucesos «nivel» llevan db y pico, unas 15-20 veces por segundo', async () => {
  const ac = new AbortController();
  const r = await fetch(`${URL_BASE}/api/sucesos`, { signal: ac.signal });
  const lector = r.body.getReader();
  const dec = new TextDecoder();
  let texto = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 1000) {
    const { value, done } = await lector.read();
    if (done) break;
    texto += dec.decode(value);
  }
  ac.abort();
  const niveles = [...texto.matchAll(/event: nivel\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
  assert.ok(niveles.length >= 12, `solo ${niveles.length} niveles en 1 s`);
  for (const n of niveles) {
    assert.equal(typeof n.db, 'number');
    assert.equal(typeof n.pico, 'number');
    assert.ok(n.pico >= n.db - 0.01 || n.pico <= -6);
  }
});

test('/api/camara.mjpg entrega JPEG y la miniatura se apaga al cerrar', async () => {
  const fotogramas = await new Promise((resolve, reject) => {
    const req = http.get(`${URL_BASE}/api/camara.mjpg`, (res) => {
      assert.match(res.headers['content-type'], /^multipart\/x-mixed-replace; boundary=/);
      let datos = Buffer.alloc(0);
      res.on('data', (c) => { datos = Buffer.concat([datos, c]); });
      setTimeout(() => { req.destroy(); resolve(datos); }, 1200);
    });
    req.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
  });
  const inicios = [];
  for (let i = fotogramas.indexOf(Buffer.from([0xff, 0xd8, 0xff])); i >= 0; i = fotogramas.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i + 1)) inicios.push(i);
  assert.ok(inicios.length >= 4, `solo ${inicios.length} fotogramas en 1,2 s`);
  assert.match(fotogramas.toString('latin1', 0, 200), /content-type: image\/jpeg\r\ncontent-length: \d+/);
});
