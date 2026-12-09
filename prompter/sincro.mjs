// Transporte Mac ↔ PC por rsync sobre SSH (docs/CONTRATO.md §7).
// Nunca bloquea la grabación: todo va en segundo plano, con reintentos, y los clips
// (lo pesado) solo se suben cuando no se está grabando.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Comillas para el shell remoto; «~/…» se deja expandir a la carpeta personal.
const q1 = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const q = (s) => (String(s).startsWith('~/') ? `"$HOME"/${q1(String(s).slice(2))}` : s === '~' ? '"$HOME"' : q1(s));
// «._x»: ficheros AppleDouble que macOS crea en discos exFAT/FAT (atributos extendidos); no son de la toma.
const NO_ES_DE_MAC = (f) => !f.startsWith('._');
const FICHEROS_CLIP = (f) => NO_ES_DE_MAC(f) && (f.endsWith('.mov') || f === 'voz.wav');

/**
 * @param {object} o
 * @param {string} o.pc           destino rsync («host:ruta») o carpeta local
 * @param {string} o.compartida   carpeta compartida local
 * @param {() => boolean} o.grabando
 * @param {() => number} o.bwlimit            KB/s para los clips (0 = sin límite)
 * @param {() => Array<{video,toma,trozo,intento,dir,ficha}>} o.buenas   intentos buenos en disco (trozo: null si la toma va entera)
 * @param {(dir:string, clips:object) => void} o.marcarClips       anota el resultado en toma.json
 * @param {() => boolean} [o.clipsAuto]           subir los clips solos en segundo plano (por defecto, sí)
 * @param {() => void} o.alCambiar
 * @param {(...a:any[]) => void} o.log
 */
