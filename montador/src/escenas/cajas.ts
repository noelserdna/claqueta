// Dónde cae cada cosa en el cuadro: la tarjeta del presentador, el hueco del contenido, los rótulos, avisos y fichas,
// y la caja que ocupa el texto de cada pieza. Lo usan las escenas para colocarse sin pisarse y la verificación del
// plan para comprobarlo antes de renderizar. Funciones puras (1920×1080).
import type {Composicion, PiezaPlan, Segmento, TaparPlan, TramoComposicion} from '../plan/tipos';
import {enHueco, esCaptura, mueveTarjeta, pintaComoDato} from '../plan/composicion';
import {areaCapturaDe, areaDe, contener, estadoEn, mezclarRect, tarjetaDe, tarjetaEn} from './encuadre';
import type {Rect} from './encuadre';
import {anchoTexto, bloque} from './medida';
import type {Tema} from './tema';
import {encoger, leerGlosario, leerTabla, lineas} from './texto';

export const ANCHO = 1920;
export const ALTO = 1080;
/** Separación mínima entre cajas que se colocan una junto a otra. */
export const AIRE = 32;
/** Ancho de la ficha de glosario sobre la captura. */
export const ANCHO_FICHA = 680;
/** Ancho máximo del rótulo inferior y del aviso. */
export const ANCHO_ROTULO = 1340;
export const ANCHO_AVISO = 1080;
/** Lo que baja la pastilla de ritmo cuando hay un aviso arriba. */
export const BAJA_RITMO = 190;

export const interseccion = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? {x, y, w, h} : null;
};
export const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
};

/** Piezas que se pintan en el hueco de contenido de su plano (slides, tablas, código, glosario grande…). */
export const vaEnHueco = (p: Pick<PiezaPlan, 'composicion' | 'carril'> & {escena?: string}): boolean => enHueco(p);

/** Ficha de glosario: un glosario que va encima de la captura sin cambiar el plano. */
export const esFicha = (p: Pick<PiezaPlan, 'composicion' | 'carril'>): boolean => p.carril === 'glosario' && !p.composicion;

export const activaEn = (p: Pick<PiezaPlan, 'desde' | 'duracion'>, f: number): boolean => p.desde <= f && f < p.desde + p.duracion;

/** Planos de un segmento (los planes viejos no traen composición: todo en el plano base). */
export const tramosDe = (s: Segmento): TramoComposicion[] =>
  s.composicion?.length
    ? s.composicion
    : [{desde: 0, duracion: s.duracion, composicion: s.plano === 'camara' ? 'camara' : 'pantalla', pieza: null, esquina: 'abajo-derecha'}];

/**
 * Sitios por los que pasa la tarjeta del presentador mientras se ve una pieza en [desde, hasta): la de cada plano y, en
 * las transiciones entre dos tarjetas, la caja que las abarca. La cámara a pantalla completa no cuenta (no es tarjeta).
 */
export const tarjetasDurante = (s: Segmento, desde: number, hasta: number, tema: Tema): Rect[] => {
  const tramos = tramosDe(s);
  const T = tema.planos.transicion;
  const rects: Rect[] = [];
  // La cámara a pantalla completa no es tarjeta, y en sin_presentador no hay presentador.
  const esTarjeta = (t: TramoComposicion) => t.composicion !== 'camara' && t.composicion !== 'sin_presentador';
  tramos.forEach((t, k) => {
    const vivo = t.desde < hasta && desde < t.desde + t.duracion;
    const enTransicion = k > 0 && t.desde < hasta && desde < t.desde + T;
    if (!vivo && !enTransicion) return;
    const r = tarjetaDe(t.composicion, t.esquina, tema);
    if (esTarjeta(t)) rects.push(r);
    if (enTransicion) {
      const a = tramos[k - 1];
      if (esTarjeta(a) && esTarjeta(t)) rects.push(union(r, tarjetaDe(a.composicion, a.esquina, tema)));
      else if (esTarjeta(a)) rects.push(tarjetaDe(a.composicion, a.esquina, tema));
    }
  });
  return rects;
};

