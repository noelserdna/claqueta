#!/usr/bin/env node
// Claqueta · prompter. Servidor local sin dependencias (docs/CONTRATO.md).
//   node prompter/servidor.mjs --proyecto <carpeta> --tomas <carpeta>
//        [--compartida <carpeta>] [--pc <destino rsync>] [--grabador <ejecutable>] [--puerto 4700] [--simulado] [--red]
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { analizarGuion } from './guion.mjs';
import { crearSincro } from './sincro.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(AQUI, 'web');

// ───────────────────────── argumentos ─────────────────────────
const USO = `Uso: node prompter/servidor.mjs --proyecto <carpeta> --tomas <carpeta>
         [--compartida <carpeta>] [--pc <destino rsync, p. ej. usuario@host:~/claqueta/cola>]
         [--grabador <ejecutable>] [--puerto 4700] [--simulado] [--red]`;
let args;
try {
  args = parseArgs({
    options: {
      proyecto: { type: 'string' }, tomas: { type: 'string' }, compartida: { type: 'string' }, pc: { type: 'string' },
      grabador: { type: 'string' }, puerto: { type: 'string', default: '4700' },
      simulado: { type: 'boolean', default: false }, red: { type: 'boolean', default: false },
      ayuda: { type: 'boolean', short: 'h', default: false },
    },
  }).values;
} catch (e) {
  console.error(`${e.message}\n${USO}`);
  process.exit(2);
}
if (args.ayuda) { console.log(USO); process.exit(0); }
if (!args.proyecto || !args.tomas) { console.error(`Faltan --proyecto y --tomas.\n${USO}`); process.exit(2); }

const PROYECTO = path.resolve(args.proyecto);
const TOMAS = path.resolve(args.tomas);
const PC = args.pc || null;
// Con --pc hace falta una carpeta compartida local: si no se da, vive junto a las tomas.
const COMPARTIDA = args.compartida ? path.resolve(args.compartida) : (PC ? path.join(TOMAS, '_compartida') : null);
const PUERTO = Number(args.puerto);
const DIR_GUIONES = path.join(PROYECTO, 'prompter');
if (!fs.existsSync(DIR_GUIONES)) { console.error(`No existe ${DIR_GUIONES}: el proyecto debe tener una carpeta prompter/ con los .txt.`); process.exit(2); }
if (!Number.isInteger(PUERTO) || PUERTO < 1 || PUERTO > 65535) { console.error('--puerto no válido'); process.exit(2); }
fs.mkdirSync(TOMAS, { recursive: true });

const GRABADOR_POR_DEFECTO = path.resolve(AQUI, '../grabador/.build/release/claqueta-grabador');
let SIMULADO = args.simulado;
let motivoSimulado = SIMULADO ? 'se ha pedido con --simulado' : null;
let RUTA_GRABADOR = args.grabador ? path.resolve(args.grabador) : GRABADOR_POR_DEFECTO;
if (!SIMULADO && !args.grabador && !fs.existsSync(GRABADOR_POR_DEFECTO)) {
  SIMULADO = true;
  motivoSimulado = 'no se ha pasado --grabador y no existe grabador/.build/release/claqueta-grabador';
}
const HAY_FFMPEG = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;

// ───────────────────────── utilidades ─────────────────────────
const dos = (n) => String(n).padStart(2, '0');
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

function relojISO(d = new Date()) {
  const p = (n, l = 2) => String(Math.abs(n)).padStart(l, '0');
  const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${o < 0 ? '-' : '+'}${p(Math.floor(Math.abs(o) / 60))}:${p(Math.abs(o) % 60)}`;
}
function leerJSON(fichero) {
  try { return JSON.parse(fs.readFileSync(fichero, 'utf8')); } catch { return null; }
}
/** Escritura atómica: nombre .tmp y renombrado. */
function escribirJSON(fichero, obj) {
  const tmp = `${fichero}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, fichero);
}
class ErrorHTTP extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}

// ───────────────────────── configuración ─────────────────────────
const FICHERO_CONFIG = path.join(TOMAS, 'claqueta.config.json');
const CONFIG_BASE = {
  camara: null, micro: null,            // null = el dispositivo marcado «defecto»
  ventana_app: null, ventana_titulo: null, // la ventana se recuerda por app y título (el id cambia)
  fps: 30, cuenta_atras_s: 3,
  auto_avance: false,                   // al parar, marcar buena y pasar a la siguiente
  borrar_descartadas: true,             // al salir del vídeo, borrar los ficheros de los intentos descartados
  bwlimit_kbps: 20000,                  // límite de subida de clips (KB/s; 0 = sin límite)
};
let config = { ...CONFIG_BASE, ...(leerJSON(FICHERO_CONFIG) ?? {}) };

function guardarConfig(nueva) {
  const c = { ...config };
  const numero = (clave, min, max, entero) => {
    if (!(clave in nueva)) return;
    const n = Number(nueva[clave]);
    if (!Number.isFinite(n) || n < min || n > max) throw new ErrorHTTP(400, `${clave} debe estar entre ${min} y ${max}`);
    c[clave] = entero ? Math.round(n) : n;
  };
  for (const k of ['camara', 'micro', 'ventana_app', 'ventana_titulo']) if (k in nueva) c[k] = nueva[k] ? String(nueva[k]) : null;
  for (const k of ['auto_avance', 'borrar_descartadas']) if (k in nueva) c[k] = nueva[k] === true;
  numero('fps', 1, 240, false);
  numero('cuenta_atras_s', 0, 30, true);
  numero('bwlimit_kbps', 0, 1_000_000, true);
  delete c.ventana; delete c.ventana_nombre; // de versiones anteriores
  config = c;
  escribirJSON(FICHERO_CONFIG, config);
}

// ───────────────────────── guiones y tomas en disco ─────────────────────────
const cacheGuiones = new Map(); // id → {mtimeMs, guion}

function idsVideos() {
  try {
    return fs.readdirSync(DIR_GUIONES).filter((f) => f.endsWith('.txt') && !f.startsWith('.')).map((f) => f.slice(0, -4))
      .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  } catch { return []; }
}
/** Guion analizado de un vídeo; el id solo vale si corresponde a un .txt que existe. */
function guionDe(id) {
  if (typeof id !== 'string' || !idsVideos().includes(id)) throw new ErrorHTTP(404, `no existe el vídeo «${id}»`);
  const fichero = path.join(DIR_GUIONES, `${id}.txt`);
  const { mtimeMs } = fs.statSync(fichero);
  const c = cacheGuiones.get(id);
  if (c && c.mtimeMs === mtimeMs) return c.guion;
  const guion = analizarGuion(fs.readFileSync(fichero, 'utf8'));
  cacheGuiones.set(id, { mtimeMs, guion });
  return guion;
}
/** ¿Se graba la pantalla en esta toma? No en plano «cámara», ni si la hoja de montaje dice `"grabar_pantalla": false`
 *  (lo de pantalla sale de clips ya grabados: se graba solo cámara y voz y no se pide ventana). */
