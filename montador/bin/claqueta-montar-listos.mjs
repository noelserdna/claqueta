#!/usr/bin/env node
// Monta solo los vídeos que ya están completos: todas las tomas de la hoja con su intento bueno en clips/ y su tiempos.json
// en hecho/ (o, si se grabaron por trozos, todos sus trozos buenos con su tiempos.json). Si el MP4 ya existe y nada ha cambiado desde entonces, no hace nada. Pensado para un temporizador (systemd).
// Lo que el presentador marca como bueno es bueno: el veredicto del procesador («ok», «revisar», «falsa») no frena el
// montaje; solo informa (sale en las notas del plan y en el informe de ajuste).
// Antes de montar pasa claqueta-ajustar-montaje: deja <salida>/<vídeo>.ajuste.md (lo dicho frente a la hoja) y
// <vídeo>.ajustado.json (propuesta: anclas donde lo dijo, repeticiones inmediatas quitadas) y monta esa propuesta
// (--hoja). No toca la hoja del proyecto; lo que el ajuste no resuelve solo (piezas que ya no tienen sentido, textos)
// queda en el informe para la pasada editorial a mano.
//
//   node bin/claqueta-montar-listos.mjs --proyecto ~/claqueta/proyectos/mi-proyecto --cola ~/claqueta/cola --salida ~/claqueta/salida
//        [--video 01-1.1.20] [--escala 1] [--simular] [--repartido]
// Con --repartido monta con claqueta-render-repartido.mjs (este PC + los de ~/claqueta/trabajadores.json + VM de Colab).
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const AQUI = dirname(fileURLToPath(import.meta.url));
const {values: o} = parseArgs({
  options: {
    proyecto: {type: 'string'},
    cola: {type: 'string'},
    salida: {type: 'string'},
    video: {type: 'string'},
    escala: {type: 'string'},
    simular: {type: 'boolean', default: false},
    repartido: {type: 'boolean', default: false},
  },
});
if (!o.proyecto || !o.cola || !o.salida) {
  console.error('Uso: claqueta-montar-listos.mjs --proyecto <carpeta> --cola <carpeta> --salida <carpeta> [--video <id>] [--simular]');
  process.exit(2);
}
const P = resolve(o.proyecto);
const COLA = resolve(o.cola);
const SALIDA = resolve(o.salida);
mkdirSync(SALIDA, {recursive: true});
const dos = (n) => String(n).padStart(2, '0');
const leer = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a);

/** El intento bueno de una toma: el último con estado «buena» en clips/ que tenga tiempos.json. */
const intentoBueno = (video, n) => {
  const dir = join(COLA, 'clips', video, `toma-${dos(n)}`);
  if (!existsSync(dir)) return null;
  const intentos = readdirSync(dir)
    .map((x) => /^intento-(\d+)$/.exec(x)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => b - a);
  for (const k of intentos) {
    const ficha = leer(join(dir, `intento-${k}`, 'toma.json'));
    const tiempos = join(COLA, 'hecho', video, `toma-${dos(n)}-intento-${k}`, 'tiempos.json');
    if (ficha?.estado === 'buena' && existsSync(tiempos)) return {k, tiempos, dir: join(dir, `intento-${k}`)};
  }
  return null;
};

const numeros = (dir, re) => (existsSync(dir) ? readdirSync(dir).map((x) => re.exec(x)?.[1]).filter(Boolean).map(Number).sort((a, b) => b - a) : []);
/**
 * Toma grabada por trozos (toma-NN/trozo-T/intento-K): lista si el último reparto tiene todos sus trozos «buena» con
 * tiempos.json. Devuelve los ficheros de los que depende, o null.
 */
const trozosBuenos = (video, n) => {
  const dir = join(COLA, 'clips', video, `toma-${dos(n)}`);
  const porReparto = new Map();
  for (const k of numeros(dir, /^trozo-(\d+)$/)) {
    for (const i of numeros(join(dir, `trozo-${k}`), /^intento-(\d+)$/)) {
      const ficha = leer(join(dir, `trozo-${k}`, `intento-${i}`, 'toma.json'));
      if (ficha?.estado !== 'buena' || !ficha.trozo) continue;
      const r = porReparto.get(ficha.trozo.reparto) ?? {de: ficha.trozo.de, reloj: '', trozos: new Map()};
      if (!r.trozos.has(k)) r.trozos.set(k, {i, dir: join(dir, `trozo-${k}`, `intento-${i}`)});
      if ((ficha.inicio_reloj ?? '') > r.reloj) r.reloj = ficha.inicio_reloj ?? '';
      porReparto.set(ficha.trozo.reparto, r);
    }
  }
  const completos = [...porReparto.values()].filter((r) => r.de > 1 && [...Array(r.de).keys()].every((j) => r.trozos.has(j + 1)));
  if (!completos.length) return null;
  const r = completos.sort((a, b) => (a.reloj < b.reloj ? 1 : -1))[0];
  const ficheros = [];
  for (let k = 1; k <= r.de; k++) {
    const {i, dir: d} = r.trozos.get(k);
    const tiempos = join(COLA, 'hecho', video, `toma-${dos(n)}-trozo-${k}-intento-${i}`, 'tiempos.json');
    if (!existsSync(tiempos)) return null;
    ficheros.push(tiempos, join(d, 'toma.json'));
  }
  return {ficheros};
};

