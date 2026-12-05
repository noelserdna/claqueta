// Deja en la carpeta pública del render los ficheros de la tipografía del tema.
// Orden: `tipografia.ficheros` del proyecto → caché local → Google Fonts (solo la primera vez).
import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Fuente} from '../escenas/fuentes';
import type {TemaProyecto} from '../escenas/tema';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(RAIZ, '.cache', 'fuentes');
/** Subconjuntos que se bajan de Google Fonts (el resto de alfabetos no hace falta). */
const SUBCONJUNTOS = ['latin', 'latin-ext'];
// Google Fonts sirve woff2 con unicode-range solo a navegadores modernos.
const AGENTE = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

interface Manifiesto {
  consulta: string;
  fuentes: (Omit<Fuente, 'src'> & {fichero: string})[];
}

const bajarDeGoogle = async (consulta: string, carpeta: string): Promise<Manifiesto> => {
  const familia = encodeURIComponent(consulta.split(':')[0]).replace(/%20/g, '+');
  const resto = consulta.includes(':') ? `:${consulta.split(':').slice(1).join(':')}` : '';
  const r = await fetch(`https://fonts.googleapis.com/css2?family=${familia}${resto}&display=block`, {headers: {'User-Agent': AGENTE}});
  if (!r.ok) throw new Error(`Google Fonts respondió ${r.status} para «${consulta}»`);
  const hoja = await r.text();
  const fuentes: Manifiesto['fuentes'] = [];
  for (const m of hoja.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
    const [, subconjunto, cuerpo] = m;
    if (!SUBCONJUNTOS.includes(subconjunto)) continue;
    const dato = (nombre: string) => new RegExp(`${nombre}:\\s*([^;]+);`).exec(cuerpo)?.[1].trim();
    const url = /url\((https:[^)]+\.woff2)\)/.exec(cuerpo)?.[1];
    const nombre = dato('font-family')?.replace(/['"]/g, '');
    if (!url || !nombre) continue;
    const peso = dato('font-weight') ?? '400';
    const estilo = dato('font-style') ?? 'normal';
    const fichero = `${nombre.toLowerCase().replace(/\s+/g, '-')}-${subconjunto}-${peso}-${estilo}.woff2`;
    const datos = await fetch(url);
    if (!datos.ok) throw new Error(`No pude bajar ${url}`);
    writeFileSync(join(carpeta, fichero), Buffer.from(await datos.arrayBuffer()));
    fuentes.push({familia: nombre, peso, estilo, rango: dato('unicode-range'), fichero});
  }
  if (fuentes.length === 0) throw new Error(`Google Fonts no devolvió ningún fichero para «${consulta}»`);
  return {consulta, fuentes};
};

/**
 * @returns las fuentes del tema, con `src` relativo a la carpeta pública, y los avisos.
 * Si algo falla no se para el render: se avisa y las escenas usan la tipografía por defecto.
 */
export const prepararFuentes = async (
  tema: TemaProyecto | null,
  proyecto: string,
  publica: string,
): Promise<{fuentes: Fuente[]; avisos: string[]}> => {
  const t = tema?.tipografia;
  if (!t?.familia) return {fuentes: [], avisos: []};

  // 1. Ficheros que trae el propio proyecto (se sirven por el enlace public/proyecto).
  if (t.ficheros?.length) {
    const faltan = t.ficheros.filter((f) => f.fichero.includes('..') || !existsSync(join(proyecto, f.fichero)));
    if (faltan.length === 0) {
      return {
        fuentes: t.ficheros.map((f) => ({familia: t.familia!, peso: String(f.peso ?? 400), estilo: f.estilo, src: `proyecto/${f.fichero}`})),
        avisos: [],
      };
    }
    return {fuentes: [], avisos: [`tema: no encuentro ${faltan.map((f) => f.fichero).join(', ')}; se usa la tipografía por defecto`]};
  }

  // 2. Google Fonts, con caché: la red solo se toca la primera vez.
  if (!t.fuente_google) {
    return {fuentes: [], avisos: [`tema: la tipografía «${t.familia}» no trae ficheros ni fuente_google; solo se verá si está instalada`]};
  }
  const carpeta = join(CACHE, t.fuente_google.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  const rutaManifiesto = join(carpeta, 'manifiesto.json');
  let manifiesto: Manifiesto | null = null;
  try {
    manifiesto = JSON.parse(readFileSync(rutaManifiesto, 'utf8'));
    if (!manifiesto!.fuentes.every((f) => existsSync(join(carpeta, f.fichero)))) manifiesto = null;
  } catch {
    manifiesto = null;
  }
  if (!manifiesto) {
    try {
      mkdirSync(carpeta, {recursive: true});
      manifiesto = await bajarDeGoogle(t.fuente_google, carpeta);
      writeFileSync(rutaManifiesto, JSON.stringify(manifiesto, null, 2));
    } catch (e) {
      return {fuentes: [], avisos: [`tema: no pude bajar «${t.fuente_google}» (${(e as Error).message}); se usa la tipografía por defecto`]};
    }
  }
  const destino = join(publica, 'fuentes', 'tema');
  mkdirSync(destino, {recursive: true});
  return {
    fuentes: manifiesto.fuentes.map(({fichero, ...f}) => {
      copyFileSync(join(carpeta, fichero), join(destino, basename(fichero)));
      return {...f, src: `fuentes/tema/${fichero}`};
    }),
    avisos: [],
  };
};