export function crearSincro(o) {
  const m = /^([^/:]+):(.*)$/.exec(o.pc);
  const host = m ? m[1] : null;
  const raiz = m ? (m[2] || '.') : path.resolve(o.pc);
  const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=2',
    '-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(os.homedir(), '.ssh', 'claqueta-%C')}`, '-o', 'ControlPersist=120'];
  const remota = (rel) => path.posix.join(raiz, rel);
  const destino = (rel) => `${host ? `${host}:` : ''}${remota(rel)}/`;
  const FICHERO_ESTADO = path.join(o.compartida, '.sincro.json');

  let subidas = new Set();
  try { subidas = new Set(JSON.parse(fs.readFileSync(FICHERO_ESTADO, 'utf8')).subidas ?? []); } catch { /* primera vez */ }
  const guardar = () => {
    try {
      fs.mkdirSync(o.compartida, { recursive: true });
      fs.writeFileSync(`${FICHERO_ESTADO}.tmp`, JSON.stringify({ subidas: [...subidas].sort() }, null, 1));
      fs.renameSync(`${FICHERO_ESTADO}.tmp`, FICHERO_ESTADO);
    } catch (e) { o.log(`sincro: no se pudo guardar el estado: ${e.message}`); }
  };

  const estado = {
    pc: o.pc, conexion: null, entrada_pendientes: 0, sin_veredicto: 0,
    clips_pendientes: 0, clips_subiendo: null, clips_pausado: false, error: null,
  };
  let basesHechas = false;
  let cerrado = false;
  let ligera = false;        // hay una pasada ligera en curso
  let proximoIntento = 0;    // tras un fallo de conexión se espera antes de reintentar
  let ultimaBajada = 0;
  let procClips = null;      // rsync de clips en curso (para poder pararlo)
  let clipsEnCurso = null;   // promesa de la subida de clips
  let quiereClips = false;
  const tSubida = new Map(); // entrada → cuándo se subió (para espaciar el sondeo de veredictos)

  const cambiar = (c) => {
    let hay = false;
    for (const [k, v] of Object.entries(c)) if (JSON.stringify(estado[k]) !== JSON.stringify(v)) { estado[k] = v; hay = true; }
    if (hay) o.alCambiar();
  };

  function ejecutar(cmd, args, alArrancar) {
    return new Promise((resolve) => {
      let p;
      try { p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return resolve({ codigo: -1, salida: '', error: e.message }); }
      alArrancar?.(p);
      let salida = '', error = '';
      p.stdout.on('data', (d) => { salida += d; });
      p.stderr.on('data', (d) => { error += d; });
      p.on('error', (e) => resolve({ codigo: -1, salida, error: e.message }));
      p.on('exit', (codigo, senal) => resolve({ codigo: codigo ?? -1, senal, salida, error: error.trim().split('\n').slice(-2).join(' ') }));
    });
  }
  const sh = (guion) => (host ? ejecutar('ssh', [...SSH, host, guion]) : ejecutar('sh', ['-c', guion]));
  const rsync = (args, alArrancar) => ejecutar('rsync', [...(host ? ['-e', `ssh ${SSH.join(' ')}`] : []), ...args], alArrancar);

  async function conectar() {
    if (basesHechas) return true;
    const r = await sh(`mkdir -p ${q(remota('entrada'))} ${q(remota('hecho'))} ${q(remota('clips'))}`);
    if (r.codigo !== 0) throw new Error(r.error || 'no se pudo conectar');
    basesHechas = true;
    return true;
  }
  function fallo(e) {
    basesHechas = false;
    proximoIntento = Date.now() + 15_000;
    if (estado.conexion !== false) o.log(`sincro: sin conexión con el PC (${e.message}); se reintenta cada 15 s`);
    cambiar({ conexion: false, error: e.message });
  }

  /** Entradas locales completas (con toma.json): «vídeo/toma-NN-intento-K». */
  function entradasLocales() {
    const base = path.join(o.compartida, 'entrada');
    const lista = [];
    let videos = [];
    try { videos = fs.readdirSync(base); } catch { return lista; }
    for (const v of videos) {
      let dentro = [];
      try { dentro = fs.readdirSync(path.join(base, v)); } catch { continue; }
      for (const e of dentro) if (fs.existsSync(path.join(base, v, e, 'toma.json'))) lista.push(`${v}/${e}`);
    }
    return lista;
  }
  const tieneVeredicto = (e) => ['tiempos.json', 'error.json'].some((f) => fs.existsSync(path.join(o.compartida, 'hecho', e, f)));

  function recontar() {
    const locales = entradasLocales();
    cambiar({
      entrada_pendientes: locales.filter((e) => !subidas.has(e)).length,
      sin_veredicto: locales.filter((e) => subidas.has(e) && !tieneVeredicto(e)).length,
      clips_pendientes: o.buenas().filter((b) => !b.ficha.clips?.verificado).length,
    });
  }

  /** Pasada ligera: sube fichas y audio de las tomas buenas y baja los veredictos. */
  async function pasada(forzar = false) {
    if (ligera || cerrado) return;
    if (!forzar && Date.now() < proximoIntento) return;
    ligera = true;
    try {
      const locales = entradasLocales();
      const pendientes = locales.filter((e) => !subidas.has(e));
      const esperan = locales.filter((e) => subidas.has(e) && !tieneVeredicto(e));
      const recientes = esperan.some((e) => Date.now() - (tSubida.get(e) ?? 0) < 10 * 60_000);
      const tocaBajar = esperan.length > 0 && Date.now() - ultimaBajada >= (recientes ? 3_500 : 30_000);
      if (!pendientes.length && !tocaBajar && estado.conexion === true) return;
      await conectar();
      for (const e of pendientes) {
        const origen = `${path.join(o.compartida, 'entrada', e)}/`;
        const mk = await sh(`mkdir -p ${q(remota(`entrada/${e}`))}`);
        if (mk.codigo !== 0) throw new Error(mk.error);
        // toma.json va el último: su llegada indica que la entrada está completa.
        for (const extra of [['--exclude', 'toma.json'], []]) {
          const r = await rsync(['-a', '--timeout=20', '--exclude', '*.tmp', '--exclude', '._*', ...extra, origen, destino(`entrada/${e}`)]);
          if (r.codigo !== 0) throw new Error(r.error || `rsync salió con ${r.codigo}`);
        }
        subidas.add(e);
        tSubida.set(e, Date.now());
        guardar();
        o.log(`sincro: subida entrada/${e}`);
        recontar();
      }
      if (tocaBajar || pendientes.length) {
        ultimaBajada = Date.now();
        fs.mkdirSync(path.join(o.compartida, 'hecho'), { recursive: true });
        const r = await rsync(['-a', '--timeout=20', '--exclude', '*.tmp', destino('hecho'), `${path.join(o.compartida, 'hecho')}/`]);
        if (r.codigo !== 0) throw new Error(r.error || `rsync salió con ${r.codigo}`);
      }
      if (estado.conexion === false) o.log('sincro: conexión con el PC recuperada');
      cambiar({ conexion: true, error: null });
      recontar();
    } catch (e) {
      fallo(e);
      recontar();
    } finally {
      ligera = false;
    }
  }

  const tamanosLocales = (dir) => Object.fromEntries(fs.readdirSync(dir).filter(FICHEROS_CLIP).map((f) => [f, fs.statSync(path.join(dir, f)).size]));
  async function tamanosRemotos(rel) {
    // «ls -ln» sin variables de shell: la orden puede atravesar varias capas (p. ej. OpenSSH de Windows → WSL).
    const r = await sh(`ls -ln -- ${q(remota(rel))}`);
    if (r.codigo !== 0) throw new Error(r.error || 'no se pudo comprobar en el PC');
    return Object.fromEntries(r.salida.split('\n').map((l) => /^-\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s.*\s(\S+)$/.exec(l)).filter(Boolean).map((x) => [x[2], Number(x[1])]));
  }
  const relClips = (b) => `clips/${b.video}/toma-${String(b.toma).padStart(2, '0')}${b.trozo ? `/trozo-${b.trozo}` : ''}/intento-${b.intento}`;

  /** ¿Están en el PC, con el mismo tamaño, todos los clips que hay en local? */
  async function verificar(b) {
    const locales = tamanosLocales(b.dir);
    const remotos = await tamanosRemotos(relClips(b));
    const iguales = Object.keys(locales).length > 0 && Object.entries(locales).every(([f, t]) => remotos[f] === t);
    return { iguales, locales, remotos };
  }

  /** Sube los clips de las tomas buenas. Se pausa sola si empieza una grabación. */
  function enviarClips() {
    quiereClips = true;
    if (clipsEnCurso || cerrado) return clipsEnCurso ?? Promise.resolve();
    if (o.grabando()) { cambiar({ clips_pausado: true }); return Promise.resolve(); }
    // `await null` primero: sin nada pendiente la tarea no espera a nada y su `finally` correría antes de guardarla
    // aquí; quedaría «en curso» para siempre y ningún clip más subiría solo.
    const tarea = (async () => {
      await null;
      try {
        const cola = o.buenas().filter((b) => !b.ficha.clips?.verificado);
        if (cola.length) await conectar();
        for (const b of cola) {
          if (o.grabando() || cerrado) { cambiar({ clips_pausado: !cerrado, clips_subiendo: null }); return; }
          cambiar({ clips_subiendo: { video: b.video, toma: b.toma, trozo: b.trozo ?? null, intento: b.intento }, clips_pausado: false });
          const rel = relClips(b);
          const mk = await sh(`mkdir -p ${q(remota(rel))}`);
          if (mk.codigo !== 0) throw new Error(mk.error);
          const limite = Number(o.bwlimit()) > 0 ? [`--bwlimit=${Math.round(o.bwlimit())}`] : [];
          const r = await rsync(['-a', '--partial', '--timeout=30', ...limite,
            '--exclude', '._*', '--include', '*.mov', '--include', 'voz.wav', '--include', 'toma.json', '--exclude', '*',
            `${b.dir}/`, destino(rel)], (p) => { procClips = p; });
          procClips = null;
          if (r.senal || o.grabando()) { cambiar({ clips_pausado: true, clips_subiendo: null }); return; } // pausado: se reanuda al parar
          if (r.codigo !== 0) throw new Error(r.error || `rsync salió con ${r.codigo}`);
          const v = await verificar(b);
          if (!v.iguales) throw Object.assign(new Error(`los tamaños de ${rel} no coinciden en el PC`), { conConexion: true });
          o.marcarClips(b.dir, { verificado: new Date().toISOString(), destino: `${o.pc}/${rel}`, ficheros: v.locales });
          o.log(`sincro: clips de ${b.video} toma ${b.toma}${b.trozo ? ` trozo ${b.trozo}` : ''} intento ${b.intento} en el PC y verificados`);
          recontar();
        }
        quiereClips = false;
        cambiar({ conexion: true, error: null, clips_subiendo: null, clips_pausado: false });
      } catch (e) {
        procClips = null;
        cambiar({ clips_subiendo: null });
        if (e.conConexion) { o.log(`sincro: ${e.message}; se reintenta en 20 s`); cambiar({ error: e.message }); } else fallo(e);
        setTimeout(() => { if (quiereClips && !cerrado) enviarClips(); }, 20_000).unref();
      } finally {
        if (clipsEnCurso === tarea) clipsEnCurso = null;
        recontar();
      }
    })();
    clipsEnCurso = tarea;
    return tarea;
  }
  /** Al empezar una toma: se corta la subida de clips (queda parcial y se reanuda después). */
  function pausar() {
    if (procClips) { o.log('sincro: subida de clips en pausa mientras se graba'); procClips.kill('SIGTERM'); }
  }
  function reanudar() {
    if (quiereClips && !clipsEnCurso && !cerrado) setTimeout(() => { if (!o.grabando()) enviarClips(); }, 500).unref();
  }

  /** Borra del Mac los .mov de las tomas buenas que están en el PC con el mismo tamaño. Nunca es automático. */
  async function liberar(video = null) {
    if (o.grabando()) throw new Error('no se libera espacio mientras se graba');
    let bytes = 0, intentos = 0, omitidos = 0;
    await conectar();
    for (const b of o.buenas().filter((x) => (!video || x.video === video) && x.ficha.clips?.verificado)) {
      const videos = fs.readdirSync(b.dir).filter((f) => NO_ES_DE_MAC(f) && f.endsWith('.mov'));
      if (!videos.length) continue;
      const v = await verificar(b); // se comprueba otra vez justo antes de borrar
      if (!v.iguales) { omitidos += 1; continue; }
      for (const f of videos) { bytes += v.locales[f]; fs.unlinkSync(path.join(b.dir, f)); }
      o.marcarClips(b.dir, { ...b.ficha.clips, liberado: new Date().toISOString() });
      intentos += 1;
    }
    o.log(`sincro: liberados ${(bytes / 1e9).toFixed(2)} GB de ${intentos} tomas`);
    return { bytes, intentos, omitidos };
  }

  /** Vuelve a mandar al PC una toma que no pudo procesar (borra su error.json y la resube). */
  async function reenviar(e) {
    if (!fs.existsSync(path.join(o.compartida, 'entrada', e, 'toma.json'))) throw new Error('esa toma no está en la cola local');
    await conectar();
    const r = await sh(`rm -f ${q(remota(`hecho/${e}/error.json`))}`);
    if (r.codigo !== 0) throw new Error(r.error || 'no se pudo borrar el error en el PC');
    fs.rmSync(path.join(o.compartida, 'hecho', e, 'error.json'), { force: true });
    subidas.delete(e);
    guardar();
    recontar();
    pasada(true).catch(() => {});
  }

  // Clips en segundo plano: en cuanto hay una toma (o un trozo) buena sin subir y no se graba, se sube sola, con el
  // límite de ancho de banda; si empieza una grabación se corta y sigue al parar. (`o.clipsAuto()` false: solo con S/Esc.)
  let tClipsAuto = 0;
  function clipsSolos() {
    if (cerrado || clipsEnCurso || o.grabando() || !(o.clipsAuto?.() ?? true)) return;
    if (Date.now() < Math.max(proximoIntento, tClipsAuto)) return;
    if (!o.buenas().some((b) => !b.ficha.clips?.verificado)) return;
    tClipsAuto = Date.now() + 20_000;
    enviarClips().catch(() => {});
  }
  const reloj = setInterval(() => { pasada().catch(() => {}); clipsSolos(); }, 4000);
  reloj.unref();
  recontar();
  pasada(true).catch(() => {});

  return {
    estado,
    /** Hay algo nuevo que subir (se acaba de marcar una toma buena). */
    avisar() { recontar(); pasada(true).catch(() => {}); setTimeout(clipsSolos, 3000).unref(); },
    recontar, enviarClips, pausar, reanudar, liberar, reenviar,
    clipsPendientes: () => o.buenas().filter((b) => !b.ficha.clips?.verificado).length,
    cerrar() { cerrado = true; clearInterval(reloj); procClips?.kill('SIGTERM'); },
  };
}
