// node --test encargo/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { comprobarEncargo, encargoDeVideo, vozDeToma } from '../encargo.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(RAIZ, 'bin', 'claqueta-encargo.mjs');

const F1 = 'Esto es lo que tenéis en pantalla.';
const F2 = 'Y aquí veis el resultado.';

/** Proyecto mínimo que vale: un vídeo sin presentador, con voz existente y una toma de pantalla. */
function proyecto(cambios = {}) {
  const d = mkdtempSync(join(tmpdir(), 'claqueta-encargo-'));
  for (const c of ['montaje', 'prompter', 'voz/v1', 'codigo']) mkdirSync(join(d, c), { recursive: true });
  writeFileSync(join(d, 'voz/v1/toma-01.mp3'), 'x');
  writeFileSync(join(d, 'codigo/ejemplo.zip'), 'x');
  writeFileSync(join(d, 'prompter/v1.txt'), `=== TOMA 1 · Gancho · demo ===\n>> teclear: npm test\n${F1}\n${F2}\n`);
  const hoja = {
    codigo: 'V1', presentador: false, voz_existente: 'voz/v1/toma-{nn}.mp3',
    tomas: [{
      n: 1, plano: 'pantalla', texto: [F1, F2],
      acciones: [
        { tras_frase: null, accion: 'teclear', detalle: 'npm test' },
        { tras_frase: F1, tipo: 'senalar', texto: 'ok 3' },
      ],
      comprobaciones: ['en pantalla aparece «ok 3»'],
    }],
    ...(cambios.hoja ?? {}),
  };
  writeFileSync(join(d, 'montaje/v1.json'), JSON.stringify(hoja));
  const encargo = {
    version: 1, videos: { v1: {} }, presentador: false, voz: 'existente',
    entorno: { sistema: 'macos', codigo: { tipo: 'zip', origen: 'codigo/ejemplo.zip' }, preparar: ['npm ci'] },
    ...(cambios.encargo ?? {}),
  };
  if (encargo !== null) writeFileSync(join(d, 'encargo.json'), JSON.stringify(encargo));
  return d;
}
const campos = (r) => r.problemas.filter((p) => p.nivel === 'error').map((p) => p.campo);

test('un encargo completo vale', () => {
  const d = proyecto();
  const r = comprobarEncargo(d);
  assert.equal(r.ok, true, JSON.stringify(r.problemas));
  assert.deepEqual(r.videos, ['v1']);
  rmSync(d, { recursive: true });
});

test('sin encargo.json es un error', () => {
  const d = proyecto();
  rmSync(join(d, 'encargo.json'));
  const r = comprobarEncargo(d);
  assert.equal(r.ok, false);
  assert.deepEqual(campos(r), ['encargo.json']);
  rmSync(d, { recursive: true });
});

test('frases del guion que no están en la hoja', () => {
  const d = proyecto();
  writeFileSync(join(d, 'prompter/v1.txt'), `=== TOMA 1 · Gancho · demo ===\n${F1}\nUna frase nueva.\n${F2}\n`);
  const r = comprobarEncargo(d);
  assert.ok(r.problemas.some((p) => p.nivel === 'error' && /guion que no está en la hoja: «Una frase nueva/.test(p.mensaje)));
  rmSync(d, { recursive: true });
});

test('voz que no existe', () => {
  const d = proyecto();
  rmSync(join(d, 'voz/v1/toma-01.mp3'));
  assert.ok(campos(comprobarEncargo(d)).includes('voz'));
  rmSync(d, { recursive: true });
});

test('toma solo voz preparada a mano vale como voz existente', () => {
  const d = proyecto({ hoja: { voz_existente: undefined } });
  const i = join(d, 'tomas/v1/toma-01/intento-1');
  mkdirSync(i, { recursive: true });
  writeFileSync(join(i, 'voz.wav'), 'x');
  writeFileSync(join(i, 'toma.json'), '{}');
  assert.equal(comprobarEncargo(d).ok, true);
  rmSync(d, { recursive: true });
});