/** Zona de la cara cuando el presentador va a pantalla completa (encuadre centrado, hasta el pecho). */
export const CARA: [number, number, number, number] = [0.36, 0.04, 0.28, 0.62];
export const rectCara = (): Rect => ({x: CARA[0] * ANCHO, y: CARA[1] * ALTO, w: CARA[2] * ANCHO, h: CARA[3] * ALTO});

/** Lo que no puede tapar una pieza que va encima en [desde, hasta): las tarjetas del presentador y, si sale a pantalla completa, su cara. */
export const obstaculosDurante = (s: Segmento, desde: number, hasta: number, tema: Tema): Rect[] => {
  const cara = tramosDe(s).some((t) => t.composicion === 'camara' && t.desde < hasta && desde < t.desde + t.duracion);
  return [...tarjetasDurante(s, desde, hasta, tema), ...(cara ? [rectCara()] : [])];
};

// --- texto de las piezas ------------------------------------------------------------------

const est = (tema: Tema, nombre: keyof Tema['estilo'], tam?: number) => {
  const e = tema.estilo[nombre];
  return {tam: tam ?? e.tam, peso: e.peso, interlineado: e.interlineado, mayusculas: e.mayusculas, tracking: e.mayusculas ? 0.08 : undefined};
};

/** Pastilla (eyebrow) con su texto: ancho y alto. */
const pastilla = (texto: string, tema: Tema, tam?: number): {w: number; h: number} => {
  const t = tam ?? tema.estilo.eyebrow.tam;
  const e = est(tema, 'eyebrow', t);
  return {w: anchoTexto(texto, tema, e) + 2 * Math.round(t * 0.8), h: t * e.interlineado + 2 * Math.round(t * 0.3)};
};

/** «1.1.20 · Título» → pastilla «1.1.20» y título «Título». Si no, la pastilla es el código del vídeo. */
export const partirTitulo = (linea: string, etiqueta: string): {pastilla: string; titulo: string} => {
  const k = linea.indexOf(' · ');
  if (k > 0 && k <= 18 && !linea.slice(0, k).includes(' ')) return {pastilla: linea.slice(0, k), titulo: linea.slice(k + 3)};
  return {pastilla: etiqueta, titulo: linea};
};

export interface Medida {
  w: number;
  h: number;
}

