// Opciones del render repartido: las suyas se quedan; las de claqueta-montar (todas, también --hoja y --web) pasan.
import {describe, expect, it} from 'vitest';
import {OPCIONES_MONTAR} from '../../src/cli/opciones.ts';
import {leerArgs} from './principal.mjs';

const leer = (s) => leerArgs(s.split(' '), OPCIONES_MONTAR);

describe('opciones de claqueta-render-repartido', () => {
  it('pasa a claqueta-montar todas las suyas, con o sin valor, y se queda las del reparto', () => {
    const r = leer('--web a01 --proyecto P --hoja S/a01.ajustado.json --tiempos C/hecho --sin-proxy --colab 2 --usar=local,ssh --escala 0.5');
    expect(r.video).toBe('a01');
    expect(r.resto).toEqual(['--web', 'a01', '--proyecto', 'P', '--hoja', 'S/a01.ajustado.json', '--tiempos', 'C/hecho', '--sin-proxy', '--escala', '0.5']);
    expect(r.mias).toEqual({colab: '2', usar: 'local,ssh'});
    expect(r.comp).toMatchObject({web: true, hoja: 'S/a01.ajustado.json', proyecto: 'P', escala: '0.5'});
  });

  it('--opcion=valor y un valor que empieza por guion', () => {
    const r = leer('a01 --proyecto=P --pausa-max -1 --hoja=h.json');
    expect(r.resto).toEqual(['a01', '--proyecto=P', '--pausa-max', '-1', '--hoja=h.json']);
    expect(r.comp.hoja).toBe('h.json');
  });

  it('una opción que no es de nadie, o sin su valor, es un error', () => {
    expect(() => leer('a01 --proyecto P --webb')).toThrow(/desconocida: --webb/);
    expect(() => leer('a01 --proyecto')).toThrow(/necesita un valor/);
  });

  it('todas las opciones de claqueta-montar están en la tabla compartida', () => {
    for (const k of ['hoja', 'web', 'tiempos', 'tomas', 'regiones', 'repos', 'variante', 'desde-toma', 'hasta-toma', 'margen', 'sin-verificar', 'subtitulos']) {
      expect(OPCIONES_MONTAR).toHaveProperty(k);
    }
  });
});
