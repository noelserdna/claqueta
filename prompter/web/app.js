// Claqueta · prompter. Página sin build: fetch POST hacia el servidor, SSE desde él.
'use strict';

const $ = (id) => document.getElementById(id);
const TAM_MIN = 26, TAM_MAX = 140, TAM_PASO = 4, TAM_INICIAL = 54;
// Trozos: cada toma se parte en lo que cabe entero en una pantalla del cristal (1024×600 en modo F), medido siempre
// con esta geometría fija (no con la ventana de cada momento) y con la letra elegida, nunca por debajo de TAM_MIN_TROZO.
const CRISTAL = { columna: 1000, alto: 600, franja: 60, margen: 6, reserva: 2 };
const ALTO_TROZO = CRISTAL.alto - CRISTAL.franja - CRISTAL.margen - CRISTAL.reserva;
const TAM_MIN_TROZO = 40;
let T = null;   // trozos.mjs (se comparte con el servidor)
const moduloTrozos = import('/trozos.mjs').then((m) => { T = m; return m; });

// ───────── preferencias locales (tamaño de letra y espejo) ─────────
const prefs = { tam: TAM_INICIAL, espejo: false, modo: false, medidor: true, camara: true };
try {
  const g = JSON.parse(localStorage.getItem('claqueta.prefs') || '{}');
  if (Number.isFinite(g.tam)) prefs.tam = Math.min(TAM_MAX, Math.max(TAM_MIN, g.tam));
  prefs.espejo = g.espejo === true;
  prefs.modo = g.modo === true;
  prefs.medidor = g.medidor !== false;
  prefs.camara = g.camara !== false;
} catch { /* sin almacenamiento: valores por defecto */ }
function guardarPrefs() {
  try { localStorage.setItem('claqueta.prefs', JSON.stringify(prefs)); } catch { /* da igual */ }
}

// ───────── estado ─────────
let estado = null;       // lo que publica el servidor
let vista = 'lista';
let videos = [];
let selLista = 0;
let video = null;        // detalle del vídeo abierto
let idx = 0;             // índice de la toma en pantalla
let tz = 1;              // trozo de la toma en pantalla (1…)
let tamEnviado = null;   // tamaño de letra con el que se midieron los repartos
let pagina = 0;
let paginas = 1;
let cuenta = null;       // cuenta atrás en marcha: {quedan, timer}
let ocupado = false;     // hay una orden en vuelo
let tInicio = null;      // reloj local del comienzo de la grabación
let selTablero = 0;
let copiaSig = 0;
let selVentana = 0;
let listaVentanas = [];
let ventanaPreguntada = null;   // toma en la que ya se abrió el selector (para no insistir tras Esc)
const revisadas = new Set();     // avisos de veredicto ya atendidos: «toma:intento»
let confirmaLiberar = 0;

const grabando = () => Boolean(estado?.sesion?.grabando);
const toma = () => video?.tomas[idx] ?? null;
/** Trozos de una toma (uno solo si va entera). */
const numTrozos = (t = toma()) => t?.reparto?.de ?? 1;
const trozoDe = (t = toma(), k = tz) => t?.reparto?.trozos?.[k - 1] ?? null;
const primerTrozoPendiente = (t) => (t?.estado === 'buena' ? 1 : (t?.reparto?.trozos?.find((x) => x.estado !== 'buena')?.k ?? 1));

