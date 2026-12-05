import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';

/** Un fichero de fuente ya colocado en la carpeta pública del render. */
export interface Fuente {
  familia: string;
  peso: string;
  estilo?: string;
  /** Ruta dentro de la carpeta pública (o URL). */
  src: string;
  /** unicode-range CSS, si el fichero es un subconjunto. */
  rango?: string;
}

// Inter (licencia OFL, ver public/fuentes/LICENSE-Inter.txt): la tipografía del tema por defecto.
export const FUENTES_POR_DEFECTO: Fuente[] = ['400', '600', '700', '800'].map((peso) => ({
  familia: 'Inter',
  peso,
  src: `fuentes/inter-latin-${peso}-normal.woff2`,
}));

const cargadas = new Set<string>();

/**
 * Carga las fuentes una sola vez y retiene el render hasta que están listas.
 * Son ficheros locales: el render no toca la red.
 */
export const cargarFuentes = (fuentes: Fuente[]) => {
  if (typeof document === 'undefined') return;
  const nuevas = fuentes.filter((f) => !cargadas.has(`${f.familia}|${f.peso}|${f.estilo ?? ''}|${f.src}`));
  if (nuevas.length === 0) return;
  for (const f of nuevas) cargadas.add(`${f.familia}|${f.peso}|${f.estilo ?? ''}|${f.src}`);
  const espera = delayRender(`Cargando tipografías (${nuevas.map((f) => `${f.familia} ${f.peso}`).join(', ')})`);
  Promise.all(
    nuevas.map(async (f) => {
      const url = /^https?:/.test(f.src) ? f.src : staticFile(f.src);
      const cara = new FontFace(f.familia, `url('${url}')`, {
        weight: f.peso,
        style: f.estilo ?? 'normal',
        display: 'block',
        ...(f.rango ? {unicodeRange: f.rango} : {}),
      });
      (document.fonts as unknown as {add: (c: FontFace) => void}).add(await cara.load());
    }),
  )
    .then(() => continueRender(espera))
    .catch((err) => cancelRender(err));
};