const cacheMontajes = new Map(); // id → {mtimeMs, tomas: Map<n, grabar_pantalla>}
function grabaPantalla(video, toma) {
  if (toma.plano === 'cámara') return false;
  const fichero = path.join(PROYECTO, 'montaje', `${video}.json`);
  let st;
  try { st = fs.statSync(fichero); } catch { return true; }
  let c = cacheMontajes.get(video);
  if (!c || c.mtimeMs !== st.mtimeMs) {
    const hoja = leerJSON(fichero);
    c = { mtimeMs: st.mtimeMs, tomas: new Map((hoja?.tomas ?? []).map((t) => [Number(t.n), t.grabar_pantalla])) };
    cacheMontajes.set(video, c);
  }
  return c.tomas.get(toma.n) !== false;
}
function tomaDe(video, n) {
  const toma = guionDe(video).tomas.find((t) => t.n === Number(n));
  if (!toma) throw new ErrorHTTP(404, `el vídeo «${video}» no tiene toma ${n}`);
  return toma;
}
const dirToma = (video, n) => path.join(TOMAS, video, `toma-${dos(n)}`);
const dirIntento = (video, n, k) => path.join(dirToma(video, n), `intento-${k}`);
const nombreCola = (n, k) => `toma-${dos(n)}-intento-${k}`;

/** Intentos que hay en disco de una toma, ordenados; cada uno con su ficha (o null). */
function intentosDe(video, n) {
  let nombres = [];
  try { nombres = fs.readdirSync(dirToma(video, n)); } catch { return []; }
  return nombres.map((x) => /^intento-(\d+)$/.exec(x)).filter(Boolean)
    .map((m) => ({ k: Number(m[1]), dir: dirIntento(video, n, Number(m[1])) }))
    .sort((a, b) => a.k - b.k)
    .map((i) => ({ ...i, ficha: leerJSON(path.join(i.dir, 'toma.json')) }));
}
const siguienteIntento = (video, n) => (intentosDe(video, n).at(-1)?.k ?? 0) + 1;

function textoError(e) {
  const m = e?.mensaje ?? e?.error ?? e?.message ?? '';
  return `el PC no pudo procesar la toma${m ? `: ${String(m).slice(0, 160)}` : ''}`;
}
function veredictoDe(video, n, k) {
  if (!COMPARTIDA) return null;
  const dir = path.join(COMPARTIDA, 'hecho', video, nombreCola(n, k));
  const t = leerJSON(path.join(dir, 'tiempos.json'));
  if (t) return { veredicto: t.veredicto ?? null, diff: t.diff ?? null };
  // El procesador deja error.json cuando no ha podido con la toma.
  const e = leerJSON(path.join(dir, 'error.json'));
  if (e) return { veredicto: 'error', diff: null, error: textoError(e) };
  return null;
}

/** Frase corta con lo que encontró el procesador: «falta “y nadie le miraba” · dijiste “modelos” por “modelo”». */
function resumenDiff(diff) {
  if (!diff) return null;
  if (typeof diff === 'string') return diff;
  if (!Array.isArray(diff) || !diff.length) return null;
  const grupos = [];
  for (const d of diff) {
    const ult = grupos.at(-1);
    if (ult && ult.op === d.op && d.op !== 'sub') { ult.guion.push(d.guion); ult.dicho.push(d.dicho); } else grupos.push({ op: d.op, guion: [d.guion], dicho: [d.dicho] });
  }
  const une = (l) => l.filter(Boolean).join(' ');
  const frases = grupos.map((g) => (g.op === 'omi' ? `falta “${une(g.guion)}”` : g.op === 'ins' ? `sobra “${une(g.dicho)}”` : `dijiste “${une(g.dicho)}” por “${une(g.guion)}”`));
  return frases.slice(0, 2).join(' · ') + (frases.length > 2 ? ` · y ${frases.length - 2} más` : '');
}

/** Estado de una toma para el tablero. */
function resumenToma(video, n) {
  const intentos = intentosDe(video, n);
  const conFicha = intentos.filter((i) => i.ficha);
  const buena = conFicha.findLast((i) => i.ficha.estado === 'buena');
  const ref = buena ?? conFicha.at(-1) ?? null;
  const v = ref ? veredictoDe(video, n, ref.k) : null;
  return {
    estado: ref ? ref.ficha.estado : 'sin grabar',
    intentos: intentos.length,
    intento: ref?.k ?? null,
    duracion_s: ref?.ficha.duracion_s ?? null,
    incompleta: ref?.ficha.incompleta === true,
    veredicto: v?.veredicto ?? ref?.ficha.veredicto ?? null,
    diff: v?.diff ?? null,
    diff_resumen: v?.error ?? resumenDiff(v?.diff),
    clips: !buena ? null : buena.ficha.clips?.liberado ? 'liberado' : buena.ficha.clips?.verificado ? 'subido' : 'pendiente',
    siguiente_intento: (intentos.at(-1)?.k ?? 0) + 1,
  };
}

function tituloDe(id) {
  const t = leerJSON(path.join(PROYECTO, 'montaje', `${id}.json`))?.titulo;
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}
/** Todos los intentos buenos que hay en disco (para subir clips y liberar espacio). */
function buenasEnDisco() {
  const lista = [];
  for (const video of idsVideos()) {
    if (!fs.existsSync(path.join(TOMAS, video))) continue;
    let tomas = [];
    try { tomas = guionDe(video).tomas; } catch { continue; }
    for (const t of tomas) for (const i of intentosDe(video, t.n)) if (i.ficha?.estado === 'buena') lista.push({ video, toma: t.n, intento: i.k, dir: i.dir, ficha: i.ficha });
  }
  return lista;
}
/** Borra los ficheros de los intentos descartados de un vídeo (queda toma.json). */
function limpiarDescartadas(video) {
  const r = { intentos: 0, bytes: 0 };
  if (!config.borrar_descartadas || sesion?.grabando) return r;
  for (const t of guionDe(video).tomas) {
    for (const i of intentosDe(video, t.n)) {
      if (i.ficha?.estado !== 'descartada' || i.ficha.borrada) continue;
      for (const f of fs.readdirSync(i.dir, { withFileTypes: true })) {
        if (!f.isFile() || f.name === 'toma.json') continue;
        const fichero = path.join(i.dir, f.name);
        r.bytes += fs.statSync(fichero).size;
        fs.unlinkSync(fichero);
      }
      escribirJSON(path.join(i.dir, 'toma.json'), { ...i.ficha, borrada: new Date().toISOString() });
      r.intentos += 1;
    }
  }
  if (r.intentos) { log(`limpieza ${video}: ${r.intentos} intentos descartados, ${(r.bytes / 1e6).toFixed(1)} MB`); medirDisco(); }
  return r;
}
let discoLibreGB = null;
function medirDisco() {
  let gb = null;
  try { const d = fs.statfsSync(TOMAS); gb = Math.round((d.bavail * d.bsize) / 1e8) / 10; } catch { /* sin dato */ }
  if (gb !== discoLibreGB) { discoLibreGB = gb; emitirEstado(); }
}

