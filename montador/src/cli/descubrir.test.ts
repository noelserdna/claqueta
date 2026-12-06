import {mkdirSync, mkdtempSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {descubrir, PROXY} from './descubrir';

// El procesador deja camara.proxy.mp4 al lado de cada clip de cámara: el montaje lo usa si existe.
describe('proxy de cámara', () => {
  const base = mkdtempSync(join(tmpdir(), 'proxy-'));
  const tomas = join(base, 'tomas');
  const dir = (n: number) => join(tomas, `toma-0${n}`, 'intento-1');
  for (const n of [1, 2]) {
    mkdirSync(dir(n), {recursive: true});
    writeFileSync(join(dir(n), 'toma.json'), JSON.stringify({estado: 'buena', pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}}));
    writeFileSync(join(dir(n), 'camara.mov'), 'x');
    writeFileSync(join(dir(n), 'voz.wav'), 'x');
  }
  writeFileSync(join(dir(1), PROXY), 'p');
  // toma 2: proxy más viejo que el clip (el clip se volvió a subir): no vale
  writeFileSync(join(dir(2), PROXY), 'p');
  utimesSync(join(dir(2), PROXY), new Date(2000, 1, 1), new Date(2000, 1, 1));
  const hoja = {tomas: [1, 2].map((n) => ({n, plano: 'camara', texto: ['hola'], piezas: []}))};

  it('usa el proxy si existe y no es más viejo que el clip; si no, el original y avisa', () => {
    const r = descubrir(hoja, 'v', tomas, null, base);
    expect(r.entradas[0].clips?.camara).toBe(`tomas/toma-01/intento-1/${PROXY}`);
    expect(r.entradas[1].clips?.camara).toBe('tomas/toma-02/intento-1/camara.mov');
    expect(r.avisos.some((a) => /1 de 2 tomas sin proxy/.test(a))).toBe(true);
  });
  it('--sin-proxy: siempre el original', () => {
    const r = descubrir(hoja, 'v', tomas, null, base, 'tomas', null, false);
    expect(r.entradas[0].clips?.camara).toBe('tomas/toma-01/intento-1/camara.mov');
  });
});
