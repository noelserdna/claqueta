// Verificación del plan antes de renderizar: recorre el vídeo fotograma a fotograma con la misma geometría que las
// escenas (cajas.ts) y comprueba que
//  1. el presentador está en imagen siempre (hay cámara y nada la tapa: ni a la tarjeta ni a la cara a pantalla completa),
//     salvo en el plano sin_presentador y en los vídeos sin presentador (`presentador: false`), donde no sale a propósito;
//  2. las cajas de texto no se pisan entre ellas;
//  3. nada se sale de la pantalla (ni el contenido de su hueco);
//  4. lo que hay que tapar está tapado todo el rato que se ve (también mientras la captura se desvanece);
//  5. no queda la captura vacía ni un plano dividido sin contenido;
//  6. nada entra (ni queda) debajo de la tarjeta del presentador mientras esta se mueve de un plano a otro;
//  7. (aviso) todo glosario trae definición, no solo el término;
//  8. (aviso) la frase ancla de una pieza se dijo (si no, la pieza va por proximidad y hay que revisarla).
// Función pura: no lee ficheros. Ver docs/MONTAJE.md §9.
import {aRegion} from '../plan/regiones';
import {enRecorte} from '../plan/clip';
import type {ClipMontaje, Montaje, PiezaPlan, Plan, Region, Segmento} from '../plan/tipos';
import {activaEn, ALTO, ANCHO, BAJA_RITMO, rectCara, disponer, esFicha, interseccion, muestraCaptura, opacidadPantalla, pantallaEn, tapasEn, tramosDe, vaEnHueco} from './cajas';
import type {Disposicion} from './cajas';
import {mueveTarjeta} from '../plan/composicion';
import {estadoEn, seVe, tarjetaEn} from './encuadre';
import type {Rect} from './encuadre';
import {anchoTexto} from './medida';
import {leerGlosario} from './texto';
import type {Tema} from './tema';

export type Regla = 'camara' | 'solape' | 'fuera' | 'tapar' | 'vacio' | 'transicion' | 'glosario' | 'ancla';

export interface Incidencia {
  nivel: 'error' | 'aviso';
  regla: Regla;
  toma: number;
  /** Primer segundo del vídeo en que pasa, y cuánto dura (segundos) el tramo seguido. */
  t_s: number;
  dura_s: number;
  mensaje: string;
}

export interface OpcionesVerificar {
  /** La hoja (ya con las regiones): con ella se comprueba que lo tapado cubre lo que dice cada clip. */
  hoja?: Montaje | null;
  /** Tolerancia en píxeles para los solapes y los bordes. */
  tolerancia?: number;
}


interface Caja {
  r: Rect;
  nombre: string;
  /** Va encima del presentador (rótulo, aviso, ficha, pastilla de ritmo, elemento gráfico sobre la cámara). */
  encima: boolean;
  texto: boolean;
}

const nombre = (p: PiezaPlan) => `${p.tipo} ${p.id}`;
const encoge = (r: Rect, t: number): Rect => ({x: r.x + t, y: r.y + t, w: r.w - 2 * t, h: r.h - 2 * t});

/** Segundo del fichero que enseña una pieza de clip en su fotograma `r` (relativo a la pieza). */
export const segundoDelClip = (p: PiezaPlan, r: number, fps: number): number | null => {
  const pl = p.pantalla;
  if (!pl) return null;
  if (!pl.tramos?.length) return r / fps; // imagen: segundos desde que entra la pieza
  if (pl.reproduce !== undefined && pl.reproduce !== null && r >= pl.reproduce) return pl.congelar_s ?? null;
  const t = pl.tramos.find((x) => x.desde <= r && r < x.desde + x.duracion) ?? pl.tramos[pl.tramos.length - 1];
  return t.origen_s + ((Math.min(r, t.desde + t.duracion - 1) - t.desde) * t.factor) / fps;
};

const igualRegion = (a: Region, b: Region) => a.every((v, k) => Math.abs(v - b[k]) < 1e-3);

