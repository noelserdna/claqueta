import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {casosRegresion} from './regresion.casos';

// El plan del ejemplo, sacado antes de añadir el plano «completa» y el vídeo sin presentador: por defecto, nada cambia.
const antes = JSON.parse(readFileSync(new URL('./fixtures/regresion.json', import.meta.url), 'utf8'));

describe('regresión: los vídeos ya montados no cambian', () => {
  const ahora = JSON.parse(JSON.stringify(casosRegresion()));
  for (const k of Object.keys(antes)) {
    it(`plan y verificación del ejemplo (${k}) iguales que antes`, () => {
      expect(ahora[k]).toEqual(antes[k]);
    });
  }
});
