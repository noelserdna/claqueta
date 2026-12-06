// Protocolo con el trabajador del render: cabeceras «MARCA{json}\n» y bytes del tramo, troceados como lleguen.
import {EventEmitter} from 'node:events';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {describe, expect, it} from 'vitest';
import {Conexion, MARCA, guionInstalar} from './trabajadores.mjs';

const hijoFalso = () => {
  const h = new EventEmitter();
  h.stdout = new PassThrough();
  h.stderr = new PassThrough();
  h.stdin = new PassThrough();
  h.kill = () => undefined;
  return h;
};

describe('Conexion', () => {
  it('lee «listo», un tramo partido en trozos raros y un error', async () => {
    const h = hijoFalso();
    const c = new Conexion(h, 'prueba');
    const dir = mkdtempSync(join(tmpdir(), 'claq-'));
    const listo = c.siguiente();
    h.stdout.write(`ruido de otro programa\n${MARCA}{"listo":true,"hilos":8}\n`);
    expect(await listo).toEqual({listo: true, hilos: 8});

    const datos = Buffer.from([0, 10, 255, 64, 10, 10, 1, 2, 3]); // con saltos de línea dentro: son bytes, no líneas
    const p = c.tramo({id: 1, desde: 0, hasta: 9}, join(dir, '1.mkv'));
    expect(JSON.parse(h.stdin.read().toString())).toEqual({id: 1, desde: 0, hasta: 9});
    const todo = Buffer.concat([Buffer.from(`${MARCA}{"id":1,"bytes":${datos.length},"s":1.5}\n`), datos]);
    for (let i = 0; i < todo.length; i += 3) h.stdout.write(todo.subarray(i, i + 3));
    expect((await p).s).toBe(1.5);
    expect(readFileSync(join(dir, '1.mkv'))).toEqual(datos);

    const mal = c.tramo({id: 2, desde: 10, hasta: 19}, join(dir, '2.mkv'));
    h.stdout.write(`${MARCA}{"id":2,"error":"Chrome se cayó\\nlínea 2"}\n`);
    await expect(mal).rejects.toThrow(/Chrome se cayó/);
  });

  it('si el trabajador se cierra, lo pendiente falla', async () => {
    const h = hijoFalso();
    const c = new Conexion(h, 'prueba');
    const p = c.tramo({id: 1, desde: 0, hasta: 9}, join(tmpdir(), 'nunca.mkv'));
    h.emit('close', 1);
    await expect(p).rejects.toThrow(/se cerró/);
  });
});

describe('guionInstalar', () => {
  it('sin apt (PC ajeno) baja los .deb y no usa sudo; con apt (Colab) los instala', () => {
    const ajeno = guionInstalar('/home/x/claqueta/render-trabajador', false);
    expect(ajeno).toContain('apt-get download');
    expect(ajeno).not.toContain('sudo');
    expect(ajeno).not.toContain('apt-get install');
    expect(guionInstalar('/content/claqueta/rt', true)).toContain('apt-get install');
  });
});
