import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsearGuion } from '../guion.mjs';
import { lineasVisibles, cortesPosibles, repartir, aLineas, describirReparto, veredictoConjunto } from '../trozos.mjs';

const GUION = `=== TOMA 1 · Larga · cámara ===
Primera frase del primer párrafo.
Segunda frase, que sigue
y termina aquí.

Segundo párrafo, una sola frase.

>> abrir: el navegador
Tercer párrafo: «una cita».
Y otra frase más.
`;
const [toma] = parsearGuion(GUION);
// Cada línea visible mide 10 px de alto (las pausas, 5).
const cajasDe = (vis) => { let y = 0; return vis.map((x) => { const h = x.l.tipo === 'pausa' ? 5 : 10; const c = { top: y, bottom: y + h }; y += h; return c; }); };

test('las acciones se ocultan si la demo ya está grabada', () => {
  assert.ok(lineasVisibles(toma.lineas).some((x) => x.l.tipo === 'accion'));
  assert.ok(!lineasVisibles(toma.lineas, true).some((x) => x.l.tipo === 'accion'));
});

test('«▸ …» en el guion es una acción, no texto hablado', () => {
  const [t] = parsearGuion('=== TOMA 1 · A · demo ===\n▸ abrir: el navegador\nHola.\n');
  assert.equal(t.lineas[0].tipo, 'accion');
  assert.deepEqual(t.texto, ['Hola.']);
});

test('nunca se corta a mitad de frase', () => {
  const vis = lineasVisibles(toma.lineas, true);
  const cortes = cortesPosibles(vis);
  const i = vis.findIndex((x) => x.l.texto === 'y termina aquí.');
  assert.equal(cortes[i], null, 'entre «que sigue» y «y termina aquí» no se corta');
  assert.equal(cortes[1], 'frase');
});

test('si cabe en una pantalla, un solo trozo', () => {
  const vis = lineasVisibles(toma.lineas, true);
  assert.equal(repartir(vis, cajasDe(vis), 1000).length, 1);
});

test('se parte por párrafos, equilibrado, y es estable', () => {
  const vis = lineasVisibles(toma.lineas, true);
  const r1 = repartir(vis, cajasDe(vis), 45);
  const r2 = repartir(vis, cajasDe(vis), 45);
  assert.deepEqual(r1, r2);
  assert.equal(r1.length, 2);
  for (const [a, b] of r1) {
    assert.notEqual(vis[a].l.tipo, 'pausa');
    assert.notEqual(vis[b - 1].l.tipo, 'pausa');
  }
  const trozos = describirReparto(toma, aLineas(vis, r1));
  assert.deepEqual(trozos.map((t) => t.frases), [[0, 3], [3, 6]]);
  assert.deepEqual(trozos[0].palabras, [0, 12]);
});

test('si no queda otra, se corta entre frases', () => {
  const vis = lineasVisibles(toma.lineas, true);
  const r = repartir(vis, cajasDe(vis), 25);
  const trozos = describirReparto(toma, aLineas(vis, r));
  for (const t of trozos) {
    const ultima = toma.texto[t.frases[1] - 1];
    assert.match(ultima, /[.»]$/);
  }
});

test('describirReparto rechaza repartos que se dejan texto fuera', () => {
  assert.throws(() => describirReparto(toma, [[0, 2]]));
  assert.throws(() => describirReparto(toma, [[0, 4], [3, 10]]));
});

test('veredicto de la toma: el peor de sus trozos', () => {
  assert.equal(veredictoConjunto(['ok', 'ok']), 'ok');
  assert.equal(veredictoConjunto(['ok', 'revisar', 'ok']), 'revisar');
  assert.equal(veredictoConjunto(['falsa', null]), 'falsa');
  assert.equal(veredictoConjunto(['ok', null]), null);
});

test('un párrafo que no cabe de ninguna manera va solo: no arrastra al resto', () => {
  const [t] = parsearGuion(`=== TOMA 1 · A · cámara ===
Primera frase.

Un párrafo larguísimo, sin punto
que no se puede cortar
por ningún sitio
porque es una sola frase.

Última frase.
`);
  const vis = lineasVisibles(t.lineas);
  const r = repartir(vis, cajasDe(vis), 25);
  assert.equal(r.length, 3);
  assert.deepEqual(describirReparto(t, aLineas(vis, r)).map((x) => x.frases), [[0, 1], [1, 5], [5, 6]]);
});

test('cada pantalla se llena: el mínimo de trozos posible, y parejos', () => {
  // 10 párrafos de una frase (10 px cada uno, 5 px de pausa entre ellos): en 45 px caben 3 por pantalla.
  const [t] = parsearGuion(`=== TOMA 1 · A · cámara ===\n${Array.from({ length: 10 }, (_, i) => `Frase número ${i + 1}.`).join('\n\n')}\n`);
  const vis = lineasVisibles(t.lineas);
  const r = repartir(vis, cajasDe(vis), 45);
  assert.equal(r.length, 4);   // ⌈10 / 3⌉
  const frases = describirReparto(t, aLineas(vis, r)).map((x) => x.frases[1] - x.frases[0]);
  assert.deepEqual([...frases].sort(), [2, 2, 3, 3]);
  for (const [a, b] of r) assert.ok(cajasDe(vis)[b - 1].bottom - cajasDe(vis)[a].top <= 45);
});
