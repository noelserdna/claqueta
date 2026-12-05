import {Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {useTema} from './contexto';

const suave = Easing.bezier(0.16, 1, 0.3, 1);

/** Pasa un tiempo del tema (pensado a 30 fps) a fotogramas del vídeo. */
export const useFotogramas = () => {
  const {fps} = useVideoConfig();
  return (n: number) => Math.max(1, Math.round((n * fps) / 30));
};

/**
 * Entrada y salida de una pieza que dura `duracion` fotogramas.
 * Todo sale de useCurrentFrame(): `opacidad` 0→1→0 y `avance` 0→1 (para desplazar al entrar).
 */
export const useEntradaSalida = (duracion: number, retraso = 0) => {
  const frame = useCurrentFrame();
  const f = useFotogramas();
  const tema = useTema();
  const entrada = Math.min(f(tema.tiempo.entrada), Math.max(1, Math.floor(duracion / 3)));
  const salida = Math.min(f(tema.tiempo.salida), Math.max(1, Math.floor(duracion / 3)));
  const avance = interpolate(frame - retraso, [0, entrada], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: suave,
  });
  const fuera = interpolate(frame, [duracion - salida, duracion], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return {opacidad: Math.min(avance, fuera), avance, desplazamiento: (1 - avance) * f(tema.tiempo.desplazamiento)};
};

/** Aparición escalonada del elemento n.º `k` de una lista. */
export const useEscalonado = (k: number, duracion: number) => {
  const f = useFotogramas();
  const tema = useTema();
  return useEntradaSalida(duracion, k * f(tema.tiempo.escalonado));
};
