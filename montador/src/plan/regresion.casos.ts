// Casos de regresión: planes del ejemplo del repo (en maqueta, con el tema por defecto y con tomas «grabadas»
// sintéticas), con su verificación. El fixture `fixtures/regresion.json` se sacó ANTES de añadir el plano «completa»
// y el vídeo sin presentador: con las opciones por defecto, el plan tiene que salir idéntico.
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

export const casosRegresion = (): Record<string, {plan: Plan; incidencias: unknown}> => {
  const tema = resolverTema(null);
  const conTema = {esquinas: tema.planos.pantalla.esquinas, transicion: tema.planos.transicion};
  const hoja = ejemplo();
  const casos: Record<string, Plan> = {
    maqueta: construirPlan(hoja),
    maqueta_tema: construirPlan(hoja, [], conTema),
    grabadas: construirPlan(hoja, grabadas(hoja), {...conTema, maqueta: false}),
  };
  return Object.fromEntries(Object.entries(casos).map(([k, plan]) => [k, {plan, incidencias: verificarPlan(plan, tema, {hoja})}]));
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(JSON.stringify(casosRegresion(), null, 1) + '\n');
}
