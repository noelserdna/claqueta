// Servidor con el grabador simulado: una toma que no cabe en una pantalla se graba en trozos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '../..');
const PUERTO = 49000 + Math.floor(Math.random() * 900);
const URL_BASE = `http://127.0.0.1:${PUERTO}`;
const V = '01-prueba';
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

const GUION = `=== TOMA 1 · Larga · cámara ===
Uno, primera frase.
Uno, segunda frase.

Dos, primera frase.
Dos, segunda frase.

Tres, primera frase.
Tres, segunda frase.

=== TOMA 2 · Demo ya grabada · demo ===
>> abrir: el navegador
>> teclear: hola + Intro
Mirad lo que sale.

Y ahora otra cosa.
`;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claqueta-trozos-'));
  proyecto = path.join(dir, 'proyecto');
  tomas = path.join(dir, 'tomas');
  compartida = path.join(dir, 'compartida');
  fs.mkdirSync(path.join(proyecto, 'prompter'), { recursive: true });
  fs.mkdirSync(path.join(proyecto, 'montaje'), { recursive: true });
  fs.writeFileSync(path.join(proyecto, 'prompter', `${V}.txt`), GUION);
  fs.writeFileSync(path.join(proyecto, 'montaje', `${V}.json`), JSON.stringify({
    tomas: [{ n: 1, plano: 'camara', texto: [] }, { n: 2, plano: 'demo', grabar_pantalla: false, texto: [], piezas: [{ id: 1, clip: { fichero: 'x.mov' } }] }],
  }));
  // Toma 2 ya grabada entera, de antes de los trozos: sigue valiendo.
  const vieja = path.join(tomas, V, 'toma-02', 'intento-1');
  fs.mkdirSync(vieja, { recursive: true });
  fs.writeFileSync(path.join(vieja, 'toma.json'), JSON.stringify({ version: 1, video: V, toma: 2, intento: 1, estado: 'buena', texto: ['Mirad lo que sale.', 'Y ahora otra cosa.'], duracion_s: 5 }));
  proc = spawn(process.execPath, [path.join(RAIZ, 'prompter/servidor.mjs'),
    '--proyecto', proyecto, '--tomas', tomas, '--compartida', compartida, '--simulado', '--puerto', String(PUERTO)],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/estado')).grabador?.preparado?.micro) return; } catch { /* aún no */ }
    await espera(100);
  }
  throw new Error('el servidor no arrancó');
});
after(() => { proc?.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); });

test('sin reparto de la página, la toma va entera', async () => {
  const d = await get(`/api/videos/${V}`);
  assert.equal(d.tomas[0].reparto.de, 1);
  assert.equal(d.tomas[1].ocultar_acciones, true, 'toma con clip: no se enseñan las acciones');
  assert.equal(d.tomas[0].ocultar_acciones, false);
});

test('toma de 3 trozos: se graba trozo a trozo y es buena cuando lo son todos', async () => {
  const d = await post('/api/repartos', { video: V, tam: 54, repartos: { 1: [[0, 2], [3, 5], [6, 8]], 2: [[0, 5]] } });
  assert.equal(d.tomas[0].reparto.de, 3);
  assert.deepEqual(d.tomas[0].reparto.trozos.map((t) => t.frases), [[0, 2], [2, 4], [4, 6]]);
  assert.equal(d.tomas[1].reparto.de, 1);
  assert.equal(d.tomas[1].estado, 'buena', 'la toma grabada entera de antes sigue siendo buena');

  let s = await post('/api/entrar', { video: V, toma: 1 });
  assert.equal(s.trozo, 1);
  assert.equal(s.trozos, 3);
  for (let k = 1; k <= 3; k++) {
    // El primer trozo se graba dos veces: ← repite ese trozo.
    for (const decision of k === 1 ? ['repetir', 'buena'] : ['buena']) {
      await post('/api/grabar');
      await espera(300);
      await post('/api/parar');
      const r = await post(`/api/${decision}`);
      assert.equal(r.trozo, k);
      if (decision === 'repetir') { assert.equal((await get('/api/estado')).sesion.trozo, 1); continue; }
      if (k < 3) {
        assert.equal(r.siguiente, 1);
        assert.equal(r.siguiente_trozo, k + 1);
        const v = await get(`/api/videos/${V}`);
        assert.equal(v.tomas[0].estado, 'parcial');
      } else assert.equal(r.siguiente, 2);
    }
  }
  const v = await get(`/api/videos/${V}`);
  assert.equal(v.tomas[0].estado, 'buena');
  assert.equal(v.tomas[0].reparto.fijo, true);
  // En disco: trozo-K/intento-I, con su parte del texto, y el reparto guardado con la toma.
  const t1 = leer(path.join(tomas, V, 'toma-01', 'trozo-1', 'intento-2', 'toma.json'));
  assert.equal(t1.estado, 'buena');
  assert.deepEqual(t1.texto, ['Uno, primera frase.', 'Uno, segunda frase.']);
  assert.deepEqual(t1.trozo.frases, [0, 2]);
  assert.equal(t1.trozo.de, 3);
  assert.equal(leer(path.join(tomas, V, 'toma-01', 'trozo-1', 'intento-1', 'toma.json')).estado, 'descartada');
  const t3 = leer(path.join(tomas, V, 'toma-01', 'trozo-3', 'intento-1', 'toma.json'));
  assert.deepEqual(t3.texto, ['Tres, primera frase.', 'Tres, segunda frase.']);
  assert.deepEqual(t3.trozo.palabras, [12, 18]);
  const g = leer(path.join(tomas, V, 'toma-01', 'trozos.json'));
  assert.equal(g.trozos.length, 3);
  // Cola hacia el procesador: un trozo por carpeta.
  for (let i = 0; i < 40 && !fs.existsSync(path.join(compartida, 'entrada', V, 'toma-01-trozo-3-intento-1', 'toma.json')); i++) await espera(100);
  const cola = fs.readdirSync(path.join(compartida, 'entrada', V)).sort();
  assert.deepEqual(cola, ['toma-01-trozo-1-intento-2', 'toma-01-trozo-2-intento-1', 'toma-01-trozo-3-intento-1']);
});

test('el reparto guardado manda aunque cambie la letra', async () => {
  const d = await post('/api/repartos', { video: V, tam: 80, repartos: { 1: [[0, 5], [6, 8]] } });
  assert.equal(d.tomas[0].reparto.de, 3);
});

test('veredictos por trozo: la toma dice cuál hay que revisar', async () => {
  const hecho = (c, v) => {
    const d = path.join(compartida, 'hecho', V, c);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'tiempos.json'), JSON.stringify({ veredicto: v, diff: v === 'ok' ? [] : [{ op: 'omi', guion: 'segunda', dicho: null, t: 1 }] }));
  };
  hecho('toma-01-trozo-1-intento-2', 'ok');
  hecho('toma-01-trozo-2-intento-1', 'revisar');
  hecho('toma-01-trozo-3-intento-1', 'ok');
  await espera(2500);
  const v = await get(`/api/videos/${V}`);
  assert.equal(v.tomas[0].veredicto, 'revisar');
  assert.match(v.tomas[0].diff_resumen, /^trozo 2: falta “segunda”/);
  assert.equal(v.tomas[0].reparto.trozos[1].veredicto, 'revisar');
  assert.equal(leer(path.join(tomas, V, 'toma-01', 'trozo-2', 'intento-1', 'toma.json')).veredicto, 'revisar');
});
