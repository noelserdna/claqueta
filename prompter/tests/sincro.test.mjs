import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crearSincro } from '../sincro.mjs';

// Al dar un trozo por bueno, sus clips suben solos en segundo plano (sin S ni Esc), y nunca mientras se graba.
test('los clips de una toma buena suben solos si no se graba', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sincro-'));
  const pc = path.join(base, 'pc'), compartida = path.join(base, 'mac');
  const dir = path.join(base, 'tomas', 'intento-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'voz.wav'), 'x'.repeat(1000));
  fs.writeFileSync(path.join(dir, 'camara.mov'), 'y'.repeat(2000));
  const ficha = { video: 'v', toma: 1 };
  let grabando = true;
  let marcado = null;
  const s = crearSincro({
    pc, compartida, log: () => {}, alCambiar: () => {}, bwlimit: () => 0,
    grabando: () => grabando,
    buenas: () => [{ video: 'v', toma: 1, trozo: 2, intento: 1, dir, ficha }],
    marcarClips: (_d, clips) => { marcado = clips; ficha.clips = clips; },
  });
  try {
    s.avisar();
    await new Promise((r) => setTimeout(r, 3500));
    assert.equal(marcado, null, 'mientras se graba no sube');
    grabando = false;
    s.avisar();
    const hasta = Date.now() + 8000;
    while (!marcado && Date.now() < hasta) await new Promise((r) => setTimeout(r, 200));
    assert.ok(marcado?.verificado, 'subido y verificado');
    assert.equal(fs.statSync(path.join(pc, 'clips/v/toma-01/trozo-2/intento-1/camara.mov')).size, 2000);
  } finally {
    s.cerrar();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// Fallo del 6-12-2026: «enviar clips» sin nada pendiente (S, Esc o al reanudar tras grabar) acababa sin esperar a nada;
// su `finally` soltaba la subida antes de que se guardara, y la subida quedaba «en curso» para siempre: ningún clip
// más subía solo (1.1.50 a 1.1.90 se quedaron en el Mac).
test('enviar clips sin nada pendiente no bloquea las subidas siguientes', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sincro-'));
  const pc = path.join(base, 'pc'), compartida = path.join(base, 'mac');
  const dir = path.join(base, 'tomas', 'intento-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'voz.wav'), 'x'.repeat(1000));
  const ficha = { video: 'v', toma: 1 };
  let lista = [];
  let marcado = null;
  const s = crearSincro({
    pc, compartida, log: () => {}, alCambiar: () => {}, bwlimit: () => 0, grabando: () => false,
    buenas: () => lista,
    marcarClips: (_d, clips) => { marcado = clips; ficha.clips = clips; },
  });
  try {
    await s.enviarClips(); // nada pendiente
    lista = [{ video: 'v', toma: 1, intento: 1, dir, ficha }]; // ahora llega una toma buena
    s.avisar();
    const hasta = Date.now() + 8000;
    while (!marcado && Date.now() < hasta) await new Promise((r) => setTimeout(r, 200));
    assert.ok(marcado?.verificado, 'la toma nueva sube sola');
  } finally {
    s.cerrar();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
