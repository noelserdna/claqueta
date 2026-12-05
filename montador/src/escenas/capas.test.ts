import {describe, expect, it} from 'vitest';
import type {Segmento} from '../plan/tipos';
import {bajoRotulo, esAnimatica, haySubtitulos, tramosSinSubtitulos} from './capas';

const seg = (clips: Partial<Segmento['clips']>): Segmento =>
  ({
    toma: 1, bloque: '', plano: 'demo', desde: 0, duracion: 100, antes: 0, tiempos: 'reales',
    recorte: {inicio_s: 0, fin_s: 1},
    fondo: [{desde: 0, duracion: 40, plano: 'camara'}, {desde: 40, duracion: 60, plano: 'pantalla'}],
    clips: {camara: null, pantalla: null, voz: null, ...clips},
    frases: [], piezas: [], acciones: [], notas: [],
  }) as Segmento;

const clip = {src: 'x.mov', desde: 0, duracion: 100, saltar: 0};

describe('capas: subtítulos y rótulo', () => {
  it('la animática es el tramo sin el clip de su plano', () => {
    const s = seg({camara: clip});
    expect(s.fondo.map((t) => esAnimatica(s, t))).toEqual([false, true]);
    expect(tramosSinSubtitulos(s)).toEqual([[40, 100]]);
  });

  it('sin subtítulos en animática; el rótulo baja cuando no hay subtítulos', () => {
    const s = seg({camara: clip});
    expect(haySubtitulos({subtitulos: true}, s, 10)).toBe(true);
    expect(haySubtitulos({subtitulos: true}, s, 50)).toBe(false);
    expect(haySubtitulos({subtitulos: false}, s, 10)).toBe(false);
    expect(bajoRotulo(true)).toBe(200);
    expect(bajoRotulo(false)).toBe(84);
  });
});
