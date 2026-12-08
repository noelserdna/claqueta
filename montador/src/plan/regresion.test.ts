import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {mueveTarjeta, SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S} from './composicion';
import {casosRegresion} from './regresion.casos';

// El plan del ejemplo, sacado en main antes de añadir el plano «sin_presentador» y el vídeo sin presentador.
const antes = JSON.parse(readFileSync(new URL('./fixtures/regresion.json', import.meta.url), 'utf8'));
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe('regresión: con la regla de los zooms juntos apagada (null), el plan es el de main', () => {
  const ahora = json(casosRegresion(null));
  for (const k of Object.keys(antes)) {
    it(`plan y verificación del ejemplo (${k}) iguales que antes`, () => {
      expect(ahora[k]).toEqual(antes[k]);
    });
  }
});

describe('regresión: con la regla por defecto (2,5 s), lo que cambia en el ejemplo', () => {
  const porDefecto = json(casosRegresion());

  it('la regla viene encendida a 2,5 s', () => {
    expect(SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S).toBe(2.5);
  });

  // En el ejemplo, los dos cambios de la tarjeta más juntos son los de la toma 1 (a 3,0 s y a 4,9 s: 1,9 s), pero lo
  // que va entre ellos es la cámara a pantalla completa, que la regla deja como está. El resto va a más de 2,5 s.
  // Resultado: con 2,5 s el plan del ejemplo NO cambia.
  for (const k of Object.keys(antes)) {
    it(`plan y verificación del ejemplo (${k}) iguales que con la regla apagada`, () => {
      expect(porDefecto[k]).toEqual(antes[k]);
    });
  }

  it('el único par a menos de 2,5 s (toma 1) encierra un tramo de cámara: no pasa a sin_presentador', () => {
    const [s] = casosRegresion().maqueta.plan.segmentos;
    const t = s.composicion ?? [];
    const cambios = t.map((_, k) => k).filter((k) => k > 0 && mueveTarjeta(t[k - 1], t[k]));
    expect(cambios.map((k) => t[k].desde)).toEqual([90, 146]);
    expect(t[cambios[0]].composicion).toBe('camara');
    expect(t.map((c) => c.composicion)).not.toContain('sin_presentador');
    expect(s.notas.some((n) => n.includes('cambios de plano muy seguidos'))).toBe(false);
  });
});
