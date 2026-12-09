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
//
// Borrador antes del final: primero un borrador de muestras (<salida>/borradores/<vídeo>.mp4: una imagen cada 2 s y el
// audio final entero; con --repartido, unas 10 veces más rápido que el vídeo entero: a 540p no se ganaba nada, lo
// que cuesta es leer los clips, no el tamaño de salida) y su revisión entera (claqueta-revisar.sh: hojas de contacto, silencios y transcripción, en borradores/revision-<vídeo>).
// El final a 1080p se renderiza solo cuando el borrador está bien:
//   · si alguien lo está revisando a mano (existe <salida>/<vídeo>.revisando), cuando aparece <salida>/<vídeo>.aprobado
//     (más nuevo que el borrador);
//   · si no, en cuanto la revisión automática sale limpia (plan verificado sin avisos y ningún silencio > 1 s).
// Si se corrige algo (hoja, regiones, tema, tomas), se vuelve a hacer el borrador. Los tiempos (último trozo marcado
// como bueno → borrador → revisión → final) quedan en <salida>/<vídeo>.tiempos.json.
// Mientras se graba un vídeo (hay tomas buenas recientes, faltan otras) enciende las VM de Colab y les precarga lo
// que ya hay (claqueta-colab-calientes encender --precargar), cada 5 min como mucho.
//
//   node bin/claqueta-montar-listos.mjs --proyecto ~/claqueta/proyectos/mi-proyecto --cola ~/claqueta/cola --salida ~/claqueta/salida
//        [--video 01-1.1.20] [--escala 1] [--muestras-borrador 2] [--sin-borrador] [--simular] [--repartido]
// Con --repartido monta con claqueta-render-repartido.mjs (este PC + los de ~/claqueta/trabajadores.json + VM de Colab).
import {spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync} from 'node:fs';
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
    'muestras-borrador': {type: 'string', default: '2'},
    'sin-borrador': {type: 'boolean', default: false},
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

const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** claqueta-ajustar-montaje: deja <vídeo>.ajuste.md y <vídeo>.ajustado.json; devuelve la hoja ajustada (o null). */
const ajustar = (video) => {
  const aj = spawnSync(process.execPath, [join(AQUI, 'claqueta-ajustar-montaje.mjs'), video, '--proyecto', P, '--tomas', join(COLA, 'clips'), '--tiempos', join(COLA, 'hecho'), '--salida', SALIDA], {encoding: 'utf8'});
  log(`${video}: ajuste según lo dicho: ${aj.status === 0 ? (aj.stdout ?? '').split('\n')[0] : `falló (${(aj.stderr ?? '').trim().split('\n').at(-1)}); se monta igual`}`);
  const ajustada = join(SALIDA, `${video}.ajustado.json`);
  return aj.status === 0 && existsSync(ajustada) ? ajustada : null;
};

