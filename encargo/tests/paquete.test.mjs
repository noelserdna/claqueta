// node --test encargo/tests/*.test.mjs
// Importar un paquete (docs/PAQUETE.md) y entregar lo montado, con el paquete de ejemplo encargo/ejemplo-paquete/ej-hola.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compararVoz, importarPaquete, textoPortada } from '../paquete.mjs';
import { entregarVideo, tramosRapidos } from '../entrega.mjs';
import { comprobarEncargo } from '../encargo.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(RAIZ, 'bin', 'claqueta-encargo.mjs');
const EJEMPLO = join(RAIZ, 'encargo', 'ejemplo-paquete', 'ej-hola');
const V = 'ej-hola';

/** Copia del paquete de ejemplo y un proyecto vacío, en una carpeta temporal. */
function preparar() {
  const d = mkdtempSync(join(tmpdir(), 'claqueta-paquete-'));
  const paquete = join(d, 'paquete', V);
  cpSync(EJEMPLO, paquete, { recursive: true });
  const proyecto = join(d, 'proyecto');
  return { d, paquete, proyecto };
}
const hojaDe = (proyecto) => JSON.parse(readFileSync(join(proyecto, 'montaje', `${V}.json`), 'utf8'));
const leerJ = (f) => JSON.parse(readFileSync(f, 'utf8'));
const escribirJ = (f, x) => writeFileSync(f, JSON.stringify(x, null, 2));
const campos = (r) => r.errores.map((e) => e.campo);

test('importar crea guion, voces, hoja y encargo, y el encargo pasa «comprobar»', () => {
  const { d, paquete, proyecto } = preparar();
  const r = importarPaquete(paquete, proyecto);
  assert.equal(r.ok, true, JSON.stringify([r.errores, r.comprobar?.problemas]));
  assert.equal(r.comprobar.errores, 0);
  for (const f of [`prompter/${V}.txt`, `voz/${V}/toma-01.mp3`, `voz/${V}/toma-02.txt`, `montaje/${V}.json`, 'encargo.json', 'codigo/hola/LEEME.md']) assert.ok(existsSync(join(proyecto, f)), f);
  assert.equal(readFileSync(join(proyecto, 'prompter', `${V}.txt`), 'utf8'), readFileSync(join(paquete, 'guion.txt'), 'utf8'));

  const h = hojaDe(proyecto);
  assert.equal(h.presentador, false);
  assert.equal(h.pausa_max_s, null);
  assert.equal(h.voz_existente, `voz/${V}/toma-{nn}.mp3`);
  const [t1, t2] = h.tomas;
  assert.deepEqual(t1.texto, ['Hola, y bienvenidos a esta lección de prueba.', 'Vamos a ejecutar las pruebas del proyecto.', 'Y aquí veis que las TRES pasan.']);
  assert.equal(t1.plano, 'demo');
  assert.equal(t1.bloque, 'Presentación');
  assert.deepEqual(t1.acciones, [
    { tras_frase: 'Hola, y bienvenidos a esta lección de prueba.', accion: 'hacer', detalle: 'Terminal limpia en la carpeta del proyecto.' },
    { tras_frase: 'Hola, y bienvenidos a esta lección de prueba.', accion: 'teclear', detalle: 'npm test' },
    { tras_frase: 'Vamos a ejecutar las pruebas del proyecto.', tipo: 'senalar', texto: 'pass 3', en_frase: 'Y aquí veis que las TRES pasan.' },
  ]);
  assert.deepEqual(t1.comprobaciones, ['la terminal enseña «pass 3» y «fail 0»']);
  assert.match(t1.estado_antes, /terminal limpia/);
  const titulo = t1.piezas.find((p) => p.id === '1t');
  assert.equal(titulo.tipo, 'slide');
  assert.equal(titulo.texto, 'Básico · Lección 1 · Hola, pruebas');
  assert.equal(titulo.entra_en_frase, null);
  assert.equal(titulo.sin_logo, true);
  const lista = t1.piezas.find((p) => p.id === '1r');
  assert.equal(lista.entra_en_frase, 'Vamos a ejecutar las pruebas del proyecto.');
  assert.equal(lista.sin_logo, undefined);
  assert.equal(t2.plano, 'pantalla');
  assert.equal(t2.margen_final_s, 2);
  assert.deepEqual(t2.texto, ['En el LEEME tenéis el reto de la lección.', 'Nos vemos en la siguiente.']);
  assert.deepEqual(t2.acciones, [{ tras_frase: null, accion: 'hacer', detalle: 'Abrir LEEME.md del proyecto.' }]);
  const cierre = t2.piezas.find((p) => p.id === '2z');
  assert.equal(cierre.sin_logo, true);
  assert.equal(cierre.texto, 'codecrypto.academy');

  const e = leerJ(join(proyecto, 'encargo.json'));
  assert.equal(e.videos[V].voz, 'existente');
  assert.equal(e.videos[V].entorno.codigo.origen, 'codigo/hola');
  assert.deepEqual(e.videos[V].privacidad.tapar, ['usuario del sistema en rutas']);
  assert.equal(comprobarEncargo(proyecto, { video: V }).ok, true);
  rmSync(d, { recursive: true });
});

