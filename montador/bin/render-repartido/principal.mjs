// claqueta-render-repartido: ver bin/claqueta-render-repartido.mjs y docs/COLAB.md.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, readdirSync, lstatSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Colab, Local, Ssh, VmColab, anotar as log, ejecutar} from './trabajadores.mjs';
import {manifiesto} from './cache.mjs';

const BIN = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(BIN, '..');
const RUNNER = join(BIN, 'claqueta-render-trabajador.mjs');

export const AYUDA = `claqueta-render-repartido <vídeo> --proyecto <carpeta> [opciones de claqueta-montar] [opciones del reparto]

Monta como claqueta-montar, pero reparte los fotogramas entre este PC, los PC del fichero de trabajadores y
varias VM de Google Colab, todos a la vez. Todas las opciones de claqueta-montar (--tomas, --tiempos, --hoja,
--maqueta, --tema, --desde-toma…) se le pasan tal cual al calcular el plan; --escala, --crf y --concurrencia valen
para todos los trabajadores. Con --web, como claqueta-montar --web: <vídeo>.vtt, <vídeo>.capitulos.json y
<vídeo>.capitulos.vtt junto al MP4 y, al acabar, el MP4 en H.264 1080p30, AAC mono y faststart (no con --frames,
--rangos ni --muestras, que no sacan el vídeo entero).

Reparto:
  --trabajadores <f.json>  máquinas por SSH y ajustes de Colab (por defecto ~/claqueta/trabajadores.json)
  --usar <lista>           qué trabajadores: local, ssh, colab o nombres (por defecto: todos)
  --colab <n>              cuántas VM de Colab a la vez (por defecto el tope del fichero, o 3: lo que admite la cuenta)
  --sin-colab              = --colab 0
  --vm-fria                VM de Colab nuevas y soltadas al acabar (por defecto se reutilizan las calientes y se quedan
                           encendidas; claqueta-colab-calientes las apaga tras 45 min sin trabajo)
  --tramo <fotogramas>     tamaño de cada tramo de la cola (por defecto, según la duración y los trabajadores)
  --frames <a-b>           solo esos fotogramas (para medir); la salida es solo ese trozo
  --rangos <a-b,c-d…>      parches: solo esos rangos (inclusivos), con un solo arranque de trabajadores; sale un MKV
                           por rango (<salida>.<a>-<b>.mkv: H.264 desde fotograma clave y audio PCM) para pegarlo
                           sin recodificar en un vídeo ya hecho (ver bin/claqueta-parchear.py). Sin normalizar
  --muestras <s>           borrador rápido para revisar: un fotograma cada <s> segundos (JPEG, repartido igual) y el
                           audio entero (aquí, sin fotogramas); sale un MP4 de 1 imagen cada <s> s con el audio final.
                           Vale para hojas de contacto, transcripción y silencios; no para ver movimientos
  --salida <f.mp4>         por defecto out/<vídeo>.mp4
  --sin-normalizar         no pasa el audio a −16 LUFS
`;

const MIAS = {
  trabajadores: 'v',
  usar: 'v',
  colab: 'v',
  'sin-colab': 'b',
  'vm-fria': 'b',
  tramo: 'v',
  frames: 'v',
  rangos: 'v',
  muestras: 'v',
  ayuda: 'b',
  help: 'b',
};
// De las de claqueta-montar, las que también hacen falta aquí (se le siguen pasando).
const COMPARTIDAS = ['proyecto', 'tomas', 'tema', 'salida', 'escala', 'crf', 'concurrencia', 'sin-normalizar', 'maqueta', 'hoja', 'web'];

/**
 * Separa las opciones del reparto (`mias`) de las de claqueta-montar, que van todas a `resto` para su --solo-plan;
 * `opcionesMontar` (las de su parseArgs) dice cuáles llevan valor. De estas, las de `COMPARTIDAS`, también en `comp`.
 */