/** Renderiza (repartido o no) con la hoja dada; deja el informe en `informe`. */
const renderizar = (video, mp4, {hoja, escala, muestras, informe}) => {
  const args = [join(AQUI, o.repartido ? 'claqueta-render-repartido.mjs' : 'claqueta-montar.mjs'), video, '--proyecto', P, '--tomas', join(COLA, 'clips'), '--tiempos', join(COLA, 'hecho'), '--salida', mp4];
  // Se monta la hoja «según lo dicho» (anclas donde lo dijo, repeticiones quitadas); la del proyecto no se toca.
  if (hoja) args.push('--hoja', hoja);
  if (escala) args.push('--escala', escala);
  // Sin el render repartido, el borrador sale a 540p (claqueta-montar no hace muestras).
  if (muestras) args.push(...(o.repartido ? ['--muestras', muestras] : ['--escala', '0.5']));
  const r = spawnSync(process.execPath, args, {stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  const salida = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.replace(/\r/g, '\n');
  writeFileSync(`${informe}.tmp`, salida);
  renameSync(`${informe}.tmp`, informe);
  if (r.status === 0) log(`${video}: ✓ ${mp4}`);
  else log(`${video}: ✗ el montaje falló (mira ${informe})`);
  return r.status === 0;
};

/** Mientras se graba: VM de Colab encendidas y con lo ya grabado subido (como mucho cada 5 min). */
const PRECARGA_CADA_MS = 5 * 60_000;
const GRABANDO_MS = 30 * 60_000;
const precargar = (video, dirsBuenos) => {
  if (!o.repartido || o.simular) return;
  const reciente = Math.max(...dirsBuenos.map((d) => mtime(join(d, 'toma.json'))));
  if (Date.now() - reciente > GRABANDO_MS) return; // no se está grabando: nada que calentar
  const marca = join(SALIDA, '.precarga.json');
  const m = leer(marca) ?? {};
  if (m.video === video && Date.now() - Date.parse(m.cuando ?? 0) < PRECARGA_CADA_MS) return;
  writeFileSync(marca, JSON.stringify({video, cuando: new Date().toISOString()}));
  const r = spawnSync(process.execPath, [join(AQUI, 'claqueta-colab-calientes.mjs'), 'encender', '--precargar', join(COLA, 'clips', video), '--proyecto', P, '--video', video], {encoding: 'utf8', timeout: 30 * 60_000});
  log(`${video}: grabando; Colab: ${((r.stdout ?? '') + (r.stderr ?? '')).trim().split('\n').join(' · ').slice(0, 600)}`);
};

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
    // (solo cuando cambia: el temporizador pasa cada minuto)
    const memo = join(SALIDA, '.faltan.json');
    const m = leer(memo) ?? {};
    if (m[video] !== faltan.join(',')) {
      log(`${video}: faltan las tomas ${faltan.join(', ')} (con clips y tiempos); no se monta todavía`);
      writeFileSync(memo, JSON.stringify({...m, [video]: faltan.join(',')}));
    }
    precargar(video, buenos.filter(([, b]) => b).flatMap(([, b]) => b.ficheros.filter((f) => f.endsWith('toma.json')).map((f) => dirname(f))));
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
  if (o['sin-borrador']) {
    log(`${video}: todas las tomas listas; montando…`);
    if (o.simular) continue;
    const hoja = ajustar(video);
    if (!renderizar(video, mp4, {hoja, escala: o.escala, informe: join(SALIDA, `${video}.log`)})) fallos++;
    continue;
  }
  const BOR = join(SALIDA, 'borradores');
  mkdirSync(BOR, {recursive: true});
  const borrador = join(BOR, `${video}.mp4`);
  const rutaEstado = join(SALIDA, `${video}.tiempos.json`);
  let est = leer(rutaEstado) ?? {};
  const guardar = (x) => {
    est = {...est, ...x};
    writeFileSync(`${rutaEstado}.tmp`, JSON.stringify(est, null, 2));
    renameSync(`${rutaEstado}.tmp`, rutaEstado);
  };
  const ahora = () => new Date().toISOString();
  if (mtime(borrador) <= ultima) {
    // 1. Borrador a 540p y su revisión.
    log(`${video}: todas las tomas listas; borrador (una imagen cada ${o['muestras-borrador']} s y el audio)…`);
    if (o.simular) continue;
    const tomasJson = buenos.flatMap(([, b]) => b.ficheros.filter((f) => f.endsWith('toma.json')));
    // Cuándo se marcó como bueno el último trozo (la ficha se escribe al marcarlo) y cuándo llegó aquí.
    const marcado = Math.max(...tomasJson.map(mtime));
    const llegada = Math.max(...tomasJson.map((f) => statSync(f).ctimeMs));
    est = {};
    guardar({video, ultimo_bueno_marcado: new Date(marcado).toISOString(), ultimo_bueno_llegado: new Date(llegada).toISOString(), borrador_inicio: ahora()});
    const hoja = ajustar(video);
    const hojaBorrador = join(BOR, `${video}.hoja.json`);
    if (hoja) copyFileSync(hoja, hojaBorrador);
    const informe = join(BOR, `${video}.log`);
    if (!renderizar(video, borrador, {hoja: hoja ? hojaBorrador : null, muestras: o['muestras-borrador'], informe})) {
      fallos++;
      continue;
    }
    guardar({borrador_fin: ahora(), borrador_hoja: hoja ? hojaBorrador : null});
    const rev = join(BOR, `revision-${video}`);
    const rr = spawnSync('bash', [join(AQUI, 'claqueta-revisar.sh'), borrador, rev], {encoding: 'utf8'});
    const silencios = existsSync(join(rev, 'silencios.txt'))
      ? readFileSync(join(rev, 'silencios.txt'), 'utf8').split('\n').map((l) => /silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/.exec(l)).filter(Boolean).map((m) => ({fin_s: Number(m[1]), dura_s: Number(m[2])}))
      : [];
    const ver = /Verificación del plan: (\d+) error\(es\), (\d+) aviso/.exec(readFileSync(informe, 'utf8'));
    const problemas = [
      ...(rr.status === 0 ? [] : [`la revisión falló (${(rr.stderr ?? '').trim().split('\n').at(-1)})`]),
      ...(ver && Number(ver[2]) ? [`${ver[2]} aviso(s) en la verificación del plan`] : []),
      ...silencios.filter((x) => x.dura_s > 1).map((x) => `silencio de ${x.dura_s.toFixed(1)} s hacia ${fmt(x.fin_s - x.dura_s)}`),
    ];
    guardar({revision_fin: ahora(), revision: rev, revision_problemas: problemas});
    log(`${video}: borrador ✓ ${borrador} · revisión en ${rev}${problemas.length ? ` · ${problemas.length} problema(s): ${problemas.join('; ')}` : ' · limpia'}`);
  }
  // 2. ¿Está bien el borrador? Entonces, el final.
  if (o.simular) continue;
  const revisando = existsSync(join(SALIDA, `${video}.revisando`));
  const aprobado = mtime(join(SALIDA, `${video}.aprobado`)) > mtime(borrador);
  const limpio = est.revision_fin && !(est.revision_problemas ?? []).length;
  if (!(revisando ? aprobado : limpio || aprobado)) {
    const caducado = existsSync(join(SALIDA, `${video}.aprobado`)) && !aprobado;
    const motivo = caducado
      ? 'el visto bueno es anterior al borrador nuevo (cambió la hoja o una toma): hay que volver a aprobarlo'
      : revisando ? 'en revisión a mano' : 'la revisión automática encontró problemas';
    if (est.esperando !== motivo) {
      log(`${video}: el final espera (${motivo}); se lanza al aparecer ${join(SALIDA, `${video}.aprobado`)}`);
      guardar({esperando: motivo});
    }
    continue;
  }
  guardar({aprobado: aprobado ? new Date(mtime(join(SALIDA, `${video}.aprobado`))).toISOString() : est.revision_fin, aprobado_por: aprobado ? 'a mano' : 'revisión automática', esperando: null, final_inicio: ahora()});
  log(`${video}: borrador bueno (${est.aprobado_por}); final…`);
  const hojaFinal = est.borrador_hoja && existsSync(est.borrador_hoja) ? est.borrador_hoja : null;
  if (renderizar(video, mp4, {hoja: hojaFinal, escala: o.escala, informe: join(SALIDA, `${video}.log`)})) {
    guardar({final_fin: ahora()});
    const min = (Date.parse(est.final_fin) - Date.parse(est.ultimo_bueno_marcado)) / 60000;
    log(`${video}: del último trozo bueno al final: ${min.toFixed(0)} min`);
  } else fallos++;
}
process.exit(fallos ? 1 : 0);
