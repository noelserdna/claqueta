// Claqueta · el encargo: lo que hay que producir y cómo (docs/ENCARGO.md).
// Lee <proyecto>/encargo.json, las hojas de montaje, los guiones y las voces, y devuelve la lista de lo que falta o no
// cuadra. Sin dependencias: solo Node.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { analizarGuion, textoHablado } from '../prompter/guion.mjs';

export const VERSION = 1;
export const FORMATOS = ['mp4_web', 'vtt', 'capitulos', 'informe', 'clips', 'leeme'];
export const FORMATOS_POR_DEFECTO = ['mp4_web', 'vtt', 'capitulos', 'informe'];
export const SISTEMAS = ['macos', 'windows'];
export const PLANOS_HOJA = ['camara', 'cámara', 'pantalla', 'demo', 'sin_presentador', 'completa'];

/** Acciones estructuradas (skills/claqueta-grabar-pantallas/acciones.md): tipo → campos de los que hace falta uno. */
export const ACCIONES = {
  abrir: [['que']],
  ir_a: [['linea', 'texto']],
  senalar: [['linea', 'texto', 'lineas']],
  plegar: [['lineas']],
  enfocar: [['panel']],
  teclear: [['texto']],
  permiso: [['respuesta']],
  esperar: [['hasta', 'segundos']],
  comprobar: [['texto']],
};
const ALIAS_ACCION = { 'señalar': 'senalar', 'ir a': 'ir_a' };
const ACCIONES_LIBRES = ['teclear', 'hacer'];

/** Valores por defecto de cada vídeo (lo que no diga el encargo). */
export const POR_DEFECTO = {
  presentador: true,
  voz: 'presentador',
  tomas: 'tomas',
  entorno: {
    sistema: 'macos',
    preparar: [],
    reiniciar: [],
    servidores: [],
    claude_code: null,
    ventana: { app: 'Code', ancho: 1600, alto: 900 },
    letra: { editor_pt: 18, terminal_pt: 18 },
  },
  privacidad: { tapar: [], no_mostrar: [] },
  entrega: { destino: 'entregas/{video}', formatos: FORMATOS_POR_DEFECTO },
};

const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const sinGuionBajo = (o) => (esObjeto(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) : o);
const leerJSON = (f) => JSON.parse(readFileSync(f, 'utf8'));
const esPantalla = (plano) => ['pantalla', 'demo', 'sin_presentador', 'completa'].includes(String(plano ?? '').toLowerCase());
const dos = (n) => String(n).padStart(2, '0');
const norm = (s) => textoHablado(String(s ?? '')).replace(/\s+/g, ' ').trim();

/** Mezcla: el encargo general, luego lo del vídeo. `entorno`, `privacidad` y `entrega` se mezclan por clave (y
 *  `ventana`, `letra`, `codigo` y `claude_code` del entorno, también); lo demás se sustituye. */
export function mezclar(base, extra) {
  const r = { ...base };
  for (const [k, v] of Object.entries(sinGuionBajo(extra ?? {}))) {
    if (['entorno', 'privacidad', 'entrega'].includes(k) && esObjeto(v) && esObjeto(r[k])) {
      const m = { ...r[k] };
      for (const [k2, v2] of Object.entries(sinGuionBajo(v))) {
        m[k2] = ['ventana', 'letra', 'codigo', 'claude_code'].includes(k2) && esObjeto(v2) && esObjeto(m[k2]) ? { ...m[k2], ...sinGuionBajo(v2) } : v2;
      }
      r[k] = m;
    } else r[k] = v;
  }
  return r;
}

/** Lo que vale para un vídeo: valores por defecto + encargo general + `videos.<vídeo>`. */
export function encargoDeVideo(encargo, video) {
  const { videos, version, titulo, ...general } = sinGuionBajo(encargo);
  const r = mezclar(mezclar(POR_DEFECTO, general), videos?.[video] ?? {});
  r.entrega = { ...r.entrega, destino: String(r.entrega.destino ?? '').replaceAll('{video}', video) };
  return r;
}

/** Ruta de la voz existente de una toma según el patrón de la hoja (`{nn}`, `{n}`), o null. */
export function vozDeToma(hoja, toma) {
  const p = toma.voz_existente !== undefined ? toma.voz_existente : hoja.voz_existente;
  if (typeof p !== 'string' || !p) return null;
  return p.replaceAll('{nn}', dos(toma.n)).replaceAll('{n}', String(toma.n));
}

