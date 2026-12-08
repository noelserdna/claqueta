// Casos de regresión: planes del ejemplo del repo (en maqueta, con el tema por defecto y con tomas «grabadas»
// sintéticas), con su verificación. El fixture `fixtures/regresion.json` se sacó en main, ANTES de añadir el plano
// «sin_presentador» y el vídeo sin presentador. Con la regla de los zooms juntos APAGADA (null), el plan tiene que salir
// idéntico; con la regla por defecto (2,5 s), regresion.test.ts dice qué cambia.
// Para regenerarlo (solo si un cambio de comportamiento es a propósito):
//   npx tsx src/plan/regresion.casos.ts > src/plan/fixtures/regresion.json
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {construirPlan} from './construir';
import {tiemposEstimados} from './estimar';
import type {EntradaToma, Montaje, Plan, TomaMontaje} from './tipos';
import {resolverTema} from '../escenas/tema';
import {verificarPlan} from '../escenas/verificar';

export const ejemplo = (): Montaje => JSON.parse(readFileSync(new URL('../../ejemplo/montaje/01-demo.json', import.meta.url), 'utf8'));

/** Tomas «grabadas» sintéticas: los tiempos estimados como si fueran reales, con cámara, pantalla y voz. */
const grabadas = (hoja: Montaje): EntradaToma[] =>
  hoja.tomas.map((t: TomaMontaje) => {
    const tiempos = {...tiemposEstimados(t, 2.4), veredicto: 'ok'};
    tiempos.voz = {inicio: 0.5, fin: tiempos.duracion_s - 0.5};
    const d = `tomas/toma-${String(t.n).padStart(2, '0')}/intento-1`;
    return {
      n: t.n,
      tiempos,
      ficha: {toma: t.n, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, pantalla: {fichero: 'pantalla.mov', inicio_s: 0.2}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
      clips: {camara: `${d}/camara.mov`, pantalla: `${d}/pantalla.mov`, voz: `${d}/voz.wav`},
    };
  });

/**
 * `zooms`: la regla de los zooms juntos (`sin_presentador_si_zooms_juntos_s`). null = apagada (como en main, con lo
 * que se sacó el fixture); undefined = la de por defecto (2,5 s).
 */
export const casosRegresion = (zooms: number | null | undefined = null): Record<string, {plan: Plan; incidencias: unknown}> => {
  const tema = resolverTema(null);
  const regla = zooms === undefined ? {} : {sin_presentador_si_zooms_juntos_s: zooms};
  const conTema = {esquinas: tema.planos.pantalla.esquinas, transicion: tema.planos.transicion, ...regla};
  const hoja = ejemplo();
  const casos: Record<string, Plan> = {
    maqueta: construirPlan(hoja, [], regla),
    maqueta_tema: construirPlan(hoja, [], conTema),
    grabadas: construirPlan(hoja, grabadas(hoja), {...conTema, maqueta: false}),
  };
  return Object.fromEntries(Object.entries(casos).map(([k, plan]) => [k, {plan, incidencias: verificarPlan(plan, tema, {hoja})}]));
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(JSON.stringify(casosRegresion(), null, 1) + '\n');
}
