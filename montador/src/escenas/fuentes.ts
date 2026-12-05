import {loadFont} from '@remotion/fonts';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';

// Inter (licencia OFL, ver public/fuentes/LICENSE-Inter.txt). Para cambiar de tipografía:
// deja los .woff2 en public/fuentes/, cambia esta lista y `tema.tipografia.familia`.
const FAMILIA = 'Inter';
const PESOS = ['400', '600', '700', '800'] as const;

let cargando: Promise<unknown> | null = null;

/** Carga las fuentes una sola vez y retiene el render hasta que están. */
export const cargarFuentes = () => {
  if (cargando || typeof document === 'undefined') return;
  const espera = delayRender('Cargando tipografías');
  cargando = Promise.all(
    PESOS.map((weight) =>
      loadFont({family: FAMILIA, url: staticFile(`fuentes/inter-latin-${weight}-normal.woff2`), weight}),
    ),
  )
    .then(() => continueRender(espera))
    .catch((err) => cancelRender(err));
};
