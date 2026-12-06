// claqueta-render-repartido: ver bin/claqueta-render-repartido.mjs y docs/COLAB.md.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, readdirSync, lstatSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Colab, Local, Ssh, VmColab, anotar as log, ejecutar} from './trabajadores.mjs';

const BIN = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(BIN, '..');
const RUNNER = join(BIN, 'claqueta-render-trabajador.mjs');

export const AYUDA = `claqueta-render-repartido <vídeo> --proyecto <carpeta> [opciones de claqueta-montar] [opciones del reparto]

Monta como claqueta-montar, pero reparte los fotogramas entre este PC, los PC del fichero de trabajadores y
varias VM de Google Colab, todos a la vez. Las opciones de claqueta-montar (--tomas, --tiempos, --maqueta,
--tema, --desde-toma…) se le pasan tal cual; --escala, --crf y --concurrencia valen para todos los trabajadores.

Reparto:
  --trabajadores <f.json>  máquinas por SSH y ajustes de Colab (por defecto ~/claqueta/trabajadores.json)
  --usar <lista>           qué trabajadores: local, ssh, colab o nombres (por defecto: todos)
  --colab <n>              cuántas VM de Colab a la vez (por defecto el tope del fichero, o 3: lo que admite la cuenta)
  --sin-colab              = --colab 0
  --tramo <fotogramas>     tamaño de cada tramo de la cola (por defecto, según la duración y los trabajadores)
  --frames <a-b>           solo esos fotogramas (para medir); la salida es solo ese trozo
  --salida <f.mp4>         por defecto out/<vídeo>.mp4
  --sin-normalizar         no pasa el audio a −16 LUFS
`;

const MIAS = {
  trabajadores: 'v',
  usar: 'v',
  colab: 'v',
  'sin-colab': 'b',
  tramo: 'v',
  frames: 'v',
  ayuda: 'b',
  help: 'b',
};
// De las de claqueta-montar, las que también hacen falta aquí (se le siguen pasando).
const COMPARTIDAS = ['proyecto', 'tomas', 'tema', 'salida', 'escala', 'crf', 'concurrencia', 'sin-normalizar', 'maqueta'];

const leerArgs = (argv) => {
  const mias = {};
  const comp = {};
  const resto = [];
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      pos.push(a);
      resto.push(a);
      continue;
    }
    let [k, v] = a.slice(2).split(/=(.*)/s);
    if (k === 'h') k = 'ayuda';
    if (MIAS[k]) {
      if (MIAS[k] === 'v' && v === undefined) v = argv[++i];
      mias[k] = MIAS[k] === 'b' ? true : v;
      continue;
    }
    resto.push(a);
    const necesitaValor = !['maqueta', 'sin-normalizar', 'sin-verificar', 'estudio', 'solo-plan', 'subtitulos', 'marcadores', 'sin-marcadores', 'ayuda', 'help'].includes(k);
    if (necesitaValor && v === undefined && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      v = argv[++i];
      resto.push(v);
    }
    if (COMPARTIDAS.includes(k)) comp[k] = v ?? true;
  }
  return {mias, comp, resto, video: pos[0]?.replace(/\.(json|txt)$/, '')};
};

const casa = (r) => r?.replace(/^~(?=\/|$)/, homedir());
const leerJson = (f, defecto = null) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return defecto;
  }
};