function listaVideos() {
  return idsVideos().map((id) => {
    try {
      const g = guionDe(id);
      const buenas = g.tomas.filter((t) => resumenToma(id, t.n).estado === 'buena').length;
      return { id, titulo: tituloDe(id), tomas: g.tomas.length, buenas, avisos: g.avisos.length };
    } catch (e) {
      return { id, tomas: 0, buenas: 0, avisos: 1, error: e.message };
    }
  });
}
function detalleVideo(id) {
  const g = guionDe(id);
  return {
    id,
    titulo: tituloDe(id),
    avisos: g.avisos,
    hoja: fs.existsSync(path.join(PROYECTO, 'hojas-grabacion', `${id}.md`)),
    tomas: g.tomas.map((t) => ({ ...t, graba_pantalla: grabaPantalla(id, t), ...resumenToma(id, t.n) })),
  };
}

// ───────────────────────── sucesos hacia el navegador (SSE) ─────────────────────────
const clientes = new Set();
function emitir(tipo, datos = {}) {
  const trama = `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`;
  for (const res of clientes) res.write(trama);
}

// Miniatura de la cámara (MJPEG): el grabador la produce solo mientras hay alguien mirando.
const MINIATURA_FPS = 8;
const clientesMjpeg = new Set();
let ultimaMiniatura = null;   // { jpeg: Buffer, t: ms }
const LIMITE_MJPEG = 'claqueta-miniatura';
function enviarMiniatura(res, jpeg) {
  if (res.writableLength > 256 * 1024) return;   // cliente lento: se salta el fotograma
  res.write(`--${LIMITE_MJPEG}\r\ncontent-type: image/jpeg\r\ncontent-length: ${jpeg.length}\r\n\r\n`);
  res.write(jpeg);
  res.write('\r\n');
}
const admiteMiniatura = () => {
  const [ma, mi] = String(G.version ?? '').split(/[.-]/).map(Number);
  return ma > 0 || mi >= 2;
};
let miniaturaPedida = null;
/** Enciende o apaga la miniatura en el grabador según haya clientes mirando. */
function pedirMiniatura(forzar = false) {
  if (!G.listo || !admiteMiniatura()) return;
  const fps = clientesMjpeg.size ? MINIATURA_FPS : 0;
  if (!forzar && fps === miniaturaPedida) return;
  try { ordenar({ cmd: 'miniatura', fps }); miniaturaPedida = fps; } catch { /* se pedirá al arrancar */ }
}
const avisar = (mensaje, nivel = 'aviso') => { log(`[${nivel}] ${mensaje}`); emitir('aviso', { nivel, mensaje }); };

// ───────────────────────── estado de la sesión ─────────────────────────
let sesion = null;   // { video, toma, intento, grabando, inicio_ms }
let enCurso = null;  // { dir, ficha, t0 } mientras se graba
let fallo = null;    // { codigo, mensaje, ayuda } visible en pantalla hasta que se reintenta
let D = null;              // dispositivos que dice el grabador: { camaras, micros }
let ventanaSesion = null;  // ventana elegida: { id, app, titulo, … }
let ultimasVentanas = [];
let pideVentana = false;   // la toma necesita ventana y no hay ninguna elegida que siga abierta
let sincro = null;

const G = { proc: null, vivo: false, listo: false, version: null, preparado: null, preparando: false, muertes: [], stderr: [], cerrando: false };

function estadoPublico() {
  return {
    proyecto: PROYECTO, tomas: TOMAS, compartida: COMPARTIDA,
    simulado: SIMULADO, motivo_simulado: motivoSimulado, ffmpeg: HAY_FFMPEG,
    grabador: { vivo: G.vivo, listo: G.listo, version: G.version, preparado: G.preparado, miniatura: G.listo && admiteMiniatura() },
    sesion, error: fallo, config,
    pide_ventana: pideVentana, ventana: ventanaSesion,
    sincro: sincro?.estado ?? null, disco_libre_gb: discoLibreGB,
  };
}
const emitirEstado = () => emitir('estado', estadoPublico());

const AYUDAS = {
  permiso_camara: 'Abre Ajustes del Sistema › Privacidad y seguridad › Cámara y activa el permiso para claqueta-grabador (o para la app de terminal desde la que lo arrancas). Después pulsa Reintentar.',
  permiso_micro: 'Abre Ajustes del Sistema › Privacidad y seguridad › Micrófono y activa el permiso para claqueta-grabador (o para la app de terminal desde la que lo arrancas). Después pulsa Reintentar.',
  permiso_pantalla: 'Abre Ajustes del Sistema › Privacidad y seguridad › Grabación de pantalla y audio del sistema y activa el permiso para claqueta-grabador (o para la app de terminal). macOS puede pedir cerrar y volver a abrir el terminal. Después pulsa Reintentar.',
  sin_dispositivo: 'No se encuentra la cámara o el micrófono elegidos. Comprueba que están conectados y elígelos de nuevo en Ajustes (tecla A).',
  ventana_cerrada: 'La ventana que se iba a grabar ya no existe. Ábrela de nuevo y elígela en Ajustes (tecla A).',
  disco: 'No se ha podido escribir en el disco. Comprueba el espacio libre y los permisos de la carpeta de tomas.',
  interno: 'Fallo interno del grabador. Pulsa Reintentar; si se repite, mira la salida de error en el terminal del servidor.',
  grabador_muerto: 'El grabador se ha cerrado. Lo ya grabado sigue en la carpeta de tomas. Pulsa Reintentar para arrancarlo otra vez.',
  grabador_no_arranca: 'No se ha podido arrancar el grabador. Comprueba la ruta de --grabador o arranca con --simulado.',
};
function ponerFallo(codigo, mensaje) {
  fallo = { codigo, mensaje, ayuda: AYUDAS[codigo] ?? AYUDAS.interno };
  log(`[error] ${codigo}: ${mensaje}`);
  emitirEstado();
}