test('reimportar conserva lo grabado (clip, marcas, grabar_pantalla) y avisa de anclas que desaparecen', () => {
  const { d, paquete, proyecto } = preparar();
  assert.equal(importarPaquete(paquete, proyecto).ok, true);
  // Lo que añade la skill de grabar: una pieza con clip y marca, el cierre con su imagen y la toma cubierta por clips.
  const h = hojaDe(proyecto);
  const F3 = 'Y aquí veis que las TRES pasan.';
  h.tomas[0].piezas.push({
    id: '1a', tipo: 'captura_señalada', entra_en_frase: null, texto: null, duracion_s: null,
    clip: { fichero: `recursos/${V}/toma-01.mov`, desde: 0, hasta: 12.5, velocidad: 'ajustar', tapar: [{ region: [0, 0, 0.1, 0.1], desde: 0, hasta: 3 }] },
    pantalla: { zoom: [0, 0, 1, 1], marcas: [{ tipo: 'foco', region: [0.1, 0.8, 0.2, 0.02], en_frase: F3, duracion_s: 3 }] },
  });
  h.tomas[0].grabar_pantalla = false;
  const z = h.tomas[1].piezas.find((p) => p.id === '2z');
  Object.assign(z, { tipo: 'captura_señalada', texto: null, recurso: `recursos/${V}/cierre.png`, clip: { fichero: `recursos/${V}/cierre.png` } });
  escribirJ(join(proyecto, 'montaje', `${V}.json`), h);

  // 1) Mismo paquete: no cambia nada y se conserva todo.
  const r1 = importarPaquete(paquete, proyecto);
  assert.equal(r1.ok, true, JSON.stringify(r1.comprobar?.problemas));
  assert.deepEqual(r1.escritos, []);
  assert.deepEqual(hojaDe(proyecto), h);
  assert.equal(r1.conservado.piezas_con_clip, 2);
  assert.equal(r1.conservado.marcas, 1);
  assert.equal(r1.conservado.tapar, 1);

  // 2) El guion cambia otra frase y una comprobación: se actualiza y el clip sigue.
  writeFileSync(join(paquete, 'guion.txt'), readFileSync(join(paquete, 'guion.txt'), 'utf8').replace('Vamos a ejecutar las pruebas del proyecto.', 'Ahora ejecutamos las pruebas.'));
  writeFileSync(join(paquete, 'voz', 'toma-01.txt'), 'Hola, y bienvenidos a esta lección de prueba. Ahora ejecutamos las pruebas. Y aquí veis que las tres pasan.');
  const tj = leerJ(join(paquete, 'tomas.json'));
  tj[0].rotulos[1].en_frase = 'Ahora ejecutamos las pruebas.';
  tj[0].comprobaciones = ['la terminal enseña «pass 3»'];
  escribirJ(join(paquete, 'tomas.json'), tj);
  const r2 = importarPaquete(paquete, proyecto);
  assert.equal(r2.ok, true, JSON.stringify([r2.errores, r2.comprobar?.problemas]));
  let h2 = hojaDe(proyecto);
  assert.equal(h2.tomas[0].texto[1], 'Ahora ejecutamos las pruebas.');
  assert.deepEqual(h2.tomas[0].comprobaciones, ['la terminal enseña «pass 3»']);
  assert.equal(h2.tomas[0].grabar_pantalla, false);
  assert.deepEqual(h2.tomas[0].piezas.find((p) => p.id === '1a'), h.tomas[0].piezas.find((p) => p.id === '1a'));
  const z2 = h2.tomas[1].piezas.find((p) => p.id === '2z');
  assert.equal(z2.tipo, 'captura_señalada');
  assert.equal(z2.recurso, `recursos/${V}/cierre.png`);
  assert.equal(z2.sin_logo, true);
  assert.ok(existsSync(join(proyecto, 'montaje', '.anteriores')));

  // 3) Desaparece la frase en la que entra la marca: aviso, no se borra (y «comprobar» lo señala).
  writeFileSync(join(paquete, 'guion.txt'), readFileSync(join(paquete, 'guion.txt'), 'utf8').replace(F3, 'Y las tres pasan.'));
  writeFileSync(join(paquete, 'voz', 'toma-01.txt'), 'Hola, y bienvenidos a esta lección de prueba. Ahora ejecutamos las pruebas. Y las tres pasan.');
  tj[0].resaltar[0].en_frase = 'Y las tres pasan.';
  escribirJ(join(paquete, 'tomas.json'), tj);
  const r3 = importarPaquete(paquete, proyecto);
  assert.equal(r3.errores.length, 0);
  assert.ok(r3.avisos.some((a) => a.toma === 1 && /pantalla\.marcas\[0\]\.en_frase/.test(a.campo) && /ya no está/.test(a.mensaje)), JSON.stringify(r3.avisos));
  h2 = hojaDe(proyecto);
  assert.equal(h2.tomas[0].piezas.find((p) => p.id === '1a').pantalla.marcas[0].en_frase, F3);
  rmSync(d, { recursive: true });
});

