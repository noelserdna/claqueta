// Claqueta · importa un «paquete» de vídeo (docs/PAQUETE.md) a un proyecto: guion, voces, hoja de montaje y encargo.
// Valida el paquete entero antes de escribir nada; al reimportar conserva lo ya grabado (piezas con clip, marcas,
// tapar, recursos) y avisa de las anclas que desaparecen en vez de borrarlas. Sin dependencias: solo Node (ffprobe, si
// está, para la duración de las voces).
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { analizarGuion, textoHablado } from '../prompter/guion.mjs';
import { POR_DEFECTO, SISTEMAS, comprobarEncargo, encargoDeVideo, mezclar } from './encargo.mjs';

export const TIPOS_ROTULO = ['titulo', 'lista', 'cierre'];
const RE_VIDEO = /^[a-z0-9][a-z0-9._-]*$/i;

const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const dos = (n) => String(n).padStart(2, '0');
const norm = (s) => textoHablado(String(s ?? '')).replace(/\s+/g, ' ').trim();
/** Para comparar guion y voz: sin notas, sin mayúsculas (la voz no grita las MAYÚSCULAS de énfasis) y sin dobles espacios. */
const plano = (s) => norm(s).normalize('NFC').toLowerCase();
const corto = (s, n = 90) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Índice de la frase de `texto` que es `f` (comparada sin notas ni espacios de más), o -1. */
function indiceFrase(texto, f) {
  const n = norm(f);
  return texto.findIndex((x) => norm(x) === n);
}

/** Compara las frases del guion con el texto enviado a la voz. Devuelve null si coinciden o el primer desacuerdo. */
export function compararVoz(frases, textoVoz) {
  let resto = plano(textoVoz);
  for (let i = 0; i < frases.length; i++) {
    const p = plano(frases[i]);
    if (!p) continue;
    if (resto.startsWith(p)) { resto = resto.slice(p.length).trimStart(); continue; }
    return { frase: i + 1, guion: frases[i], voz: resto.slice(0, Math.max(p.length, 40)) };
  }
  return resto ? { sobra: resto } : null;
}

