import {describe, expect, it} from 'vitest';
import {ajustar, informe} from './ajustar';
import type {EntradaToma, Montaje, Tiempos} from '../plan/tipos';

const palabras = (texto: string, t0: number) => texto.split(' ').map((w, i) => ({w, inicio: t0 + i * 0.4, fin: t0 + i * 0.4 + 0.3}));

describe('claqueta-ajustar-montaje', () => {
  // 1.1.20, toma 13: el rótulo 27 anclaba en una frase que dijo de otra manera, y el 26 repetía el guion.
  const g = ['Esto no puntúa: lo comprobáis vosotros.', 'Porque sin la cuenta elegida, en el uno uno cuarenta no vais a poder hacer el login.'];
  const d0 = palabras('Esto no puntúa, lo comprobáis vosotros mismos', 1);
  const d1 = palabras('eso sí necesitáis que la cuenta sea una cuenta de suscripción porque en los próximos vídeos vamos a hacer login', 5);
  const t: Tiempos = {
    toma: 13,
    duracion_s: 20,
    voz: {inicio: 1, fin: 18},
    frases: [
      // lo que dijo en lugar de la frase 1 quedó con la frase 0 (como un añadido)
      {i: 0, texto: g[0], inicio: 1, fin: 13, dicho: [...d0, ...d1]},
      {i: 1, texto: g[1], inicio: 13, fin: 13, omitida: true, dicho: []},
    ],
    notas: ['trozo 2: posible tropiezo en 0:16.8: «de forma o ayudarnos de forma»'],
  };
  const hoja: Montaje = {
    tomas: [
      {
        n: 13,
        plano: 'camara',
        texto: g,
        piezas: [
          {id: 26, tipo: 'rotulo_inferior', entra_en_frase: g[0], texto: 'No puntúa: lo compruebas tú', duracion_s: 5},
          {id: 27, tipo: 'rotulo_inferior', entra_en_frase: g[1], texto: 'Cuenta de suscripción para el login', duracion_s: 4},
          {id: 28, tipo: 'rotulo_inferior', entra_en_frase: g[1], texto: 'Uno uno cuarenta', duracion_s: 4},
        ],
      },
    ],
  };
  const e = {n: 13, tiempos: t} as unknown as EntradaToma;
  const {hoja: nueva, hallazgos} = ajustar(hoja, [e]);
  it('una pieza cuya frase no se dijo entra donde dice lo que enseña (y no toca la hoja original)', () => {
    const p27 = nueva.tomas[0].piezas!.find((p) => p.id === 27)!;
    expect(p27.entra_en_dicho).toMatch(/cuenta/);
    expect(hoja.tomas[0].piezas![1].entra_en_dicho).toBeUndefined();
    expect(hallazgos.some((h) => h.tipo === 'ancla' && h.aplicado)).toBe(true);
  });
  it('si lo que enseña no se dice en ningún sitio, no la toca: propone quitarla o moverla', () => {
    expect(nueva.tomas[0].piezas!.find((p) => p.id === 28)!.entra_en_dicho).toBeUndefined();
    expect(hallazgos.find((h) => h.que.startsWith('pieza 28'))?.propuesta).toMatch(/quitarla o moverla/);
  });
  it('señala el rótulo que repite el guion y los tropiezos; el informe lo lista', () => {
    expect(hallazgos.some((h) => h.tipo === 'tropiezo')).toBe(true);
    expect(informe('01-1.1.20', hallazgos)).toMatch(/Posibles tropiezos/);
  });
});

describe('repeticiones inmediatas', async () => {
  const {repeticionInmediata} = await import('./ajustar');
  it('lo mismo dos veces seguidas: la primera mitad', () => {
    expect(repeticionInmediata('el gesto, el gesto')).toBe('el gesto,');
    expect(repeticionInmediata('todo el módulo, todo el módulo')).toBe('todo el módulo,');
  });
  it('no es repetición inmediata: nada', () => {
    expect(repeticionInmediata('la máquina y la máquina')).toBeNull();
    expect(repeticionInmediata('empieza por PS, si empieza por PS')).toBeNull();
    expect(repeticionInmediata('Node .js, id a Node .js')).toBeNull();
    expect(repeticionInmediata('sí, sí')).toBeNull();
  });
});