/** Tamaño natural (sin escalar) del contenido de una pieza del hueco, partido en el ancho `ancho`. */
export const medirEnHueco = (p: PiezaPlan, ancho: number, alto: number, tema: Tema, etiqueta: string): Medida => {
  const texto = p.texto ?? '';
  const ls = lineas(texto);
  switch (pintaComoDato(p) ? 'dato' : p.escena) {
    case 'slide': {
      const [primera = '', ...resto] = ls;
      const {pastilla: pa, titulo} = partirTitulo(primera, etiqueta);
      const largo = Math.max(0, ...resto.map((l) => l.length));
      const tam = encoger(tema.estilo.entradilla.tam, {lineas: resto.length, caracteres: largo, maxLineas: 4, maxCaracteres: 44});
      const t = bloque(titulo, ancho, tema, est(tema, 'h1', encoger(tema.estilo.h1.tam, {caracteres: titulo.length, maxCaracteres: 28})));
      let h = t.h;
      let w = t.w;
      if (pa) {
        const pp = pastilla(pa, tema);
        h += pp.h + 34;
        w = Math.max(w, pp.w);
      }
      if (resto.length) {
        h += 56 + Math.round(tam * 0.46) * (resto.length - 1);
        for (const l of resto) {
          const b = bloque(l, ancho, tema, est(tema, 'entradilla', tam));
          h += b.h;
          w = Math.max(w, b.w);
        }
      }
      return {w, h};
    }
    case 'glosario': {
      const g = leerGlosario(texto);
      const pp = pastilla(`Glosario${p.glosario_n !== null ? ` · n.º ${p.glosario_n}` : ''}`, tema);
      const t = bloque(g.termino, ancho, tema, est(tema, 'h1', encoger(Math.round(tema.estilo.h1.tam * 1.15), {caracteres: g.termino.length, maxCaracteres: 16})));
      let h = pp.h + 30 + t.h;
      let w = Math.max(pp.w, t.w);
      if (g.definicion) {
        const d = bloque(g.definicion, ancho, tema, est(tema, 'entradilla', encoger(tema.estilo.entradilla.tam, {caracteres: g.definicion.length, maxCaracteres: 120})));
        h += 28 + d.h;
        w = Math.max(w, d.w);
      }
      for (const l of g.entradilla) {
        const b = bloque(l, ancho, tema, est(tema, 'pie'));
        h += 16 + b.h;
        w = Math.max(w, b.w);
      }
      return {w, h};
    }
    case 'tabla': {
      const tabla = leerTabla(texto);
      const filas = [...(tabla.cabecera ? [tabla.cabecera] : []), ...tabla.filas];
      const columnas = Math.max(1, ...filas.map((f) => f.length));
      const largo = Math.max(0, ...filas.map((f) => f.reduce((a, c) => a + Math.max(6, c.length), 0)));
      const tam = encoger(tema.estilo.parrafo.tam, {lineas: filas.length, caracteres: largo, maxLineas: 6, maxCaracteres: 44});
      const padV = Math.round(tam * 0.42);
      const padH = Math.round(tam * 0.7);
      const e = (f: number, c: number) => ({tam, peso: f === 0 && tabla.cabecera ? 600 : c === 0 ? tema.estilo.h3.peso : tema.estilo.parrafo.peso, interlineado: 1.2});
      // Ancho natural de cada columna; si no caben, se reparten en proporción (como hace el navegador, más o menos).
      const natural = Array.from({length: columnas}, (_, c) => Math.max(0, ...filas.map((f, k) => anchoTexto(f[c] ?? '', tema, e(k, c)))) + 2 * padH);
      const total = natural.reduce((a, b) => a + b, 0);
      const anchoCol = natural.map((n) => (total <= ancho ? n + (ancho - total) / columnas : (ancho * n) / total));
      let h = 4;
      for (const [k, f] of filas.entries()) {
        const alto = Math.max(...anchoCol.map((wc, c) => bloque(f[c] ?? '', Math.max(10, wc - 2 * padH), tema, e(k, c)).h));
        h += alto + 2 * padV + 2;
      }
      for (const l of tabla.titulo) h += bloque(l, ancho, tema, est(tema, 'h2')).h + 32;
      for (const l of tabla.pie) h += 28 + bloque(l, ancho, tema, est(tema, 'pie')).h;
      return {w: ancho, h};
    }
    case 'dato': {
      const datos = ls.filter((l) => /^\s*[~≈+-]?\d[\d.,]*\s*(%|×|x|k|K|M|€|\$|s|ms)?\s*[·:—–-]\s+\S/.test(l));
      const k = ls.findIndex((l) => datos.includes(l));
      const titulo = k < 0 ? ls : ls.slice(0, k);
      const pie = k < 0 ? [] : ls.slice(k + datos.length);
      const t = bloque(titulo.join(' '), ancho, tema, est(tema, 'h1', encoger(tema.estilo.h1.tam, {caracteres: titulo.join(' ').length, maxCaracteres: 40})));
      const porCiento = datos.length > 0 && datos.every((d) => /^\s*\d[\d.,]*\s*%/.test(d));
      const lado = porCiento ? Math.min(ancho * 0.42, alto * 0.6) : 0;
      const grande = Math.round(tema.estilo.h1.tam * (datos.length > 2 ? 0.95 : 1.25));
      const anchoDatos = ancho - (porCiento ? lado + 56 : 0);
      let hd = 0;
      for (const d of datos) {
        const etiqueta = d.replace(/^[^·:—–-]*[·:—–-]\s+/, '');
        hd += grande + 6 + bloque(etiqueta, anchoDatos, tema, est(tema, 'parrafo')).h + (porCiento ? 0 : 26);
      }
      hd += Math.max(0, datos.length - 1) * 26;
      let h = t.h + 48 + Math.max(lado, hd);
      for (const l of pie) h += 48 + bloque(l, ancho, tema, est(tema, 'pie')).h;
      return {w: ancho, h};
    }
    case 'analogia': {
      const [titulo = '', ...resto] = ls;
      const interior = ancho - 12 - 72 - 56 - 4;
      const tam = encoger(tema.estilo.entradilla.tam, {lineas: resto.length, caracteres: Math.max(0, ...resto.map((l) => l.length)), maxCaracteres: 52});
      const t = bloque(titulo, interior, tema, est(tema, 'h2', encoger(tema.estilo.h2.tam, {caracteres: titulo.length, maxCaracteres: resto.length ? 38 : 60})));
      let h = 54 + 58 + 4 + t.h;
      let w = t.w;
      resto.forEach((l, k) => {
        const b = bloque(l, interior, tema, est(tema, 'entradilla', tam));
        h += (k === 0 ? 32 : 16) + b.h;
        w = Math.max(w, b.w);
      });
      return {w: Math.min(ancho, w + 12 + 72 + 56 + 4), h};
    }
    case 'pantalla': {
      const c = contener(p.pantalla?.aspecto ?? 16 / 9, ancho, alto);
      return {w: c.w, h: c.h};
    }
    default:
      // Código (se ajusta solo a su caja), recursos y marcadores: la caja entera.
      return {w: ancho, h: alto};
  }
};

