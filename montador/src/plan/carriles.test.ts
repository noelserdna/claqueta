import {describe, expect, it} from 'vitest';
import {clasificar, esTablaMarkdown} from './carriles';
import type {PiezaMontaje} from './tipos';

const slide = (texto: string) => ({id: 1, tipo: 'slide', texto, entra_en_frase: null}) as unknown as PiezaMontaje;

describe('clasificar', () => {
  it('una slide escrita como tabla markdown se pinta como tabla (1.1.20, toma 10: salían los palotes)', () => {
    const t = '| Esto SÍ ✔ | Esto NO ✘ |\n| Una suscripción que incluya Claude Code | El plan gratuito |\n| | Comprar crédito de API |';
    expect(esTablaMarkdown(t)).toBe(true);
    expect(clasificar(slide(t), null)).toEqual({carril: 'slide', escena: 'tabla'});
  });
  it('una slide normal sigue siendo slide', () => {
    expect(clasificar(slide('Título\nUna línea | con palote'), null)).toEqual({carril: 'slide', escena: 'slide'});
  });
});
