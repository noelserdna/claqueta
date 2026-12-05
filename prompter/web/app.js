// Claqueta · prompter. Página sin build: fetch POST hacia el servidor, SSE desde él.
'use strict';

const $ = (id) => document.getElementById(id);
const TAM_MIN = 26, TAM_MAX = 140, TAM_PASO = 4, TAM_INICIAL = 54;

// ───────── preferencias locales (tamaño de letra y espejo) ─────────
const prefs = { tam: TAM_INICIAL, espejo: false };
try {
  const g = JSON.parse(localStorage.getItem('claqueta.prefs') || '{}');
  if (Number.isFinite(g.tam)) prefs.tam = Math.min(TAM_MAX, Math.max(TAM_MIN, g.tam));
  prefs.espejo = g.espejo === true;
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
let pagina = 0;
let paginas = 1;
let cuenta = null;       // cuenta atrás en marcha: {quedan, timer}
let ocupado = false;     // hay una orden en vuelo
let tInicio = null;      // reloj local del comienzo de la grabación
let selTablero = 0;
let copiaSig = 0;

const grabando = () => Boolean(estado?.sesion?.grabando);
const toma = () => video?.tomas[idx] ?? null;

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
    if (sinConexion) { sinConexion = false; avisar('Conexión con el servidor recuperada.', 'ok'); refrescar(); }
  };
  fuente.onerror = () => {
    if (!sinConexion) { sinConexion = true; avisar('Sin conexión con el servidor del prompter. Reintentando…', 'error'); }
  };
  oir('estado', alCambiarEstado);
  oir('nivel', (d) => pintarNivel(d.db));
  oir('video', (d) => { if (video && d.video === video.id) recargarVideo(); if (vista === 'lista') cargarLista(); });
  oir('aviso', (d) => avisar(d.mensaje, d.nivel));
  oir('cola', (d) => avisar(`Toma ${d.toma} (intento ${d.intento}) enviada al procesador.`, 'ok'));
  oir('veredicto', (d) => avisar(`Toma ${d.toma} (intento ${d.intento}): veredicto «${d.veredicto}».`, d.veredicto === 'ok' ? 'ok' : 'aviso'));
}

