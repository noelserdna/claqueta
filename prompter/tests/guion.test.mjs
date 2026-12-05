import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analizarGuion, parsearGuion, normalizarPlano, textoHablado } from '../guion.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));

const GUION = `=== TOMA 1 · Gancho · cámara ===
Hola a todos.
Esto es una PRUEBA.

Segunda parte.

=== TOMA 2 · Bloque 3 · Puente · (2/4) · demo ===
>> abrir el terminal
>> teclear: ls -la + Intro
>> teclear: Crea una página web
Mirad lo que sale.
(( lee el error real de tu pantalla ))
--- SI sale A ---
Sale A… (( di las condiciones )).
--- SI sale B ---
Sale B.
--- SIGUE ---
Seguimos.
`;

test('cabecera: número, etiqueta con « · » y plano', () => {
  const [t1, t2] = parsearGuion(GUION);
  assert.equal(t1.n, 1);
  assert.equal(t1.etiqueta, 'Gancho');
  assert.equal(t1.plano, 'cámara');
  assert.equal(t2.n, 2);
  assert.equal(t2.etiqueta, 'Bloque 3 · Puente · (2/4)');
  assert.equal(t2.plano, 'demo');
});

test('frases y pausas', () => {
  const [t1] = parsearGuion(GUION);
  assert.deepEqual(t1.lineas, [
    { tipo: 'frase', texto: 'Hola a todos.' },
    { tipo: 'frase', texto: 'Esto es una PRUEBA.' },
    { tipo: 'pausa', texto: '' },
    { tipo: 'frase', texto: 'Segunda parte.' },
  ]);
  assert.deepEqual(t1.texto, ['Hola a todos.', 'Esto es una PRUEBA.', 'Segunda parte.']);
});

test('acciones, teclear, notas y variantes', () => {
  const [, t2] = parsearGuion(GUION);
  assert.deepEqual(t2.lineas.map((l) => l.tipo), [
    'accion', 'accion', 'accion', 'frase', 'nota', 'variante', 'frase', 'variante', 'frase', 'variante', 'frase',
  ]);
  assert.equal(t2.lineas[0].texto, 'abrir el terminal');
  assert.equal(t2.lineas[0].copiar, undefined);
  assert.equal(t2.lineas[1].texto, 'teclear: ls -la + Intro');
  assert.equal(t2.lineas[1].copiar, 'ls -la');
  assert.equal(t2.lineas[2].copiar, 'Crea una página web');
  assert.equal(t2.lineas[4].texto, 'lee el error real de tu pantalla');
  assert.equal(t2.lineas[5].texto, 'SI sale A');
});

test('el texto hablado no lleva acciones, notas ni cabeceras de variante', () => {
  const [, t2] = parsearGuion(GUION);
  assert.deepEqual(t2.texto, ['Mirad lo que sale.', 'Sale A….', 'Sale B.', 'Seguimos.']);
});

test('textoHablado quita las notas intercaladas', () => {
  assert.equal(textoHablado('Uno (( nota )) dos.'), 'Uno dos.');
  assert.equal(textoHablado('(( solo nota ))'), '');
});

test('plano sin tilde o en mayúsculas se acepta con aviso', () => {
  assert.equal(normalizarPlano('camara'), 'cámara');
  assert.equal(normalizarPlano('DEMO'), 'demo');
  assert.equal(normalizarPlano('otro'), null);
  const { tomas, avisos } = analizarGuion('=== TOMA 1 · Gancho · camara ===\nHola.\n');
  assert.equal(tomas[0].plano, 'cámara');
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].nivel, 'aviso');
});

test('un guion correcto no da avisos', () => {
  assert.deepEqual(analizarGuion(GUION).avisos, []);
});

test('errores de formato', () => {
  const niveles = (txt) => analizarGuion(txt).avisos.map((a) => a.nivel);
  assert.deepEqual(niveles(''), ['error']);
  assert.deepEqual(niveles('texto suelto\n=== TOMA 1 · a · demo ===\nHola.'), ['error']);
  assert.deepEqual(niveles('=== TOMA 1 · a · cine ===\nHola.'), ['error']);
  assert.deepEqual(niveles('=== TOMA uno · a · demo ===\nHola.'), ['error', 'error', 'error']);
  assert.deepEqual(niveles('=== TOMA 1 · a · demo ===\nHola.\n=== TOMA 1 · b · demo ===\nHola.'), ['error']);
  assert.deepEqual(niveles('=== TOMA 1 · a · demo ===\nHola.\n=== TOMA 3 · b · demo ===\nHola.'), ['aviso']);
  assert.deepEqual(niveles('=== TOMA 1 · a · demo ===\n'), ['error']);
  assert.deepEqual(niveles('=== TOMA 1 · a · demo ===\n>> clic\n'), ['aviso']);
  assert.deepEqual(niveles('=== TOMA 1 · a · demo ===\nHola (( sin cerrar\n'), ['aviso']);
});

test('CRLF, BOM y líneas en blanco repetidas', () => {
  const [t] = parsearGuion('﻿=== TOMA 1 · a · pantalla ===\r\n\r\nUno.\r\n\r\n\r\nDos.\r\n\r\n');
  assert.deepEqual(t.lineas.map((l) => l.tipo), ['frase', 'pausa', 'frase']);
});

test('el proyecto de ejemplo cumple el formato y usa todas las marcas', () => {
  const txt = fs.readFileSync(path.join(aqui, '../../ejemplo/prompter/01-demo.txt'), 'utf8');
  const { tomas, avisos } = analizarGuion(txt);
  assert.deepEqual(avisos, []);
  assert.equal(tomas.length, 4);
  const tipos = new Set(tomas.flatMap((t) => t.lineas.map((l) => l.tipo)));
  assert.deepEqual([...tipos].sort(), ['accion', 'frase', 'nota', 'pausa', 'variante']);
  assert.deepEqual([...new Set(tomas.map((t) => t.plano))].sort(), ['cámara', 'demo', 'pantalla']);
  assert.ok(tomas.some((t) => t.lineas.some((l) => l.copiar)));
});

// Guiones reales, si se indica una carpeta: CLAQUETA_GUIONES=/ruta/prompter node --test
test('guiones reales (opcional, CLAQUETA_GUIONES)', { skip: !process.env.CLAQUETA_GUIONES }, () => {
  const dir = process.env.CLAQUETA_GUIONES;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.txt'))) {
    let txt;
    try { txt = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; } // puede estar regenerándose
    const { tomas, avisos } = analizarGuion(txt);
    for (const a of avisos) console.log(`${f}:${a.linea} [${a.nivel}] ${a.mensaje}`);
    if (txt.trim()) assert.ok(tomas.length > 0, `${f} sin tomas`);
  }
});
