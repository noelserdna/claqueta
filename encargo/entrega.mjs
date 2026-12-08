// Claqueta · entrega lo montado en la carpeta fija del vídeo (docs/PAQUETE.md §3): guarda la versión anterior en vN/,
// copia MP4, subtítulos, capítulos y plan, y escribe el informe y entrega.json con su estado. Sin dependencias: solo
// Node (ffprobe, si está, para medir el MP4).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { encargoDeVideo } from './encargo.mjs';

/** Tramos más rápidos que esto, fuera de las esperas (`clip.acelerar`), se avisan: no se lee lo que pasa. */
export const FACTOR_MAX = 2;

const leerJSON = (f) => JSON.parse(readFileSync(f, 'utf8'));
const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function duracionVideo(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  const d = r.status === 0 ? Number.parseFloat(r.stdout) : Number.NaN;
  return Number.isFinite(d) && d > 0 ? d : null;
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Tramos de clip a más de ×FACTOR_MAX que no caen dentro de un `acelerar` de su pieza en la hoja. */
export function tramosRapidos(plan, hoja) {
  const fps = plan?.fps || 30;
  const acelerar = new Map();
  for (const t of Array.isArray(hoja?.tomas) ? hoja.tomas : []) {
    for (const p of Array.isArray(t?.piezas) ? t.piezas : []) {
      if (Array.isArray(p?.clip?.acelerar)) acelerar.set(`${t.n}/${p.id}`, p.clip.acelerar);
    }
  }
  const r = [];
  for (const s of Array.isArray(plan?.segmentos) ? plan.segmentos : []) {
    for (const p of Array.isArray(s?.piezas) ? s.piezas : []) {
      for (const tr of Array.isArray(p?.pantalla?.tramos) ? p.pantalla.tramos : []) {
        if (!(Number.isFinite(tr.factor) && tr.factor > FACTOR_MAX)) continue;
        const desde = tr.origen_s;
        const hasta = tr.origen_s + (tr.duracion * tr.factor) / fps;
        const esperas = acelerar.get(`${s.toma}/${p.id}`) ?? [];
        const enEspera = esperas.some((a) => Number(a.desde) - 0.1 <= desde && hasta <= Number(a.hasta) + 0.1);
        if (!enEspera) r.push({ toma: s.toma, pieza: p.id, factor: Math.round(tr.factor * 100) / 100, desde_s: Math.round(desde * 100) / 100, hasta_s: Math.round(hasta * 100) / 100 });
      }
    }
  }
  return r;
}

/**
 * Entrega un vídeo montado.
 * @param {string} proyecto carpeta del proyecto
 * @param {string} video nombre del vídeo
 * @param {{desde: string, notas?: string}} op `desde`: carpeta de salida del montador; `notas`: Markdown que se añade al informe
 */
export function entregarVideo(proyecto, video, op) {
  proyecto = resolve(proyecto);
  const desde = resolve(op.desde);
  const avisos = [];
  let encargo = { videos: { [video]: {} } };
  const fEncargo = join(proyecto, 'encargo.json');
  if (existsSync(fEncargo)) {
    try { encargo = leerJSON(fEncargo); } catch (e) { avisos.push(`encargo.json no es JSON válido (${e.message}): se entrega en entregas/${video}`); }
  }
  const e = encargoDeVideo(esObjeto(encargo) ? encargo : { videos: {} }, video);
  const destino = isAbsolute(e.entrega.destino) ? e.entrega.destino : join(proyecto, e.entrega.destino || `entregas/${video}`);

  // Lo que deja el montador. Si hay salida web aparte (`<vídeo>.web.mp4`), es esa.
  const nombres = {
    mp4: `${video}.mp4`, vtt: `${video}.vtt`, capitulos_json: `${video}.capitulos.json`, capitulos_vtt: `${video}.capitulos.vtt`,
    informe_md: `${video}.informe.md`, plan: `${video}.plan.json`,
  };
  const fuente = {
    mp4: [`${video}.web.mp4`, `${video}.mp4`].map((f) => join(desde, f)).find((f) => existsSync(f)) ?? null,
    vtt: join(desde, nombres.vtt), capitulos_json: join(desde, nombres.capitulos_json), capitulos_vtt: join(desde, nombres.capitulos_vtt), plan: join(desde, nombres.plan),
  };

  // 1. La versión anterior, a vN/.
  mkdirSync(destino, { recursive: true });
  const anteriores = [...Object.values(nombres), 'entrega.json'].filter((f) => existsSync(join(destino, f)));
  let anterior = null;
  if (anteriores.length) {
    const ns = readdirSync(destino).map((d) => /^v(\d+)$/.exec(d)).filter(Boolean).map((m) => Number(m[1]));
    anterior = `v${(ns.length ? Math.max(...ns) : 0) + 1}`;
    mkdirSync(join(destino, anterior));
    for (const f of anteriores) renameSync(join(destino, f), join(destino, anterior, f));
  }

  // 2. Copiar.
  const ficheros = { mp4: null, vtt: null, capitulos_json: null, capitulos_vtt: null, informe_md: nombres.informe_md, plan: null };
  for (const k of ['mp4', 'vtt', 'capitulos_json', 'capitulos_vtt', 'plan']) {
    if (fuente[k] && existsSync(fuente[k]) && statSync(fuente[k]).isFile()) { copyFileSync(fuente[k], join(destino, nombres[k])); ficheros[k] = nombres[k]; }
  }
  const formatos = Array.isArray(e.entrega.formatos) ? e.entrega.formatos : [];
  if (!ficheros.mp4) avisos.push(`falta el MP4: no hay ${video}.mp4 ni ${video}.web.mp4 en ${desde}`);
  if (formatos.includes('vtt') && !ficheros.vtt) avisos.push(`falta ${nombres.vtt} (¿se montó sin --web?)`);
  if (formatos.includes('capitulos') && !(ficheros.capitulos_json && ficheros.capitulos_vtt)) avisos.push('faltan los capítulos (.capitulos.json y .capitulos.vtt; ¿se montó sin --web?)');
  if (!ficheros.plan) avisos.push(`falta ${nombres.plan}: no se puede saber qué dijo la verificación`);

  // 3. Lo que no cuadró.
  let plan = null;
  if (ficheros.plan) { try { plan = leerJSON(join(destino, nombres.plan)); } catch (x) { avisos.push(`${nombres.plan} no es JSON válido: ${x.message}`); } }
  const verif = plan?.verificacion ?? null;
  if (plan && !verif) avisos.push('el plan no trae «verificacion» (¿se montó con --sin-verificar?)');
  const incidencias = Array.isArray(verif?.incidencias) ? verif.incidencias : [];
  for (const i of incidencias) avisos.push(`verificación · ${i.nivel} · ${i.regla} · toma ${i.toma} · ${Number(i.t_s ?? 0).toFixed(1)} s: ${i.mensaje}`);
  for (const a of Array.isArray(plan?.avisos) ? plan.avisos : []) avisos.push(`plan: ${a}`);
  if (plan?.maqueta) avisos.push('el plan es una maqueta: falta algún clip o la voz de alguna toma');
  let hoja = null;
  const fHoja = join(proyecto, 'montaje', `${video}.json`);
  if (existsSync(fHoja)) { try { hoja = leerJSON(fHoja); } catch { hoja = null; } }
  const rapidos = plan ? tramosRapidos(plan, hoja) : [];
  for (const t of rapidos) avisos.push(`tramo a ×${t.factor} fuera de las esperas: toma ${t.toma}, pieza ${t.pieza}, ${t.desde_s}–${t.hasta_s} s del clip`);

  let duracion_s = typeof plan?.duracion_s === 'number' ? plan.duracion_s : null;
  if (ficheros.mp4) {
    const medida = duracionVideo(join(destino, nombres.mp4));
    if (medida !== null) {
      if (duracion_s !== null && Math.abs(medida - duracion_s) > 1) avisos.push(`el MP4 dura ${medida.toFixed(1)} s y el plan dice ${duracion_s.toFixed(1)} s`);
      duracion_s = Math.round(medida * 100) / 100;
    }
  }

  const fLeeme = join(proyecto, 'recursos', video, 'LEEME.md');
  const leeme = existsSync(fLeeme) ? readFileSync(fLeeme, 'utf8') : null;
  const pendientes = leeme ? leeme.split('\n').filter((l) => /pendiente/i.test(l)).map((l) => l.trim()) : [];
  for (const p of pendientes) avisos.push(`LEEME de recursos: ${p.replace(/^[-*]\s*/, '')}`);

  const estado = !ficheros.mp4 ? 'fallo' : avisos.length || (verif?.errores ?? 0) > 0 ? 'revisar' : 'ok';

  // 4. Informe y entrega.json.
  const l = [`# Entrega de ${video}`, ''];
  l.push(`- **Estado**: ${estado}${estado === 'ok' ? '' : estado === 'revisar' ? ' (hay avisos: míralos abajo)' : ' (no hay MP4)'}`);
  if (duracion_s !== null) l.push(`- **Duración**: ${mmss(duracion_s)} (${duracion_s} s)`);
  l.push(`- **Ficheros**: ${Object.values(ficheros).filter(Boolean).map((f) => `\`${f}\``).join(', ')}`);
  if (anterior) l.push(`- **Versión anterior**: \`${anterior}/\``);
  l.push('', '## Lo que no cuadró', '');
  if (avisos.length) for (const a of avisos) l.push(`- ${a}`);
  else l.push('Nada: la verificación del plan da 0 errores y 0 avisos, y no hay tramos acelerados fuera de las esperas.');
  l.push('', '## Verificación del plan', '');
  l.push(verif ? `${verif.errores ?? 0} error(es), ${verif.avisos ?? 0} aviso(s).` : 'Sin verificación.');
  if (leeme) {
    l.push('', `## Pantallas (recursos/${video}/LEEME.md)`, '');
    const cab = leeme.split('\n').find((x) => x.startsWith('# '));
    if (cab) l.push(cab.replace(/^#\s*/, ''));
    l.push(pendientes.length ? `${pendientes.length} pendiente(s), arriba.` : 'Sin pendientes.');
  }
  if (op.notas && existsSync(op.notas)) l.push('', '## Notas de la producción', '', readFileSync(op.notas, 'utf8').trim());
  writeFileSync(join(destino, nombres.informe_md), `${l.join('\n')}\n`);

  const entrega = { video, estado, ficheros, duracion_s, avisos, ...(anterior ? { anterior } : {}), fecha: new Date().toISOString() };
  writeFileSync(join(destino, 'entrega.json'), `${JSON.stringify(entrega, null, 2)}\n`);
  return { ...entrega, destino };
}

export function informeEntregar(r) {
  const l = [`${r.estado === 'ok' ? '✓' : r.estado === 'revisar' ? '!' : '✗'} ${r.video}: ${r.estado} → ${r.destino}${r.anterior ? ` (anterior en ${r.anterior}/)` : ''}`];
  if (r.duracion_s !== null) l.push(`  Duración: ${mmss(r.duracion_s)}`);
  for (const a of r.avisos) l.push(`  - ${a}`);
  return l.join('\n');
}
