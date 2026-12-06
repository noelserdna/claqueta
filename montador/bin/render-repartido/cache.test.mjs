// VM calientes: caché de medios (qué subir, qué borrar) y reservas entre renders.
import {mkdtempSync, mkdirSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {anotarUso, faltan, indiceNuevo, inactivas, leerCalientes, manifiesto, ocupadaPor, ocupar, sobran, soltar} from './cache.mjs';

describe('caché de medios en la VM', () => {
  const d = mkdtempSync(join(tmpdir(), 'cache-'));
  mkdirSync(join(d, 'src'));
  writeFileSync(join(d, 'src', 'a.mp4'), 'aaaa');
  writeFileSync(join(d, 'src', 'b.wav'), 'bbbbbb');
  const envio = join(d, 'envio');
  mkdirSync(join(envio, 'bundle', 'public', 'tomas'), {recursive: true});
  symlinkSync(join(d, 'src', 'a.mp4'), join(envio, 'bundle', 'public', 'tomas', 'a.mp4'));
  symlinkSync(join(d, 'src', 'b.wav'), join(envio, 'bundle', 'public', 'tomas', 'b.wav'));
  writeFileSync(join(envio, 'props.json'), '{}');

  it('sigue los enlaces y solo sube lo que falta o ha cambiado', () => {
    const m = manifiesto(envio);
    expect([...m.keys()].sort()).toEqual(['bundle/public/tomas/a.mp4', 'bundle/public/tomas/b.wav', 'props.json']);
    expect(m.get('bundle/public/tomas/b.wav').b).toBe(6);
    expect(faltan(m, {})).toHaveLength(3);
    const remoto = indiceNuevo(m, {}, faltan(m, {}));
    expect(faltan(m, remoto)).toEqual([]);
    writeFileSync(join(envio, 'props.json'), '{"x":1}');
    expect(faltan(manifiesto(envio), remoto)).toEqual(['props.json']);
  });

  it('si la caché pasa del límite, borra lo que este envío no usa', () => {
    const m = manifiesto(envio);
    const remoto = {...indiceNuevo(m, {}, [...m.keys()]), 'bundle/public/tomas/viejo.mp4': {c: 'x', b: 100, t: 1}};
    expect(sobran(m, remoto, 1000)).toEqual([]);
    expect(sobran(m, remoto, 50)).toEqual(['bundle/public/tomas/viejo.mp4']);
    expect(Object.keys(indiceNuevo(m, remoto, [], ['bundle/public/tomas/viejo.mp4']))).not.toContain('bundle/public/tomas/viejo.mp4');
  });
});

describe('VM calientes: reservas y apagado por inactividad', () => {
  const dir = mkdtempSync(join(tmpdir(), 'colab-'));
  it('una VM reservada por un proceso vivo no la coge otro; la de uno muerto, sí', () => {
    expect(ocupar('vm-1', 'render', dir)).toBe(true);
    expect(ocupar('vm-1', 'otra vez', dir)).toBe(true); // el mismo proceso
    writeFileSync(join(dir, 'vm-2.ocupada'), JSON.stringify({pid: 1, para: 'init'})); // pid 1 vive (EPERM)
    expect(ocupar('vm-2', 'render', dir)).toBe(false);
    writeFileSync(join(dir, 'vm-3.ocupada'), JSON.stringify({pid: 999999, para: 'muerto'}));
    expect(ocupadaPor('vm-3', dir)).toBeNull();
    expect(ocupar('vm-3', 'render', dir)).toBe(true);
    soltar('vm-1', dir);
    expect(ocupadaPor('vm-1', dir)).toBeNull();
  });
  it('apaga solo las que llevan más de N min sin trabajo y nadie usa', () => {
    anotarUso('vm-1', {}, dir);
    anotarUso('vm-3', {}, dir);
    const dentro = Date.now() + 46 * 60_000;
    expect(inactivas(45, Date.now(), dir)).toEqual([]);
    expect(inactivas(45, dentro, dir)).toEqual(['vm-1']); // vm-3 la tiene este proceso
    anotarUso('vm-1', null, dir);
    expect(Object.keys(leerCalientes(dir))).toEqual(['vm-3']);
  });
});