// ───────── red ─────────
async function api(ruta, cuerpo) {
  const r = await fetch(ruta, cuerpo === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  let datos = null;
  try { datos = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) throw new Error(datos?.error || `error ${r.status}`);
  return datos;
}
async function orden(ruta, cuerpo = {}) {
  if (ocupado) return null;
  ocupado = true;
  try { return await api(ruta, cuerpo); } catch (e) { avisar(e.message, 'error'); return null; } finally { ocupado = false; }
}

function avisar(mensaje, nivel = 'aviso') {
  const d = document.createElement('div');
  d.className = nivel;
  d.textContent = mensaje;
  $('avisos').append(d);
  while ($('avisos').children.length > 4) $('avisos').firstChild.remove();
  setTimeout(() => d.remove(), nivel === 'error' ? 12000 : 6000);
}

// ───────── sucesos del servidor ─────────
let fuente = null;
let sinConexion = false;
function conectar() {
  fuente = new EventSource('/api/sucesos');
  const oir = (tipo, f) => fuente.addEventListener(tipo, (e) => { try { f(JSON.parse(e.data)); } catch (err) { console.error(err); } });
  fuente.onopen = () => {
    if (sinConexion) { sinConexion = false; avisar('Conexión con el servidor recuperada.', 'ok'); refrescar(); pintarMiniatura(true); }
  };
  fuente.onerror = () => {
    if (!sinConexion) { sinConexion = true; avisar('Sin conexión con el servidor del prompter. Reintentando…', 'error'); }
  };
  oir('estado', alCambiarEstado);
  oir('nivel', (d) => pintarNivel(d.db, d.pico));
  oir('video', (d) => { if (video && d.video === video.id) recargarVideo(); if (vista === 'lista') cargarLista(); });
  oir('aviso', (d) => avisar(d.mensaje, d.nivel));
  // Los veredictos no interrumpen: «ok» solo se ve en el tablero; «revisar» y «falsa» salen en la franja de abajo.
  oir('veredicto', () => {});
}

// ── Voz existente: la toma no se graba con micro; su audio suena aquí (por los cascos) mientras se graba y se manda al
// servidor el instante real en que empezó a sonar (evento «playing»), para alinear la voz con la pantalla.
let vozAudio = null;
function sonarVoz(s) {
  callarVoz();
  const a = new Audio(s.voz_existente.url);
  const intento = s.intento;
  a.addEventListener('playing', () => {
    // Reloj de pared (ms desde 1970) con la precisión de performance.now().
    const t_ms = performance.timeOrigin + performance.now();
    api('/api/voz-arranque', { t_ms, intento }).catch(() => {});
  }, { once: true });
  a.addEventListener('ended', () => { if (vozAudio === a) vozAudio = null; });
  a.play().catch((e) => avisar(`No se pudo reproducir la voz: ${e.message}`, 'error'));
  vozAudio = a;
}
function callarVoz() {
  if (!vozAudio) return;
  vozAudio.pause();
  vozAudio.src = '';
  vozAudio = null;
}

function alCambiarEstado(nuevo) {
  const antes = grabando();
  estado = nuevo;
  if (grabando() && !antes) tInicio = Date.now();
  if (!grabando()) tInicio = null;
  if (grabando() && !antes && estado.sesion?.voz_existente) sonarVoz(estado.sesion);
  if (!grabando() && antes) callarVoz();
  document.body.classList.toggle('grabando', grabando());
  pintarFallo();
  pintarSimulado();
  pintarSincro();
  pintarCabecera();
  pintarMiniatura();
  if (grabando() !== antes && vista === 'prompter') ajustar(true);
  // Toma de pantalla o demo sin ventana elegida: se pregunta una vez.
  const s = estado.sesion;
  if (estado.pide_ventana && vista === 'prompter' && s && !grabando() && !cuenta && $('ventanas').hidden && $('ajustes').hidden) {
    const clave = `${s.video}:${s.toma}`;
    if (ventanaPreguntada !== clave) { ventanaPreguntada = clave; abrirVentanas(); }
  }
  if (!$('ajustes').hidden) pintarVentanaAjustes();
}

function pintarSincro() {
  const s = estado?.sincro;
  let texto = '', clase = '', detalle = '';
  if (s) {
    const pend = s.entrada_pendientes + s.clips_pendientes;
    detalle = `PC: ${s.pc} · fichas por subir: ${s.entrada_pendientes} · clips por subir: ${s.clips_pendientes} · sin veredicto: ${s.sin_veredicto}${s.error ? ` · ${s.error}` : ''}`;
    if (s.conexion === false) { texto = `sin conexión con el PC${pend ? ` · ↑ ${pend}` : ''}`; clase = 'sin-conexion'; }
    else if (s.clips_subiendo) { texto = `↑ subiendo clips (${s.clips_pendientes})`; clase = 'pendiente'; }
    else if (pend) { texto = `↑ ${pend} pendiente${pend > 1 ? 's' : ''}${s.clips_pausado ? ' (en pausa)' : ''}`; clase = 'pendiente'; }
    else if (s.conexion === true) { texto = s.sin_veredicto ? `✓ al día · ${s.sin_veredicto} sin veredicto` : '✓ al día'; clase = 'al-dia'; }
    else texto = 'PC…';
  }
  for (const e of document.querySelectorAll('.js-sincro')) { e.textContent = texto; e.className = `js-sincro sincro ${clase}`; e.title = detalle; }
  const gb = estado?.disco_libre_gb;
  for (const e of document.querySelectorAll('.js-disco')) {
    e.hidden = !(typeof gb === 'number' && gb < 20);
    e.textContent = typeof gb === 'number' ? `${gb.toFixed(gb < 10 ? 1 : 0)} GB libres` : '';
    e.className = `js-disco disco ${gb < 5 ? 'critico' : ''}`;
  }
  if (!$('tablero').hidden) $('t-sincro').textContent = s ? texto : 'Sin PC configurado (--pc).';
}

function pintarFallo() {
  const f = estado?.error;
  $('fallo').hidden = !f;
  if (!f) return;
  $('fallo-codigo').textContent = f.codigo;
  $('fallo-mensaje').textContent = f.mensaje;
  $('fallo-ayuda').textContent = f.ayuda || '';
}
function pintarSimulado() {
  const s = Boolean(estado?.simulado);
  $('lista-simulado').hidden = !s;
  $('p-simulado').hidden = !s;
  $('lista-nota').hidden = !s;
  if (s) $('lista-nota').textContent = `Modo simulado: no se graba nada de verdad (${estado.motivo_simulado}). Los ficheros de vídeo que se crean están vacíos.`;
  $('lista-proyecto').textContent = estado ? estado.proyecto : '';
}

// ───────── medidor del micro ─────────
// Escala de −60 a 0 dBFS. Verde hasta −18, ámbar hasta −6, rojo por encima (satura).
const DB_MIN = -60, DB_AMBAR = -18, DB_ROJO = -6, PICO_RETENIDO_MS = 1000;
const micro = { t: 0, db: -120, pico: { db: -120, t: 0 }, calladoDesde: null, digitalDesde: null };
const zona = (db) => (db > DB_ROJO ? 'satura' : db > DB_AMBAR ? 'alto' : '');
const pctDB = (db) => Math.max(0, Math.min(100, ((db - DB_MIN) / -DB_MIN) * 100));

function pintarNivel(db, pico = db) {
  const ahora = Date.now();
  micro.t = ahora;
  micro.db = db;
  // El pico se queda marcado un segundo; después sigue al pico actual.
  if (pico >= micro.pico.db || ahora - micro.pico.t > PICO_RETENIDO_MS) micro.pico = { db: pico, t: ahora };
  if (db > -60) micro.calladoDesde = null;
  else micro.calladoDesde ??= ahora;
  if (db > -90) micro.digitalDesde = null;
  else micro.digitalDesde ??= ahora;
  const b = $('vumetro-barra');
  b.style.width = `${pctDB(db)}%`;
  b.className = zona(db);
  const p = $('vumetro-pico');
  p.style.left = `${pctDB(micro.pico.db)}%`;
  p.className = zona(micro.pico.db);
  $('vumetro-db').textContent = db <= -99 ? '—' : String(Math.round(db)).replace('-', '−');
  pintarAvisoMicro();
}
/** Aviso visible si el micro no da señal: no hay micro, no llegan niveles, o −60 dBFS sostenido al grabar. */
function pintarAvisoMicro() {
  const g = estado?.grabador;
  const ahora = Date.now();
  let aviso = '';
  if (g?.listo && g.preparado && !g.preparado.micro) aviso = 'SIN MICRO';
  else if (g?.listo && g.preparado?.micro && ahora - micro.t > 1500) aviso = 'MICRO SIN SEÑAL';
  else if (ahora - micro.t < 1500) {
    // Grabando: por debajo de −60 dBFS durante 3 s. Sin grabar, solo el silencio digital
    // (por debajo de −90 durante 3 s), que es un transmisor apagado o sin enlace.
    if ((grabando() && micro.calladoDesde && ahora - micro.calladoDesde > 3000)
      || (micro.digitalDesde && ahora - micro.digitalDesde > 3000)) aviso = 'MICRO SIN SEÑAL';
  }
  const e = $('micro-aviso');
  e.hidden = !aviso;
  e.textContent = aviso;
  document.body.classList.toggle('aviso-micro', Boolean(aviso));
  if (!micro.t || ahora - micro.t > 1500) {   // sin niveles: barra vacía
    $('vumetro-barra').style.width = '0';
    $('vumetro-pico').style.left = '0';
    $('vumetro-db').textContent = '';
  }
}
setInterval(pintarAvisoMicro, 300);

// ───────── miniatura de la cámara (MJPEG que manda el grabador; sin permisos del navegador) ─────────
let miniaturaAbierta = false;
function pintarMiniatura(reabrir = false) {
  const caja = $('miniatura');
  const img = caja.querySelector('img');
  const g = estado?.grabador;
  const ver = prefs.camara && vista === 'prompter';
  caja.hidden = !ver;
  const hayCamara = Boolean(g?.miniatura && g.preparado?.camara);
  const abrir = ver && Boolean(g?.miniatura);
  if (abrir && (!miniaturaAbierta || reabrir)) {
    img.src = `/api/camara.mjpg?t=${Date.now()}`;
    miniaturaAbierta = true;
  } else if (!abrir && miniaturaAbierta) {
    img.removeAttribute('src');   // cierra la conexión: el grabador deja de hacer miniaturas
    miniaturaAbierta = false;
  }
  caja.classList.toggle('con-imagen', hayCamara && miniaturaAbierta);
  caja.querySelector('span').textContent = g?.listo && !g?.miniatura ? 'grabador antiguo' : 'sin cámara';
}
$('miniatura').querySelector('img').addEventListener('error', () => {
  if (!miniaturaAbierta) return;
  miniaturaAbierta = false;
  setTimeout(() => pintarMiniatura(), 2000);
});
function aplicarPrefsVista() {
  document.body.classList.toggle('sin-medidor', !prefs.medidor);
  pintarMiniatura();
}

// ───────── lista de vídeos ─────────
async function cargarLista() {
  try { videos = await api('/api/videos'); } catch (e) { return avisar(e.message, 'error'); }
  selLista = Math.min(selLista, Math.max(0, videos.length - 1));
  pintarLista();
}
function pintarLista() {
  const ul = $('videos');
  ul.replaceChildren();
  if (!videos.length) {
    const li = document.createElement('li');
    li.textContent = 'El proyecto no tiene ficheros prompter/*.txt.';
    ul.append(li);
    return;
  }
  videos.forEach((v, i) => {
    const li = document.createElement('li');
    li.className = (i === selLista ? 'sel ' : '') + (v.tomas && v.buenas === v.tomas ? 'completo' : '');
    const id = document.createElement('span'); id.className = 'id'; id.textContent = v.id;
    li.append(id);
    const ti = document.createElement('span'); ti.className = 'titulo'; ti.textContent = v.titulo ?? '';
    li.append(ti);
    if (v.avisos) {
      const ojo = document.createElement('span'); ojo.className = 'ojo';
      ojo.textContent = v.error ? v.error : `${v.avisos} aviso${v.avisos > 1 ? 's' : ''} de formato`;
      li.append(ojo);
    }
    const m = document.createElement('span'); m.className = 'medidor';
    const b = document.createElement('i'); b.style.width = `${v.tomas ? (v.buenas / v.tomas) * 100 : 0}%`;
    m.append(b);
    const p = document.createElement('span'); p.className = 'prog'; p.textContent = `${v.buenas} / ${v.tomas}`;
    li.append(m, p);
    li.addEventListener('click', () => { selLista = i; abrirVideo(v.id); });
    ul.append(li);
  });
  ul.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

function mostrar(v) {
  vista = v;
  $('vista-lista').hidden = v !== 'lista';
  $('vista-prompter').hidden = v !== 'prompter';
  pintarMiniatura();
}

async function abrirVideo(id) {
  try { video = await api(`/api/videos/${encodeURIComponent(id)}`); } catch (e) { return avisar(e.message, 'error'); }
  if (!video.tomas.length) return avisar('Este guion no tiene tomas.', 'error');
  mostrar('prompter');
  await enviarRepartos();
  const primera = video.tomas.findIndex((t) => t.estado !== 'buena');
  const i = primera < 0 ? 0 : primera;
  irA(i, primerTrozoPendiente(video.tomas[i]), true);
}
async function recargarVideo() {
  if (!video) return;
  try {
    const n = toma()?.n;
    const firma = (v) => JSON.stringify(v.tomas.map((t) => [t.lineas, t.ocultar_acciones, t.reparto?.id]));
    let nuevo = await api(`/api/videos/${encodeURIComponent(video.id)}`);
    const guionCambiado = JSON.stringify(nuevo.tomas.map((t) => t.lineas)) !== JSON.stringify(video.tomas.map((t) => t.lineas));
    if (guionCambiado) nuevo = (await medirYEnviar(nuevo)) ?? nuevo;
    const cambiado = firma(nuevo) !== firma(video);
    video = nuevo;
    const i = video.tomas.findIndex((t) => t.n === n);
    idx = i < 0 ? Math.min(idx, video.tomas.length - 1) : i;
    tz = Math.min(tz, numTrozos());
    if (cambiado) pintarToma(); else pintarCabecera();
    if (!$('tablero').hidden) pintarTablero();
  } catch (e) { avisar(e.message, 'error'); }
}

// ───────── reparto en trozos ─────────
/** Una línea del guion como se pinta en el prompter. */
function lineaDOM(l) {
  const d = document.createElement('div');
  d.className = `l-${l.tipo}`;
  if (l.tipo === 'frase') trozosDeFrase(d, l.texto);
  else if (l.tipo === 'nota') d.textContent = `(${l.texto})`;
  else if (l.tipo === 'variante') d.textContent = l.texto;
  else if (l.tipo === 'accion') {
    if (typeof l.copiar === 'string') {
      const s = document.createElement('span'); s.textContent = 'teclear: ';
      const c = document.createElement('code'); c.textContent = l.texto.replace(/^teclear:\s*/i, '');
      s.append(c);
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'copiar';
      b.addEventListener('click', () => { copiar(l.copiar, d); b.blur(); });
      d.dataset.copiar = l.copiar;
      d.append(s, b);
    } else {
      const s = document.createElement('span'); s.textContent = l.texto;
      d.append(s);
    }
  }
  return d;
}
/** Rangos de líneas [a, b) en que se parte una toma para que cada trozo quepa en el cristal. */
function medirReparto(t, tam) {
  const vis = T.lineasVisibles(t.lineas, t.ocultar_acciones);
  if (!vis.length) return [[0, t.lineas.length]];
  const caja = $('medida');
  caja.style.width = `${CRISTAL.columna}px`;
  caja.style.fontSize = `${tam}px`;
  caja.replaceChildren(...vis.map((x) => lineaDOM(x.l)));
  const cajas = [...caja.children].map((h) => ({ top: h.offsetTop, bottom: h.offsetTop + h.offsetHeight }));
  caja.replaceChildren();
  return T.aLineas(vis, T.repartir(vis, cajas, ALTO_TROZO));
}
/** Mide todas las tomas de un vídeo y manda el reparto al servidor; devuelve el vídeo con los repartos que valen. */
async function medirYEnviar(v) {
  await moduloTrozos;
  try { await document.fonts?.ready; } catch { /* sin API de fuentes */ }
  const tam = Math.max(prefs.tam, TAM_MIN_TROZO);
  const repartos = {};
  for (const t of v.tomas) repartos[t.n] = medirReparto(t, tam);
  try {
    const r = await api('/api/repartos', { video: v.id, tam, repartos });
    tamEnviado = tam;
    if (r?.malos?.length) avisar(`Reparto en trozos no válido: ${r.malos.join(' · ')}`, 'error');
    return r;
  } catch (e) { avisar(e.message, 'error'); return null; }
}
async function enviarRepartos() {
  if (!video) return;
  const r = await medirYEnviar(video);
  if (r && video && r.id === video.id) video = r;
}
let temporizadorReparto = null;
/** Al cambiar la letra, se vuelve a repartir (las tomas con trozos ya grabados conservan el suyo). */
function repartirOtraVez() {
  clearTimeout(temporizadorReparto);
  temporizadorReparto = setTimeout(async () => {
    if (!video || Math.max(prefs.tam, TAM_MIN_TROZO) === tamEnviado || grabando() || cuenta) return;
    await enviarRepartos();
    tz = Math.min(tz, numTrozos());
    pintarToma();
    api('/api/entrar', { video: video.id, toma: toma().n, trozo: tz }).catch((e) => avisar(e.message, 'error'));
  }, 400);
}
function refrescar() {
  if (vista === 'lista') cargarLista(); else recargarVideo();
}

// ───────── vista de prompter ─────────
function irA(i, k = 1, forzar = false) {
  if (!video || i < 0 || i >= video.tomas.length) return;
  if (!forzar && (grabando() || cuenta)) return;
  idx = i; tz = Math.min(Math.max(1, k), numTrozos(video.tomas[i])); pagina = 0; copiaSig = 0;
  pintarToma();
  api('/api/entrar', { video: video.id, toma: toma().n, trozo: tz }).catch((e) => avisar(e.message, 'error'));
}

function trozosDeFrase(p, texto) {
  for (const trozo of texto.split(/(\(\(.*?\)\))/)) {
    if (!trozo) continue;
    const nota = /^\(\(\s*(.*?)\s*\)\)$/.exec(trozo);
    if (nota) {
      const s = document.createElement('span'); s.className = 'nota-en-frase'; s.textContent = `(${nota[1]})`;
      p.append(s);
    } else p.append(trozo);
  }
}

/** Líneas que se ven de un trozo (sin acciones si la demo ya está grabada). */
function lineasDelTrozo(t, k) {
  const [a, b] = trozoDe(t, k)?.lineas ?? [0, t.lineas.length];
  return (T ? T.lineasVisibles(t.lineas.slice(a, b), t.ocultar_acciones) : t.lineas.slice(a, b).map((l) => ({ l })))
    .map((x) => x.l).filter((l) => !(t.ocultar_acciones && l.tipo === 'accion'));
}

function pintarToma() {
  const t = toma();
  const caja = $('lineas');
  caja.replaceChildren();
  if (!t) return;
  for (const l of lineasDelTrozo(t, tz)) caja.append(lineaDOM(l));
  // Lo siguiente (el trozo siguiente de esta toma o la toma siguiente), atenuado.
  const sig = tz < numTrozos(t) ? t : video.tomas[idx + 1];
  const kSig = sig === t ? tz + 1 : 1;
  const zona = $('siguiente');
  zona.replaceChildren();
  if (sig) {
    const cab = document.createElement('div'); cab.className = 'cab';
    cab.textContent = sig === t ? `Siguiente · trozo ${kSig}/${numTrozos(t)} de esta toma` : `Siguiente · toma ${sig.n} · ${sig.etiqueta} · ${sig.plano}${numTrozos(sig) > 1 ? ` · ${numTrozos(sig)} trozos` : ''}`;
    zona.append(cab);
    for (const l of lineasDelTrozo(sig, kSig).filter((x) => x.tipo === 'frase' || x.tipo === 'accion').slice(0, 4)) {
      const p = document.createElement('p');
      p.textContent = l.tipo === 'accion' ? `▸ ${l.texto}` : l.texto;
      zona.append(p);
    }
  } else {
    const cab = document.createElement('div'); cab.className = 'cab'; cab.textContent = 'Última toma del vídeo';
    zona.append(cab);
  }
  pintarCabecera();
  ajustar(false);
}

const mmss = (s) => {
  if (s === null || s === undefined) return '—';
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

function pintarCabecera() {
  if (vista !== 'prompter' || !video) return;
  const t = toma();
  if (!t) return;
  $('p-video').textContent = video.id;
  const K = numTrozos(t);
  // Lo que se graba ahora: la toma entera o el trozo.
  const u = K > 1 ? { ...trozoDe(t), etiqueta: null } : t;
  const intento = mia0() ? estado.sesion.intento : (u.siguiente_intento ?? t.siguiente_intento);
  const trozo = K > 1 ? `trozo ${tz}/${K}` : '';
  $('p-toma').textContent = prefs.modo
    ? `toma ${idx + 1}/${video.tomas.length}${trozo ? ` · ${trozo}` : ''} · intento ${intento}`
    : `toma ${idx + 1} de ${video.tomas.length}${trozo ? ` · ${trozo}` : ''}`;
  $('p-etiqueta').textContent = t.n === idx + 1 ? t.etiqueta : `nº ${t.n} · ${t.etiqueta}`;
  $('p-intento').textContent = prefs.modo ? '' : `intento ${intento}`;
  $('p-plano').textContent = t.plano !== 'cámara' && t.graba_pantalla === false ? `${t.plano} · solo cámara (la demo ya está grabada)` : t.plano;
  const e = $('p-estado');
  const nota = u.veredicto === 'revisar' || u.veredicto === 'falsa';
  const marca = u.estado !== 'buena' || !u.veredicto ? '' : u.veredicto === 'ok' ? ' ✓' : nota ? ' ✓ · nota' : ` · ${u.veredicto}`;
  e.textContent = u.estado === 'sin grabar' ? '' : u.estado + (u.incompleta ? ' (incompleta)' : '') + marca;
  e.className = `chapa ${u.estado}${marca && u.veredicto !== 'ok' ? (nota ? ' v-nota' : ` v-${u.veredicto}`) : ''}`;
  e.title = u.diff_resumen ?? '';
  pintarRevisar();
  $('p-pagina').textContent = paginas > 1 ? `página ${pagina + 1}/${paginas} ${pagina < paginas - 1 ? '↓' : '↑'}` : '';
  const rec = $('rec');
  const g = estado?.grabador;
  let clase = '', texto = 'ESPERA';
  if (grabando()) { clase = 'grabando'; texto = 'REC'; }
  else if (cuenta) { clase = 'cuenta'; texto = String(cuenta.quedan); }
  else if (!g?.vivo) texto = 'SIN GRABADOR';
  else if (g.preparado) { clase = 'preparado'; texto = 'LISTO'; }
  rec.className = clase;
  $('rec-texto').textContent = texto;
  pintarTiempo();
}
function mia0() {
  const s = estado?.sesion;
  return Boolean(s && video && s.video === video.id && s.toma === toma()?.n && (s.trozo ?? 1) === tz);
}
/** Tomas (o trozos) buenos que el procesador pide revisar: aviso discreto, con vuelta a ese trozo con V. */
function porRevisar() {
  if (!video) return [];
  const lista = [];
  video.tomas.forEach((t, i) => {
    const unidades = numTrozos(t) > 1 && t.intento === null ? t.reparto.trozos : [{ ...t, k: 1 }];
    for (const u of unidades) {
      if (u.estado !== 'buena' || !['revisar', 'falsa', 'error'].includes(u.veredicto)) continue;
      if ((i === idx && u.k === tz) || revisadas.has(`${t.n}:${u.k}:${u.intento}`)) continue;
      lista.push({ i, n: t.n, k: u.k, K: numTrozos(t) > 1 && t.intento === null ? numTrozos(t) : 1, intento: u.intento, veredicto: u.veredicto, diff_resumen: u.diff_resumen });
    }
  });
  return lista;
}
function pintarRevisar() {
  const caja = $('revisar');
  const lista = porRevisar();
  caja.hidden = !lista.length;
  if (!lista.length) return;
  const t = lista[0];
  caja.className = t.veredicto === 'error' ? 'error' : 'nota';
  const que = t.K > 1 ? `toma ${t.n} · trozo ${t.k}/${t.K}` : `toma ${t.n}`;
  caja.replaceChildren(`${que}: ${t.diff_resumen ?? 'nota del procesador (solo informa)'}${lista.length > 1 ? `  (y ${lista.length - 1} más)` : ''}`);
  const k = document.createElement('kbd'); k.textContent = 'V';
  caja.append(k, t.veredicto === 'error' ? ' ir a ella (en el tablero, N la reenvía)' : t.K > 1 ? ' volver a ese trozo' : ' volver a ella');
}
function volverARevisar() {
  const t = porRevisar()[0];
  if (!t || grabando() || cuenta) return;
  revisadas.add(`${t.n}:${t.k}:${t.intento}`);
  irA(t.i, t.k);
}
function cambiarModo() {
  prefs.modo = !prefs.modo;
  guardarPrefs();
  document.body.classList.toggle('modo', prefs.modo);
  try {
    if (prefs.modo && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (!prefs.modo && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  } catch { /* sin pantalla completa: el modo sigue valiendo */ }
  pintarCabecera();
  ajustar(true);
}

function pintarTiempo() {
  if (vista !== 'prompter') return;
  $('p-tiempo').textContent = grabando() && tInicio ? mmss((Date.now() - tInicio) / 1000) : mmss(toma()?.duracion_s ?? 0);
}
setInterval(pintarTiempo, 250);

/** Ajusta la letra para que la toma quepa entera; si ni al mínimo cabe, pagina. */
function ajustar(mantenerPagina) {
  if (vista !== 'prompter') return;
  const marco = $('texto');
  const caja = $('lineas');
  const hijos = [...caja.children];
  document.body.classList.toggle('espejo', prefs.espejo);
  hijos.forEach((h) => h.classList.remove('fuera'));
  const alto = marco.clientHeight - parseFloat(getComputedStyle(marco).paddingTop);
  let tam = prefs.tam;
  caja.style.fontSize = `${tam}px`;
  while (caja.offsetHeight > alto && tam > TAM_MIN) {
    tam = Math.max(TAM_MIN, tam - 2);
    caja.style.fontSize = `${tam}px`;
  }
  // Reparto en páginas (una sola si cabe).
  let p = 0, inicio = hijos[0]?.offsetTop ?? 0, primero = true;
  const reparto = hijos.map((h) => {
    if (!primero && h.offsetTop + h.offsetHeight - inicio > alto) { p += 1; inicio = h.offsetTop; primero = true; }
    if (primero && h.classList.contains('l-pausa')) { inicio = h.offsetTop + h.offsetHeight; return Math.max(0, p - 1); }
    primero = false;
    return p;
  });
  paginas = p + 1;
  pagina = mantenerPagina ? Math.min(pagina, paginas - 1) : 0;
  hijos.forEach((h, i) => { h.dataset.p = reparto[i]; });
  mostrarPagina();
}
function mostrarPagina() {
  for (const h of $('lineas').children) h.classList.toggle('fuera', Number(h.dataset.p) !== pagina);
  $('p-pagina').textContent = paginas > 1 ? `página ${pagina + 1}/${paginas} ${pagina < paginas - 1 ? '↓' : '↑'}` : '';
}

async function copiar(texto, linea) {
  let ok = false;
  try { await navigator.clipboard.writeText(texto); ok = true; } catch {
    const a = document.createElement('textarea');
    a.value = texto; a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.append(a); a.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    a.remove();
  }
  if (!ok) return avisar('No se pudo copiar al portapapeles.', 'error');
  linea.classList.add('copiada');
  const b = linea.querySelector('button');
  if (b) b.textContent = 'copiado';
  setTimeout(() => { linea.classList.remove('copiada'); if (b) b.textContent = 'copiar'; }, 1500);
}
/** Tecla C: copia el siguiente «teclear» de la página visible, en orden. */
function copiarSiguiente() {
  const lineas = [...$('lineas').querySelectorAll('[data-copiar]:not(.fuera)')];
  if (!lineas.length) return;
  const l = lineas[copiaSig % lineas.length];
  copiaSig += 1;
  copiar(l.dataset.copiar, l);
}

// ───────── grabar / parar / buena / repetir ─────────
function cancelarCuenta() {
  if (!cuenta) return;
  clearInterval(cuenta.timer);
  cuenta = null;
  $('cuenta').hidden = true;
  document.body.classList.remove('cuenta');
  pintarCabecera();
  ajustar(true);
}
async function grabar() {
  await orden('/api/grabar');
}
function espacio() {
  if (cuenta) return cancelarCuenta();
  if (grabando()) {
    return orden('/api/parar').then((r) => { if (r && estado?.config?.auto_avance) buena(); });
  }
  if (ocupado) return;
  if (estado?.pide_ventana) return abrirVentanas();
  if (!estado?.grabador?.listo) return avisar('El grabador no está listo.', 'error');
  const s = estado?.config?.cuenta_atras_s ?? 3;
  if (s <= 0) return grabar();
  cuenta = { quedan: s, timer: null };
  document.body.classList.add('cuenta');
  $('cuenta').hidden = false;
  $('cuenta').textContent = s;
  pintarCabecera();
  ajustar(true);
  cuenta.timer = setInterval(() => {
    cuenta.quedan -= 1;
    if (cuenta.quedan > 0) { $('cuenta').textContent = cuenta.quedan; return pintarCabecera(); }
    clearInterval(cuenta.timer);
    cuenta = null;
    $('cuenta').hidden = true;
    document.body.classList.remove('cuenta');
    grabar().then(() => { pintarCabecera(); ajustar(true); });
  }, 1000);
}
async function buena() {
  if (cuenta) return;
  const r = await orden('/api/buena');
  if (!r) return;
  await recargarVideo();
  if (r.siguiente === null) {
    avisar('Última toma marcada como buena.', 'ok');
    pintarCabecera();
    return abrirTablero();
  }
  const i = video.tomas.findIndex((t) => t.n === r.siguiente);
  if (i >= 0) { idx = i; tz = Math.min(r.siguiente_trozo ?? 1, numTrozos()); pagina = 0; copiaSig = 0; pintarToma(); }
}
async function repetir() {
  if (cuenta) return;
  const r = await orden('/api/repetir');
  if (!r) return;
  pagina = 0;
  await recargarVideo();
  mostrarPagina();
}
function cambiarTam(d) {
  prefs.tam = Math.min(TAM_MAX, Math.max(TAM_MIN, prefs.tam + d));
  guardarPrefs();
  ajustar(true);
  repartirOtraVez();
}
function abajo() {
  if (pagina < paginas - 1) { pagina += 1; return mostrarPagina(); }
  if (tz < numTrozos()) return irA(idx, tz + 1);
  irA(idx + 1, 1);
}
function arriba() {
  if (pagina > 0) { pagina -= 1; return mostrarPagina(); }
  if (tz > 1) return irA(idx, tz - 1);
  if (idx > 0) irA(idx - 1, numTrozos(video.tomas[idx - 1]));
}

// ───────── tablero ─────────
function abrirTablero() {
  if (!video) return;
  selTablero = idx;
  $('tablero').hidden = false;
  pintarTablero();
}
function cerrarTablero() { $('tablero').hidden = true; confirmaLiberar = 0; }
async function enviarClips() {
  const r = await orden('/api/enviar-clips');
  if (r) avisar(r.clips_pendientes ? `Enviando al PC los clips de ${r.clips_pendientes} tomas buenas.` : 'No hay clips por enviar.', 'ok');
}
/** Tecla N en el tablero: vuelve a mandar al PC la toma elegida si no pudo procesarla. */
async function reenviar() {
  const t = video.tomas[selTablero];
  if (t?.veredicto !== 'error') return avisar('Solo se reenvían las tomas que el PC no pudo procesar.');
  const r = await orden('/api/reenviar', { video: video.id, toma: t.n });
  if (r) avisar(`Toma ${t.n} reenviada al PC.`, 'ok');
}
async function liberarEspacio() {
  if (Date.now() - confirmaLiberar > 6000) {
    confirmaLiberar = Date.now();
    return avisar('Liberar espacio borra del Mac los vídeos de las tomas buenas que ya están en el PC (se comprueba el tamaño). Pulsa L otra vez para confirmar.');
  }
  confirmaLiberar = 0;
  const r = await orden('/api/liberar', { video: video?.id });
  if (r) avisar(`Liberados ${(r.bytes / 1e9).toFixed(2)} GB de ${r.intentos} tomas${r.omitidos ? ` (${r.omitidos} sin borrar: no coinciden en el PC)` : ''}.`, 'ok');
}
$('t-enviar').addEventListener('click', (e) => { e.currentTarget.blur(); enviarClips(); });
$('t-liberar').addEventListener('click', (e) => { e.currentTarget.blur(); liberarEspacio(); });

// ───────── elegir ventana ─────────
async function abrirVentanas() {
  if (grabando() || cuenta) return;
  $('ventanas').hidden = false;
  $('v-nota').textContent = 'Buscando ventanas…';
  try {
    const r = await api('/api/ventanas');
    listaVentanas = r.ventanas;
    const i = listaVentanas.findIndex((v) => v.app === r.recordada?.app);
    selVentana = i < 0 ? 0 : i;
    $('v-nota').textContent = listaVentanas.length
      ? 'Se pregunta una vez; después se recuerda por aplicación y título.'
      : 'No hay ventanas que grabar. Abre la aplicación (sin minimizar, en este escritorio) y pulsa R.';
  } catch (e) {
    listaVentanas = [];
    $('v-nota').textContent = `No se han podido pedir las ventanas: ${e.message}`;
  }
  pintarVentanas();
}
function pintarVentanas() {
  const ul = $('v-lista');
  ul.replaceChildren();
  listaVentanas.forEach((v, i) => {
    const li = document.createElement('li');
    if (i === selVentana) li.className = 'sel';
    const app = document.createElement('b'); app.textContent = v.app;
    const ti = document.createElement('span'); ti.textContent = v.titulo || '(sin título)';
    const tam = document.createElement('small'); tam.textContent = `${v.ancho}×${v.alto}`;
    li.append(app, ti, tam);
    li.addEventListener('click', () => { selVentana = i; elegirVentana(); });
    ul.append(li);
  });
  ul.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}
async function elegirVentana() {
  const v = listaVentanas[selVentana];
  if (!v) return;
  const r = await orden('/api/ventana', { id: v.id });
  if (r) $('ventanas').hidden = true;
}
function pintarVentanaAjustes() {
  const c = estado?.config ?? {};
  $('a-ventana').textContent = c.ventana_app ? `${c.ventana_app} — ${c.ventana_titulo ?? ''}${estado?.ventana ? '' : ' (se buscará al entrar en una toma de pantalla)'}` : 'sin elegir: se preguntará en la primera toma de pantalla';
}
function pintarTablero() {
  $('t-video').textContent = video.titulo ? `${video.id} · ${video.titulo}` : video.id;
  $('t-enviar').hidden = $('t-liberar').hidden = !estado?.sincro;
  pintarSincro();
  const buenas = video.tomas.filter((t) => t.estado === 'buena').length;
  $('t-progreso').textContent = `${buenas} / ${video.tomas.length} buenas`;
  const hoja = $('t-hoja');
  hoja.hidden = !video.hoja;
  hoja.href = `/api/videos/${encodeURIComponent(video.id)}/hoja`;
  const av = $('t-avisos');
  av.hidden = !video.avisos.length;
  av.textContent = video.avisos.map((a) => `línea ${a.linea}: ${a.mensaje}`).join(' · ');
  const cuerpo = $('t-filas');
  cuerpo.replaceChildren();
  video.tomas.forEach((t, i) => {
    const tr = document.createElement('tr');
    tr.className = (i === selTablero ? 'sel ' : '') + (i === idx ? 'actual' : '');
    const celda = (texto, clase) => { const td = document.createElement('td'); td.textContent = texto; if (clase) td.className = clase; tr.append(td); return td; };
    celda(String(t.n));
    celda(t.etiqueta);
    celda(t.plano);
    const K = numTrozos(t);
    const enTrozos = K > 1 && (t.intento === null || t.estado !== 'buena') ? ` · ${t.trozos_buenos ?? 0}/${K} trozos` : (K > 1 ? ' (entera)' : '');
    celda((t.estado === 'parcial' ? 'a medias' : t.estado) + (t.incompleta ? ' (incompleta)' : '') + enTrozos, t.estado === 'sin grabar' ? 'e-sin' : `e-${t.estado}`);
    celda(String(t.intentos));
    celda(mmss(t.duracion_s));
    // El veredicto solo informa: lo marcado como bueno es bueno; «revisar»/«falsa» son una nota discreta, no un rojo.
    const nota = t.veredicto === 'revisar' || t.veredicto === 'falsa';
    const v = celda(t.veredicto === 'ok' ? '✓' : t.veredicto === 'error' ? 'sin procesar · N reenvía' : nota ? '✓ · nota' : (t.veredicto ?? '—'), nota ? 'v-nota' : t.veredicto ? `v-${t.veredicto}` : 'e-sin');
    if (t.diff_resumen && t.veredicto !== 'ok') {
      const d = document.createElement('div'); d.className = 'diff';
      d.textContent = t.diff_resumen;
      d.title = d.textContent;
      v.append(d);
    }
    celda({ pendiente: estado?.sincro ? '↑ por subir' : '—', subido: 'en el PC ✓', liberado: 'solo en el PC' }[t.clips] ?? '', t.clips ? `c-${t.clips}` : '');
    tr.addEventListener('click', () => { cerrarTablero(); irA(i, primerTrozoPendiente(t)); });
    cuerpo.append(tr);
  });
  cuerpo.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

// ───────── ajustes ─────────
function opciones(sel, lista, actual, vacia) {
  sel.replaceChildren(new Option(vacia, ''));
  for (const [valor, texto] of lista) sel.append(new Option(texto, valor));
  if (actual !== null && actual !== undefined && ![...sel.options].some((o) => o.value === String(actual))) {
    sel.append(new Option(`${actual} (no encontrado ahora)`, String(actual)));
  }
  sel.value = actual === null || actual === undefined ? '' : String(actual);
}
async function cargarDispositivos() {
  const c = estado?.config ?? {};
  $('a-nota').textContent = 'Buscando dispositivos…';
  let d = { camaras: [], micros: [] };
  try {
    d = await api('/api/dispositivos');
    $('a-nota').textContent = estado?.simulado ? 'Modo simulado: los dispositivos son de mentira.' : 'Sin tocar nada se usan la cámara y el micrófono por defecto del sistema.';
  } catch (e) {
    $('a-nota').textContent = `No se han podido pedir al grabador: ${e.message}`;
  }
  const nombre = (x) => `${x.nombre}${x.defecto ? ' (por defecto)' : ''}`;
  opciones($('a-camara'), d.camaras.map((x) => [x.id, nombre(x)]), c.camara, '— la del sistema —');
  opciones($('a-micro'), d.micros.map((x) => [x.id, nombre(x)]), c.micro, '— el del sistema —');
}
function abrirAjustes() {
  if (grabando() || cuenta) return;
  const c = estado?.config ?? {};
  $('ajustes').hidden = false;
  const fps = $('a-fps');
  if (![...fps.options].some((o) => o.value === String(c.fps))) fps.append(new Option(String(c.fps), String(c.fps)));
  fps.value = String(c.fps ?? 30);
  $('a-cuenta').value = c.cuenta_atras_s ?? 3;
  $('a-auto').checked = c.auto_avance === true;
  $('a-borrar').checked = c.borrar_descartadas !== false;
  $('a-bw').value = c.bwlimit_kbps ?? 0;
  opciones($('a-camara'), [], c.camara, '— la del sistema —');
  opciones($('a-micro'), [], c.micro, '— el del sistema —');
  pintarVentanaAjustes();
  $('a-camara').focus();
  cargarDispositivos();
}
function cerrarAjustes() {
  $('ajustes').hidden = true;
  document.activeElement?.blur();
}
$('a-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await orden('/api/ajustes', {
    camara: $('a-camara').value || null,
    micro: $('a-micro').value || null,
    fps: Number($('a-fps').value),
    cuenta_atras_s: Number($('a-cuenta').value),
    auto_avance: $('a-auto').checked,
    borrar_descartadas: $('a-borrar').checked,
    bwlimit_kbps: Number($('a-bw').value) || 0,
  });
  if (r) { avisar('Ajustes guardados.', 'ok'); cerrarAjustes(); }
});
$('a-cerrar').addEventListener('click', cerrarAjustes);
$('a-recargar').addEventListener('click', cargarDispositivos);
$('a-ventana-cambiar').addEventListener('click', () => { cerrarAjustes(); abrirVentanas(); });
$('fallo-reintentar').addEventListener('click', (e) => { e.currentTarget.blur(); orden('/api/reintentar'); });

// ───────── teclado ─────────
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const hecho = () => { e.preventDefault(); };

  if (!$('ventanas').hidden) {
    if (k === 'Escape') { hecho(); $('ventanas').hidden = true; }
    else if (k === 'ArrowDown') { hecho(); selVentana = Math.min(listaVentanas.length - 1, selVentana + 1); pintarVentanas(); }
    else if (k === 'ArrowUp') { hecho(); selVentana = Math.max(0, selVentana - 1); pintarVentanas(); }
    else if (k === 'Enter' || k === ' ' || k === 'ArrowRight') { hecho(); if (!e.repeat) elegirVentana(); }
    else if (k === 'r') { hecho(); abrirVentanas(); }
    return;
  }
  if (!$('ajustes').hidden) {
    if (k === 'Escape') { hecho(); cerrarAjustes(); }
    return; // el formulario se maneja con Tab, flechas e Intro
  }
  if (!$('fallo').hidden && k === 'Enter') { hecho(); return orden('/api/reintentar'); }

  if (!$('tablero').hidden) {
    if (k === 'Escape' || k === 't') { hecho(); cerrarTablero(); }
    else if (k === 'ArrowDown') { hecho(); selTablero = Math.min(video.tomas.length - 1, selTablero + 1); pintarTablero(); }
    else if (k === 'ArrowUp') { hecho(); selTablero = Math.max(0, selTablero - 1); pintarTablero(); }
    else if (k === 'Enter') { hecho(); cerrarTablero(); irA(selTablero, primerTrozoPendiente(video.tomas[selTablero])); }
    else if (k === 's' && estado?.sincro) { hecho(); if (!e.repeat) enviarClips(); }
    else if (k === 'n' && estado?.sincro) { hecho(); if (!e.repeat) reenviar(); }
    else if (k === 'l' && estado?.sincro) { hecho(); if (!e.repeat) liberarEspacio(); }
    return;
  }

  if (vista === 'lista') {
    if (k === 'ArrowDown') { hecho(); selLista = Math.min(videos.length - 1, selLista + 1); pintarLista(); }
    else if (k === 'ArrowUp') { hecho(); selLista = Math.max(0, selLista - 1); pintarLista(); }
    else if (k === 'Enter' && videos[selLista]) { hecho(); abrirVideo(videos[selLista].id); }
    else if (k === 'a') { hecho(); abrirAjustes(); }
    return;
  }

  // Vista de prompter. Las teclas que se quedan pulsadas no repiten órdenes.
  const unaVez = [' ', 'b', 'r', 'ArrowRight', 'ArrowLeft', 'e', 't', 'a', 'c', 'f', 'v', 'w', 'm', 'k', 'Escape'];
  if (e.repeat && unaVez.includes(k)) return hecho();
  switch (k) {
    case ' ': hecho(); document.activeElement?.blur(); espacio(); break;
    case 'b': case 'ArrowRight': hecho(); buena(); break;
    case 'r': case 'ArrowLeft': hecho(); repetir(); break;
    case 'ArrowDown': hecho(); abajo(); break;
    case 'ArrowUp': hecho(); arriba(); break;
    case 'e': hecho(); prefs.espejo = !prefs.espejo; guardarPrefs(); ajustar(true); break;
    case '+': case '=': hecho(); cambiarTam(TAM_PASO); break;
    case '-': case '_': hecho(); cambiarTam(-TAM_PASO); break;
    case 'c': hecho(); copiarSiguiente(); break;
    case 't': hecho(); if (!grabando() && !cuenta) abrirTablero(); break;
    case 'a': hecho(); abrirAjustes(); break;
    case 'f': hecho(); cambiarModo(); break;
    case 'm': hecho(); prefs.medidor = !prefs.medidor; guardarPrefs(); aplicarPrefsVista(); break;
    case 'k': hecho(); prefs.camara = !prefs.camara; guardarPrefs(); aplicarPrefsVista(); break;
    case 'v': hecho(); volverARevisar(); break;
    case 'w': hecho(); abrirVentanas(); break;
    case 'Escape':
      hecho();
      if (cuenta) cancelarCuenta();
      else if (vozAudio) callarVoz();
      else if (!grabando()) { salirDelVideo(); video = null; mostrar('lista'); cargarLista(); }
      break;
    default: break;
  }
});

/** Al salir del vídeo el servidor limpia los intentos descartados y manda los clips al PC. */
function salirDelVideo() {
  if (!video) return;
  ventanaPreguntada = null;
  api('/api/salir-video', { video: video.id }).catch(() => {});
}
window.addEventListener('pagehide', () => {
  if (!video || grabando()) return;
  try { navigator.sendBeacon('/api/salir-video', new Blob([JSON.stringify({ video: video.id })], { type: 'application/json' })); } catch { /* da igual */ }
});
window.addEventListener('resize', () => ajustar(true));
document.addEventListener('fullscreenchange', () => ajustar(true));

// ───────── arranque ─────────
document.body.classList.toggle('espejo', prefs.espejo);
document.body.classList.toggle('modo', prefs.modo);
aplicarPrefsVista();
conectar();
cargarLista();
