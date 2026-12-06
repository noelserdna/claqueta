#!/usr/bin/env node
// VM de Colab calientes para el render repartido (ver bin/render-repartido/cache.mjs).
//
//   claqueta-colab-calientes.mjs estado
//   claqueta-colab-calientes.mjs apagar [--inactivas 45] [--todas]
//        Apaga las VM que llevan más de 45 min sin trabajo (las que está usando un render, nunca). Lo lanza el
//        temporizador claqueta-colab-apagar cada 5 min.
//   claqueta-colab-calientes.mjs encender [--maquinas 3] [--precargar <carpeta de clips del vídeo>] [--proyecto <p> --video <id>]
//        Enciende las VM (o comprueba que siguen vivas: si Colab recicló alguna, crea otra), instala Remotion y Chrome
//        y, con --precargar, sube a su caché los proxies de cámara y la voz de las tomas buenas que ya hay (y los
//        recursos del vídeo en el proyecto): cuando llegue el render, ya están allí. Lo usa claqueta-montar-listos
//        mientras se graba un vídeo.
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {dirname, join, relative, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {DIR_COLAB, inactivas, leerCalientes, manifiesto, ocupadaPor, anotarUso} from './render-repartido/cache.mjs';
import {Colab, VmColab, anotar as log} from './render-repartido/trabajadores.mjs';

const {values: o, positionals} = parseArgs({
  allowPositionals: true,
  options: {
    inactivas: {type: 'string', default: '45'},
    todas: {type: 'boolean', default: false},
    maquinas: {type: 'string'},
    precargar: {type: 'string'},
    proyecto: {type: 'string'},
    video: {type: 'string'},
    trabajadores: {type: 'string'},
  },
});
const casa = (r) => r.replace(/^~(?=\/|$)/, homedir());
const leer = (f, d = null) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return d;
  }
};
const conf = leer(casa(o.trabajadores ?? '~/claqueta/trabajadores.json'), {}) ?? {};
const colab = new Colab(conf.colab ?? {});
const orden = positionals[0] ?? 'estado';
const nombres = (n) => [...Array(n).keys()].map((i) => `claqueta-render-${i + 1}`);

if (orden === 'estado') {
  const c = leerCalientes();
  const anotadas = colab.sesionesAnotadas();
  for (const n of new Set([...Object.keys(c), ...Object.keys(anotadas).filter((x) => x.startsWith('claqueta-render-'))])) {
    const min = c[n]?.ultimo_uso ? ((Date.now() - Date.parse(c[n].ultimo_uso)) / 60000).toFixed(0) : '?';
    const oc = ocupadaPor(n);
    console.log(`${n.padEnd(20)} ${anotadas[n] ? 'encendida' : 'sin sesión'} · último uso hace ${min} min${oc ? ` · en uso: ${oc.para}` : ''}`);
  }
  const u = await colab.usage();
  console.log(`Cuenta: ${u.ritmo} CU/h ahora · saldo ${u.saldo} CU · ${u.asignaciones} VM asignadas`);
} else if (orden === 'apagar') {
  const anotadas = colab.sesionesAnotadas();
  const c = leerCalientes();
  // VM de render que el CLI tiene y nadie anotó (un render que se cortó a lo bruto): empieza a contar desde ahora.
  for (const n of Object.keys(anotadas)) if (n.startsWith('claqueta-render-') && !c[n] && !ocupadaPor(n)) anotarUso(n, {huerfana: true});
  const apagar = o.todas ? Object.keys(leerCalientes()).filter((n) => !ocupadaPor(n)) : inactivas(Number(o.inactivas));
  for (const n of apagar) {
    const r = await colab.parar(n);
    anotarUso(n, null);
    log(`${n}: apagada (${o.todas ? 'todas' : `más de ${o.inactivas} min sin trabajo`})${r.codigo === 0 ? '' : ` · ${r.salida.trim().split('\n').at(-1)}`}`);
  }
} else if (orden === 'encender') {
  if (!colab.disponible) throw new Error(`No está el CLI de Colab (${colab.cli})`);
  const n = Number(o.maquinas ?? conf.colab?.render_maquinas ?? 3);
  // Lo que se precarga, con las mismas rutas que tendrá en el envío del render (bundle/public/tomas/… y …/proyecto/…).
  let base = null;
  if (o.precargar) {
    base = join(tmpdir(), `claqueta-precarga-${process.pid}`);
    rmSync(base, {recursive: true, force: true});
    const tomas = resolve(o.precargar);
    const enlazar = (f, rel) => {
      const d = join(base, rel);
      mkdirSync(dirname(d), {recursive: true});
      symlinkSync(f, d);
    };
    const andar = (d) => {
      for (const e of readdirSync(d)) {
        const f = join(d, e);
        const s = statSync(f);
        if (s.isDirectory()) andar(f);
        else if (e === 'toma.json' && leer(f)?.estado === 'buena')
          for (const m of ['camara.proxy.mp4', 'voz.wav']) if (existsSync(join(d, m))) enlazar(join(d, m), join('bundle/public/tomas', relative(tomas, d), m));
      }
    };
    if (existsSync(tomas)) andar(tomas);
    const rec = o.proyecto && o.video ? join(resolve(o.proyecto), 'recursos', o.video) : null;
    if (rec && existsSync(rec)) enlazar(rec, join('bundle/public/proyecto/recursos', o.video));
  }
  const man = base && existsSync(base) ? manifiesto(base) : new Map();
  const highMem = conf.colab?.render_high_mem ?? true;
  const t0 = Date.now();
  const res = await Promise.all(
    nombres(n).map(async (nombre) => {
      const vm = new VmColab(nombre, colab, {highMem, gpu: conf.colab?.render_gpu, caliente: true, para: `precarga (pid ${process.pid})`});
      try {
        const reusada = await vm.encender();
        const sub = man.size ? await vm.subirCache(base, man) : {ficheros: 0, bytes: 0};
        return `${nombre}: ${reusada ? 'caliente' : 'encendida'} · ${sub.ficheros} ficheros nuevos (${(sub.bytes / 1e6).toFixed(0)} MB)`;
      } catch (e) {
        vm.retirado = e.message;
        return `${nombre}: ${e.message.slice(0, 200)}`;
      } finally {
        await vm.cerrar().catch(() => undefined);
      }
    }),
  );
  if (base) rmSync(base, {recursive: true, force: true});
  log(`Colab calientes en ${((Date.now() - t0) / 1000).toFixed(0)} s${man.size ? ` (precarga: ${man.size} ficheros)` : ''}\n  ${res.join('\n  ')}`);
} else {
  console.error(`Orden desconocida: ${orden} (estado, apagar, encender). Estado en ${DIR_COLAB}`);
  process.exit(2);
}
process.exit(0);
