#!/usr/bin/env node
// Claqueta · graba una toma con voz existente SIN interfaz, hablando con el prompter que está en marcha (su API HTTP).
//   node prompter/claqueta-grabar-voz.mjs <vídeo> <toma> [--puerto 4700] [--reproduccion servidor|ninguna]
//        [--ventana <app>] [--buena] [--margen 0.5]
// Entra en la toma, elige la ventana (si se pide), graba, deja sonar la voz entera (o no suena, con «ninguna»), para
// y, con --buena, la marca como buena (y se encola para el procesador). Escribe en la salida la ficha (toma.json).
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const USO = `Uso: node prompter/claqueta-grabar-voz.mjs <vídeo> <toma> [--puerto 4700] [--reproduccion servidor|ninguna]
          [--ventana <app>] [--buena] [--margen <s>] [--duracion <s>]`;

const fallo = (m) => { console.error(`✗ ${m}`); process.exit(1); };
let a;
try {
  a = parseArgs({
    allowPositionals: true,
    options: {
      puerto: { type: 'string', default: '4700' }, reproduccion: { type: 'string', default: 'servidor' },
      ventana: { type: 'string' }, buena: { type: 'boolean', default: false }, margen: { type: 'string', default: '0.5' },
      duracion: { type: 'string' }, ayuda: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (e) { fallo(`${e.message}\n${USO}`); }
const { values: o, positionals: [video, toma] } = a;
if (o.ayuda) { console.log(USO); process.exit(0); }
if (!video || !toma) fallo(`Faltan el vídeo y la toma.\n${USO}`);
if (!['servidor', 'ninguna'].includes(o.reproduccion)) fallo('--reproduccion: servidor o ninguna (la web es la página del prompter)');
const BASE = `http://127.0.0.1:${Number(o.puerto)}`;

const api = async (ruta, cuerpo) => {
  const r = await fetch(`${BASE}${ruta}`, cuerpo === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${ruta}: ${d?.error ?? r.status}`);
  return d;
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lo que dura el audio (ffprobe), en segundos. */
const duracionDe = (fichero) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', fichero], { encoding: 'utf8' });
  const s = Number(r.stdout?.trim());
  return Number.isFinite(s) && s > 0 ? s : null;
};

try {
  await api('/api/estado').catch(() => fallo(`no hay ningún prompter escuchando en ${BASE} (arráncalo con ./claqueta o node prompter/servidor.mjs)`));
  const sesion = await api('/api/entrar', { video, toma: Number(toma) });
  if (!sesion.voz_existente) fallo(`la toma ${toma} de ${video} no tiene voz_existente en su hoja de montaje`);
  if (!sesion.voz_existente.existe) fallo(`no existe la voz «${sesion.voz_existente.fichero}»`);
  // Ventana: la recordada, o la de la app que se pida.
  let e = await api('/api/estado');
  for (let i = 0; i < 50 && (e.grabador?.preparado === null || !e.grabador?.listo); i++) { await espera(100); e = await api('/api/estado'); }
  if (e.pide_ventana) {
    if (!o.ventana) fallo('la toma graba pantalla y no hay ventana elegida: pásala con --ventana <app>');
    const { ventanas } = await api('/api/ventanas');
    const v = ventanas.find((x) => x.app === o.ventana) ?? ventanas.find((x) => x.app.toLowerCase().includes(o.ventana.toLowerCase()));
    if (!v) fallo(`no hay ninguna ventana de «${o.ventana}» (hay: ${[...new Set(ventanas.map((x) => x.app))].join(', ')})`);
    await api('/api/ventana', { id: v.id });
    await espera(300);
  }
  const { proyecto } = e;
  const dura = o.duracion ? Number(o.duracion) : duracionDe(`${proyecto}/${sesion.voz_existente.fichero}`);
  if (!dura) fallo('no sé lo que dura la voz (falta ffprobe): pásalo con --duracion <s>');
  const g = await api('/api/grabar', { reproduccion: o.reproduccion });
  console.error(`grabando ${video} toma ${g.toma} intento ${g.intento}: ${dura.toFixed(1)} s de voz…`);
  await espera((dura + Number(o.margen)) * 1000);
  const ficha = await api('/api/parar', {});
  if (o.buena) await api('/api/buena', {});
  console.log(JSON.stringify({ ...ficha, ...(o.buena ? { estado: 'buena' } : {}) }, null, 2));
} catch (e) {
  fallo(e.message);
}
