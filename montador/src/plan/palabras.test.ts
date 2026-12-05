import {describe, expect, it} from 'vitest';
import {abreFrase, casarPalabras, presentar} from './palabras';

describe('casarPalabras: palabras del guion, reloj del procesador', () => {
  it('casa por índice de palabra normalizada y conserva la puntuación del guion', () => {
    const r = casarPalabras('Uno: «¿qué tipo?».', [
      {w: 'Uno', inicio: 1, fin: 1.4},
      {w: 'que', inicio: 1.5, fin: 1.7},
      {w: 'tipo', inicio: 1.8, fin: 2.2},
    ], 1, 2.2);
    expect(r).toEqual([
      {w: 'Uno:', inicio: 1, fin: 1.4},
      {w: '«¿qué', inicio: 1.5, fin: 1.7},
      {w: 'tipo?».', inicio: 1.8, fin: 2.2},
    ]);
  });

  it('interpola la palabra que no casa entre sus vecinas', () => {
    const r = casarPalabras('el enchufe nuevo', [
      {w: 'el', inicio: 0, fin: 0.2},
      {w: 'enjufe', inicio: 0.3, fin: 0.8},
      {w: 'nuevo', inicio: 0.9, fin: 1.2},
    ], 0, 1.2);
    expect(r.map((w) => w.w)).toEqual(['el', 'enchufe', 'nuevo']);
    expect(r[1].inicio).toBeCloseTo(0.2);
    expect(r[1].fin).toBeCloseTo(0.9);
  });

  it('aguanta palabras de más o de menos y signos sueltos', () => {
    const r = casarPalabras('Lo abro … y funciona.', [
      {w: 'lo', inicio: 0, fin: 0.2},
      {w: 'eh', inicio: 0.2, fin: 0.3},
      {w: 'abro', inicio: 0.3, fin: 0.6},
      {w: 'funciona', inicio: 1, fin: 1.5},
    ], 0, 1.5);
    expect(r.map((w) => w.w)).toEqual(['Lo', 'abro', '…', 'y', 'funciona.']);
    expect(r[1]).toMatchObject({inicio: 0.3, fin: 0.6});
    expect(r[4]).toMatchObject({inicio: 1, fin: 1.5});
    for (let k = 1; k < r.length; k++) expect(r[k].inicio).toBeGreaterThanOrEqual(r[k - 1].inicio);
    expect(r[3].fin).toBeCloseTo(1);
  });

  it('sin palabras del procesador reparte la frase', () => {
    const r = casarPalabras('uno dos', [], 0, 2);
    expect(r).toEqual([{w: 'uno', inicio: 0, fin: 1}, {w: 'dos', inicio: 1, fin: 2}]);
  });
});

describe('presentar: MAYÚSCULAS de énfasis', () => {
  it('pasa el énfasis a minúscula y lo marca', () => {
    expect(presentar('TÉCNICA.', false)).toEqual({w: 'técnica.', enfasis: true});
    expect(presentar('SIRVE.', false)).toEqual({w: 'sirve.', enfasis: true});
    expect(presentar('MÍO.', false)).toEqual({w: 'mío.', enfasis: true});
  });
  it('si abre frase, mayúscula inicial', () => {
    expect(presentar('«HOY', true)).toEqual({w: '«Hoy', enfasis: true});
  });
  it('deja las siglas y las palabras normales', () => {
    expect(presentar('IA.', false)).toEqual({w: 'IA.'});
    expect(presentar('Claude', false)).toEqual({w: 'Claude'});
    expect(presentar('Y', true)).toEqual({w: 'Y'});
  });
  it('abreFrase mira la puntuación de la palabra anterior', () => {
    const p = ['Fijaos:', 'ninguna', 'es.', 'Son'];
    expect([0, 1, 2, 3].map((k) => abreFrase(p, k))).toEqual([true, true, false, true]);
  });
});