export const leerArgs = (argv, opcionesMontar) => {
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
    if (!opcionesMontar[k]) throw new Error(`Opción desconocida: --${k} (ni del reparto ni de claqueta-montar).`);
    resto.push(a);
    if (opcionesMontar[k].type === 'string' && v === undefined) {
      v = argv[++i];
      if (v === undefined) throw new Error(`--${k} necesita un valor.`);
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
  const {OPCIONES_MONTAR} = await import('../../src/cli/opciones.ts');
  let args;
  try {
    args = leerArgs(argv, OPCIONES_MONTAR);
  } catch (e) {
    console.error(`${e.message}\n\n${AYUDA}`);
    process.exit(2);
  }
  const {mias, comp, resto, video} = args;
  if (mias.ayuda || mias.help) return void console.log(AYUDA);
  const web = Boolean(comp.web) && !mias.frames && !mias.rangos && !mias.muestras;
  if (comp.web && !web) log('--web con --frames, --rangos o --muestras: se escriben los subtítulos y capítulos, pero el vídeo no se convierte');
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
  const {acabarParaWeb} = await import('../../src/cli/web.ts');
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
  let rangos = null;
  if (mias.rangos) {
    rangos = String(mias.rangos).split(',').map((r) => {
      const m = /^(\d+)-(\d+)$/.exec(r.trim());
      if (!m) throw new Error('--rangos va como a-b,c-d, p. ej. 0-899,1800-2099');
      return [Number(m[1]), Math.min(Number(m[2]), hasta)];
    }).sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < rangos.length; i++) if (rangos[i][0] <= rangos[i - 1][1]) throw new Error(`--rangos: ${rangos[i - 1].join('-')} y ${rangos[i].join('-')} se pisan`);
  }
  const total = rangos ? rangos.reduce((n, [a, b]) => n + b - a + 1, 0) : hasta - desde + 1;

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
    trabajadores.push(new Ssh(m, {envio, runner: RUNNER, trabajo: id, video, opciones: {...base, concurrencia: Number(m.render.concurrencia ?? 4)}}));
  }
  if (quiere('colab') && nColab > 0) {
    if (!colab.disponible) log(`Colab: no está el CLI (${colab.cli}); sin Colab`);
    else {
      const t1 = Date.now();
      const man = manifiesto(envio);
      log(`Manifiesto del envío: ${man.size} ficheros en ${((Date.now() - t1) / 1000).toFixed(1)} s`);
      const caliente = !mias['vm-fria'] && conf.colab?.caliente !== false;
      for (let i = 1; i <= nColab; i++)
        trabajadores.push(new VmColab(`claqueta-render-${i}`, colab, {envio, manifiesto: man, caliente, para: `render ${video} (pid ${process.pid})`, runner: RUNNER, haceFalta, highMem: conf.colab?.render_high_mem ?? true, gpu: conf.colab?.render_gpu, opciones: {...base, concurrencia: Number(conf.colab?.render_concurrencia ?? 8)}}));
    }
  }
  if (!trabajadores.length) throw new Error('No hay ningún trabajador (mira --usar).');

  // Tamaño del tramo: unos 4 tramos por trabajador, entre 3 y 30 s de vídeo.
  const muestras = mias.muestras ? Number(mias.muestras) : 0;
  const tramos = [];
  let tramo;
  if (muestras) {
    const paso = Math.max(1, Math.round(composition.fps * muestras));
    const fotos = [];
    for (let f = desde; f <= hasta; f += paso) fotos.push(f);
    tramo = Number(mias.tramo ?? Math.max(8, Math.ceil(fotos.length / (trabajadores.length * 4))));
    for (let i = 0, n = 0; i < fotos.length; i += tramo, n++) {
      const fs = fotos.slice(i, i + tramo);
      tramos.push({id: n, desde: fs[0], hasta: fs.at(-1), fotogramas: fs, hecho: false, en: new Map()});
    }
    // El audio entero, también repartido: en tramos largos (cada uno recorre sus fotogramas sin hacer capturas).
    const largo = Math.ceil(total / Math.max(2, trabajadores.length));
    for (let a = desde, n = tramos.length; a <= hasta; a += largo, n++) tramos.push({id: n, desde: a, hasta: Math.min(hasta, a + largo - 1), audio: true, hecho: false, en: new Map()});
    // Primero el audio (lo más largo), luego las fotos.
    tramos.sort((x, y) => Number(!!y.audio) - Number(!!x.audio));
  } else {
    tramo = Number(mias.tramo ?? Math.max(composition.fps * 3, Math.min(composition.fps * 30, Math.ceil(total / (trabajadores.length * 4)))));
    let n = 0;
    for (const [ra, rb] of rangos ?? [[desde, hasta]])
      for (let a = ra; a <= rb; a += tramo, n++) tramos.push({id: n, desde: a, hasta: Math.min(rb, a + tramo - 1), rango: `${ra}-${rb}`, hecho: false, en: new Map()});
  }
  log(`${total} fotogramas en ${tramos.length} tramos de ${tramo} · trabajadores: ${trabajadores.map((w) => w.nombre).join(', ')}`);

  // Velocidades medidas en renders anteriores (fps por trabajador): para decidir cuándo repetir un tramo atrasado.
  const rutaVel = casa('~/claqueta/.render-velocidades.json');
  const velAnterior = leerJson(rutaVel, {}) ?? {};
  mkdirSync(dirname(rutaVel), {recursive: true});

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
  // (con muestras, la velocidad es de fotos sueltas: solo vale la medida en este render)
  const fpsDe = (w) => w.fps ?? (muestras ? null : velAnterior[w.nombre]?.fps ?? velAnterior[w.tipo]?.fps ?? null);
  const robar = (w) => {
    // Cola vacía: repetir el tramo que más tarde en acabar, si este trabajador lo haría antes.
    const ahora = Date.now();
    let mejor = null;
    for (const t of tramos) {
      if (t.hecho || t.en.has(w) || t.en.size !== 1) continue;
      const [[otro, inicio]] = [...t.en.entries()];
      if (t.audio || muestras) continue; // (con muestras no se repite nada: son tramos cortos o de otra velocidad)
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
      const destino = join(trabajo, 'tramos', `${String(t.id).padStart(4, '0')}.${t.audio ? 'wav' : muestras ? 'tar' : 'mkv'}`);
      try {
        const {tmp, s} = await w.tramo(t, destino);
        if (!t.hecho) {
          renameSync(tmp, destino);
          t.hecho = true;
          t.por = w.nombre;
          hechos++;
          const nf = t.fotogramas?.length ?? t.hasta - t.desde + 1;
          process.stdout.write(`  ${hechos}/${tramos.length} tramos · ${w.nombre} hizo ${t.desde}-${t.hasta}${muestras ? ` (${nf} fotos)` : ''} en ${s.toFixed(1)} s (${(nf / s).toFixed(1)} ${muestras ? 'fotos/s' : 'fps'})          \n`);
          if (hechos === tramos.length) avisarFin();
        } else rmSync(tmp, {force: true});
      } catch (e) {
        t.en.delete(w);
        if (!t.hecho && t.en.size === 0) pendientes.unshift(t);
        if (cerrando) return;
        if (w.tipo === 'local') throw e;
        // Colab ha reciclado la VM a mitad de render: si queda trabajo para que merezca la pena, otra VM (una vez).
        if (w.revivir && !w.revivida && pendientes.length >= 2) {
          w.revivida = true;
          log(`${w.nombre}: falló (${e.message.slice(0, 200)}); monto otra VM y sigue`);
          try {
            await w.revivir();
            log(`${w.nombre}: de vuelta (subida ${w.subida_s?.toFixed(0)} s)`);
            continue;
          } catch (e2) {
            e = e2;
          }
        }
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
        const sub = w.subida ? `, ${w.reusada ? 'caliente' : 'nueva'}: subidos ${w.subida.ficheros} ficheros, ${(w.subida.bytes / 1e6).toFixed(0)} MB en ${w.subida_s.toFixed(0)} s` : '';
        log(`${w.nombre}: listo en ${w.listo_s.toFixed(0)} s${sub}`);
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
  if (muestras) {
    // Borrador: las fotos, en orden, a 1 cada <muestras> s, con el audio entero (-s/-r y no -vf: el ffmpeg de
    // Remotion, el que hay si no hay otro, no trae los filtros fps ni scale con -2).
    const fotos = join(trabajo, 'fotos');
    mkdirSync(fotos, {recursive: true});
    const wavs = tramos.filter((x) => x.audio).sort((a, b) => a.desde - b.desde);
    writeFileSync(join(trabajo, 'audio.txt'), wavs.map((x) => `file '${join(trabajo, 'tramos', `${String(x.id).padStart(4, '0')}.wav`)}'`).join('\n') + '\n');
    const ua = await ejecutar(bin, [...previos, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(trabajo, 'audio.txt'), '-c', 'copy', join(trabajo, 'audio.wav')]);
    if (ua.codigo !== 0) throw new Error(`ffmpeg del audio: ${ua.salida.slice(-800)}`);
    for (const x of tramos.filter((y) => !y.audio)) {
      const r2 = spawnSync('tar', ['-C', fotos, '-xf', join(trabajo, 'tramos', `${String(x.id).padStart(4, '0')}.tar`)]);
      if (r2.status !== 0) throw new Error(`tar de las muestras: ${r2.stderr}`);
    }
    const nombres = readdirSync(fotos).filter((f) => f.endsWith('.jpg')).sort();
    if (nombres.length !== tramos.reduce((n, x) => n + (x.fotogramas?.length ?? 0), 0)) throw new Error(`Faltan muestras: ${nombres.length}`);
    const listaFotos = join(trabajo, 'fotos.txt');
    writeFileSync(listaFotos, nombres.map((f) => `file '${join(fotos, f)}'\nduration ${muestras}`).join('\n') + `\nfile '${join(fotos, nombres.at(-1))}'\n`);
    const tmpSalida = `${salida}.tmp.mp4`;
    const u = await ejecutar(bin, [...previos, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listaFotos, '-i', join(trabajo, 'audio.wav'), '-map', '0:v:0', '-map', '1:a:0', '-s', '960x540', '-r', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmpSalida]);
    if (u.codigo !== 0) throw new Error(`ffmpeg de las muestras: ${u.salida.slice(-1500)}`);
    renameSync(tmpSalida, salida);
    if (!comp['sin-normalizar'] && plan.segmentos.some((s) => s.clips?.voz)) {
      const n = await normalizar(salida);
      log(n.hecho ? `Normalizado (estaba a ${n.medido_lufs} LUFS)` : `Sin normalizar: ${n.motivo}`);
    }
    const total_s = (Date.now() - t0) / 1000;
    console.log(`\n✓ ${salida}  (borrador de muestras: ${nombres.length} fotos, 1 cada ${muestras} s, y el audio entero) · fotos en ${resultado.video_s.toFixed(0)} s · total ${total_s.toFixed(0)} s`);
    for (const w of trabajadores)
      console.log(`  ${w.nombre.padEnd(18)} ${String(w.tramos).padStart(3)} tramos ${String(w.fotogramas).padStart(6)} fotos ${w.fps ? `${w.fps.toFixed(1).padStart(6)} fotos/s` : '     —    '}  listo en ${w.listo_s ? `${w.listo_s.toFixed(0)} s` : '—'}${w.subida ? ` (${w.reusada ? 'caliente' : 'nueva'}, subidos ${(w.subida.bytes / 1e6).toFixed(0)} MB)` : ''}${w.retirado ? `  (retirado: ${w.retirado.slice(0, 120)})` : ''}`);
    writeFileSync(join(trabajo, 'render.json'), JSON.stringify({video, salida, muestras, fotos: nombres.length, video_s: resultado.video_s, total_s}, null, 2));
    rmSync(serveUrl, {recursive: true, force: true});
    rmSync(join(trabajo, 'tramos'), {recursive: true, force: true});
    rmSync(fotos, {recursive: true, force: true});
    rmSync(envio, {recursive: true, force: true});
    process.exit(0);
  }
  if (rangos) {
    // Parches: un MKV por rango, sin recodificar (vídeo copiado y audio PCM tal cual), para pegar en keyframe.
    const base = salida.replace(/\.(mp4|mkv)$/i, '');
    const hechas = [];
    for (const [ra, rb] of rangos) {
      const suyos = tramos.filter((x) => x.rango === `${ra}-${rb}`).sort((a, b) => a.desde - b.desde);
      const l = join(trabajo, `rango-${ra}-${rb}.txt`);
      writeFileSync(l, suyos.map((x) => `file '${join(trabajo, 'tramos', `${String(x.id).padStart(4, '0')}.mkv`)}'`).join('\n') + '\n');
      const f = `${base}.${ra}-${rb}.mkv`;
      const r = await ejecutar(bin, [...previos, '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', l, '-map', '0', '-c', 'copy', f]);
      if (r.codigo !== 0) throw new Error(`ffmpeg concat del rango ${ra}-${rb}: ${r.salida.slice(-800)}`);
      hechas.push(f);
    }
    const total_s = (Date.now() - t0) / 1000;
    console.log(`\n✓ ${hechas.length} parche(s) · ${total} fotogramas · vídeo en ${resultado.video_s.toFixed(0)} s · total ${total_s.toFixed(0)} s`);
    for (const f of hechas) console.log(`  ${f}`);
    for (const w of trabajadores) if (w.fps) velAnterior[w.nombre] = {fps: Number(w.fps.toFixed(2)), cuando: new Date().toISOString()};
    writeFileSync(rutaVel, JSON.stringify(velAnterior, null, 2));
    rmSync(serveUrl, {recursive: true, force: true});
    rmSync(join(trabajo, 'tramos'), {recursive: true, force: true});
    rmSync(envio, {recursive: true, force: true});
    process.exit(0);
  }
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
  // Para la web, lo mismo que claqueta-montar --web (los textos ya los escribió su --solo-plan).
  if (web) await acabarParaWeb(salida, plan, comp.escala ? Number(comp.escala) : 1);

  // 8. Informe y velocidades.
  const total_s = (Date.now() - t0) / 1000;
  const porTrabajador = trabajadores.map((w) => ({
    nombre: w.nombre,
    tipo: w.tipo,
    listo_s: w.listo_s,
    subida_s: w.subida_s,
    subida_mb: w.subida ? Number((w.subida.bytes / 1e6).toFixed(1)) : undefined,
    reusada: w.reusada,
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
  if (minutosVm) console.log(`  Colab: ${minutosVm.toFixed(1)} min de VM en este render · la cuenta iba a ${resultado.cu_h ?? '?'} CU/h con todas encendidas${trabajadores.some((w) => w.tipo === 'colab' && w.o.caliente !== false) ? ' · las VM se quedan calientes (se apagan tras 45 min sin trabajo)' : ''}`);
  for (const p of porTrabajador) if (p.fps) velAnterior[p.nombre] = {fps: p.fps, cuando: new Date().toISOString()};
  writeFileSync(rutaVel, JSON.stringify(velAnterior, null, 2));
  writeFileSync(join(trabajo, 'render.json'), JSON.stringify({video, salida, fotogramas: total, tramo, video_s: resultado.video_s, total_s, envio: envioInfo, cu_h: resultado.cu_h, trabajadores: porTrabajador}, null, 2));
  rmSync(serveUrl, {recursive: true, force: true});
  rmSync(join(trabajo, 'tramos'), {recursive: true, force: true});
  rmSync(envio, {recursive: true, force: true});
  process.exit(0);
};
