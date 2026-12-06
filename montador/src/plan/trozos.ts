// Tomas grabadas por trozos (contrato §1b): la toma se compone uniendo los trozos buenos en orden. Los tiempos de
// palabras se desplazan y cada pista pasa a ser una sucesión de ficheros (`partes`), sin recodificar nada.
import type {FichaToma, FraseTiempos, ParteClip, PistaFicha, Tiempos, TrozoFicha} from './tipos';

/** Aire que se deja antes de la primera palabra y después de la última de cada trozo, en la unión entre trozos. */
export const AIRE_ANTES_S = 0.25;
export const AIRE_DESPUES_S = 0.3;

export interface TrozoGrabado {
  k: number;
  /** Ruta pública de la carpeta del intento bueno (p. ej. `tomas/toma-03/trozo-2/intento-1`). */
  carpeta: string;
  ficha: FichaToma & {trozo?: TrozoFicha | null};
  tiempos: Tiempos;
}

export interface TomaCompuesta {
  tiempos: Tiempos;
  ficha: FichaToma;
  clips: {camara: string | null; pantalla: string | null; voz: string | null};
  partes: {camara: ParteClip[] | null; pantalla: ParteClip[] | null; voz: ParteClip[] | null};
  /** Segundos de la toma compuesta en que empieza cada trozo a partir del segundo. */
  cortes: number[];
  avisos: string[];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const GRAVEDAD = ['ok', 'revisar', 'falsa', 'error'];

/** Une los trozos buenos (ya en orden, del 1 al último) en una toma. */
export const componerTrozos = (n: number, trozos: TrozoGrabado[]): TomaCompuesta => {
  const avisos: string[] = [];
  let o = 0;
  let base = 0;
  const frases: FraseTiempos[] = [];
  const diff: unknown[] = [];
  const silencios: Array<{inicio: number; fin: number}> = [];
  const notas: string[] = [];
  const tramos: Array<{t: TrozoGrabado; a: number; b: number; o: number}> = [];
  trozos.forEach((t, j) => {
    const dur = t.tiempos.duracion_s ?? t.ficha.duracion_s ?? 0;
    const voz = t.tiempos.voz;
    const conVoz = voz && Number.isFinite(voz.inicio) && Number.isFinite(voz.fin) && voz.fin > voz.inicio;
    if (!conVoz) avisos.push(`toma ${n}, trozo ${t.k}: el procesador no encontró voz; se usa el trozo entero`);
    // Por fuera (principio del primero y final del último) se deja todo: el recorte normal de la toma se encarga.
    const a = j === 0 || !conVoz ? 0 : Math.max(0, voz.inicio - AIRE_ANTES_S);
    const b = j === trozos.length - 1 || !conVoz ? dur : Math.min(dur, voz.fin + AIRE_DESPUES_S);
    tramos.push({t, a, b, o});
    const mover = (x: number | null | undefined) => (x === null || x === undefined ? (x as null) : r3(x - a + o));
    const desde = t.ficha.trozo?.frases?.[0] ?? t.tiempos.trozo?.frases?.[0] ?? base;
    if (desde !== base) avisos.push(`toma ${n}, trozo ${t.k}: empieza en la frase ${desde + 1} y se esperaba la ${base + 1}`);
    for (const f of t.tiempos.frases) {
      frases.push({
        ...f,
        i: base + f.i,
        inicio: mover(f.inicio) as number,
        fin: mover(f.fin) as number,
        palabras: f.palabras?.map((w) => ({...w, inicio: mover(w.inicio) as number, fin: mover(w.fin) as number})),
        ...(f.dicho ? {dicho: f.dicho.map((w) => ({...w, inicio: mover(w.inicio) as number, fin: mover(w.fin) as number}))} : {}),
      });
    }
    // Pausas, recortadas al tramo que se usa del trozo.
    for (const x of t.tiempos.silencios ?? []) {
      const i = Math.max(x.inicio, a);
      const f = Math.min(x.fin, b);
      if (f > i) silencios.push({inicio: mover(i) as number, fin: mover(f) as number});
    }
    for (const nota of t.tiempos.notas ?? []) notas.push(`trozo ${t.k}: ${nota}`);
    for (const d of ((t.tiempos as unknown as {diff?: Array<{t?: number}>}).diff ?? [])) diff.push({...d, ...(typeof d.t === 'number' ? {t: mover(d.t)} : {}), trozo: t.k});
    base += t.tiempos.frases.length;
    o += b - a;
  });
  const primero = tramos[0];
  const ultimo = tramos[tramos.length - 1];
  const veredictos = trozos.map((t) => t.tiempos.veredicto ?? null);
  const veredicto = veredictos.some((v) => v === null) ? undefined : veredictos.reduce((p, v) => (GRAVEDAD.indexOf(v!) > GRAVEDAD.indexOf(p!) ? v : p), 'ok')!;

  const tiempos: Tiempos & Record<string, unknown> = {
    toma: n,
    duracion_s: r3(o),
    ...(veredicto ? {veredicto} : {}),
    voz: {
      inicio: r3((primero.t.tiempos.voz?.inicio ?? 0) - primero.a + primero.o),
      fin: r3((ultimo.t.tiempos.voz?.fin ?? ultimo.b) - ultimo.a + ultimo.o),
    },
    frases,
    silencios,
    ...(notas.length ? {notas} : {}),
    diff,
    trozos: tramos.map(({t, a, b, o: desde}) => ({k: t.k, carpeta: t.carpeta, veredicto: t.tiempos.veredicto ?? null, desde_s: r3(desde), hasta_s: r3(desde + b - a), recorte_s: [r3(a), r3(b)]})),
  };

  // Pistas: cada trozo aporta su fichero, alineado con su voz (contrato §6: t + voz.inicio_s − pista.inicio_s).
  const partesDe = (pista: 'camara' | 'pantalla' | 'voz'): ParteClip[] | null => {
    const faltan = tramos.filter(({t}) => !t.ficha.pistas?.[pista] && pista !== 'voz');
    if (faltan.length === tramos.length) return null;
    if (faltan.length) {
      avisos.push(`toma ${n}: los trozos ${faltan.map(({t}) => t.k).join(', ')} no tienen ${pista}; la toma va sin esa pista`);
      return null;
    }
    return tramos.map(({t, a, b, o: desde}) => {
      const p: PistaFicha | undefined = t.ficha.pistas?.[pista];
      const vozIni = t.ficha.pistas?.voz?.inicio_s ?? 0;
      const fichero = p?.fichero || (pista === 'voz' ? 'voz.wav' : `${pista}.mov`);
      return {src: `${t.carpeta}/${fichero}`, desde_s: r3(desde), hasta_s: r3(desde + b - a), desfase_s: r3(a - desde + vozIni - (p?.inicio_s ?? 0))};
    });
  };
  const partes = {camara: partesDe('camara'), pantalla: partesDe('pantalla'), voz: partesDe('voz')};
  const pistaCompuesta = (pista: 'camara' | 'pantalla' | 'voz'): PistaFicha | undefined => {
    if (!partes[pista]) return undefined;
    const p = primero.t.ficha.pistas?.[pista];
    return {...(p ?? {fichero: pista === 'voz' ? 'voz.wav' : `${pista}.mov`}), inicio_s: 0};
  };
  const ficha: FichaToma = {
    video: primero.t.ficha.video,
    toma: n,
    plano: primero.t.ficha.plano,
    texto: trozos.flatMap((t) => t.ficha.texto ?? []),
    duracion_s: r3(o),
    pistas: Object.fromEntries((['camara', 'pantalla', 'voz'] as const).map((p) => [p, pistaCompuesta(p)]).filter(([, v]) => v)),
  };
  return {
    tiempos,
    ficha,
    clips: {camara: partes.camara?.[0]?.src ?? null, pantalla: partes.pantalla?.[0]?.src ?? null, voz: partes.voz?.[0]?.src ?? null},
    partes,
    cortes: tramos.slice(1).map(({o: desde}) => r3(desde)),
    avisos,
  };
};

/** La parte que suena o se ve en el segundo `t` de la toma (la última si `t` cae más allá). */
export const parteEn = (partes: ParteClip[], t: number): ParteClip =>
  partes.find((p) => t >= p.desde_s && t < p.hasta_s) ?? (t < partes[0].desde_s ? partes[0] : partes[partes.length - 1]);