/** ¿Hay una toma preparada a mano con su voz (tomas/<vídeo>/toma-NN/intento-K/voz.wav)? */
function tomaSoloVoz(dirTomas, video, n) {
  const d = join(dirTomas, video, `toma-${dos(n)}`);
  if (!existsSync(d)) return false;
  return readdirSync(d).some((i) => i.startsWith('intento-') && existsSync(join(d, i, 'voz.wav')) && existsSync(join(d, i, 'toma.json')));
}

/**
 * Comprueba el encargo de un proyecto.
 * @param {string} proyecto carpeta del proyecto
 * @param {{video?: string}} [op] solo ese vídeo
 * @returns {{ok: boolean, errores: number, avisos: number, videos: string[], problemas: Array<{nivel: 'error'|'aviso', video: string|null, toma: number|null, campo: string, mensaje: string}>}}
 */
export function comprobarEncargo(proyecto, op = {}) {
  const problemas = [];
  const anota = (nivel, video, toma, campo, mensaje) => problemas.push({ nivel, video: video ?? null, toma: toma ?? null, campo, mensaje });
  const err = (...a) => anota('error', ...a);
  const avi = (...a) => anota('aviso', ...a);
  const fin = (videos = []) => {
    const errores = problemas.filter((p) => p.nivel === 'error').length;
    return { ok: errores === 0, errores, avisos: problemas.length - errores, videos, problemas };
  };

  if (!existsSync(proyecto) || !statSync(proyecto).isDirectory()) { err(null, null, 'proyecto', `no existe la carpeta de proyecto «${proyecto}»`); return fin(); }
  const fEncargo = join(proyecto, 'encargo.json');
  if (!existsSync(fEncargo)) { err(null, null, 'encargo.json', 'falta encargo.json en la carpeta del proyecto (plantilla: skills/claqueta-producir/plantilla-encargo.json)'); return fin(); }
  let encargo;
  try { encargo = leerJSON(fEncargo); } catch (e) { err(null, null, 'encargo.json', `no es JSON válido: ${e.message}`); return fin(); }
  if (!esObjeto(encargo)) { err(null, null, 'encargo.json', 'debe ser un objeto'); return fin(); }
  if (encargo.version !== undefined && encargo.version !== VERSION) avi(null, null, 'version', `versión ${encargo.version}; esta herramienta conoce la ${VERSION}`);
  if (!esObjeto(encargo.videos) || !Object.keys(sinGuionBajo(encargo.videos)).length) {
    err(null, null, 'videos', '«videos» es obligatorio: un objeto con un vídeo por clave (el nombre de su hoja, sin .json), p. ej. {"01-intro": {}}');
    return fin();
  }
  let videos = Object.keys(sinGuionBajo(encargo.videos));
  if (op.video) {
    if (!videos.includes(op.video)) { err(op.video, null, 'videos', `el vídeo «${op.video}» no está en «videos» del encargo (hay: ${videos.join(', ')})`); return fin([op.video]); }
    videos = [op.video];
  }

  for (const video of videos) {
    if (!esObjeto(encargo.videos[video])) { err(video, null, `videos.${video}`, 'debe ser un objeto ({} si no cambia nada)'); continue; }
    const e = encargoDeVideo(encargo, video);
    const fHoja = join(proyecto, 'montaje', `${video}.json`);
    if (!existsSync(fHoja)) { err(video, null, 'montaje', `falta la hoja de montaje montaje/${video}.json`); continue; }
    let hoja;
    try { hoja = leerJSON(fHoja); } catch (x) { err(video, null, 'montaje', `montaje/${video}.json no es JSON válido: ${x.message}`); continue; }
    const tomas = Array.isArray(hoja.tomas) ? hoja.tomas : [];
    if (!tomas.length) { err(video, null, 'montaje.tomas', 'la hoja no tiene tomas'); continue; }

    // ── vídeo ──
    if (typeof e.presentador !== 'boolean') err(video, null, 'presentador', '«presentador» debe ser true o false');
    else if (typeof hoja.presentador === 'boolean' && hoja.presentador !== e.presentador) {
      err(video, null, 'presentador', `el encargo dice presentador ${e.presentador} y la hoja ${hoja.presentador}: tienen que coincidir`);
    } else if (e.presentador === false && hoja.presentador !== false) {
      err(video, null, 'presentador', 'el encargo pide un vídeo sin presentador y la hoja no lleva "presentador": false (el montador lo necesita en la hoja o en tema.json)');
    }
    if (!['presentador', 'existente'].includes(e.voz)) err(video, null, 'voz', `«voz» debe ser "presentador" o "existente" (es ${JSON.stringify(e.voz)})`);

    // ── guion ──
    const fGuion = join(proyecto, 'prompter', `${video}.txt`);
    let guion = null;
    if (existsSync(fGuion)) {
      const g = analizarGuion(readFileSync(fGuion, 'utf8'));
      for (const a of g.avisos) anota(a.nivel, video, null, 'prompter', `prompter/${video}.txt, línea ${a.linea}: ${a.mensaje}`);
      guion = new Map(g.tomas.map((t) => [t.n, t]));
    } else if (e.voz === 'presentador') err(video, null, 'prompter', `falta prompter/${video}.txt: el presentador lo necesita para leer`);
    else avi(video, null, 'prompter', `no hay prompter/${video}.txt (con voz existente no es imprescindible, pero claqueta-grabar-voz sí lo usa)`);

    // ── tomas ──
    const vistos = new Set();
    let hayPantalla = false;
    const dirTomas = isAbsolute(e.tomas) ? e.tomas : join(proyecto, e.tomas);
    for (const t of tomas) {
      const n = t?.n;
      if (!Number.isInteger(n)) { err(video, null, 'tomas.n', 'una toma no tiene «n» entero'); continue; }
      if (vistos.has(n)) err(video, n, 'n', `la toma ${n} está repetida`);
      vistos.add(n);
      if (!PLANOS_HOJA.includes(String(t.plano ?? '').toLowerCase())) err(video, n, 'plano', `plano «${t.plano}» no válido (camara, pantalla, demo o sin_presentador)`);
      const texto = Array.isArray(t.texto) ? t.texto : [];
      if (!texto.length) err(video, n, 'texto', 'la toma no tiene frases en «texto»');
      if (texto.some((f) => typeof f !== 'string' || !f.trim())) err(video, n, 'texto', 'hay frases vacías o que no son texto');
      const frases = new Set(texto.map(norm));
      const anclaOk = (f) => f === null || f === undefined || frases.has(norm(f));
      const graba = esPantalla(t.plano) && t.grabar_pantalla !== false;
      if (graba) hayPantalla = true;

      // guion frente a hoja
      if (guion) {
        const g = guion.get(n);
        if (!g) err(video, n, 'prompter', `la toma ${n} de la hoja no está en el prompter`);
        else {
          const enHoja = new Set(texto.map(norm));
          for (const f of g.texto) if (!enHoja.has(norm(f))) err(video, n, 'texto', `frase del guion que no está en la hoja: «${f.slice(0, 90)}»`);
          const enGuion = new Set(g.texto.map(norm));
          for (const f of texto) if (!enGuion.has(norm(f))) err(video, n, 'texto', `frase de la hoja que no está en el guion: «${String(f).slice(0, 90)}»`);
          if (esPantalla(t.plano) !== (g.plano !== 'cámara')) avi(video, n, 'plano', `la hoja dice «${t.plano}» y el guion «${g.plano}»`);
        }
      }

      // voz
      if (e.voz === 'existente') {
        const v = vozDeToma(hoja, t);
        if (v) { if (!existsSync(join(proyecto, v))) err(video, n, 'voz', `no existe la voz «${v}»`); }
        else if (!tomaSoloVoz(dirTomas, video, n)) err(video, n, 'voz', `voz existente sin audio: ni «voz_existente» en la hoja ni ${e.tomas}/${video}/toma-${dos(n)}/intento-K/{voz.wav,toma.json}`);
      } else if (e.voz === 'presentador' && vozDeToma(hoja, t)) {
        err(video, n, 'voz', 'el encargo dice que la voz la graba el presentador, pero la hoja trae «voz_existente»');
      }

      // acciones
      const acciones = t.acciones ?? [];
      if (!Array.isArray(acciones)) err(video, n, 'acciones', '«acciones» debe ser una lista');
      else {
        if (graba && !acciones.length) avi(video, n, 'acciones', 'toma de pantalla sin acciones: la grabadora no sabe qué hacer en pantalla');
        acciones.forEach((a, i) => {
          const c = `acciones[${i}]`;
          if (!esObjeto(a)) { err(video, n, c, 'cada acción es un objeto'); return; }
          if (!('tras_frase' in a)) err(video, n, c, 'falta «tras_frase» (null = al empezar la toma)');
          else if (!anclaOk(a.tras_frase)) err(video, n, `${c}.tras_frase`, `acción sin ancla: «${String(a.tras_frase).slice(0, 80)}» no es una frase de la toma`);
          if (a.tipo !== undefined) {
            const tipo = ALIAS_ACCION[a.tipo] ?? a.tipo;
            const req = ACCIONES[tipo];
            if (!req) { err(video, n, `${c}.tipo`, `tipo «${a.tipo}» desconocido (${Object.keys(ACCIONES).join(', ')})`); return; }
            for (const grupo of req) if (!grupo.some((k) => a[k] !== undefined && a[k] !== '' && a[k] !== null)) err(video, n, c, `«${tipo}» necesita ${grupo.map((k) => `«${k}»`).join(' o ')}`);
          } else if (a.accion !== undefined) {
            if (!ACCIONES_LIBRES.includes(a.accion)) err(video, n, `${c}.accion`, `«accion» es "teclear" o "hacer" (o usa «tipo» con el formato estructurado)`);
            if (typeof a.detalle !== 'string' || !a.detalle.trim()) err(video, n, `${c}.detalle`, 'falta «detalle»: qué se hace o qué se teclea');
          } else err(video, n, c, 'la acción no tiene «accion» (texto libre) ni «tipo» (estructurada)');
        });
      }

      // piezas: anclas
      for (const p of Array.isArray(t.piezas) ? t.piezas : []) {
        for (const k of ['entra_en_frase', 'sale_en_frase']) if (p && !anclaOk(p[k])) err(video, n, `piezas.${p.id}.${k}`, `ancla que no es una frase de la toma: «${String(p[k]).slice(0, 80)}»`);
      }
      for (const cp of Array.isArray(t.cambios_plano) ? t.cambios_plano : []) if (cp && !anclaOk(cp.tras_frase)) err(video, n, 'cambios_plano', `ancla que no es una frase de la toma: «${String(cp.tras_frase).slice(0, 80)}»`);

      // comprobaciones
      if (t.comprobaciones !== undefined) {
        if (!Array.isArray(t.comprobaciones) || !t.comprobaciones.length) err(video, n, 'comprobaciones', '«comprobaciones» está vacía: o se quita o lleva al menos una');
        else t.comprobaciones.forEach((x, i) => { if (typeof x !== 'string' || !x.trim()) err(video, n, `comprobaciones[${i}]`, 'comprobación vacía'); });
      } else if (graba) avi(video, n, 'comprobaciones', 'sin «comprobaciones»: no hay forma objetiva de dar la toma por buena (se usará lo que diga la hoja de grabación)');
    }

    // ── entorno ──
    const en = e.entorno;
    if (hayPantalla) {
      if (!esObjeto(en)) err(video, null, 'entorno', 'hay tomas de pantalla que grabar y falta «entorno»');
      else {
        if (!SISTEMAS.includes(en.sistema)) err(video, null, 'entorno.sistema', `«sistema» es "macos" o "windows" (es ${JSON.stringify(en.sistema)})`);
        else if (en.sistema === 'windows') avi(video, null, 'entorno.sistema', 'Windows: hace falta la máquina Windows descrita en la configuración local (~/.claqueta/skills-local.md)');
        const cod = en.codigo;
        if (!esObjeto(cod) || !cod.origen) err(video, null, 'entorno.codigo', 'falta «codigo.origen»: el zip, el repo o la carpeta de donde sale lo que se enseña');
        else {
          if (cod.tipo !== undefined && !['zip', 'repo', 'carpeta'].includes(cod.tipo)) err(video, null, 'entorno.codigo.tipo', '«tipo» es zip, repo o carpeta');
          const local = !/^[a-z]+:\/\//i.test(cod.origen) && !/^git@/.test(cod.origen);
          if (local) {
            const ruta = cod.origen.replace(/^~(?=\/)/, process.env.HOME ?? '~');
            if (!existsSync(isAbsolute(ruta) ? ruta : join(proyecto, ruta))) err(video, null, 'entorno.codigo.origen', `no existe «${cod.origen}»`);
          }
          if (cod.tipo === 'repo' && !cod.ref) avi(video, null, 'entorno.codigo.ref', 'repo sin «ref»: se grabará lo que haya en la rama por defecto (si el repo cambia, habrá que regrabar)');
        }
        if (!Array.isArray(en.preparar) || !en.preparar.length) err(video, null, 'entorno.preparar', 'falta «preparar»: las órdenes que dejan el proyecto listo (aunque sea una)');
        else if (en.preparar.some((x) => typeof x !== 'string' || !x.trim())) err(video, null, 'entorno.preparar', 'hay órdenes vacías');
        if (!Array.isArray(en.reiniciar)) err(video, null, 'entorno.reiniciar', '«reiniciar» es una lista de órdenes');
        if (!Array.isArray(en.servidores)) err(video, null, 'entorno.servidores', '«servidores» es una lista');
        else en.servidores.forEach((s, i) => {
          if (!esObjeto(s) || !s.orden) err(video, null, `entorno.servidores[${i}]`, 'cada servidor necesita «orden»');
          else if (s.puerto !== undefined && !(Number.isInteger(s.puerto) && s.puerto > 0 && s.puerto < 65536)) err(video, null, `entorno.servidores[${i}].puerto`, 'puerto no válido');
          else if (!s.listo && !s.puerto) avi(video, null, `entorno.servidores[${i}]`, 'sin «listo» ni «puerto»: no hay forma de saber cuándo está en marcha');
        });
        if (en.claude_code !== null && en.claude_code !== undefined) {
          if (!esObjeto(en.claude_code)) err(video, null, 'entorno.claude_code', 'debe ser un objeto o null');
          else for (const k of ['argumentos', 'permitidas', 'prohibidas']) if (en.claude_code[k] !== undefined && !Array.isArray(en.claude_code[k])) err(video, null, `entorno.claude_code.${k}`, 'debe ser una lista');
        }
        const v = en.ventana ?? {};
        if (!(v.ancho > 0 && v.alto > 0)) err(video, null, 'entorno.ventana', 'ancho y alto de la ventana, en puntos');
        else if (Math.abs(v.ancho / v.alto - 16 / 9) > 0.01) avi(video, null, 'entorno.ventana', `${v.ancho}×${v.alto} no es 16:9: el montador lo encajará con bandas`);
        const l = en.letra ?? {};
        for (const k of ['editor_pt', 'terminal_pt']) if (l[k] !== undefined && !(l[k] >= 12)) avi(video, null, `entorno.letra.${k}`, `letra de ${l[k]} pt: por debajo de 16 no se lee en el vídeo`);
      }
    }

    // ── privacidad y entrega ──
    for (const k of ['tapar', 'no_mostrar']) if (!Array.isArray(e.privacidad?.[k])) err(video, null, `privacidad.${k}`, 'debe ser una lista de textos');
    const fm = e.entrega?.formatos;
    if (!Array.isArray(fm) || !fm.length) err(video, null, 'entrega.formatos', `lista de formatos (${FORMATOS.join(', ')})`);
    else for (const f of fm) if (!FORMATOS.includes(f)) err(video, null, 'entrega.formatos', `formato «${f}» desconocido (${FORMATOS.join(', ')})`);
    if (!e.entrega?.destino) err(video, null, 'entrega.destino', 'falta «destino»: dónde se deja lo producido');
  }
  return fin(videos);
}

/** El resultado en texto, para personas. */
export function informeTexto(r) {
  const l = [];
  const donde = (p) => [p.video, p.toma !== null ? `toma ${p.toma}` : null].filter(Boolean).join(' · ') || 'encargo';
  for (const nivel of ['error', 'aviso']) {
    const ps = r.problemas.filter((p) => p.nivel === nivel);
    if (!ps.length) continue;
    l.push(nivel === 'error' ? `✗ ${ps.length} error(es):` : `! ${ps.length} aviso(s):`);
    for (const p of ps) l.push(`  - [${donde(p)}] ${p.campo}: ${p.mensaje}`);
  }
  l.push(r.ok ? `✓ El encargo vale (${r.videos.join(', ') || 'sin vídeos'})${r.avisos ? `, con ${r.avisos} aviso(s)` : ''}.` : '✗ El encargo no vale: corrige los errores antes de producir.');
  return l.join('\n');
}
