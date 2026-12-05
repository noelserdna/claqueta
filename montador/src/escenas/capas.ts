// Qué capas se ven en cada momento de un segmento. Funciones puras.
import type {Plan, Segmento, TramoFondo} from '../plan/tipos';

/** ¿Se pinta la animática en este tramo? (falta el clip del plano, o la toma es solo de voz) */
export const esAnimatica = (segmento: Segmento, tramo: TramoFondo): boolean =>
  tramo.plano === 'camara' ? !segmento.clips.camara : !segmento.clips.pantalla;

/** Tramos [desde, hasta) del segmento sin subtítulos: los de animática, que ya pinta la frase en grande. */
export const tramosSinSubtitulos = (segmento: Segmento): Array<[number, number]> =>
  segmento.fondo.filter((t) => esAnimatica(segmento, t)).map((t): [number, number] => [t.desde, t.desde + t.duracion]);

/** ¿Hay subtítulos abajo en el fotograma `frame` del segmento? */
export const haySubtitulos = (plan: Pick<Plan, 'subtitulos'>, segmento: Segmento, frame: number): boolean =>
  plan.subtitulos && !tramosSinSubtitulos(segmento).some(([a, b]) => a <= frame && frame < b);

/** Distancia del rótulo inferior al borde de abajo: sube solo si debajo hay subtítulos. */
export const bajoRotulo = (conSubtitulos: boolean): number => (conSubtitulos ? 200 : 84);