// ───────────────────────── grabador (proceso hijo, líneas JSON) ─────────────────────────
const esperas = new Map(); // ev → [{resolve, reject, timer}]

function esperar(ev, ms) {
  return new Promise((resolve, reject) => {
    const e = { resolve, reject };
    e.timer = setTimeout(() => {
      const l = esperas.get(ev) ?? [];
      l.splice(l.indexOf(e), 1);
      reject(new ErrorHTTP(504, `el grabador no ha respondido «${ev}» en ${ms / 1000} s`));
    }, ms);
    if (!esperas.has(ev)) esperas.set(ev, []);
    esperas.get(ev).push(e);
  });
}
function resolverEsperas(ev, datos) {
  for (const e of esperas.get(ev) ?? []) { clearTimeout(e.timer); e.resolve(datos); }
  esperas.delete(ev);
}
function rechazarEsperas(error) {
  for (const l of esperas.values()) for (const e of l) { clearTimeout(e.timer); e.reject(error); }
  esperas.clear();
}
function ordenar(obj) {
  if (!G.vivo || !G.proc?.stdin.writable) throw new ErrorHTTP(503, 'el grabador no está en marcha');
  G.proc.stdin.write(JSON.stringify(obj) + '\n');
}
/** Manda una orden y espera el suceso de respuesta. */
function pedir(obj, ev, ms) {
  const p = esperar(ev, ms);
  try { ordenar(obj); } catch (e) { resolverEsperas(ev, null); p.catch(() => {}); throw e; }
  return p;
}