test('errores del paquete: no se escribe nada y se dice qué falla', () => {
  const casos = [
    ['falta video.json', (p) => rmSync(join(p, 'video.json')), 'video.json'],
    ['guion y voz no coinciden', (p) => writeFileSync(join(p, 'voz', 'toma-01.txt'), 'Hola, y bienvenidos a esta lección de prueba. Ejecutamos las pruebas. Y aquí veis que las tres pasan.'), 'voz'],
    ['la voz dice más', (p) => writeFileSync(join(p, 'voz', 'toma-02.txt'), 'En el LEEME tenéis el reto de la lección. Nos vemos en la siguiente. Adiós.'), 'voz'],
    ['toma sin mp3', (p) => rmSync(join(p, 'voz', 'toma-02.mp3')), 'voz'],
    ['en_frase que no existe', (p) => { const t = leerJ(join(p, 'tomas.json')); t[0].resaltar[0].en_frase = 'Esta frase no está.'; escribirJ(join(p, 'tomas.json'), t); }, 'tomas.json[0].resaltar[0].en_frase'],
    ['entorno incompleto', (p) => escribirJ(join(p, 'entorno.json'), { entorno: { codigo: { tipo: 'zip' } }, privacidad: {} }), 'entorno.json.entorno.codigo'],
    ['falta entorno.json', (p) => rmSync(join(p, 'entorno.json')), 'entorno.json'],
    ['toma de tomas.json que no está en el guion', (p) => { const t = leerJ(join(p, 'tomas.json')); t.push({ n: 7, bloque: 'x' }); escribirJ(join(p, 'tomas.json'), t); }, 'tomas.json[2]'],
    ['rótulo de tipo desconocido', (p) => { const t = leerJ(join(p, 'tomas.json')); t[1].rotulos[0].tipo = 'banner'; escribirJ(join(p, 'tomas.json'), t); }, 'tomas.json[1].rotulos[0].tipo'],
  ];
  for (const [nombre, romper, campo] of casos) {
    const { d, paquete, proyecto } = preparar();
    romper(paquete);
    const r = importarPaquete(paquete, proyecto);
    assert.equal(r.ok, false, nombre);
    assert.ok(campos(r).includes(campo), `${nombre}: ${JSON.stringify(r.errores)}`);
    assert.equal(existsSync(proyecto), false, `${nombre}: no debería escribir nada`);
    rmSync(d, { recursive: true });
  }
  // El mensaje del desacuerdo dice la frase.
  const { d, paquete, proyecto } = preparar();
  writeFileSync(join(paquete, 'voz', 'toma-01.txt'), 'Hola, y bienvenidos a esta lección de prueba. Ejecutamos las pruebas. Y aquí veis que las tres pasan.');
  const r = importarPaquete(paquete, proyecto);
  assert.match(r.errores[0].mensaje, /frase 2 del guion no coincide con voz\/toma-01\.txt/);
  rmSync(d, { recursive: true });
});

test('compararVoz: sin mayúsculas ni espacios de más, y dice dónde falla', () => {
  assert.equal(compararVoz(['Hola BIEN.', 'Adiós.'], 'hola bien.\n\n  Adiós.'), null);
  assert.deepEqual(compararVoz(['Hola.', 'Adiós.'], 'Hola. Hasta luego.').frase, 2);
  assert.ok(compararVoz(['Hola.'], 'Hola. Y más.').sobra);
  assert.equal(textoPortada({ nivel: 'Avanzado', leccion: 1, titulo: 'Diseño' }), 'Avanzado · Lección 1 · Diseño');
  assert.equal(textoPortada({ nivel: 'Básico', titulo: 'Diseño' }), 'Básico · Diseño');
});

