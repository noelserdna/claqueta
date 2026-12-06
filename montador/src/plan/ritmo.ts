// Acelerar: tramos de la toma que pasan a ×N (o se cortan) y cómo cambia el reloj. Funciones puras.
import {buscarFrase} from './texto';
import type {AcelerarMontaje, FraseTiempos, TramoRitmo} from './tipos';

/** Lo que se deja a velocidad normal a cada lado de una espera. */
export const AIRE_ACELERAR_S = 0.5;
/** Una espera más corta que esto no se acelera. */
export const MINIMO_ACELERAR_S = 1.5;
export const FACTOR_POR_DEFECTO = 4;

export interface TramoAcelerado {
  desde_s: number;
  hasta_s: number;
  /** Infinity = corte. */
  factor: number;
}

/** Factor de un `acelerar`: el explícito, el «×N» del motivo, corte si el motivo solo habla de cortar, o 4. */
export const factorDe = (a: AcelerarMontaje): number => {
  if (a.factor === 'corte') return Infinity;
  if (typeof a.factor === 'number' && a.factor > 1) return a.factor;
  const motivo = a.motivo ?? '';
  const m = /[×x]\s*(\d+(?:[.,]\d+)?)/i.exec(motivo);
  if (m) return Math.max(1.5, Number(m[1].replace(',', '.')));
  if (/cort/i.test(motivo) && !/aceler/i.test(motivo)) return Infinity;
  return FACTOR_POR_DEFECTO;
};

/**
 * Tramos acelerados de una toma, en segundos de la toma, sin solapes y dentro de [t0, t1].
 * - Con `desde_s`/`hasta_s` se usan tal cual.
 * - Si no: la espera que sigue a `desde_frase` (de su final al inicio de la siguiente frase, o hasta `hasta_frase`).
 * - `desde_frase: null`: la espera más larga entre dos frases.
 * Se deja medio segundo normal a cada lado. Lo que no se puede aplicar vuelve como nota.
 */
export const resolverAcelerar = (
  acelerar: AcelerarMontaje[],
  texto: string[],
  frases: FraseTiempos[],
  t0: number,
  t1: number,
): {tramos: TramoAcelerado[]; notas: string[]} => {
  const notas: string[] = [];
  const candidatos: TramoAcelerado[] = [];
  for (const a of acelerar) {
    const nombre = `acelerar desde «${a.desde_frase ?? 'inicio de toma'}»${a.motivo ? ` (${a.motivo})` : ''}`;
    const factor = factorDe(a);
    let desde: number | null = null;
    let hasta: number | null = null;
    if (typeof a.desde_s === 'number' && typeof a.hasta_s === 'number') {
      desde = a.desde_s;
      hasta = a.hasta_s;
    } else {
      let i: number;
      if (a.desde_frase === null || a.desde_frase === undefined) {
        // La espera más larga entre frases.
        i = -1;
        let mejor = 0;
        for (let k = 0; k + 1 < frases.length; k++) {
          const hueco = frases[k + 1].inicio - frases[k].fin;
          if (hueco > mejor) [mejor, i] = [hueco, k];
        }
      } else i = buscarFrase(texto, a.desde_frase);
      if (i < 0 || i >= frases.length) {
        notas.push(`${nombre}: no encuentro la frase`);
        continue;
      }
      desde = frases[i].fin + AIRE_ACELERAR_S;
      const j = a.hasta_frase ? buscarFrase(texto, a.hasta_frase) : i + 1;
      if (j <= i || j >= frases.length) {
        notas.push(`${nombre}: no hay frase después de la espera`);
        continue;
      }
      hasta = frases[j].inicio - AIRE_ACELERAR_S;
    }
    desde = Math.max(desde, t0);
    hasta = Math.min(hasta, t1);
    if (hasta - desde < MINIMO_ACELERAR_S) {
      notas.push(`${nombre}: no hay espera que acelerar (${Math.max(0, hasta - desde).toFixed(1)} s)`);
      continue;
    }
    candidatos.push({desde_s: desde, hasta_s: hasta, factor});
  }
  candidatos.sort((a, b) => a.desde_s - b.desde_s);
  const tramos: TramoAcelerado[] = [];
  for (const c of candidatos) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && c.desde_s < ultimo.hasta_s) {
      notas.push(`acelerar: el tramo de ${c.desde_s.toFixed(1)} s pisa al anterior; se ignora`);
      continue;
    }
    tramos.push(c);
  }
  return {tramos, notas};
};