test('acción sin ancla, acción estructurada incompleta y tipo desconocido', () => {
  const d = proyecto({ hoja: { tomas: [{ n: 1, plano: 'pantalla', texto: [F1, F2], comprobaciones: ['x'], acciones: [
    { tras_frase: 'Una frase que no está.', accion: 'hacer', detalle: 'algo' },
    { tras_frase: F1, tipo: 'teclear' },
    { tras_frase: F2, tipo: 'bailar' },
  ] }] } });
  const r = comprobarEncargo(d);
  const m = r.problemas.filter((p) => p.nivel === 'error').map((p) => p.mensaje).join('\n');
  assert.match(m, /acción sin ancla/);
  assert.match(m, /«teclear» necesita «texto»/);
  assert.match(m, /tipo «bailar» desconocido/);
  rmSync(d, { recursive: true });
});

test('comprobaciones vacías es error; sin comprobaciones, aviso', () => {
  let d = proyecto({ hoja: { tomas: [{ n: 1, plano: 'pantalla', texto: [F1, F2], acciones: [{ tras_frase: null, accion: 'hacer', detalle: 'x' }], comprobaciones: [] }] } });
  assert.ok(campos(comprobarEncargo(d)).includes('comprobaciones'));
  rmSync(d, { recursive: true });
  d = proyecto({ hoja: { tomas: [{ n: 1, plano: 'pantalla', texto: [F1, F2], acciones: [{ tras_frase: null, accion: 'hacer', detalle: 'x' }] }] } });
  const r = comprobarEncargo(d);
  assert.equal(r.ok, true);
  assert.ok(r.problemas.some((p) => p.nivel === 'aviso' && p.campo === 'comprobaciones'));
  rmSync(d, { recursive: true });
});

test('entorno incompleto', () => {
  const d = proyecto({ encargo: { entorno: { sistema: 'linux', codigo: {}, preparar: [] } } });
  const c = campos(comprobarEncargo(d));
  for (const k of ['entorno.sistema', 'entorno.codigo', 'entorno.preparar']) assert.ok(c.includes(k), k);
  rmSync(d, { recursive: true });
});

test('presentador del encargo y de la hoja deben coincidir', () => {
  const d = proyecto({ encargo: { presentador: true } });
  assert.ok(campos(comprobarEncargo(d)).includes('presentador'));
  rmSync(d, { recursive: true });
});

test('lo del vídeo manda sobre lo general, y {video} se sustituye', () => {
  const e = encargoDeVideo({ videos: { a: { entorno: { ventana: { ancho: 1920, alto: 1080 } } } }, entorno: { preparar: ['x'] } }, 'a');
  assert.deepEqual(e.entorno.ventana, { app: 'Code', ancho: 1920, alto: 1080 });
  assert.deepEqual(e.entorno.preparar, ['x']);
  assert.equal(e.entrega.destino, 'entregas/a');
  assert.equal(vozDeToma({ voz_existente: 'voz/t-{nn}-{n}.mp3' }, { n: 3 }), 'voz/t-03-3.mp3');
});

test('CLI: código de salida y --json', () => {
  const d = proyecto();
  let r = spawnSync(process.execPath, [CLI, 'comprobar', d, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).ok, true);
  rmSync(join(d, 'voz/v1/toma-01.mp3'));
  r = spawnSync(process.execPath, [CLI, 'comprobar', d], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no existe la voz/);
  r = spawnSync(process.execPath, [CLI], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  rmSync(d, { recursive: true });
});

test('la plantilla es JSON válido y el validador la entiende', () => {
  const p = JSON.parse(readFileSync(join(RAIZ, 'skills/claqueta-producir/plantilla-encargo.json'), 'utf8'));
  assert.equal(p.version, 1);
  const e = encargoDeVideo(p, '02-primer-paso');
  assert.equal(e.entorno.codigo.ref, 'v0.2');
  assert.equal(e.entorno.codigo.tipo, 'zip');
});