/** Salida del montador de mentira: MP4 (bytes), textos web y plan. */
function salidaMontador(dir, plan) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${V}.mp4`), 'mp4');
  writeFileSync(join(dir, `${V}.vtt`), 'WEBVTT\n');
  writeFileSync(join(dir, `${V}.capitulos.json`), '[]');
  writeFileSync(join(dir, `${V}.capitulos.vtt`), 'WEBVTT\n');
  escribirJ(join(dir, `${V}.plan.json`), { version: 1, video: V, fps: 30, duracion_s: 42, segmentos: [], avisos: [], verificacion: { errores: 0, avisos: 0, incidencias: [] }, ...plan });
}

test('entregar: entrega.json, informe, versiones anteriores y estado', () => {
  const { d, paquete, proyecto } = preparar();
  importarPaquete(paquete, proyecto);
  const salida = join(d, 'salida');
  salidaMontador(salida, {});
  const r = entregarVideo(proyecto, V, { desde: salida });
  const dest = join(proyecto, 'entregas', V);
  const e = leerJ(join(dest, 'entrega.json'));
  assert.equal(e.estado, 'ok', JSON.stringify(e.avisos));
  assert.equal(r.estado, 'ok');
  assert.equal(e.video, V);
  assert.deepEqual(e.ficheros, { mp4: `${V}.mp4`, vtt: `${V}.vtt`, capitulos_json: `${V}.capitulos.json`, capitulos_vtt: `${V}.capitulos.vtt`, informe_md: `${V}.informe.md`, plan: `${V}.plan.json` });
  for (const f of Object.values(e.ficheros)) assert.ok(existsSync(join(dest, f)), f);
  assert.equal(e.duracion_s, 42);
  assert.deepEqual(e.avisos, []);
  assert.match(readFileSync(join(dest, `${V}.informe.md`), 'utf8'), /Estado\*\*: ok/);

  // Segunda entrega, con avisos de la verificación: la anterior va a v1/ y el estado es «revisar».
  salidaMontador(salida, { verificacion: { errores: 0, avisos: 1, incidencias: [{ nivel: 'aviso', regla: 'solape', toma: 1, t_s: 3.2, dura_s: 1, mensaje: 'dos textos se pisan' }] } });
  const r2 = entregarVideo(proyecto, V, { desde: salida });
  assert.equal(r2.estado, 'revisar');
  assert.equal(r2.anterior, 'v1');
  assert.ok(existsSync(join(dest, 'v1', 'entrega.json')));
  assert.ok(existsSync(join(dest, 'v1', `${V}.mp4`)));
  assert.match(r2.avisos[0], /solape/);

  // Tramo a ×4 fuera de las esperas: «revisar»; dentro de un `acelerar` de la pieza, no.
  const plan = { segmentos: [{ toma: 1, piezas: [{ id: '1a', pantalla: { tramos: [{ desde: 0, duracion: 30, origen_s: 10, factor: 4 }] } }] }], fps: 30 };
  assert.equal(tramosRapidos(plan, { tomas: [{ n: 1, piezas: [{ id: '1a' }] }] }).length, 1);
  assert.equal(tramosRapidos(plan, { tomas: [{ n: 1, piezas: [{ id: '1a', clip: { acelerar: [{ desde: 9.5, hasta: 14.5, velocidad: 4 }] } }] }] }).length, 0);
  salidaMontador(salida, plan);
  assert.equal(entregarVideo(proyecto, V, { desde: salida }).estado, 'revisar');

  // Sin MP4: «fallo» y la orden sale con 1.
  rmSync(join(salida, `${V}.mp4`));
  salidaMontador(join(d, 'vacia'), {});
  rmSync(join(d, 'vacia', `${V}.mp4`));
  const c = spawnSync(process.execPath, [CLI, 'entregar', proyecto, V, '--desde', join(d, 'vacia'), '--json'], { encoding: 'utf8' });
  assert.equal(c.status, 1, c.stderr);
  assert.equal(JSON.parse(c.stdout).estado, 'fallo');
  assert.equal(leerJ(join(dest, 'entrega.json')).estado, 'fallo');
  assert.ok(existsSync(join(dest, 'v3')));
  rmSync(d, { recursive: true });
});

test('la orden importar: --json, 0 si vale y 1 si el paquete está mal', () => {
  const { d, paquete, proyecto } = preparar();
  const ok = spawnSync(process.execPath, [CLI, 'importar', paquete, proyecto, '--json'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const j = JSON.parse(ok.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.comprobar.ok, true);
  rmSync(join(paquete, 'voz', 'toma-01.txt'));
  const mal = spawnSync(process.execPath, [CLI, 'importar', paquete, join(d, 'otro'), '--json'], { encoding: 'utf8' });
  assert.equal(mal.status, 1);
  assert.equal(JSON.parse(mal.stdout).errores[0].campo, 'voz');
  assert.equal(spawnSync(process.execPath, [CLI, 'importar', paquete], { encoding: 'utf8' }).status, 2);
  rmSync(d, { recursive: true });
});