function arrancarGrabador() {
  if (G.vivo || G.cerrando) return;
  const [cmd, argv] = SIMULADO ? [process.execPath, [path.join(AQUI, 'grabador-simulado.mjs')]] : [RUTA_GRABADOR, []];
  log(`grabador: arrancando ${SIMULADO ? '(simulado)' : RUTA_GRABADOR}`);
  let proc;
  try {
    proc = spawn(cmd, argv, { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    return ponerFallo('grabador_no_arranca', e.message);
  }
  G.proc = proc; G.vivo = true; G.listo = false; G.preparado = null; G.stderr = [];
  proc.stdin.on('error', () => {});
  readline.createInterface({ input: proc.stdout }).on('line', (l) => {
    if (!l.trim()) return;
    let s;
    try { s = JSON.parse(l); } catch { return log(`grabador (línea no JSON): ${l}`); }
    if (proc === G.proc) suceso(s);
  });
  readline.createInterface({ input: proc.stderr }).on('line', (l) => {
    G.stderr.push(l); if (G.stderr.length > 20) G.stderr.shift();
    log(`grabador: ${l}`);
  });
  let cerrado = false;
  const alCerrar = (porque, noArranca) => {
    if (cerrado || proc !== G.proc) return;
    cerrado = true;
    G.vivo = false; G.listo = false; G.preparado = null; G.preparando = false;
    rechazarEsperas(new ErrorHTTP(503, 'el grabador se ha cerrado'));
    if (G.cerrando) return;
    const grababa = Boolean(enCurso);
    if (grababa) finalizar(null, 'el grabador se cerró durante la grabación');
    const cola = G.stderr.slice(-3).join(' · ');
    ponerFallo(noArranca ? 'grabador_no_arranca' : 'grabador_muerto',
      `${porque}${grababa ? ' La toma en curso se ha guardado como incompleta.' : ''}${cola ? ` Últimas líneas: ${cola}` : ''}`);
    // Se vuelve a arrancar solo, salvo que muera una y otra vez.
    const ahora = Date.now();
    G.muertes = G.muertes.filter((t) => ahora - t < 30_000);
    G.muertes.push(ahora);
    if (!noArranca && G.muertes.length <= 3) setTimeout(arrancarGrabador, 1000);
  };
  proc.on('error', (e) => alCerrar(`No se pudo ejecutar el grabador: ${e.message}.`, true));
  proc.on('exit', (code, signal) => alCerrar(`El grabador se ha cerrado (${signal ? `señal ${signal}` : `código ${code}`}).`, false));
}

/** El dispositivo configurado si sigue conectado; si no, el marcado «defecto». */
const elegido = (lista, id) => (lista.find((x) => x.id === id) ?? lista.find((x) => x.defecto) ?? lista[0])?.id ?? null;
const necesitaVentana = () => Boolean(sesion && sesion.pantalla);

function preparar() {
  if (!G.listo || !D) return;
  try {
    ordenar({
      cmd: 'preparar',
      camara: elegido(D.camaras, config.camara),
      micro: elegido(D.micros, config.micro),
      ventana: necesitaVentana() ? (ventanaSesion?.id ?? null) : null, // en plano «cámara» no se captura pantalla
      fps: config.fps,
    });
    G.preparando = true;
  } catch { /* se preparará al volver a arrancar */ }
}

/** Busca entre las ventanas abiertas la recordada (misma app y título; o la única de esa app). */
async function resolverVentana() {
  const r = await pedir({ cmd: 'ventanas' }, 'ventanas', 8000);
  ultimasVentanas = r?.ventanas ?? [];
  if (!config.ventana_app) return null;
  const deApp = ultimasVentanas.filter((v) => v.app === config.ventana_app);
  return deApp.find((v) => v.titulo === config.ventana_titulo) ?? (deApp.length === 1 ? deApp[0] : null);
}
async function listarVentanas() {
  if (!G.listo) throw new ErrorHTTP(503, 'el grabador no está listo');
  const r = await pedir({ cmd: 'ventanas' }, 'ventanas', 8000);
  ultimasVentanas = r?.ventanas ?? [];
  return { ventanas: ultimasVentanas, elegida: ventanaSesion, recordada: { app: config.ventana_app, titulo: config.ventana_titulo } };
}
function elegirVentana(id) {
  if (sesion?.grabando) throw new ErrorHTTP(409, 'no se puede cambiar de ventana mientras se graba');
  const v = ultimasVentanas.find((x) => x.id === Number(id));
  if (!v) throw new ErrorHTTP(404, 'esa ventana ya no está en la lista');
  guardarConfig({ ventana_app: v.app, ventana_titulo: v.titulo });
  ventanaSesion = v;
  pideVentana = false;
  log(`ventana: ${v.app} — ${v.titulo}`);
  preparar();
  emitirEstado();
  return v;
}

function suceso(s) {
  switch (s.ev) {
    case 'listo':
      G.listo = true; G.version = s.version ?? null;
      log(`grabador: listo (versión ${G.version})`);
      pedirMiniatura(true);
      if (fallo?.codigo === 'grabador_muerto') {
        avisar(`El grabador se cerró y se ha vuelto a arrancar. ${fallo.mensaje}`);
        fallo = null;
      }
      pedir({ cmd: 'dispositivos' }, 'dispositivos', 8000)
        .then((d) => { D = { camaras: d?.camaras ?? [], micros: d?.micros ?? [] }; })
        .catch(() => { D ??= { camaras: [], micros: [] }; })
        // Se prepara ya (sin ventana) aunque no se haya entrado en un vídeo: así el medidor
        // del micro y la miniatura de la cámara funcionan desde el principio.
        .finally(() => { preparar(); emitirEstado(); });
      emitirEstado();
      break;
    case 'preparado':
      G.preparando = false;
      G.preparado = { camara: s.camara ?? null, micro: s.micro ?? null, ventana: s.ventana ?? null };
      if (necesitaVentana() && !G.preparado.ventana) { ventanaSesion = null; pideVentana = true; }
      emitirEstado();
      break;
    case 'nivel':
      emitir('nivel', { db: s.db, pico: s.pico ?? s.db });
      break;
    case 'miniatura': {
      if (typeof s.jpeg !== 'string') break;
      const jpeg = Buffer.from(s.jpeg, 'base64');
      ultimaMiniatura = { jpeg, t: Date.now() };
      for (const res of clientesMjpeg) enviarMiniatura(res, jpeg);
      break;
    }
    case 'parado':
      if (enCurso) finalizar(s);
      break;
    case 'error': {
      rechazarEsperas(new ErrorHTTP(502, `grabador: ${s.codigo}: ${s.mensaje}`));
      if (/^permiso_|^sin_dispositivo$|^ventana_cerrada$/.test(s.codigo)) G.preparado = null;
      if (s.codigo === 'ventana_cerrada' && !enCurso) {
        // No es un fallo: basta con elegir otra ventana.
        ventanaSesion = null;
        pideVentana = necesitaVentana();
        avisar(s.mensaje ?? 'La ventana que se iba a grabar ya no existe.');
        emitirEstado();
        break;
      }
      ponerFallo(s.codigo ?? 'interno', s.mensaje ?? '');
      if (enCurso) {
        // Se intenta cerrar bien la toma; si el grabador no contesta, queda como incompleta.
        const esta = enCurso;
        try { ordenar({ cmd: 'parar' }); } catch { /* muerto */ }
        setTimeout(() => { if (enCurso === esta) finalizar(null, `error del grabador: ${s.codigo}`); }, 3000);
      }
      break;
    }
    default:
      break;
  }
  resolverEsperas(s.ev, s);
}

// ───────────────────────── grabación ─────────────────────────
const sha256 = (frases) => crypto.createHash('sha256').update(frases.join('\n'), 'utf8').digest('hex');

let turnoEntrar = 0;
async function entrar(video, n) {
  const toma = tomaDe(video, n);
  if (sesion?.grabando) throw new ErrorHTTP(409, 'se está grabando: para antes de cambiar de toma');
  const turno = ++turnoEntrar;
  const pantalla = grabaPantalla(video, toma);
  sesion = { video, toma: toma.n, plano: toma.plano, pantalla, intento: siguienteIntento(video, toma.n), grabando: false, inicio_ms: null };
  if (!pantalla) pideVentana = false;
  else if (G.listo) {
    // La ventana se busca cada vez por app y título: el id cambia y la ventana puede haberse cerrado.
    let v = null;
    try { v = await resolverVentana(); } catch { /* el error ya está en pantalla */ }
    if (turno !== turnoEntrar) return sesion; // ya se ha entrado en otra toma
    ventanaSesion = v;
    pideVentana = !v;
  }
  preparar();
  emitirEstado();
  return sesion;
}

async function grabar() {
  if (!sesion) throw new ErrorHTTP(409, 'no se ha entrado en ninguna toma');
  if (sesion.grabando) throw new ErrorHTTP(409, 'ya se está grabando');
  if (!G.listo) throw new ErrorHTTP(503, 'el grabador no está listo');
  const { video } = sesion;
  const toma = tomaDe(video, sesion.toma);
  const k = siguienteIntento(video, toma.n);
  const dir = dirIntento(video, toma.n, k);
  sesion.intento = k;
  sesion.grabando = true; // reserva: evita dos «grabar» a la vez
  sincro?.pausar();
  let ev;
  try {
    if (G.preparando) await esperar('preparado', 25000).catch(() => {});
    // Se graba lo que pide el plano; la cámara, siempre que haya (el montador decide si la usa).
    const p = G.preparado ?? {};
    const falta = [];
    if (!p.micro) falta.push('el micrófono');
    const pantalla = grabaPantalla(video, toma);
    if ((toma.plano !== 'pantalla' || !pantalla) && !p.camara) falta.push('la cámara');
    if (pantalla && !p.ventana) { falta.push('la ventana'); pideVentana = true; }
    if (falta.length) throw new ErrorHTTP(409, `no se puede grabar: falta ${falta.join(' y ')}`);
    const pistas = [p.camara && 'camara', pantalla && 'pantalla', 'voz'].filter(Boolean);
    fs.mkdirSync(dir, { recursive: true });
    ev = await pedir({ cmd: 'grabar', dir, pistas }, 'grabando', 5000);
  } catch (e) {
    if (sesion) sesion.grabando = false;
    try { fs.rmdirSync(dir); } catch { /* no existe o tiene algo dentro */ }
    sincro?.reanudar();
    emitirEstado();
    throw e;
  }
  const t0 = Date.now();
  const ficha = {
    version: 1,
    video, toma: toma.n, intento: k,
    plano: toma.plano, etiqueta: toma.etiqueta,
    texto: toma.texto, texto_sha256: sha256(toma.texto),
    estado: 'grabada',
    inicio_reloj: ev?.inicio_reloj ?? relojISO(new Date(t0)),
    duracion_s: null,
    pistas: {},
    veredicto: null,
    incompleta: true, // se quita al llegar «parado»; si el proceso muere, la ficha ya existe
  };
  escribirJSON(path.join(dir, 'toma.json'), ficha);
  enCurso = { dir, ficha, t0 };
  sesion.inicio_ms = t0;
  log(`grabando ${video} toma ${toma.n} intento ${k}`);
  emitirEstado();
  emitir('video', { video });
  return { video, toma: toma.n, intento: k, dir };
}

/** Cierra la toma en curso con lo que devuelve «parado» (o sin ello, si el grabador falló). */
function finalizar(parado, nota) {
  const { dir, ficha, t0 } = enCurso;
  enCurso = null;
  if (parado) {
    ficha.duracion_s = parado.duracion_s ?? Math.round((Date.now() - t0) / 100) / 10;
    ficha.pistas = parado.pistas ?? {};
    delete ficha.incompleta;
  } else {
    ficha.duracion_s = Math.round((Date.now() - t0) / 100) / 10;
    ficha.nota = nota ?? 'la grabación no se cerró bien';
    for (const p of ['camara', 'pantalla', 'voz']) {
      const fichero = p === 'voz' ? 'voz.wav' : `${p}.mov`;
      if (fs.existsSync(path.join(dir, fichero))) ficha.pistas[p] = { fichero };
    }
  }
  escribirJSON(path.join(dir, 'toma.json'), ficha);
  log(`parado ${ficha.video} toma ${ficha.toma} intento ${ficha.intento}: ${ficha.duracion_s} s${parado ? '' : ' (incompleta)'}`);
  if (sesion) { sesion.grabando = false; sesion.inicio_ms = null; }
  emitirEstado();
  emitir('video', { video: ficha.video });
  medirDisco();
  sincro?.reanudar();
  return ficha;
}

async function parar() {
  if (!sesion?.grabando || !enCurso) throw new ErrorHTTP(409, 'no se está grabando');
  const esta = enCurso;
  try {
    await pedir({ cmd: 'parar' }, 'parado', 15000);
  } catch (e) {
    if (enCurso === esta) finalizar(null, e.message);
  }
  return leerJSON(path.join(esta.dir, 'toma.json'));
}

function cambiarEstado(intento, estado) {
  const ficha = { ...intento.ficha, estado };
  escribirJSON(path.join(intento.dir, 'toma.json'), ficha);
  return ficha;
}
/** El intento sobre el que actúan «buena» y «repetir»: el último que quedó como «grabada». */
async function intentoPendiente() {
  if (!sesion) throw new ErrorHTTP(409, 'no se ha entrado en ninguna toma');
  if (sesion.grabando) await parar();
  const i = intentosDe(sesion.video, sesion.toma).findLast((x) => x.ficha?.estado === 'grabada');
  if (!i) throw new ErrorHTTP(409, 'esta toma no tiene ningún intento grabado pendiente de decidir');
  return i;
}

async function buena() {
  const i = await intentoPendiente();
  const { video, toma } = sesion;
  // Solo un intento bueno por toma: el anterior, si lo había, queda descartado.
  for (const otro of intentosDe(video, toma)) if (otro.k !== i.k && otro.ficha?.estado === 'buena') cambiarEstado(otro, 'descartada');
  const ficha = cambiarEstado(i, 'buena');
  log(`buena ${video} toma ${toma} intento ${i.k}`);
  sincro?.recontar();
  if (COMPARTIDA) {
    encolar(i.dir, ficha).catch((e) => avisar(`No se pudo dejar la toma ${toma} en la carpeta compartida: ${e.message}`, 'error'));
  }
  const tomas = guionDe(video).tomas;
  const sig = tomas[tomas.findIndex((t) => t.n === toma) + 1] ?? null;
  if (sig) await entrar(video, sig.n);
  else { sesion.intento = siguienteIntento(video, toma); emitirEstado(); }
  emitir('video', { video });
  return { video, toma, intento: i.k, estado: 'buena', siguiente: sig?.n ?? null, cola: COMPARTIDA ? 'en curso' : 'sin carpeta compartida' };
}

async function repetir() {
  const i = await intentoPendiente();
  const { video, toma } = sesion;
  cambiarEstado(i, 'descartada');
  sesion.intento = siguienteIntento(video, toma);
  log(`repetir ${video} toma ${toma}: intento ${i.k} descartado`);
  if (!G.preparado) preparar();
  emitirEstado();
  emitir('video', { video });
  return { video, toma, intento: i.k, estado: 'descartada', siguiente_intento: sesion.intento };
}

// ───────────────────────── cola hacia el procesador ─────────────────────────
function ffmpeg16k(origen, destino) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', origen, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', destino], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(err.trim().split('\n').at(-1) || `ffmpeg salió con ${c}`))));
  });
}