/**
 * El procesador hace un proxy ligero de cada clip de cámara (camara.proxy.mp4) al llegar; con él el render va mucho
 * más rápido. Se espera a que estén todos, salvo que un clip lleve más de ESPERA_PROXY sin el suyo (entonces se monta
 * con el original). Devuelve los clips que aún esperan.
 */
const ESPERA_PROXY_MS = 30 * 60_000;
const esperanProxy = (dirs) =>
  dirs.filter((d) => {
    const mov = join(d, 'camara.mov');
    return existsSync(mov) && !existsSync(join(d, 'camara.proxy.mp4')) && Date.now() - mtime(mov) < ESPERA_PROXY_MS;
  });

const videos = o.video ? [o.video] : readdirSync(join(P, 'montaje')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
let fallos = 0;
for (const video of videos) {
  const hoja = leer(join(P, 'montaje', `${video}.json`));
  if (!hoja?.tomas?.length) continue;
  const buenos = hoja.tomas.map((t) => {
    const b = trozosBuenos(video, t.n);
    if (b) return [t.n, b];
    const e = intentoBueno(video, t.n);
    return [t.n, e && {ficheros: [e.tiempos, join(e.dir, 'toma.json')]}];
  });
  const faltan = buenos.filter(([, b]) => !b).map(([n]) => n);
  if (faltan.length === hoja.tomas.length) continue; // ni empezado
  if (faltan.length) {
    log(`${video}: faltan las tomas ${faltan.join(', ')} (con clips y tiempos); no se monta todavía`);
    continue;
  }
  const dirsBuenos = buenos.flatMap(([, b]) => b.ficheros.filter((f) => f.endsWith('toma.json')).map((f) => dirname(f)));
  const sinProxy = esperanProxy(dirsBuenos);
  if (sinProxy.length) {
    log(`${video}: esperando ${sinProxy.length} proxy(s) de cámara; se monta en cuanto estén (o en 30 min con los originales)`);
    continue;
  }
  const mp4 = join(SALIDA, `${video}.mp4`);
  const entradas = [
    join(P, 'montaje', `${video}.json`),
    join(P, 'regiones', `${video}.json`),
    join(P, 'tema.json'),
    ...buenos.flatMap(([, b]) => b.ficheros),
  ];
  // Los proxies no cuentan como cambio: un proxy nuevo de un vídeo ya montado no pide volver a montarlo (sale igual).
  const ultima = Math.max(...entradas.map(mtime));
  if (mtime(mp4) > ultima) continue; // ya montado y nada ha cambiado
  log(`${video}: todas las tomas listas; montando…`);
  if (o.simular) continue;
  const aj = spawnSync(process.execPath, [join(AQUI, 'claqueta-ajustar-montaje.mjs'), video, '--proyecto', P, '--tomas', join(COLA, 'clips'), '--tiempos', join(COLA, 'hecho'), '--salida', SALIDA], {encoding: 'utf8'});
  log(`${video}: ajuste según lo dicho: ${aj.status === 0 ? (aj.stdout ?? '').split('\n')[0] : `falló (${(aj.stderr ?? '').trim().split('\n').at(-1)}); se monta igual`}`);
  const args = [join(AQUI, o.repartido ? 'claqueta-render-repartido.mjs' : 'claqueta-montar.mjs'), video, '--proyecto', P, '--tomas', join(COLA, 'clips'), '--tiempos', join(COLA, 'hecho'), '--salida', mp4];
  // Se monta la hoja «según lo dicho» (anclas donde lo dijo, repeticiones quitadas); la del proyecto no se toca.
  const ajustada = join(SALIDA, `${video}.ajustado.json`);
  if (aj.status === 0 && existsSync(ajustada)) args.push('--hoja', ajustada);
  if (o.escala) args.push('--escala', o.escala);
  const r = spawnSync(process.execPath, args, {stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  const salida = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.replace(/\r/g, '\n');
  const informe = join(SALIDA, `${video}.log`);
  writeFileSync(`${informe}.tmp`, salida);
  renameSync(`${informe}.tmp`, informe);
  if (r.status === 0) log(`${video}: ✓ ${mp4}`);
  else {
    fallos++;
    log(`${video}: ✗ el montaje falló (mira ${informe})`);
  }
}
process.exit(fallos ? 1 : 0);