function alCambiarEstado(nuevo) {
  const antes = grabando();
  estado = nuevo;
  if (grabando() && !antes) tInicio = Date.now();
  if (!grabando()) tInicio = null;
  document.body.classList.toggle('grabando', grabando());
  pintarFallo();
  pintarSimulado();
  pintarCabecera();
  if (grabando() !== antes && vista === 'prompter') ajustar(true);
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

function pintarNivel(db) {
  const b = $('vumetro-barra');
  const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  b.style.width = `${pct}%`;
  b.className = db > -3 ? 'pico' : db > -12 ? 'alto' : '';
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
}

async function abrirVideo(id) {
  try { video = await api(`/api/videos/${encodeURIComponent(id)}`); } catch (e) { return avisar(e.message, 'error'); }
  if (!video.tomas.length) return avisar('Este guion no tiene tomas.', 'error');
  mostrar('prompter');
  const primera = video.tomas.findIndex((t) => t.estado !== 'buena');
  irA(primera < 0 ? 0 : primera, true);
}
async function recargarVideo() {
  if (!video) return;
  try {
    const n = toma()?.n;
    const nuevo = await api(`/api/videos/${encodeURIComponent(video.id)}`);
    const guionCambiado = JSON.stringify(nuevo.tomas.map((t) => t.lineas)) !== JSON.stringify(video.tomas.map((t) => t.lineas));
    video = nuevo;
    const i = video.tomas.findIndex((t) => t.n === n);
    idx = i < 0 ? Math.min(idx, video.tomas.length - 1) : i;
    if (guionCambiado) pintarToma(); else pintarCabecera();
    if (!$('tablero').hidden) pintarTablero();
  } catch (e) { avisar(e.message, 'error'); }
}
function refrescar() {
  if (vista === 'lista') cargarLista(); else recargarVideo();
}

// ───────── vista de prompter ─────────
function irA(i, forzar = false) {
  if (!video || i < 0 || i >= video.tomas.length) return;
  if (!forzar && (grabando() || cuenta)) return;
  idx = i; pagina = 0; copiaSig = 0;
  pintarToma();
  api('/api/entrar', { video: video.id, toma: toma().n }).catch((e) => avisar(e.message, 'error'));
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

function pintarToma() {
  const t = toma();
  const caja = $('lineas');
  caja.replaceChildren();
  if (!t) return;
  for (const l of t.lineas) {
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
    caja.append(d);
  }
  // Toma siguiente, atenuada.
  const sig = video.tomas[idx + 1];
  const zona = $('siguiente');
  zona.replaceChildren();
  if (sig) {
    const cab = document.createElement('div'); cab.className = 'cab';
    cab.textContent = `Siguiente · toma ${sig.n} · ${sig.etiqueta} · ${sig.plano}`;
    zona.append(cab);
    for (const l of sig.lineas.filter((x) => x.tipo === 'frase' || x.tipo === 'accion').slice(0, 4)) {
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
  $('p-toma').textContent = `toma ${idx + 1} de ${video.tomas.length}`;
  $('p-etiqueta').textContent = t.n === idx + 1 ? t.etiqueta : `nº ${t.n} · ${t.etiqueta}`;
  const s = estado?.sesion;
  const mia = s && s.video === video.id && s.toma === t.n;
  $('p-intento').textContent = `intento ${mia ? s.intento : t.siguiente_intento}`;
  $('p-plano').textContent = t.plano;
  const e = $('p-estado');
  e.textContent = t.estado === 'sin grabar' ? '' : t.estado + (t.incompleta ? ' (incompleta)' : '');
  e.className = `chapa ${t.estado}`;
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
  if (grabando()) return orden('/api/parar');
  if (ocupado) return;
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
  if (i >= 0) { idx = i; pagina = 0; copiaSig = 0; pintarToma(); }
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
}
function abajo() {
  if (pagina < paginas - 1) { pagina += 1; return mostrarPagina(); }
  irA(idx + 1);
}
function arriba() {
  if (pagina > 0) { pagina -= 1; return mostrarPagina(); }
  irA(idx - 1);
}

// ───────── tablero ─────────
function abrirTablero() {
  if (!video) return;
  selTablero = idx;
  $('tablero').hidden = false;
  pintarTablero();
}
function cerrarTablero() { $('tablero').hidden = true; }
function pintarTablero() {
  $('t-video').textContent = video.id;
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
    celda(t.estado + (t.incompleta ? ' (incompleta)' : ''), t.estado === 'sin grabar' ? 'e-sin' : `e-${t.estado}`);
    celda(String(t.intentos));
    celda(mmss(t.duracion_s));
    const v = celda(t.veredicto ?? '—', t.veredicto ? `v-${t.veredicto}` : 'e-sin');
    if (t.diff && t.veredicto !== 'ok') {
      const d = document.createElement('div'); d.className = 'diff';
      d.textContent = typeof t.diff === 'string' ? t.diff : JSON.stringify(t.diff);
      d.title = d.textContent;
      v.append(d);
    }
    tr.addEventListener('click', () => { cerrarTablero(); irA(i); });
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
  $('a-nota').textContent = 'Buscando dispositivos y ventanas…';
  let d = { camaras: [], micros: [], ventanas: [] };
  try {
    d = await api('/api/dispositivos');
    $('a-nota').textContent = estado?.simulado ? 'Modo simulado: los dispositivos son de mentira.' : '';
  } catch (e) {
    $('a-nota').textContent = `No se han podido pedir al grabador: ${e.message}`;
  }
  opciones($('a-camara'), d.camaras.map((x) => [x.id, x.nombre]), c.camara, '— por defecto —');
  opciones($('a-micro'), d.micros.map((x) => [x.id, x.nombre]), c.micro, '— por defecto —');
  opciones($('a-ventana'), d.ventanas.map((x) => [x.id, `${x.app} — ${x.titulo} (${x.ancho}×${x.alto})`]), c.ventana, '— ninguna —');
}
function abrirAjustes() {
  if (grabando() || cuenta) return;
  const c = estado?.config ?? {};
  $('ajustes').hidden = false;
  const fps = $('a-fps');
  if (![...fps.options].some((o) => o.value === String(c.fps))) fps.append(new Option(String(c.fps), String(c.fps)));
  fps.value = String(c.fps ?? 30);
  $('a-cuenta').value = c.cuenta_atras_s ?? 3;
  opciones($('a-camara'), [], c.camara, '— por defecto —');
  opciones($('a-micro'), [], c.micro, '— por defecto —');
  opciones($('a-ventana'), [], c.ventana, '— ninguna —');
  $('a-camara').focus();
  cargarDispositivos();
}
function cerrarAjustes() {
  $('ajustes').hidden = true;
  document.activeElement?.blur();
}
$('a-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('a-ventana');
  const r = await orden('/api/ajustes', {
    camara: $('a-camara').value || null,
    micro: $('a-micro').value || null,
    ventana: v.value === '' ? null : Number(v.value),
    ventana_nombre: v.value === '' ? null : v.selectedOptions[0].textContent,
    fps: Number($('a-fps').value),
    cuenta_atras_s: Number($('a-cuenta').value),
  });
  if (r) { avisar('Ajustes guardados.', 'ok'); cerrarAjustes(); }
});
$('a-cerrar').addEventListener('click', cerrarAjustes);
$('a-recargar').addEventListener('click', cargarDispositivos);
$('fallo-reintentar').addEventListener('click', (e) => { e.currentTarget.blur(); orden('/api/reintentar'); });

// ───────── teclado ─────────
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const hecho = () => { e.preventDefault(); };

  if (!$('ajustes').hidden) {
    if (k === 'Escape') { hecho(); cerrarAjustes(); }
    return; // el formulario se maneja con Tab, flechas e Intro
  }
  if (!$('fallo').hidden && k === 'Enter') { hecho(); return orden('/api/reintentar'); }

  if (!$('tablero').hidden) {
    if (k === 'Escape' || k === 't') { hecho(); cerrarTablero(); }
    else if (k === 'ArrowDown') { hecho(); selTablero = Math.min(video.tomas.length - 1, selTablero + 1); pintarTablero(); }
    else if (k === 'ArrowUp') { hecho(); selTablero = Math.max(0, selTablero - 1); pintarTablero(); }
    else if (k === 'Enter') { hecho(); cerrarTablero(); irA(selTablero); }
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
  const unaVez = [' ', 'b', 'r', 'ArrowRight', 'ArrowLeft', 'e', 't', 'a', 'c', 'Escape'];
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
    case 'Escape':
      hecho();
      if (cuenta) cancelarCuenta();
      else if (!grabando()) { video = null; mostrar('lista'); cargarLista(); }
      break;
    default: break;
  }
});

window.addEventListener('resize', () => ajustar(true));

// ───────── arranque ─────────
document.body.classList.toggle('espejo', prefs.espejo);
conectar();
cargarLista();