/** Deja toma.json + voz-16k.wav en compartida/entrada/<vídeo>/toma-NN-intento-K/ (.tmp + renombrado). */
async function encolar(dir, ficha) {
  const voz = path.join(dir, 'voz.wav');
  if (!fs.existsSync(voz)) throw new Error('el intento no tiene voz.wav');
  const destino = path.join(COMPARTIDA, 'entrada', ficha.video, nombreCola(ficha.toma, ficha.intento));
  await fsp.mkdir(destino, { recursive: true });
  const wav = path.join(destino, 'voz-16k.wav');
  let voz16k = { fichero: 'voz-16k.wav', hz: 16000, origen: 'ffmpeg' };
  let convertido = false;
  if (HAY_FFMPEG) {
    try { await ffmpeg16k(voz, `${wav}.tmp`); convertido = true; } catch (e) { voz16k.nota = `ffmpeg falló (${e.message}); es una copia de voz.wav`; }
  } else {
    voz16k.nota = 'ffmpeg no está en el PATH; es una copia de voz.wav sin remuestrear';
  }
  if (!convertido) {
    await fsp.copyFile(voz, `${wav}.tmp`);
    voz16k = { ...voz16k, hz: ficha.pistas?.voz?.hz ?? 48000, origen: 'copia' };
  }
  await fsp.rename(`${wav}.tmp`, wav);
  // toma.json va el último: su presencia indica que la entrada está completa.
  const actual = leerJSON(path.join(dir, 'toma.json')) ?? ficha;
  const conVoz = { ...actual, voz_16k: voz16k };
  escribirJSON(path.join(dir, 'toma.json'), conVoz);
  escribirJSON(path.join(destino, 'toma.json'), conVoz);
  log(`cola: ${ficha.video}/${nombreCola(ficha.toma, ficha.intento)} (${voz16k.origen})`);
  emitir('cola', { video: ficha.video, toma: ficha.toma, intento: ficha.intento, voz_16k: voz16k });
  sincro?.avisar();
  if (voz16k.origen === 'copia') avisar(`Toma ${ficha.toma}: ${voz16k.nota}`);
}