/** Rutas de medios que cita el plan (cadenas que son ficheros dentro de public/). */
const mediosCitados = (props, publica) => {
  const vistos = new Set();
  const andar = (x) => {
    if (Array.isArray(x)) x.forEach(andar);
    else if (x && typeof x === 'object') Object.values(x).forEach(andar);
    else if (typeof x === 'string' && x.length < 500 && x.includes('/')) {
      for (const c of new Set([x, (() => { try { return decodeURIComponent(x); } catch { return x; } })()])) {
        const r = c.replace(/^\/+/, '').replace(/^public\//, '');
        if (r.includes('..')) continue;
        const f = join(publica, r);
        try {
          if (statSync(f).isFile()) vistos.add(r);
        } catch {
          /* no es un fichero */
        }
      }
    }
  };
  andar(props);
  return [...vistos].sort();
};

/** Carpeta de envío: bundle sin las carpetas enlazadas enteras, solo los medios citados; todo con enlaces simbólicos
 *  (rsync -L y tar -h siguen los enlaces). */
const prepararEnvio = (envio, serveUrl, props) => {
  rmSync(envio, {recursive: true, force: true});
  mkdirSync(join(envio, 'bundle', 'public'), {recursive: true});
  for (const e of readdirSync(serveUrl)) if (e !== 'public') symlinkSync(join(serveUrl, e), join(envio, 'bundle', e));
  const pub = join(serveUrl, 'public');
  const enlazadas = new Set();
  for (const e of existsSync(pub) ? readdirSync(pub) : []) {
    if (lstatSync(join(pub, e)).isSymbolicLink()) enlazadas.add(e); // tomas/ y proyecto/: enteras no
    else symlinkSync(join(pub, e), join(envio, 'bundle', 'public', e));
  }
  const medios = mediosCitados(props, pub).filter((r) => enlazadas.has(r.split('/')[0]));
  let bytes = 0;
  for (const r of medios) {
    const destino = join(envio, 'bundle', 'public', r);
    mkdirSync(dirname(destino), {recursive: true});
    symlinkSync(resolve(pub, r), destino);
    bytes += statSync(resolve(pub, r)).size;
  }
  writeFileSync(join(envio, 'props.json'), JSON.stringify(props));
  return {medios: medios.length, bytes};
};

const tamanoCarpeta = (d) => {
  const r = spawnSync('du', ['-sLb', d], {encoding: 'utf8'});
  return Number(r.stdout?.split('\t')[0] ?? 0);
};

export const main = async (argv) => {
  const {mias, comp, resto, video} = leerArgs(argv);
  if (mias.ayuda || mias.help) return void console.log(AYUDA);
  if (!video || !comp.proyecto) {
    console.error(`Falta el vídeo o --proyecto.\n\n${AYUDA}`);
    process.exit(2);
  }
  const t0 = Date.now();
  const salida = resolve(comp.salida ?? join('out', `${video}.mp4`));
  if (!comp.salida) resto.push('--salida', salida);
  const proyecto = resolve(comp.proyecto);

  // 1. El plan, con claqueta-montar (todas sus opciones).
  log('Plan…');
  const r = spawnSync(process.execPath, [join(BIN, 'claqueta-montar.mjs'), ...resto, '--solo-plan'], {stdio: ['ignore', 'inherit', 'inherit']});
  if (r.status !== 0) process.exit(r.status ?? 1);
  const rutaPlan = salida.replace(/\.[^.]+$/, '') + '.plan.json';
  const plan = leerJson(rutaPlan);
  if (!plan) throw new Error(`No se pudo leer el plan ${rutaPlan}`);

  // 2. Lo mismo que hace claqueta-montar antes de renderizar: tema, carpeta pública y fuentes.
  const {prepararPublica} = await import('../../src/cli/publica.ts');
  const {prepararFuentes} = await import('../../src/cli/fuentes.ts');
  const {carpetaDelVideo} = await import('../../src/cli/descubrir.ts');
  const {normalizar, buscarFfmpeg} = await import('../../src/cli/normalizar.ts');
  const rutaTema = comp.tema === 'no' ? null : resolve(typeof comp.tema === 'string' ? comp.tema : join(proyecto, 'tema.json'));
  const tema = rutaTema && existsSync(rutaTema) ? leerJson(rutaTema) : null;
  const trabajo = join(dirname(salida), '.claqueta', `${basename(salida).replace(/\.[^.]+$/, '')}-repartido`);
  rmSync(trabajo, {recursive: true, force: true});
  mkdirSync(join(trabajo, 'tramos'), {recursive: true});
  const publica = prepararPublica(trabajo, carpetaDelVideo(typeof comp.tomas === 'string' ? comp.tomas : undefined, video), proyecto);
  const {fuentes: fuentesTema} = await prepararFuentes(tema, proyecto, publica);
  const hayCodigo = plan.segmentos.some((s) => s.piezas.some((p) => p.codigo));
  const mono = hayCodigo ? await prepararFuentes({tipografia: {familia: 'JetBrains Mono', fuente_google: 'JetBrains Mono:wght@400;700'}}, proyecto, publica) : {fuentes: []};
  const inputProps = {plan, tema, fuentes: [...fuentesTema, ...mono.fuentes]};

  const {bundle} = await import('@remotion/bundler');
  const {renderMedia, selectComposition} = await import('@remotion/renderer');
  let t = Date.now();
  const serveUrl = await bundle({entryPoint: join(RAIZ, 'src', 'index.ts'), publicDir: publica, onProgress: () => undefined, onSymlinkDetected: () => undefined});
  const composition = await selectComposition({serveUrl, id: 'Montaje', inputProps, logLevel: 'error'});
  log(`Bundle en ${((Date.now() - t) / 1000).toFixed(1)} s · ${composition.durationInFrames} fotogramas a ${composition.fps} fps`);

  // 3. Tramos.
  let [desde, hasta] = [0, composition.durationInFrames - 1];
  if (mias.frames) {
    const m = /^(\d+)-(\d+)$/.exec(mias.frames);
    if (!m) throw new Error('--frames va como a-b, p. ej. 0-899');
    [desde, hasta] = [Number(m[1]), Math.min(Number(m[2]), hasta)];
  }
  const total = hasta - desde + 1;

  // 4. Trabajadores.
  const fichero = casa(mias.trabajadores ?? '~/claqueta/trabajadores.json');
  const conf = leerJson(fichero, {}) ?? {};
  const usar = (mias.usar ?? 'local,ssh,colab').split(',').map((x) => x.trim());
  const quiere = (tipo, nombre) => usar.includes(tipo) || usar.includes(nombre);
  const colab = new Colab(conf.colab ?? {});
  const nColab = mias['sin-colab'] ? 0 : Number(mias.colab ?? conf.colab?.render_maquinas ?? 3);
  const base = {
    crf: Number(comp.crf ?? 18),
    pixelFormat: 'yuv420p',
    imageFormat: 'jpeg',
    jpegQuality: 92,
    scale: Number(comp.escala ?? 1),
    composicion: 'Montaje',
  };
  const envio = join(trabajo, 'envio');
  const remotos = (quiere('ssh') || usar.some((u) => (conf.maquinas ?? []).some((m) => m.nombre === u))) || (quiere('colab') && nColab > 0);
  let envioInfo = {medios: 0, bytes: 0};
  if (remotos) {
    envioInfo = prepararEnvio(envio, serveUrl, inputProps);
    envioInfo.total = tamanoCarpeta(envio);
    log(`Para enviar: bundle + ${envioInfo.medios} medios = ${(envioInfo.total / 1e6).toFixed(0)} MB`);
  }
  const id = `${video}-${Date.now().toString(36)}`;
  const estado = {pendientes: null};
  const haceFalta = () => !estado.pendientes || estado.pendientes.length > 0;
  const trabajadores = [];
  if (quiere('local', 'local')) {
    const dir = join(trabajo, 'local');
    mkdirSync(dir, {recursive: true});
    symlinkSync(serveUrl, join(dir, 'bundle'));
    writeFileSync(join(dir, 'props.json'), JSON.stringify(inputProps));
    writeFileSync(join(dir, 'opciones.json'), JSON.stringify({...base, concurrencia: Math.max(1, Math.min(8, Number(comp.concurrencia ?? 4)))}));
    trabajadores.push(new Local({nombre: 'local', runner: RUNNER, dir, opciones: join(dir, 'opciones.json')}));
  }
  for (const m of conf.maquinas ?? []) {
    if (!m.render || !quiere('ssh', m.nombre)) continue;
    trabajadores.push(new Ssh(m, {envio, runner: RUNNER, trabajo: id, opciones: {...base, concurrencia: Number(m.render.concurrencia ?? 4)}}));
  }
  if (quiere('colab') && nColab > 0) {
    if (!colab.disponible) log(`Colab: no está el CLI (${colab.cli}); sin Colab`);
    else
      for (let i = 1; i <= nColab; i++)
        trabajadores.push(new VmColab(`claqueta-render-${i}`, colab, {envio, runner: RUNNER, haceFalta, highMem: conf.colab?.render_high_mem ?? true, gpu: conf.colab?.render_gpu, opciones: {...base, concurrencia: Number(conf.colab?.render_concurrencia ?? 8)}}));
  }
  if (!trabajadores.length) throw new Error('No hay ningún trabajador (mira --usar).');

  // Tamaño del tramo: unos 4 tramos por trabajador, entre 3 y 30 s de vídeo.
  const tramo = Number(mias.tramo ?? Math.max(composition.fps * 3, Math.min(composition.fps * 30, Math.ceil(total / (trabajadores.length * 4)))));
  const tramos = [];
  for (let a = desde, n = 0; a <= hasta; a += tramo, n++) tramos.push({id: n, desde: a, hasta: Math.min(hasta, a + tramo - 1), hecho: false, en: new Map()});
  log(`${total} fotogramas en ${tramos.length} tramos de ${tramo} · trabajadores: ${trabajadores.map((w) => w.nombre).join(', ')}`);

  // Velocidades medidas en renders anteriores (fps por trabajador): para decidir cuándo repetir un tramo atrasado.
  const rutaVel = casa('~/claqueta/.render-velocidades.json');
  const velAnterior = leerJson(rutaVel, {}) ?? {};

  let cerrando = false;
  const cerrarTodo = async () => {
    if (cerrando) return;
    cerrando = true;
    await Promise.all(trabajadores.map((w) => w.cerrar().catch((e) => log(`${w.nombre}: al cerrar: ${e.message}`))));
  };
  const alSenal = async (s) => {
    log(`${s}: suelto los trabajadores…`);
    await cerrarTodo();
    process.exit(130);
  };
  process.once('SIGINT', alSenal);
  process.once('SIGTERM', alSenal);

  const pendientes = [...tramos];
  estado.pendientes = pendientes;
  let hechos = 0;
  let avisarFin;
  const fin = new Promise((ok) => (avisarFin = ok));
  const fpsDe = (w) => w.fps ?? velAnterior[w.nombre]?.fps ?? velAnterior[w.tipo]?.fps ?? null;
  const robar = (w) => {
    // Cola vacía: repetir el tramo que más tarde en acabar, si este trabajador lo haría antes.
    const ahora = Date.now();
    let mejor = null;
    for (const t of tramos) {
      if (t.hecho || t.en.has(w) || t.en.size !== 1) continue;
      const [[otro, inicio]] = [...t.en.entries()];
      const n = t.hasta - t.desde + 1;
      const fOtro = fpsDe(otro);
      const fYo = fpsDe(w);
      const quedaOtro = fOtro ? n / fOtro - (ahora - inicio) / 1000 : Infinity;
      const tardoYo = fYo ? n / fYo : Infinity;
      if (tardoYo < quedaOtro * 0.8 && (!mejor || quedaOtro > mejor.queda)) mejor = {t, queda: quedaOtro};
    }
    return mejor?.t ?? null;
  };
  const bucle = async (w) => {
    for (;;) {
      if (hechos === tramos.length || cerrando) return;
      let t = pendientes.shift();
      if (!t) t = robar(w);
      if (!t) {
        // Nada que hacer ahora: los demás están con los últimos. Se espera por si uno falla (su tramo vuelve a la
        // cola) o por si conviene repetir uno atrasado.
        await new Promise((ok) => setTimeout(ok, 500));
        continue;
      }
      t.en.set(w, Date.now());
      const destino = join(trabajo, 'tramos', `${String(t.id).padStart(4, '0')}.mkv`);
      try {
        const {tmp, s} = await w.tramo(t, destino);
        if (!t.hecho) {
          renameSync(tmp, destino);
          t.hecho = true;
          t.por = w.nombre;
          hechos++;
          process.stdout.write(`  ${hechos}/${tramos.length} tramos · ${w.nombre} hizo ${t.desde}-${t.hasta} en ${s.toFixed(1)} s (${((t.hasta - t.desde + 1) / s).toFixed(1)} fps)          \n`);
          if (hechos === tramos.length) avisarFin();
        } else rmSync(tmp, {force: true});
      } catch (e) {
        t.en.delete(w);
        if (!t.hecho && t.en.size === 0) pendientes.unshift(t);
        if (cerrando) return;
        if (w.tipo === 'local') throw e;
        w.retirado = e.message;
        log(`${w.nombre}: se retira (${e.message.slice(0, 300)})`);
        w.cerrar().catch(() => undefined);
        return;
      } finally {
        t.en.delete(w);
      }
    }
  };

  // 6. Todos a la vez: cada uno, en cuanto está listo, tira de la cola.
  t = Date.now();
  const resultado = {};
  try {
    const vidas = trabajadores.map(async (w) => {
      try {
        await w.preparar();
        log(`${w.nombre}: listo en ${w.listo_s.toFixed(0)} s${w.subida_s ? ` (subida ${w.subida_s.toFixed(0)} s)` : ''}`);
      } catch (e) {
        if (w.tipo === 'local') throw e;
        w.retirado = e.message;
        log(`${w.nombre}: no arranca (${e.message.slice(0, 300)}); sigue sin él`);
        await w.cerrar().catch(() => undefined);
        return;
      }
      if (w.tipo === 'colab' && !resultado.cu_h) colab.usage().then((u) => (resultado.cu_h = u.ritmo)).catch(() => undefined);
      await bucle(w);
    });
    await Promise.race([fin, Promise.all(vidas).then(() => (hechos < tramos.length ? Promise.reject(new Error(`Quedan ${tramos.length - hechos} tramos sin hacer y no queda ningún trabajador`)) : undefined))]);
    resultado.video_s = (Date.now() - t) / 1000;
    if (!resultado.cu_h && trabajadores.some((w) => w.tipo === 'colab' && w.listo_s)) resultado.cu_h = (await colab.usage()).ritmo;
  } finally {
    await cerrarTodo();
  }

  // 7. Unir sin recodificar y poner el audio.
  const {bin, previos} = buscarFfmpeg();
  const lista = join(trabajo, 'tramos.txt');
  writeFileSync(lista, tramos.map((x) => `file '${join(trabajo, 'tramos', `${String(x.id).padStart(4, '0')}.mkv`)}'`).join('\n') + '\n');
  const tmpSalida = `${salida}.tmp.mp4`;
  const u = await ejecutar(bin, [...previos, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', tmpSalida]);
  if (u.codigo !== 0) throw new Error(`ffmpeg concat: ${u.salida.slice(-1500)}`);
  renameSync(tmpSalida, salida);
  const conteo = await ejecutar(bin, [...previos, '-hide_banner', '-v', 'error', '-i', salida, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-']);
  const comprobado = conteo.codigo === 0;
  if (!comp['sin-normalizar'] && plan.segmentos.some((s) => s.clips?.voz)) {
    const n = await normalizar(salida);
    log(n.hecho ? `Normalizado (estaba a ${n.medido_lufs} LUFS)` : `Sin normalizar: ${n.motivo}`);
  }

  // 8. Informe y velocidades.
  const total_s = (Date.now() - t0) / 1000;
  const porTrabajador = trabajadores.map((w) => ({
    nombre: w.nombre,
    tipo: w.tipo,
    listo_s: w.listo_s,
    subida_s: w.subida_s,
    tramos: w.tramos,
    fotogramas: w.fotogramas,
    fps: w.fps ? Number(w.fps.toFixed(2)) : null,
    minutos_vm: w.minutos ? Number(w.minutos.toFixed(1)) : undefined,
    retirado: w.retirado ?? undefined,
  }));
  console.log(`\n✓ ${salida}  (${(statSync(salida).size / 1e6).toFixed(1)} MB) · ${total} fotogramas · vídeo en ${resultado.video_s.toFixed(0)} s · total ${total_s.toFixed(0)} s${comprobado ? '' : ' · ¡OJO: la comprobación de ffmpeg dio error!'}`);
  for (const p of porTrabajador)
    console.log(`  ${p.nombre.padEnd(18)} ${String(p.tramos).padStart(3)} tramos ${String(p.fotogramas).padStart(6)} fot. ${p.fps ? `${p.fps.toFixed(1).padStart(6)} fps` : '     —    '}  listo en ${p.listo_s ? `${p.listo_s.toFixed(0)} s` : '—'}${p.retirado ? `  (retirado: ${p.retirado.slice(0, 120)})` : ''}`);
  const minutosVm = porTrabajador.reduce((n, p) => n + (p.minutos_vm ?? 0), 0);
  if (minutosVm) console.log(`  Colab: ${minutosVm.toFixed(1)} min de VM en total · la cuenta iba a ${resultado.cu_h ?? '?'} CU/h con todas encendidas`);
  for (const p of porTrabajador) if (p.fps) velAnterior[p.nombre] = {fps: p.fps, cuando: new Date().toISOString()};
  writeFileSync(rutaVel, JSON.stringify(velAnterior, null, 2));
  writeFileSync(join(trabajo, 'render.json'), JSON.stringify({video, salida, fotogramas: total, tramo, video_s: resultado.video_s, total_s, envio: envioInfo, cu_h: resultado.cu_h, trabajadores: porTrabajador}, null, 2));
  rmSync(serveUrl, {recursive: true, force: true});
  rmSync(join(trabajo, 'tramos'), {recursive: true, force: true});
  rmSync(envio, {recursive: true, force: true});
  process.exit(0);
};