/** Alto que ocupa un rótulo inferior con su ancho máximo. */
export const medirRotulo = (texto: string, maxAncho: number, tema: Tema): Medida => {
  const [primera = '', ...resto] = lineas(texto);
  const interior = maxAncho - 8 - 28 - 36 - 4;
  const p = bloque(primera, interior, tema, est(tema, 'h3', encoger(tema.estilo.h3.tam, {caracteres: primera.length, maxCaracteres: 52})));
  let h = p.h;
  let w = p.w;
  for (const l of resto) {
    const b = bloque(l, interior, tema, est(tema, 'pie'));
    h += 6 + b.h;
    w = Math.max(w, b.w);
  }
  return {w: Math.min(maxAncho, w + 8 + 28 + 36 + 4), h: h + 22 + 24 + 4};
};

export const medirAviso = (texto: string, maxAncho: number, tema: Tema): Medida => {
  const interior = maxAncho - 20 - 56 - 22 - 30 - 6;
  const b = bloque(texto, interior, tema, est(tema, 'h3', encoger(Math.min(tema.estilo.h3.tam, 40), {caracteres: texto.length, maxCaracteres: 90})));
  return {w: Math.min(maxAncho, b.w + 20 + 56 + 22 + 30 + 6), h: Math.max(56, b.h) + 36 + 6};
};

export const medirFicha = (p: PiezaPlan, tema: Tema): Medida => {
  const g = leerGlosario(p.texto ?? '');
  const interior = ANCHO_FICHA - 68 - 4;
  const pp = pastilla(`Glosario${p.glosario_n !== null ? ` · n.º ${p.glosario_n}` : ''}`, tema, Math.round(tema.estilo.eyebrow.tam * 0.8));
  let h = 28 + 32 + 4 + pp.h;
  h += 18 + bloque(g.termino, interior, tema, est(tema, 'h2', encoger(Math.min(tema.estilo.h2.tam, 54), {caracteres: g.termino.length, maxCaracteres: 18}))).h;
  if (g.definicion) {
    h += 12 + bloque(g.definicion, interior, tema, {...est(tema, 'parrafo', encoger(Math.min(tema.estilo.parrafo.tam, 34), {caracteres: g.definicion.length, maxCaracteres: 110})), interlineado: 1.3}).h;
  }
  for (const l of g.entradilla) h += 12 + bloque(l, interior, tema, {tam: 26, peso: 400, interlineado: 1.3}).h;
  return {w: ANCHO_FICHA, h};
};