/** Duración de un audio con ffprobe, o null si no hay ffprobe o no lo entiende. */
function duracionAudio(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  const d = r.status === 0 ? Number.parseFloat(r.stdout) : Number.NaN;
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** Título del rótulo de portada: «<nivel> · Lección <n> · <título>» (lo que falte, fuera). */
export function textoPortada(v) {
  const leccion = v.leccion === undefined || v.leccion === null || v.leccion === '' ? null : /^\d+$/.test(String(v.leccion)) ? `Lección ${v.leccion}` : String(v.leccion);
  return [v.nivel, leccion, v.titulo].filter((x) => x !== undefined && x !== null && String(x).trim()).join(' · ');
}

/**
 * Lee y valida un paquete. No escribe nada.
 * @returns {{errores: Array, avisos: Array, datos: object|null}}
 */
export function leerPaquete(dir) {
  const problemas = [];
  const anota = (nivel, toma, campo, mensaje) => problemas.push({ nivel, toma: toma ?? null, campo, mensaje });
  const err = (...a) => anota('error', ...a);
  const avi = (...a) => anota('aviso', ...a);
  const fin = (datos = null) => ({ errores: problemas.filter((p) => p.nivel === 'error'), avisos: problemas.filter((p) => p.nivel === 'aviso'), datos });
  const leer = (nombre) => {
    try { return JSON.parse(readFileSync(join(dir, nombre), 'utf8')); } catch (e) { err(null, nombre, `no es JSON válido: ${e.message}`); return undefined; }
  };

  if (!existsSync(dir) || !statSync(dir).isDirectory()) { err(null, 'paquete', `no existe la carpeta del paquete «${dir}»`); return fin(); }

  // ── video.json ──
  if (!existsSync(join(dir, 'video.json'))) { err(null, 'video.json', 'falta video.json en el paquete (obligatorio: {video, titulo, nivel, leccion, idioma, presentador, marca, web})'); return fin(); }
  const v = leer('video.json');
  if (v === undefined) return fin();
  if (!esObjeto(v)) { err(null, 'video.json', 'debe ser un objeto'); return fin(); }
  if (typeof v.video !== 'string' || !RE_VIDEO.test(v.video)) err(null, 'video.json.video', `«video» es el nombre del vídeo (letras, números, «-», «_» o «.»), p. ej. "a01-diseno-servidores" (es ${JSON.stringify(v.video)})`);
  if (typeof v.titulo !== 'string' || !v.titulo.trim()) err(null, 'video.json.titulo', 'falta «titulo»');
  if (v.presentador !== undefined && typeof v.presentador !== 'boolean') err(null, 'video.json.presentador', '«presentador» es true o false');
  if (v.web !== undefined && typeof v.web !== 'boolean') err(null, 'video.json.web', '«web» es true o false');
  if (typeof v.video === 'string' && basename(dir) !== v.video) avi(null, 'video.json.video', `la carpeta se llama «${basename(dir)}» y el vídeo «${v.video}»: manda video.json`);
  const video = { ...v, presentador: v.presentador ?? false, web: v.web ?? true };

  // ── guion.txt ──
  if (!existsSync(join(dir, 'guion.txt'))) { err(null, 'guion.txt', 'falta guion.txt: es la única fuente de frases y acciones'); return fin(); }
  const guionTexto = readFileSync(join(dir, 'guion.txt'), 'utf8');
  const g = analizarGuion(guionTexto);
  for (const a of g.avisos) anota(a.nivel, null, 'guion.txt', `línea ${a.linea}: ${a.mensaje}`);
  const tomas = g.tomas;
  const porN = new Map(tomas.map((t) => [t.n, t]));

  // ── voz/ ──
  const dirVoz = join(dir, 'voz');
  const voces = new Map();
  for (const t of tomas) {
    const mp3 = join(dirVoz, `toma-${dos(t.n)}.mp3`);
    const txt = join(dirVoz, `toma-${dos(t.n)}.txt`);
    if (!existsSync(mp3)) err(t.n, 'voz', `la toma ${t.n} no tiene voz: falta voz/toma-${dos(t.n)}.mp3`);
    else if (statSync(mp3).size === 0) avi(t.n, 'voz', `voz/toma-${dos(t.n)}.mp3 está vacío`);
    if (!existsSync(txt)) { err(t.n, 'voz', `falta voz/toma-${dos(t.n)}.txt (el texto exacto enviado a la voz)`); continue; }
    const d = compararVoz(t.texto, readFileSync(txt, 'utf8'));
    if (d?.sobra) err(t.n, 'voz', `voz/toma-${dos(t.n)}.txt dice más que el guion: sobra «${corto(d.sobra)}»`);
    else if (d) err(t.n, 'voz', `la frase ${d.frase} del guion no coincide con voz/toma-${dos(t.n)}.txt: guion «${corto(d.guion)}», voz «${corto(d.voz)}»`);
    voces.set(t.n, { mp3, txt });
  }
  if (existsSync(dirVoz)) {
    for (const f of readdirSync(dirVoz)) {
      const m = /^toma-(\d+)\.(mp3|txt)$/.exec(f);
      if (m && !porN.has(Number(m[1]))) avi(Number(m[1]), 'voz', `voz/${f} no corresponde a ninguna toma del guion: no se importa`);
    }
  }

  // ── tomas.json ──
  const extra = new Map();
  if (existsSync(join(dir, 'tomas.json'))) {
    let tj = leer('tomas.json');
    if (esObjeto(tj) && Array.isArray(tj.tomas)) tj = tj.tomas;
    if (tj !== undefined && !Array.isArray(tj)) err(null, 'tomas.json', 'debe ser una lista de tomas ([{n, bloque, comprobaciones, …}])');
    for (const [i, x] of (Array.isArray(tj) ? tj : []).entries()) {
      const c = `tomas.json[${i}]`;
      if (!esObjeto(x) || !Number.isInteger(x.n)) { err(null, c, 'cada toma es un objeto con «n» entero'); continue; }
      const t = porN.get(x.n);
      if (!t) { err(x.n, c, `la toma ${x.n} no está en guion.txt`); continue; }
      if (extra.has(x.n)) err(x.n, c, `la toma ${x.n} está repetida`);
      const frase = (f, campo) => {
        if (f === null || f === undefined) return true;
        if (indiceFrase(t.texto, f) < 0) { err(x.n, campo, `«${corto(f, 80)}» no es una frase de la toma ${x.n}`); return false; }
        return true;
      };
      if (x.bloque !== undefined && (typeof x.bloque !== 'string' || !x.bloque.trim())) err(x.n, `${c}.bloque`, '«bloque» es un texto');
      if (x.comprobaciones !== undefined) {
        if (!Array.isArray(x.comprobaciones)) err(x.n, `${c}.comprobaciones`, 'es una lista de textos');
        else x.comprobaciones.forEach((k, j) => { if (typeof k !== 'string' || !k.trim()) err(x.n, `${c}.comprobaciones[${j}]`, 'comprobación vacía'); });
      }
      if (x.estado_antes !== undefined && x.estado_antes !== null && typeof x.estado_antes !== 'string') err(x.n, `${c}.estado_antes`, 'es un texto');
      if (x.margen_final_s !== undefined && x.margen_final_s !== null && !(typeof x.margen_final_s === 'number' && x.margen_final_s >= 0 && x.margen_final_s <= 10)) err(x.n, `${c}.margen_final_s`, 'son segundos, de 0 a 10');
      if (x.resaltar !== undefined && !Array.isArray(x.resaltar)) err(x.n, `${c}.resaltar`, 'es una lista de {que, en_frase}');
      (Array.isArray(x.resaltar) ? x.resaltar : []).forEach((r, j) => {
        const cr = `${c}.resaltar[${j}]`;
        if (!esObjeto(r) || typeof r.que !== 'string' || !r.que.trim()) err(x.n, cr, 'falta «que»: el texto que hay que señalar');
        else if (r.en_frase === null || r.en_frase === undefined) err(x.n, `${cr}.en_frase`, 'falta «en_frase»: la frase en que se señala');
        else frase(r.en_frase, `${cr}.en_frase`);
      });
      if (x.rotulos !== undefined && !Array.isArray(x.rotulos)) err(x.n, `${c}.rotulos`, 'es una lista de {tipo, texto, en_frase}');
      (Array.isArray(x.rotulos) ? x.rotulos : []).forEach((r, j) => {
        const cr = `${c}.rotulos[${j}]`;
        if (!esObjeto(r) || !TIPOS_ROTULO.includes(r.tipo)) { err(x.n, `${cr}.tipo`, `«tipo» es ${TIPOS_ROTULO.join(', ')}`); return; }
        if (r.tipo === 'lista' && (typeof r.texto !== 'string' || !r.texto.trim())) err(x.n, `${cr}.texto`, 'un rótulo de lista necesita «texto» (una línea por elemento)');
        if (r.texto !== undefined && r.texto !== null && typeof r.texto !== 'string') err(x.n, `${cr}.texto`, 'es un texto');
        frase(r.en_frase, `${cr}.en_frase`);
      });
      extra.set(x.n, x);
    }
  } else avi(null, 'tomas.json', 'no hay tomas.json: las tomas van sin comprobaciones, rótulos ni resaltados');

  // ── entorno.json ──
  const hayPantalla = tomas.some((t) => t.plano !== 'cámara');
  let entorno = null;
  let privacidad = { tapar: [], no_mostrar: [] };
  if (existsSync(join(dir, 'entorno.json'))) {
    const ej = leer('entorno.json');
    if (ej !== undefined && !esObjeto(ej)) err(null, 'entorno.json', 'debe ser un objeto {entorno, privacidad}');
    else if (ej !== undefined) {
      entorno = ej.entorno;
      if (entorno === undefined && (ej.codigo || ej.preparar)) { entorno = { ...ej }; delete entorno.privacidad; avi(null, 'entorno.json', 'el entorno va dentro de «entorno» ({entorno, privacidad}); se lee igual'); }
      if (ej.privacidad !== undefined) {
        if (!esObjeto(ej.privacidad)) err(null, 'entorno.json.privacidad', 'es un objeto {tapar, no_mostrar}');
        else {
          for (const k of ['tapar', 'no_mostrar']) {
            const l = ej.privacidad[k] ?? [];
            if (!Array.isArray(l) || l.some((s) => typeof s !== 'string')) err(null, `entorno.json.privacidad.${k}`, 'es una lista de textos');
          }
          privacidad = { tapar: [], no_mostrar: [], ...ej.privacidad };
        }
      }
      if (!esObjeto(entorno)) err(null, 'entorno.json.entorno', 'falta el bloque «entorno» (docs/ENCARGO.md §2)');
      else {
        if (entorno.sistema !== undefined && !SISTEMAS.includes(entorno.sistema)) err(null, 'entorno.json.entorno.sistema', `«sistema» es ${SISTEMAS.join(' o ')}`);
        if (!esObjeto(entorno.codigo) || !entorno.codigo.origen) err(null, 'entorno.json.entorno.codigo', 'falta «codigo.origen»: el zip, el repo o la carpeta de donde sale lo que se enseña');
        if (!Array.isArray(entorno.preparar) || !entorno.preparar.length || entorno.preparar.some((s) => typeof s !== 'string' || !s.trim())) err(null, 'entorno.json.entorno.preparar', 'falta «preparar»: las órdenes que dejan el proyecto listo (al menos una)');
        for (const k of ['reiniciar', 'servidores']) if (entorno[k] !== undefined && !Array.isArray(entorno[k])) err(null, `entorno.json.entorno.${k}`, 'es una lista');
        if (Array.isArray(entorno.servidores)) entorno.servidores.forEach((s, i) => { if (!esObjeto(s) || !s.orden) err(null, `entorno.json.entorno.servidores[${i}]`, 'cada servidor necesita «orden»'); });
      }
    }
  } else if (hayPantalla) err(null, 'entorno.json', 'falta entorno.json: hay tomas de pantalla y hace falta saber cómo se prepara el ordenador');

  return fin({ dir, video, guionTexto, tomas, voces, extra, entorno, privacidad });
}

/** La toma de la hoja que sale del paquete (sin fusionar con lo que ya hubiera). */
function tomaDelPaquete(t, x, video, voz) {
  const texto = t.texto;
  const acciones = [];
  let ultima = null;
  for (const l of t.lineas) {
    if (l.tipo === 'frase') { const h = textoHablado(l.texto); if (h) ultima = h; }
    else if (l.tipo === 'accion') {
      const m = /^teclear:\s*(.*)$/i.exec(l.texto);
      acciones.push(m ? { tras_frase: ultima, accion: 'teclear', detalle: m[1] } : { tras_frase: ultima, accion: 'hacer', detalle: l.texto });
    }
  }
  // Resaltar: acción `senalar` anclada a la frase anterior (se señala cuando empieza `en_frase`), que la skill de
  // grabar mide y convierte en marca con ese `en_frase`.
  const posicion = (a) => (a.tras_frase === null ? -1 : indiceFrase(texto, a.tras_frase));
  for (const r of x?.resaltar ?? []) {
    const i = indiceFrase(texto, r.en_frase);
    const a = { tras_frase: i > 0 ? texto[i - 1] : null, tipo: 'senalar', texto: r.que, en_frase: texto[i] };
    for (const k of ['donde', 'fichero', 'linea', 'lineas', 'segundos']) if (r[k] !== undefined) a[k] = r[k];
    // Detrás de las acciones del guion con la misma ancla.
    let j = acciones.length;
    while (j > 0 && posicion(acciones[j - 1]) > posicion(a)) j--;
    acciones.splice(j, 0, a);
  }

  const piezas = [];
  const cuenta = { lista: 0 };
  for (const r of x?.rotulos ?? []) {
    const i = r.en_frase === null || r.en_frase === undefined ? -1 : indiceFrase(texto, r.en_frase);
    const entra = i < 0 ? null : texto[i];
    if (r.tipo === 'titulo') {
      piezas.push({ id: `${t.n}t`, tipo: 'slide', entra_en_frase: entra, texto: r.texto || textoPortada(video), duracion_s: null, sin_logo: true, origen: 'paquete' });
    } else if (r.tipo === 'lista') {
      cuenta.lista++;
      piezas.push({ id: `${t.n}r${cuenta.lista > 1 ? cuenta.lista : ''}`, tipo: 'slide', entra_en_frase: entra, texto: r.texto, duracion_s: null, origen: 'paquete' });
    } else {
      piezas.push({ id: `${t.n}z`, tipo: 'slide', entra_en_frase: entra, texto: r.texto || video.marca || video.titulo, duracion_s: null, sin_logo: true, cierre: true, origen: 'paquete' });
    }
  }

  const palabras = texto.join(' ').split(/\s+/).filter(Boolean).length;
  const dur = voz ? duracionAudio(voz.mp3) : null;
  const toma = {
    n: t.n,
    bloque: x?.bloque ?? t.etiqueta,
    plano: t.plano === 'cámara' ? 'camara' : t.plano,
    palabras,
    duracion_estimada_s: Math.round(dur ?? palabras / 2.4),
    texto,
    acciones,
    piezas,
  };
  if (x?.comprobaciones?.length) toma.comprobaciones = x.comprobaciones;
  if (typeof x?.estado_antes === 'string' && x.estado_antes.trim()) toma.estado_antes = x.estado_antes;
  if (typeof x?.margen_final_s === 'number') toma.margen_final_s = x.margen_final_s;
  return toma;
}

/** Frases ancla de una pieza conservada (entra/sale y las de sus marcas). */
function anclasDePieza(p) {
  const r = [];
  for (const k of ['entra_en_frase', 'sale_en_frase']) if (typeof p[k] === 'string') r.push([k, p[k]]);
  for (const [i, m] of (Array.isArray(p.pantalla?.marcas) ? p.pantalla.marcas : []).entries()) {
    for (const k of ['en_frase', 'nombra']) if (typeof m?.[k] === 'string') r.push([`pantalla.marcas[${i}].${k}`, m[k]]);
  }
  return r;
}
const conClip = (p) => Boolean(p?.clip || p?.recurso);

/** Une la toma del paquete con la que ya había en la hoja: lo del paquete manda; lo grabado se conserva. */
function fusionarToma(nueva, vieja, anota, cuenta) {
  if (!vieja) return nueva;
  // Lo que no dice el paquete (grabar_pantalla, tapar, acelerar, cambios_plano, quitar…) se queda como estaba.
  const r = { ...vieja, ...nueva };
  const generadas = new Map(nueva.piezas.map((p) => [String(p.id), p]));
  const usadas = new Set();
  const piezas = [];
  for (const p of Array.isArray(vieja.piezas) ? vieja.piezas : []) {
    const id = String(p?.id);
    const g = generadas.get(id);
    if (g) {
      usadas.add(id);
      // Rótulo del paquete: si ya se le puso imagen o clip (p. ej. el cierre con su PNG), se conserva el tipo y la fuente.
      piezas.push(conClip(p) ? { ...p, entra_en_frase: g.entra_en_frase, ...(g.sin_logo ? { sin_logo: true } : {}), origen: 'paquete' } : { ...p, ...g });
      if (conClip(p)) cuenta.piezas_con_clip++;
      continue;
    }
    if (p?.origen === 'paquete' && !conClip(p)) { anota('aviso', nueva.n, `piezas.${id}`, `el rótulo «${id}» ya no está en tomas.json: se quita`); continue; }
    if (p?.origen === 'paquete') anota('aviso', nueva.n, `piezas.${id}`, `el rótulo «${id}» ya no está en tomas.json, pero tiene clip: se conserva (quítalo a mano si sobra)`);
    piezas.push(p);
    if (conClip(p)) cuenta.piezas_con_clip++;
    cuenta.marcas += Array.isArray(p?.pantalla?.marcas) ? p.pantalla.marcas.length : 0;
    cuenta.tapar += Array.isArray(p?.clip?.tapar) ? p.clip.tapar.length : 0;
    for (const [campo, f] of anclasDePieza(p ?? {})) {
      if (indiceFrase(nueva.texto, f) < 0) anota('aviso', nueva.n, `piezas.${id}.${campo}`, `la frase ancla «${corto(f, 80)}» ya no está en el guion: la pieza se conserva; cambia el ancla a mano`);
    }
  }
  for (const g of nueva.piezas) if (!usadas.has(String(g.id))) piezas.push(g);
  r.piezas = piezas;
  for (const [i, cp] of (Array.isArray(vieja.cambios_plano) ? vieja.cambios_plano : []).entries()) {
    if (typeof cp?.tras_frase === 'string' && indiceFrase(nueva.texto, cp.tras_frase) < 0) anota('aviso', nueva.n, `cambios_plano[${i}]`, `la frase ancla «${corto(cp.tras_frase, 80)}» ya no está en el guion: se conserva`);
  }
  for (const [i, a] of (Array.isArray(vieja.acelerar) ? vieja.acelerar : []).entries()) {
    if (typeof a?.desde_frase === 'string' && indiceFrase(nueva.texto, a.desde_frase) < 0) anota('aviso', nueva.n, `acelerar[${i}]`, `la frase «${corto(a.desde_frase, 80)}» ya no está en el guion: se conserva`);
  }
  return r;
}

/** Copia un fichero si no está ya igual. Devuelve true si escribió. */
function copiar(origen, destino) {
  if (existsSync(destino)) {
    const a = statSync(origen); const b = statSync(destino);
    if (a.size === b.size && readFileSync(origen).equals(readFileSync(destino))) return false;
  }
  mkdirSync(dirname(destino), { recursive: true });
  copyFileSync(origen, destino);
  return true;
}
function escribir(fichero, contenido) {
  if (existsSync(fichero) && readFileSync(fichero, 'utf8') === contenido) return false;
  mkdirSync(dirname(fichero), { recursive: true });
  writeFileSync(fichero, contenido);
  return true;
}

/**
 * Importa un paquete a un proyecto.
 * @returns {{ok: boolean, video: string|null, proyecto: string, errores: Array, avisos: Array, escritos: string[], conservado: object, comprobar: object|null}}
 */
export function importarPaquete(dirPaquete, proyecto) {
  dirPaquete = resolve(dirPaquete);
  proyecto = resolve(proyecto);
  const p = leerPaquete(dirPaquete);
  const salida = { ok: false, video: p.datos?.video?.video ?? null, proyecto, errores: p.errores, avisos: p.avisos, escritos: [], conservado: { piezas_con_clip: 0, marcas: 0, tapar: 0 }, comprobar: null };
  if (p.errores.length) return salida;
  const { video: v, guionTexto, tomas, voces, extra, entorno, privacidad } = p.datos;
  const video = v.video;
  const anota = (nivel, toma, campo, mensaje) => (nivel === 'error' ? salida.errores : salida.avisos).push({ nivel, toma: toma ?? null, campo, mensaje });
  const escrito = (rel, hecho) => { if (hecho) salida.escritos.push(rel); };

  mkdirSync(proyecto, { recursive: true });

  // ── la hoja ──
  const fHoja = join(proyecto, 'montaje', `${video}.json`);
  let vieja = null;
  if (existsSync(fHoja)) {
    try { vieja = JSON.parse(readFileSync(fHoja, 'utf8')); } catch (e) { anota('error', null, 'montaje', `montaje/${video}.json no es JSON válido (${e.message}): arréglalo o bórralo antes de importar`); return salida; }
  }
  const viejas = new Map((Array.isArray(vieja?.tomas) ? vieja.tomas : []).map((t) => [t?.n, t]));
  const nuevas = tomas.map((t) => fusionarToma(tomaDelPaquete(t, extra.get(t.n), v, voces.get(t.n)), viejas.get(t.n), anota, salida.conservado));
  for (const [n, t] of viejas) {
    if (tomas.some((x) => x.n === n)) continue;
    const clips = (Array.isArray(t?.piezas) ? t.piezas : []).filter(conClip).length;
    anota('aviso', n, 'tomas', `la toma ${n} ya no está en el guion: se quita de la hoja${clips ? ` (tenía ${clips} pieza(s) con clip; la hoja anterior queda en montaje/.anteriores/)` : ''}`);
  }
  const hoja = {
    ...(vieja ?? {}),
    codigo: vieja?.codigo ?? video.split(/[-_]/)[0].toUpperCase(),
    titulo: v.titulo,
    presentador: v.presentador,
    voz_existente: `voz/${video}/toma-{nn}.mp3`,
    pausa_max_s: vieja && 'pausa_max_s' in vieja ? vieja.pausa_max_s : null,
    ...(v.idioma ? { idioma: v.idioma } : {}),
    tomas: nuevas,
  };
  const textoHoja = `${JSON.stringify(hoja, null, 2)}\n`;
  // Si no cambia nada (aunque el fichero esté escrito de otra forma), no se toca.
  if (!vieja || !igual(vieja, hoja)) {
    if (vieja) {
      const sello = new Date().toISOString().replace(/[:.]/g, '-');
      escrito(`montaje/.anteriores/${video}.${sello}.json`, escribir(join(proyecto, 'montaje', '.anteriores', `${video}.${sello}.json`), readFileSync(fHoja, 'utf8')));
    }
    escrito(`montaje/${video}.json`, escribir(fHoja, textoHoja));
  }

  // ── guion y voces ──
  escrito(`prompter/${video}.txt`, escribir(join(proyecto, 'prompter', `${video}.txt`), guionTexto));
  for (const [n, f] of voces) {
    escrito(`voz/${video}/toma-${dos(n)}.mp3`, copiar(f.mp3, join(proyecto, 'voz', video, `toma-${dos(n)}.mp3`)));
    escrito(`voz/${video}/toma-${dos(n)}.txt`, copiar(f.txt, join(proyecto, 'voz', video, `toma-${dos(n)}.txt`)));
  }

  // ── el código, si viene dentro del paquete ──
  const origen = entorno?.codigo?.origen;
  if (typeof origen === 'string' && !isAbsolute(origen) && !/^[a-z]+:\/\//i.test(origen) && !/^git@/.test(origen) && !origen.startsWith('~')) {
    const enPaquete = join(dirPaquete, origen);
    const enProyecto = join(proyecto, origen);
    if (existsSync(enPaquete) && !existsSync(enProyecto)) { cpSync(enPaquete, enProyecto, { recursive: true }); salida.escritos.push(origen); }
  }

  // ── el encargo ──
  const fEncargo = join(proyecto, 'encargo.json');
  let encargo;
  if (existsSync(fEncargo)) {
    try { encargo = JSON.parse(readFileSync(fEncargo, 'utf8')); } catch (e) { anota('error', null, 'encargo.json', `no es JSON válido (${e.message}): no se toca`); encargo = null; }
  } else encargo = { version: 1, videos: {} };
  if (encargo) {
    if (!esObjeto(encargo.videos)) encargo.videos = {};
    const entrada = { ...(esObjeto(encargo.videos[video]) ? encargo.videos[video] : {}) };
    const general = encargoDeVideo({ ...encargo, videos: { [video]: {} } }, video);
    const deseado = { presentador: v.presentador, voz: 'existente', privacidad };
    if (entorno) deseado.entorno = entorno;
    for (const [k, valor] of Object.entries(deseado)) {
      const resuelto = k === 'entorno' ? mezclar({ entorno: POR_DEFECTO.entorno }, { entorno: valor }).entorno : k === 'privacidad' ? { ...POR_DEFECTO.privacidad, ...valor } : valor;
      if (igual(general[k], resuelto)) delete entrada[k];
      else entrada[k] = valor;
    }
    if (general.entrega.destino !== `entregas/${video}`) entrada.entrega = { ...(entrada.entrega ?? {}), destino: 'entregas/{video}' };
    if (!v.web) entrada.entrega = { ...(entrada.entrega ?? {}), formatos: ['mp4_web', 'informe'] };
    encargo.videos[video] = entrada;
    escrito('encargo.json', escribir(fEncargo, `${JSON.stringify(encargo, null, 2)}\n`));
  }
  if (!existsSync(join(proyecto, 'tema.json'))) anota('aviso', null, 'tema.json', `el proyecto no tiene tema.json: el vídeo saldrá con el tema de Claqueta${v.marca ? `, no con el de «${v.marca}»` : ''}`);

  // ── comprobar ──
  salida.comprobar = comprobarEncargo(proyecto, { video });
  salida.ok = salida.errores.length === 0 && salida.comprobar.ok;
  return salida;
}

/** El resultado en texto, para personas. */
export function informeImportar(r) {
  const l = [];
  const donde = (p) => (p.toma !== null && p.toma !== undefined ? `toma ${p.toma} · ` : '');
  if (r.errores.length) { l.push(`✗ ${r.errores.length} error(es) en el paquete:`); for (const p of r.errores) l.push(`  - ${donde(p)}${p.campo}: ${p.mensaje}`); }
  if (r.avisos.length) { l.push(`! ${r.avisos.length} aviso(s):`); for (const p of r.avisos) l.push(`  - ${donde(p)}${p.campo}: ${p.mensaje}`); }
  if (!r.comprobar) { l.push('✗ No se ha importado nada: corrige el paquete.'); return l.join('\n'); }
  const voces = r.escritos.filter((f) => f.startsWith(`voz/${r.video}/`));
  const resto = r.escritos.filter((f) => !voces.includes(f));
  const lista = [...resto, ...(voces.length ? [`voz/${r.video}/ (${voces.length} fichero(s))`] : [])];
  l.push(`✓ Importado «${r.video}» en ${r.proyecto}: ${lista.length ? lista.join(', ') : 'nada cambia'}.`);
  const c = r.conservado;
  if (c.piezas_con_clip || c.marcas || c.tapar) l.push(`  Conservado de antes: ${c.piezas_con_clip} pieza(s) con clip, ${c.marcas} marca(s), ${c.tapar} tapa(s).`);
  const pr = r.comprobar.problemas;
  l.push(r.comprobar.ok ? `✓ comprobar: el encargo vale${r.comprobar.avisos ? `, con ${r.comprobar.avisos} aviso(s)` : ''}.` : `✗ comprobar: ${r.comprobar.errores} error(es).`);
  for (const p of pr) l.push(`  - [${p.nivel}${p.toma !== null ? ` · toma ${p.toma}` : ''}] ${p.campo}: ${p.mensaje}`);
  return l.join('\n');
}