/** Pastilla «▶▶ ×4»: dónde está en `f` si se ve. */
const pastillaRitmo = (s: Segmento, f: number, tema: Tema): Rect | null => {
  let factor: number | null = (s.ritmo ?? []).find((r) => r.factor !== 1 && r.desde <= f && f < r.desde + r.duracion)?.factor ?? null;
  if (factor === null) {
    for (const p of s.piezas) {
      if (!p.pantalla?.tramos?.length || !activaEn(p, f)) continue;
      const enPlano = tramosDe(s).some((c) => c.pieza === p.id && (c.composicion === 'pantalla' || c.composicion === 'sin_presentador') && c.desde <= f && f < c.desde + c.duracion);
      const x = enPlano ? p.pantalla.tramos.find((r) => r.factor >= 1.5 && p.desde + r.desde <= f && f < p.desde + r.desde + r.duracion) : undefined;
      if (x) factor = Math.round(x.factor * 10) / 10;
    }
  }
  if (factor === null) return null;
  const tam = Math.round(tema.estilo.h3.tam * 0.8);
  const w = anchoTexto(`▶▶×${factor}`, tema, {tam, peso: tema.estilo.h3.peso}) + 12 + 44 + 4;
  const h = tam * tema.estilo.h3.interlineado + 18 + 4;
  const hayAviso = s.piezas.some((p) => p.carril === 'aviso' && activaEn(p, f));
  return {x: (ANCHO - w) / 2, y: tema.margen.y + (hayAviso ? BAJA_RITMO : 0), w, h};
};

/** Lo que pide tapar cada pieza de clip de la hoja, ya en la región del recorte. */
const taparDeLaHoja = (hoja: Montaje | null | undefined, toma: number): Map<string, {clip: ClipMontaje; regiones: Array<{region: Region; desde: number; hasta: number}>}> => {
  const m = new Map<string, {clip: ClipMontaje; regiones: Array<{region: Region; desde: number; hasta: number}>}>();
  const t = hoja?.tomas.find((x) => x.n === toma);
  for (const p of t?.piezas ?? []) {
    const clip = p.clip;
    if (!clip?.tapar?.length) continue;
    const recorte = clip.recorte ? aRegion(clip.recorte) : null;
    const regiones = clip.tapar
      .map((x) => {
        const r = aRegion(x.region);
        const region = r ? enRecorte(r, recorte) : null;
        return region ? {region, desde: x.desde ?? -Infinity, hasta: x.hasta ?? Infinity} : null;
      })
      .filter((x): x is {region: Region; desde: number; hasta: number} => x !== null);
    m.set(String(p.id), {clip, regiones});
  }
  return m;
};

/**
 * Comprueba el plan entero. Devuelve las incidencias (errores y avisos), juntando los fotogramas seguidos con el
 * mismo problema en una sola.
 */