// --- disposición de un segmento -------------------------------------------------------------

export interface Disposicion {
  /** Caja de cada pieza que se pinta encima (rótulo, aviso, ficha) o en el hueco: dónde va y cuánto ocupa. */
  cajas: Map<PiezaPlan, Rect>;
  /** Pieza del hueco → área que le toca y escala con que se pinta para caber. */
  huecos: Map<PiezaPlan, {area: Rect; escala: number; medida: Medida}>;
  /** Rótulos y avisos: ancho máximo con que se pintan. */
  anchos: Map<PiezaPlan, number>;
}

const solapaEnTiempo = (a: Pick<PiezaPlan, 'desde' | 'duracion'>, b: Pick<PiezaPlan, 'desde' | 'duracion'>) =>
  a.desde < b.desde + b.duracion && b.desde < a.desde + a.duracion;

/** Tramo horizontal libre [izquierda, derecha] en la franja [y0, y1] apartando las tarjetas. */
const libreEnFranja = (y0: number, y1: number, izquierda: number, derecha: number, obstaculos: Rect[]): [number, number] => {
  let a = izquierda;
  let b = derecha;
  for (const o of obstaculos) {
    if (o.y >= y1 || o.y + o.h <= y0) continue;
    if (o.x + o.w / 2 >= ANCHO / 2) b = Math.min(b, o.x - AIRE);
    else a = Math.max(a, o.x + o.w + AIRE);
  }
  return [a, Math.max(a, b)];
};

/**
 * Coloca las piezas de un segmento: rótulos abajo, avisos arriba a la izquierda y fichas de glosario arriba a la
 * derecha, siempre fuera de la tarjeta del presentador; y el hueco de cada pieza de contenido, sin la franja del
 * rótulo o del aviso que coinciden con ella. Lo que no cabe en su hueco se pinta más pequeño.
 */