const redondear = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Ritmo del cuerpo de un segmento: tramos seguidos desde el fotograma `antes`, que cubren de t0 a t1.
 * Los cortes no dejan tramo (el reloj salta).
 */
export const construirRitmo = (t0: number, t1: number, acelerados: TramoAcelerado[], fps: number, antes: number): TramoRitmo[] => {
  const cortes: TramoAcelerado[] = [];
  let t = t0;
  for (const a of acelerados) {
    if (a.desde_s > t) cortes.push({desde_s: t, hasta_s: a.desde_s, factor: 1});
    cortes.push(a);
    t = a.hasta_s;
  }
  if (t1 > t) cortes.push({desde_s: t, hasta_s: t1, factor: 1});
  const ritmo: TramoRitmo[] = [];
  // Fotogramas acumulados por tiempo de salida, para que el redondeo no se acumule.
  let salida_s = 0;
  let f = antes;
  for (const c of cortes) {
    if (!Number.isFinite(c.factor)) continue;
    salida_s += (c.hasta_s - c.desde_s) / c.factor;
    const fin = antes + Math.round(salida_s * fps);
    if (fin > f) ritmo.push({desde: f, duracion: fin - f, origen_s: redondear(c.desde_s), factor: c.factor});
    f = Math.max(f, fin);
  }
  if (ritmo.length === 0) ritmo.push({desde: antes, duracion: 1, origen_s: t0, factor: 1});
  return ritmo;
};

/** Fotograma del segmento que corresponde al segundo `t` de la toma. */
export const fotogramaEnRitmo = (ritmo: TramoRitmo[], t: number, fps: number): number => {
  let tramo = ritmo[0];
  for (const r of ritmo) if (r.origen_s <= t + 1e-9) tramo = r;
  if (t < tramo.origen_s) return tramo.desde;
  return tramo.desde + Math.min(tramo.duracion, Math.round(((t - tramo.origen_s) * fps) / tramo.factor));
};

/** Segundo de la toma que se ve en el fotograma `f` del segmento. */
export const segundoEnRitmo = (ritmo: TramoRitmo[], f: number, fps: number): number => {
  let tramo = ritmo[0];
  for (const r of ritmo) if (r.desde <= f) tramo = r;
  return tramo.origen_s + (Math.max(0, f - tramo.desde) * tramo.factor) / fps;
};

/** Una pausa más corta que el tope más esto no se toca (no compensa el corte). */
export const MARGEN_PAUSA_S = 0.1;

/**
 * Cortes que dejan cada pausa de la toma (silencios del VAD) en `maximo` segundos: se quita el centro y queda la
 * mitad del tope a cada lado, para que la frase no se coma. Solo dentro de [t0, t1] y sin pisar otros tramos
 * acelerados (con aire a cada lado).
 */
export const cortesDePausas = (
  silencios: Array<{inicio: number; fin: number}>,
  t0: number,
  t1: number,
  maximo: number,
  otros: TramoAcelerado[] = [],
): TramoAcelerado[] => {
  const salida: TramoAcelerado[] = [];
  const unidos = [...silencios].sort((a, b) => a.inicio - b.inicio).reduce<Array<{inicio: number; fin: number}>>((acc, s) => {
    const u = acc[acc.length - 1];
    if (u && s.inicio <= u.fin + 0.02) u.fin = Math.max(u.fin, s.fin);
    else acc.push({...s});
    return acc;
  }, []);
  for (const s of unidos) {
    const a = Math.max(s.inicio, t0);
    const b = Math.min(s.fin, t1);
    if (b - a <= maximo + MARGEN_PAUSA_S) continue;
    const desde = redondear(a + maximo / 2);
    const hasta = redondear(b - maximo / 2);
    if (otros.some((x) => desde < x.hasta_s + AIRE_ACELERAR_S && hasta > x.desde_s - AIRE_ACELERAR_S)) continue;
    salida.push({desde_s: desde, hasta_s: hasta, factor: Infinity});
  }
  return salida;
};