export const verificarPlan = (plan: Plan, tema: Tema, opciones: OpcionesVerificar = {}): Incidencia[] => {
  const tol = opciones.tolerancia ?? 2;
  const fps = plan.fps;
  const salida: Incidencia[] = [];
  // Junta los fotogramas seguidos de la misma incidencia.
  const abiertas = new Map<string, {inc: Incidencia; inicio: number; ultimo: number}>();
  const anotar = (nivel: Incidencia['nivel'], regla: Regla, s: Segmento, f: number, mensaje: string) => {
    const clave = `${nivel}|${regla}|${s.toma}|${mensaje}`;
    const g = s.desde + f;
    const a = abiertas.get(clave);
    if (a && a.ultimo >= g - 1) {
      a.ultimo = g;
      a.inc.dura_s = Math.round(((g - a.inicio + 1) / fps) * 100) / 100;
      return;
    }
    const inc: Incidencia = {nivel, regla, toma: s.toma, t_s: Math.round((g / fps) * 100) / 100, dura_s: Math.round((1 / fps) * 100) / 100, mensaje};
    salida.push(inc);
    abiertas.set(clave, {inc, inicio: g, ultimo: g});
  };

  for (const s of plan.segmentos) {
    const disp: Disposicion = disponer(s, tema, plan.codigo, {subtitulos: plan.subtitulos});
    const tramos = tramosDe(s);
    const camara = s.clips.camara;
    const sinCamaraAPropósito = s.solo_voz || s.sin_camara;
    // Vídeo sin presentador: la cámara ni se pide ni se pinta (no hay avisos de cámara ni de presentador tapado).
    const conPresentador = !s.sin_presentador;
    const tapar = taparDeLaHoja(opciones.hoja, s.toma);
    if (conPresentador && !camara && !sinCamaraAPropósito) {
      // En maqueta falta la cámara de todo el segmento: se dice una vez.
      anotar(plan.maqueta ? 'aviso' : 'error', 'camara', s, 0, 'la toma no tiene clip de cámara: el presentador no sale');
    }
    if (conPresentador && sinCamaraAPropósito) anotar('aviso', 'camara', s, 0, 'toma grabada sin cámara: el presentador no sale en ella');
    for (const p of s.piezas.filter((x) => x.escena === 'glosario')) {
      const g = leerGlosario(p.texto);
      if (!g.definicion.trim()) anotar('aviso', 'glosario', s, Math.max(0, p.desde), `glosario ${p.id}${p.glosario_n !== null ? ` (n.º ${p.glosario_n})` : ''} «${g.termino}» sin definición: sale solo el término`);
    }

    for (let f = 0; f < s.duracion; f++) {
      const estado = estadoEn(f, tramos, tema.planos.transicion);
      const tarjeta = tarjetaEn(estado, tema);
      const lleno = tarjeta.marco < 0.02;
      // En sin_presentador no hay tarjeta; mientras sale o entra con su fundido, se ve a medias.
      const visible = conPresentador ? seVe(tarjeta) : 0;
      const enTransicion = estado.anterior !== null;
      const seMueve = estado.anterior !== null && mueveTarjeta(estado.anterior, estado.actual);

      // 1. Presentador.
      if (conPresentador && camara && !sinCamaraAPropósito && !(camara.desde <= f && f < camara.desde + camara.duracion)) {
        anotar('error', 'camara', s, f, 'hueco sin presentador: el clip de cámara no cubre este tramo');
      }
      if (!lleno && visible > 0.02 && Math.min(tarjeta.w, tarjeta.h) < 200) anotar('error', 'camara', s, f, `la tarjeta del presentador es demasiado pequeña (${Math.round(tarjeta.w)}×${Math.round(tarjeta.h)})`);

      // Cajas que se ven en este fotograma.
      const cajas: Caja[] = [];
      for (const p of s.piezas) {
        if (!activaEn(p, f)) continue;
        const r = disp.cajas.get(p);
        if (!r) continue;
        if (vaEnHueco(p)) {
          cajas.push({r, nombre: nombre(p), encima: p.composicion === 'camara', texto: p.escena !== 'recurso' && p.escena !== 'pantalla'});
          // El contenido del hueco tiene que ir con su plano: si no, se pinta encima de la captura o de otra cosa.
          if (estado.actual.composicion !== p.composicion && !enTransicion) {
            anotar('error', 'solape', s, f, `${nombre(p)} (${p.composicion}) se pinta mientras el plano es ${estado.actual.composicion}${estado.actual.pieza !== null ? ` (pieza ${estado.actual.pieza})` : ''}`);
          }
          const h = disp.huecos.get(p);
          if (h && (r.w > h.area.w + tol || r.h > h.area.h + tol)) anotar('error', 'fuera', s, f, `${nombre(p)} no cabe en su hueco`);
        } else if (p.carril === 'rotulo' || p.carril === 'aviso' || esFicha(p)) {
          cajas.push({r, nombre: nombre(p), encima: true, texto: true});
        }
        if (esFicha(p) && p.lugar !== 'abajo' && !muestraCaptura(s, estado.actual) && !enTransicion) {
          anotar('error', 'solape', s, f, `${nombre(p)}: ficha de glosario fuera del plano pantalla (${estado.actual.composicion})`);
        }
      }
      // 6. Con la tarjeta en movimiento no entra contenido debajo, y lo que sale no queda bajo ella.
      if (seMueve) {
        for (const p of s.piezas) {
          if (!activaEn(p, f) || !vaEnHueco(p) || p.composicion === 'camara') continue;
          const r = disp.cajas.get(p);
          if (p.desde >= estado.actual.desde) anotar('error', 'transicion', s, f, `${nombre(p)} entra mientras la tarjeta del presentador se mueve`);
          else if (r && interseccion(encoge(r, tol), tarjeta)) anotar('error', 'transicion', s, f, `la tarjeta del presentador pasa por encima de ${nombre(p)}`);
        }
        if (estado.actual.composicion === 'pantalla' && !muestraCaptura(s, estado.anterior!) && opacidadPantalla(s, f, tema) > 0.001) {
          anotar('error', 'transicion', s, f, 'la captura entra mientras la tarjeta del presentador se mueve');
        }
      }
      const ritmo = pastillaRitmo(s, f, tema);
      if (ritmo) cajas.push({r: ritmo, nombre: 'pastilla de ritmo', encima: true, texto: true});

      // 1b. Nada encima del presentador.
      if ((camara || plan.maqueta) && visible > 0.98) {
        for (const c of cajas.filter((x) => x.encima)) {
          if (lleno) {
            const cara = rectCara();
            if (!enTransicion && interseccion(encoge(c.r, tol), cara)) anotar('error', 'camara', s, f, `${c.nombre} tapa la cara del presentador`);
          } else if (tarjeta.marco > 0.98 && interseccion(encoge(c.r, tol), tarjeta)) {
            anotar('error', 'camara', s, f, `${c.nombre} tapa la tarjeta del presentador`);
          }
        }
      }

      // 2. Textos que se pisan.
      const textos = cajas.filter((c) => c.texto);
      for (let i = 0; i < textos.length; i++) {
        for (let j = i + 1; j < textos.length; j++) {
          if (interseccion(encoge(textos[i].r, tol), encoge(textos[j].r, tol))) anotar('error', 'solape', s, f, `${textos[i].nombre} pisa ${textos[j].nombre}`);
        }
      }

      // 3. Dentro de la pantalla.
      for (const c of [...cajas, ...(lleno || visible <= 0.02 ? [] : [{r: tarjeta as Rect, nombre: 'tarjeta del presentador'}])]) {
        if (c.r.x < -tol || c.r.y < -tol || c.r.x + c.r.w > ANCHO + tol || c.r.y + c.r.h > ALTO + tol) anotar('error', 'fuera', s, f, `${c.nombre} se sale de la pantalla`);
      }

      // 4 y 5. La captura: que no quede vacía y que esté tapado lo que hay que tapar.
      const verPantalla = opacidadPantalla(s, f, tema);
      if (verPantalla > 0.001) {
        const vista = pantallaEn(s, f, tema);
        // Sin presentador, una toma solo con voz enseña la animática donde no hay pieza: no queda vacía.
        if (!vista && !s.clips.pantalla && !plan.maqueta && !(s.sin_presentador && s.solo_voz)) anotar('error', 'vacio', s, f, 'el plano pantalla no tiene nada que enseñar (sale el hueco vacío)');
        if (vista) {
          const pedido = tapar.get(String(vista.pieza.id));
          const t = pedido ? segundoDelClip(vista.pieza, vista.f, fps) : null;
          if (pedido && t !== null) {
            const tapas = tapasEn(s, f, tema);
            const fin = typeof pedido.clip.hasta === 'number' ? pedido.clip.hasta : Infinity;
            for (const r of pedido.regiones) {
              // [desde, hasta); un «hasta» que pasa del final del tramo = hasta que sale la pieza.
              const dentro = t >= r.desde - 1e-6 && (t < r.hasta - 1e-6 || r.hasta >= fin);
              if (dentro && !tapas.some((x) => igualRegion(x.region, r.region))) {
                anotar('error', 'tapar', s, f, `${nombre(vista.pieza)}: sin tapar la región [${r.region.map((v) => v.toFixed(2)).join(', ')}] del clip`);
              }
            }
          }
        }
      }
      const enHueco = s.piezas.some((p) => vaEnHueco(p) && activaEn(p, f));
      if (!enTransicion && (estado.actual.composicion === 'dividido' || estado.actual.composicion === 'dato') && !enHueco) {
        anotar('aviso', 'vacio', s, f, `plano ${estado.actual.composicion} sin contenido al lado del presentador`);
      }
    }
    for (const n of s.notas.filter((x) => x.startsWith('tapar: '))) {
      anotar('aviso', 'tapar', s, 0, `hay que tapar «${n.slice(7)}» y no tiene región`);
    }
    for (const p of s.piezas.filter((x) => x.ancla_aviso)) anotar('aviso', 'ancla', s, p.desde, p.ancla_aviso!);
  }
  return salida.sort((a, b) => a.t_s - b.t_s || (a.nivel === b.nivel ? 0 : a.nivel === 'error' ? -1 : 1));
};

const reloj = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** Texto para la consola: una línea por incidencia. */
export const resumenVerificacion = (incidencias: Incidencia[]): string => {
  const errores = incidencias.filter((i) => i.nivel === 'error');
  const avisos = incidencias.filter((i) => i.nivel === 'aviso');
  const linea = (i: Incidencia) => `  ${i.nivel === 'error' ? '✗' : '·'} ${reloj(i.t_s).padStart(6)} (+${i.dura_s.toFixed(1)} s) toma ${String(i.toma).padStart(2)} [${i.regla}] ${i.mensaje}`;
  return [
    `Verificación del plan: ${errores.length} error(es), ${avisos.length} aviso(s)`,
    ...errores.map(linea),
    ...avisos.map(linea),
  ].join('\n');
};