export const disponer = (s: Segmento, tema: Tema, etiqueta: string, opciones: {subtitulos?: boolean} = {}): Disposicion => {
  const cajas = new Map<PiezaPlan, Rect>();
  const huecos = new Map<PiezaPlan, {area: Rect; escala: number; medida: Medida}>();
  const anchos = new Map<PiezaPlan, number>();
  const bajo = opciones.subtitulos ? 200 : 84;
  const arriba = tema.margen.y + (tema.logo ? 72 : 0);
  const fin = (p: PiezaPlan) => p.desde + p.duracion;

  // 1. Fichas de glosario sobre la captura: arriba a la derecha; si la tarjeta está en esa esquina, a su izquierda.
  for (const p of s.piezas.filter((x) => esFicha(x) && x.lugar !== 'abajo')) {
    const m = medirFicha(p, tema);
    const [, derecha] = libreEnFranja(arriba, arriba + m.h, 0, ANCHO - tema.margen.x, obstaculosDurante(s, p.desde, fin(p), tema));
    cajas.set(p, {x: derecha - m.w, y: arriba, w: m.w, h: m.h});
  }
  // 2. Avisos: arriba a la izquierda, sin llegar a las fichas ni a la tarjeta.
  for (const p of s.piezas.filter((x) => x.carril === 'aviso')) {
    const fichas = [...cajas.entries()].filter(([q]) => esFicha(q) && solapaEnTiempo(p, q)).map(([, r]) => r);
    const [a, b] = libreEnFranja(tema.margen.y, tema.margen.y + 160, tema.margen.x, tema.margen.x + ANCHO_AVISO, [...obstaculosDurante(s, p.desde, fin(p), tema), ...fichas]);
    const ancho = b - a;
    anchos.set(p, ancho);
    const m = medirAviso(p.texto, ancho, tema);
    cajas.set(p, {x: a, y: tema.margen.y, w: m.w, h: m.h});
  }
  // 3. Rótulos: abajo a la izquierda, sin llegar a la tarjeta (si está abajo a la izquierda, a su derecha).
  for (const p of s.piezas.filter((x) => x.carril === 'rotulo')) {
    const y1 = ALTO - bajo;
    const [a, b] = libreEnFranja(y1 - 200, y1, tema.margen.x, Math.min(ANCHO - tema.margen.x, tema.margen.x + ANCHO_ROTULO), obstaculosDurante(s, p.desde, fin(p), tema));
    const ancho = b - a;
    anchos.set(p, ancho);
    const m = medirRotulo(p.texto, ancho, tema);
    cajas.set(p, {x: a, y: y1 - m.h, w: m.w, h: m.h});
  }
  // 3b. Fichas de glosario junto a una slide: abajo a la izquierda, encima del rótulo si sale a la vez.
  for (const p of s.piezas.filter((x) => esFicha(x) && x.lugar === 'abajo')) {
    const m = medirFicha(p, tema);
    let y1 = ALTO - bajo;
    for (const [q, r] of cajas) if (q.carril === 'rotulo' && solapaEnTiempo(p, q)) y1 = Math.min(y1, r.y - AIRE / 2);
    const [a] = libreEnFranja(y1 - m.h, y1, tema.margen.x, ANCHO - tema.margen.x, obstaculosDurante(s, p.desde, fin(p), tema));
    cajas.set(p, {x: a, y: y1 - m.h, w: m.w, h: m.h});
  }
  // 4. Hueco del contenido: el del plano, sin las franjas de los rótulos y avisos que salen a la vez.
  for (const p of s.piezas.filter(vaEnHueco)) {
    const base = areaDe(p.composicion as Composicion, tema);
    let y0 = base.y;
    let y1 = base.y + base.h;
    for (const [q, r] of cajas) {
      if ((q.carril !== 'rotulo' && q.carril !== 'aviso' && !(esFicha(q) && q.lugar === 'abajo')) || !solapaEnTiempo(p, q) || !interseccion(r, {...base, y: 0, h: ALTO})) continue;
      if (r.y + r.h / 2 > ALTO / 2) y1 = Math.min(y1, r.y - AIRE);
      else y0 = Math.max(y0, r.y + r.h + AIRE);
    }
    const area: Rect = {x: base.x, y: y0, w: base.w, h: Math.max(80, y1 - y0)};
    const medida = medirEnHueco(p, area.w, area.h, tema, etiqueta);
    const escala = Math.min(1, area.h / Math.max(1, medida.h), area.w / Math.max(1, medida.w));
    huecos.set(p, {area, escala, medida});
    const w = medida.w * escala;
    const h = medida.h * escala;
    // Centrado en vertical; a la izquierda (la analogía y los medios, también en horizontal).
    const centrada = p.escena === 'analogia' || p.escena === 'pantalla' || p.escena === 'recurso';
    cajas.set(p, {x: area.x + (centrada ? (area.w - w) / 2 : 0), y: area.y + (area.h - h) / 2, w, h});
  }
  return {cajas, huecos, anchos};
};

// --- la captura y lo que se tapa ---------------------------------------------------------------

/** Piezas que se ven en la capa de pantalla (en el plano pantalla o en sin_presentador). */
export const piezasDePantalla = (s: Segmento): PiezaPlan[] => s.piezas.filter((p) => p.escena === 'pantalla' && p.pantalla && esCaptura(p));

/**
 * ¿Se ve la captura en el tramo `t`? En pantalla, sí; en sin_presentador, si es el fondo de la toma (sin pieza) o la pieza
 * que manda es de pantalla (una slide en sin_presentador va sola sobre el fondo del tema).
 */
export const muestraCaptura = (s: Segmento, t: TramoComposicion): boolean => {
  if (t.composicion === 'pantalla') return true;
  if (t.composicion !== 'sin_presentador') return false;
  if (t.pieza === null) return true;
  const p = s.piezas.find((x) => x.id === t.pieza);
  return !p || esCaptura(p);
};