// ───────────────────────── veredictos del procesador (sondeo) ─────────────────────────
const veredictosVistos = new Map(); // ruta → mtimeMs
function sondearVeredictos(silencio = false) {
  if (!COMPARTIDA) return;
  const hecho = path.join(COMPARTIDA, 'hecho');
  let videos = [];
  try { videos = fs.readdirSync(hecho); } catch { return; }
  const validos = idsVideos();
  for (const video of videos) {
    if (!validos.includes(video)) continue;
    let carpetas = [];
    try { carpetas = fs.readdirSync(path.join(hecho, video)); } catch { continue; }
    for (const c of carpetas) {
      const m = /^toma-(\d+)-intento-(\d+)$/.exec(c);
      if (!m) continue;
      let fichero = path.join(hecho, video, c, 'tiempos.json');
      let mtimeMs;
      try { mtimeMs = fs.statSync(fichero).mtimeMs; } catch {
        fichero = path.join(hecho, video, c, 'error.json');
        try { mtimeMs = fs.statSync(fichero).mtimeMs; } catch { continue; }
      }
      if (veredictosVistos.get(fichero) === mtimeMs) continue;
      const t = leerJSON(fichero);
      if (!t) continue; // a medio escribir: se reintenta en el siguiente sondeo
      veredictosVistos.set(fichero, mtimeMs);
      const [toma, intento] = [Number(m[1]), Number(m[2])];
      if (fichero.endsWith('error.json')) {
        if (!silencio) {
          log(`el PC no pudo procesar ${video} toma ${toma} intento ${intento}: ${textoError(t)}`);
          emitir('veredicto', { video, toma, intento, veredicto: 'error', resumen: textoError(t) });
          emitir('video', { video });
          sincro?.recontar();
        }
        continue;
      }
      const fichaRuta = path.join(dirIntento(video, toma, intento), 'toma.json');
      const ficha = leerJSON(fichaRuta);
      if (ficha && ficha.veredicto !== (t.veredicto ?? null)) {
        try { escribirJSON(fichaRuta, { ...ficha, veredicto: t.veredicto ?? null }); } catch { /* solo lectura */ }
      }
      if (!silencio) {
        log(`veredicto ${video} toma ${toma} intento ${intento}: ${t.veredicto}`);
        emitir('veredicto', { video, toma, intento, veredicto: t.veredicto ?? null, resumen: resumenDiff(t.diff) });
        sincro?.recontar();
        emitir('video', { video });
      }
    }
  }
}

// ───────────────────────── HTTP ─────────────────────────
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

function json(res, estado, obj) {
  const cuerpo = JSON.stringify(obj);
  res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(cuerpo) });
  res.end(cuerpo);
}
function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let datos = '';
    req.setEncoding('utf8');
    req.on('data', (d) => {
      datos += d;
      if (datos.length > 1e6) { reject(new ErrorHTTP(413, 'cuerpo demasiado grande')); req.destroy(); }
    });
    req.on('end', () => {
      if (!datos.trim()) return resolve({});
      try {
        const o = JSON.parse(datos);
        resolve(o && typeof o === 'object' ? o : {});
      } catch { reject(new ErrorHTTP(400, 'el cuerpo no es JSON válido')); }
    });
    req.on('error', reject);
  });
}

async function dispositivos() {
  if (!G.listo) throw new ErrorHTTP(503, 'el grabador no está listo');
  const d = await pedir({ cmd: 'dispositivos' }, 'dispositivos', 8000);
  D = { camaras: d?.camaras ?? [], micros: d?.micros ?? [] };
  return { ...D, en_uso: { camara: elegido(D.camaras, config.camara), micro: elegido(D.micros, config.micro) } };
}

/** Al salir de un vídeo: limpia los intentos descartados y manda los clips buenos al PC. */
function salirVideo(video) {
  guionDe(video);
  if (sesion?.grabando) throw new ErrorHTTP(409, 'se está grabando');
  const limpieza = limpiarDescartadas(video);
  if (limpieza.intentos) emitir('video', { video });
  sincro?.enviarClips();
  return { limpieza, clips: sincro ? 'enviando' : 'sin PC' };
}
async function liberarEspacio(video) {
  if (!sincro) throw new ErrorHTTP(409, 'sin --pc no hay copia de los clips: no se borra nada');
  if (video) guionDe(video);
  let r;
  try { r = await sincro.liberar(video ?? null); } catch (e) { throw new ErrorHTTP(502, `no se pudo comprobar en el PC: ${e.message}`); }
  medirDisco();
  if (video) emitir('video', { video });
  return { ...r, disco_libre_gb: discoLibreGB };
}

function reintentar() {
  fallo = null;
  G.muertes = [];
  if (!G.vivo) arrancarGrabador();
  else preparar();
  emitirEstado();
  return estadoPublico();
}

