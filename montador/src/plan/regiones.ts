// Regiones y escenas de pantalla: lectura de lo que dice la hoja y `regiones/<vídeo>.json`. Funciones puras.
import {normalizar} from './texto';
import type {ClipMontaje, MarcaMontaje, Montaje, PantallaMontaje, Region, RegionEntrada, Regiones, TaparMontaje, TipoMarca} from './tipos';

export const TIPOS_MARCA: readonly TipoMarca[] = ['recuadro', 'subrayado', 'flecha', 'foco'];

const limitar = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Convierte una región escrita a mano en [x, y, w, h] de 0 a 1.
 * Acepta `[x, y, w, h]` o `{x, y, w, h}`; si algún valor pasa de 1 (y ninguno de 100), lo lee como tanto por ciento.
 * Devuelve null si no es una región válida.
 */
export const aRegion = (r: RegionEntrada | null | undefined): Region | null => {
  if (!r) return null;
  const v = Array.isArray(r) ? r : [r.x, r.y, r.w, r.h];
  if (v.length !== 4 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const porCiento = v.some((n) => n > 1) && v.every((n) => n <= 100);
  let [x, y, w, h] = porCiento ? v.map((n) => n / 100) : v;
  x = limitar(x);
  y = limitar(y);
  w = Math.min(limitar(w), 1 - x);
  h = Math.min(limitar(h), 1 - y);
  if (w <= 0 || h <= 0) return null;
  return [x, y, w, h].map((n) => Math.round(n * 10000) / 10000) as Region;
};

const esRegionSuelta = (r: unknown): r is RegionEntrada =>
  (Array.isArray(r) && r.length === 4 && r.every((n) => typeof n === 'number')) ||
  (typeof r === 'object' && r !== null && !Array.isArray(r) && 'x' in r);

/** Todas las marcas de una pieza: la lista `marcas` más los atajos `recuadro`, `subrayado`, `flecha` y `foco`. */
export const marcasDe = (p: PantallaMontaje | null | undefined): MarcaMontaje[] => {
  if (!p) return [];
  const salida: MarcaMontaje[] = [...(p.marcas ?? [])];
  for (const tipo of TIPOS_MARCA) {
    const valor = p[tipo];
    if (!valor) continue;
    const lista = esRegionSuelta(valor) ? [valor] : (valor as RegionEntrada[]);
    for (const region of lista) salida.push({tipo, region});
  }
  return salida;
};

const sinClavesInternas = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as T;

/**
 * Hoja + regiones → hoja con las regiones puestas. No toca la hoja que recibe.
 * - `piezas[id]` se mezcla sobre el `pantalla` de la pieza (manda lo de regiones). Una clave `plano` va a la pieza.
 * - `tapar` se suma al de la toma.
 * - `acelerar`, si está, sustituye al de la toma.
 * Las claves que empiezan por «_» (notas para quien rellena el fichero) se ignoran.
 */
export const combinarRegiones = (montaje: Montaje, regiones: Regiones | null | undefined, avisar?: (m: string) => void): Montaje => {
  if (!regiones?.tomas) return montaje;
  const porToma = regiones.tomas;
  const usadas = new Set<string>();
  const tomas = montaje.tomas.map((toma) => {
    const r = porToma[String(toma.n)];
    if (!r) return toma;
    usadas.add(String(toma.n));
    const ids = new Set((toma.piezas ?? []).map((p) => String(p.id)));
    for (const id of Object.keys(r.piezas ?? {})) {
      if (!id.startsWith('_') && !ids.has(id)) avisar?.(`regiones: la toma ${toma.n} no tiene pieza ${id}`);
    }
    const piezas = (toma.piezas ?? []).map((p) => {
      const extra = r.piezas?.[String(p.id)];
      if (!extra || Object.keys(sinClavesInternas(extra)).length === 0) return p;
      const {plano, clip, ...resto} = sinClavesInternas(extra) as PantallaMontaje & {plano?: string; clip?: Partial<ClipMontaje>};
      const conClip = clip && p.clip ? {clip: {...p.clip, ...sinClavesInternas(clip)}} : {};
      if (clip && !p.clip) avisar?.(`regiones: la pieza ${p.id} de la toma ${toma.n} no tiene «clip» en la hoja; se ignora el de regiones`);
      return {
        ...p,
        ...(plano ? {plano} : {}),
        ...conClip,
        ...(Object.keys(resto).length || p.pantalla ? {pantalla: {...(p.pantalla ?? {}), ...resto}} : {}),
      };
    });
    return {
      ...toma,
      piezas,
      tapar: [...(toma.tapar ?? []), ...(r.tapar ?? []).map(sinClavesInternas)],
      acelerar: r.acelerar ? r.acelerar.map(sinClavesInternas) : toma.acelerar,
    };
  });
  for (const n of Object.keys(porToma)) if (!n.startsWith('_') && !usadas.has(n)) avisar?.(`regiones: la hoja no tiene toma ${n}`);
  return {...montaje, tomas};
};

/** Qué textos de `tapar` de la hoja quedan sin región (los que ningún objeto con `que` resuelve). */
export const taparSinRegion = (tapar: Array<string | TaparMontaje>): string[] => {
  const resueltos = new Set(
    tapar.filter((t): t is TaparMontaje => typeof t === 'object' && t !== null && Boolean(t.que)).map((t) => normalizar(t.que!)),
  );
  return tapar.filter((t): t is string => typeof t === 'string').filter((t) => !resueltos.has(normalizar(t)));
};