/** Área de la captura en `f`: la del plano pantalla o todo el cuadro en sin_presentador; entre ambos, crece o encoge. */
export const areaCapturaEn = (s: Segmento, f: number, tema: Tema): Rect => {
  const estado = estadoEn(f, tramosDe(s), tema.planos.transicion);
  const de = (t: TramoComposicion) => areaCapturaDe(t.composicion === 'sin_presentador' ? 'sin_presentador' : 'pantalla', tema);
  const {actual, anterior} = estado;
  if (anterior && muestraCaptura(s, anterior) && muestraCaptura(s, actual)) return mezclarRect(de(anterior), de(actual), estado.avance);
  if (muestraCaptura(s, actual) || !anterior) return de(actual);
  return de(anterior);
};

/**
 * Pieza de pantalla que se ve en el fotograma `f`: la activa o, mientras la captura se desvanece al cambiar de plano,
 * la última que salió, quieta en su último fotograma (así no asoma el hueco vacío ni lo que había que tapar).
 */
export const pantallaEn = (s: Segmento, f: number, tema: Tema): {pieza: PiezaPlan; f: number; quieta: boolean} | null => {
  const piezas = piezasDePantalla(s);
  const activa = piezas.find((p) => activaEn(p, f));
  if (activa) return {pieza: activa, f: f - activa.desde, quieta: false};
  const T = Math.round(tema.planos.transicion * 1.2);
  const antes = piezas.filter((p) => p.desde + p.duracion <= f && f < p.desde + p.duracion + T).sort((a, b) => b.desde + b.duracion - (a.desde + a.duracion))[0];
  return antes ? {pieza: antes, f: antes.duracion - 1, quieta: true} : null;
};

/** Regiones tapadas en el fotograma `f`: las del plan y, con la pieza quieta, las de su último fotograma. */
export const tapasEn = (s: Segmento, f: number, tema: Tema): TaparPlan[] => {
  const v = pantallaEn(s, f, tema);
  const g = v?.quieta ? v.pieza.desde + v.f : f;
  return (s.tapar ?? []).filter((t) => t.desde <= g && g < t.desde + t.duracion);
};

/**
 * ¿Pinta el plano «pantalla» algo en `f`? (cuánto se ve, de 0 a 1)
 * - Al salir de la captura, se desvanece mientras la tarjeta crece o se mueve.
 * - Al entrar en ella desde otro plano, no se ve mientras la tarjeta se mueve: aparece con un fundido (y una escala
 *   suave) en cuanto la tarjeta está quieta, para que la tarjeta nunca pase por encima de lo que entra.
 */
export const opacidadPantalla = (s: Segmento, f: number, tema: Tema): number => {
  const tramos = tramosDe(s);
  const T = tema.planos.transicion;
  const estado = estadoEn(f, tramos, T);
  const k = tramos.indexOf(estado.actual);
  const previo = k > 0 ? tramos[k - 1] : null;
  const ver = (t: TramoComposicion) => muestraCaptura(s, t);
  if (ver(estado.actual)) {
    if (!previo || ver(previo)) return 1;
    // A sin_presentador con la pantalla de la toma: la tarjeta no se mueve, se desvanece; la captura entra a la vez (fundido
    // encadenado), sin dejar ver el fondo vacío.
    if (estado.actual.composicion === 'sin_presentador' && estado.actual.pieza === null) return estado.anterior ? estado.avance : 1;
    const tras = f - (estado.actual.desde + (mueveTarjeta(previo, estado.actual) ? T : 0));
    return Math.min(1, Math.max(0, (tras + 1) / Math.max(1, tema.tiempo.entrada)));
  }
  if (!estado.anterior || !ver(estado.anterior)) return 0;
  return 1 - estado.avance;
};

/** La tarjeta del presentador en `f`. */
export const tarjetaEnFotograma = (s: Segmento, f: number, tema: Tema) => tarjetaEn(estadoEn(f, tramosDe(s), tema.planos.transicion), tema);