async function atender(req, res) {
  const url = new URL(req.url, 'http://x');
  const ruta = decodeURIComponent(url.pathname);

  // Sin --red solo se atiende a esta máquina (también frente a páginas ajenas que apunten a localhost).
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!args.red && !['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new ErrorHTTP(403, 'host no permitido');
  if (req.method === 'POST') {
    const origen = req.headers.origin;
    if (origen && new URL(origen).host !== req.headers.host) throw new ErrorHTTP(403, 'origen no permitido');
  }

  if (req.method === 'GET') {
    if (ESTATICOS[ruta]) {
      const [fichero, tipo] = ESTATICOS[ruta];
      const cuerpo = await fsp.readFile(path.join(WEB, fichero));
      res.writeHead(200, { 'content-type': tipo, 'cache-control': 'no-store' });
      return res.end(cuerpo);
    }
    if (ruta === '/api/estado') return json(res, 200, estadoPublico());
    if (ruta === '/api/videos') return json(res, 200, listaVideos());
    if (ruta === '/api/dispositivos') return json(res, 200, await dispositivos());
    if (ruta === '/api/ventanas') return json(res, 200, await listarVentanas());
    if (ruta === '/api/sucesos') {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`retry: 1000\nevent: estado\ndata: ${JSON.stringify(estadoPublico())}\n\n`);
      clientes.add(res);
      req.on('close', () => clientes.delete(res));
      return;
    }
    if (ruta === '/api/camara.mjpg') {
      res.writeHead(200, {
        'content-type': `multipart/x-mixed-replace; boundary=${LIMITE_MJPEG}`,
        'cache-control': 'no-store', connection: 'keep-alive',
      });
      clientesMjpeg.add(res);
      if (ultimaMiniatura && Date.now() - ultimaMiniatura.t < 2000) enviarMiniatura(res, ultimaMiniatura.jpeg);
      pedirMiniatura();
      req.on('close', () => { clientesMjpeg.delete(res); pedirMiniatura(); });
      return;
    }
    let m;
    if ((m = /^\/api\/videos\/([^/]+)$/.exec(ruta))) return json(res, 200, detalleVideo(m[1]));
    if ((m = /^\/api\/videos\/([^/]+)\/hoja$/.exec(ruta))) {
      guionDe(m[1]);
      const hoja = path.join(PROYECTO, 'hojas-grabacion', `${m[1]}.md`);
      if (!fs.existsSync(hoja)) throw new ErrorHTTP(404, 'este vídeo no tiene hoja de grabación');
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(await fsp.readFile(hoja));
    }
    throw new ErrorHTTP(404, 'no existe');
  }

  if (req.method === 'POST') {
    const cuerpo = await leerCuerpo(req);
    switch (ruta) {
      case '/api/entrar': return json(res, 200, await entrar(cuerpo.video, cuerpo.toma));
      case '/api/grabar': return json(res, 200, await grabar());
      case '/api/parar': return json(res, 200, await parar());
      case '/api/buena': return json(res, 200, await buena());
      case '/api/repetir': return json(res, 200, await repetir());
      case '/api/ajustes':
        if (sesion?.grabando) throw new ErrorHTTP(409, 'no se pueden cambiar los ajustes mientras se graba');
        guardarConfig(cuerpo);
        preparar();
        emitirEstado();
        return json(res, 200, config);
      case '/api/reintentar': return json(res, 200, reintentar());
      case '/api/ventana': return json(res, 200, elegirVentana(cuerpo.id));
      case '/api/salir-video': return json(res, 200, salirVideo(cuerpo.video));
      case '/api/enviar-clips':
        if (!sincro) throw new ErrorHTTP(409, 'no se ha arrancado con --pc');
        sincro.enviarClips();
        return json(res, 200, sincro.estado);
      case '/api/liberar': return json(res, 200, await liberarEspacio(cuerpo.video));
      case '/api/reenviar': {
        if (!sincro) throw new ErrorHTTP(409, 'no se ha arrancado con --pc');
        const t = tomaDe(cuerpo.video, cuerpo.toma);
        const r = resumenToma(cuerpo.video, t.n);
        if (r.estado !== 'buena') throw new ErrorHTTP(409, 'solo se reenvían tomas buenas');
        try { await sincro.reenviar(`${cuerpo.video}/${nombreCola(t.n, r.intento)}`); } catch (e) { throw new ErrorHTTP(502, e.message); }
        emitir('video', { video: cuerpo.video });
        return json(res, 200, { video: cuerpo.video, toma: t.n, intento: r.intento, reenviada: true });
      }
      default: throw new ErrorHTTP(404, 'no existe');
    }
  }
  throw new ErrorHTTP(405, 'método no admitido');
}

const servidor = http.createServer((req, res) => {
  atender(req, res).catch((e) => {
    const estado = e.estado ?? 500;
    if (estado >= 500) log(`[http ${estado}] ${req.method} ${req.url}: ${e.message}`);
    if (res.headersSent) return res.end();
    json(res, estado, { error: e.message });
  });
});

// ───────────────────────── arranque y cierre ─────────────────────────
servidor.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PUERTO} está ocupado: prueba con --puerto <otro>.` : e.message);
  process.exit(1);
});
servidor.listen(PUERTO, args.red ? '0.0.0.0' : '127.0.0.1', () => {
  log(`Claqueta · prompter en http://localhost:${PUERTO}${args.red ? ' (y en la red local)' : ''}`);
  log(`proyecto:   ${PROYECTO} (${idsVideos().length} vídeos)`);
  log(`tomas:      ${TOMAS}`);
  log(`compartida: ${COMPARTIDA ?? '— (sin cola hacia el procesador)'}`);
  log(`PC:         ${PC ?? '— (sin transporte por rsync)'}`);
  if (SIMULADO) log(`MODO SIMULADO: no se graba nada de verdad (${motivoSimulado}).`);
  if (COMPARTIDA && !HAY_FFMPEG) log('ffmpeg no está en el PATH: voz-16k.wav será una copia de voz.wav.');
  medirDisco();
  setInterval(medirDisco, 30_000).unref();
  if (PC) {
    sincro = crearSincro({
      pc: PC, compartida: COMPARTIDA, log,
      grabando: () => Boolean(sesion?.grabando),
      bwlimit: () => config.bwlimit_kbps,
      buenas: buenasEnDisco,
      marcarClips: (dir, clips) => {
        const ficha = leerJSON(path.join(dir, 'toma.json'));
        if (!ficha) return;
        escribirJSON(path.join(dir, 'toma.json'), { ...ficha, clips });
        emitir('video', { video: ficha.video });
      },
      alCambiar: () => emitirEstado(),
    });
  }
  arrancarGrabador();
  sondearVeredictos(true);
  if (COMPARTIDA) setInterval(() => { try { sondearVeredictos(); } catch (e) { log(`sondeo: ${e.message}`); } }, 2000).unref();
});

let saliendo = false;
async function salir() {
  if (saliendo) return process.exit(1);
  saliendo = true;
  log('cerrando…');
  try {
    if (enCurso) await pedir({ cmd: 'parar' }, 'parado', 5000).catch(() => { if (enCurso) finalizar(null, 'el servidor se cerró durante la grabación'); });
    G.cerrando = true;
    if (G.vivo) { ordenar({ cmd: 'salir' }); G.proc.stdin.end(); }
  } catch { /* ya no está */ }
  try { if (sesion) limpiarDescartadas(sesion.video); } catch (e) { log(`limpieza: ${e.message}`); }
  if (sincro) {
    try {
      if (sincro.estado.conexion !== false && sincro.clipsPendientes() > 0) {
        log(`enviando al PC los clips de ${sincro.clipsPendientes()} tomas buenas… (Ctrl-C otra vez para salir ya; se reanuda la próxima vez)`);
        await sincro.enviarClips();
      }
    } catch (e) { log(`clips: ${e.message}`); }
    sincro.cerrar();
  }
  for (const c of [...clientes, ...clientesMjpeg]) c.end();
  servidor.close();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', salir);
process.on('SIGTERM', salir);
