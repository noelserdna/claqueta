import {describe, expect, it} from 'vitest';
import {construirPlan} from './construir';
import {ejemplo} from './regresion.casos';
import type {EntradaToma, Montaje, Tiempos} from './tipos';
import {capitulosDe, relojVtt, subtitulosDe, vttCapitulos, vttSubtitulos} from './web';

const FPS = 30;
const palabras = (texto: string, inicio: number, paso: number) => texto.split(' ').map((w, k) => ({w, inicio: inicio + k * paso, fin: inicio + k * paso + paso * 0.8}));
const F1 = 'Esta es una frase bastante larga que no cabe en una sola línea de subtítulo ni de lejos';
const F2 = 'Y otra corta';
/** Toma de 12 s: la primera frase de 1 a ~6,7 s, una pausa larga (que se recorta) y la segunda de 9 a 10 s. */
const tiempos: Tiempos = {
  duracion_s: 12,
  voz: {inicio: 1, fin: 10},
  frases: [
    {i: 0, texto: F1, inicio: 1, fin: 6.7, dicho: palabras(F1, 1, 0.3)},
    {i: 1, texto: F2, inicio: 9, fin: 10, dicho: palabras(F2, 9, 0.3)},
  ],
  silencios: [{inicio: 6.8, fin: 8.9}],
};
const entrada = (n: number): EntradaToma => ({
  n,
  tiempos,
  ficha: {toma: n, pistas: {voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {voz: `tomas/${n}/voz.wav`},
});
const hoja: Montaje = {
  tomas: [
    {n: 1, bloque: 'Gancho', plano: 'camara', texto: [F1, F2]},
    {n: 2, bloque: 'Gancho', plano: 'camara', texto: [F1, F2]},
    {n: 3, plano: 'camara', texto: [F1, F2], etiqueta: 'Cierre'} as Montaje['tomas'][number],
  ],
};

describe('subtítulos WebVTT', () => {
  const plan = construirPlan(hoja, [1, 2, 3].map(entrada), {fps: FPS});

  it('1-2 líneas de ≤ 42 caracteres, en orden y sin pisarse', () => {
    const subs = subtitulosDe(plan);
    expect(subs.length).toBeGreaterThan(3);
    for (const [k, s] of subs.entries()) {
      expect(s.lineas.length).toBeGreaterThanOrEqual(1);
      expect(s.lineas.length).toBeLessThanOrEqual(2);
      for (const l of s.lineas) expect(l.length).toBeLessThanOrEqual(42);
      expect(s.hasta_s).toBeGreaterThan(s.desde_s);
      if (k > 0) expect(s.desde_s).toBeGreaterThanOrEqual(subs[k - 1].hasta_s);
    }
    // Todo el texto, en orden.
    expect(subs.map((s) => s.lineas.join(' ')).join(' ')).toBe([F1, F2, F1, F2, F1, F2].join(' '));
  });

  it('con los tiempos de la línea de tiempo final: recorte, pausa quitada y tomas anteriores', () => {
    const subs = subtitulosDe(plan);
    const [s1, s2, s3] = plan.segmentos;
    // La segunda frase de cada toma empieza donde la pone el plan (tras recortar la pausa de 2,1 s a 0,4 s).
    for (const s of [s1, s2, s3]) {
      const w = s.frases[1].palabras[0];
      const t = (s.desde + w.desde) / FPS;
      expect(subs.some((x) => Math.abs(x.desde_s - t) < 1e-9 && x.lineas[0].startsWith('Y otra'))).toBe(true);
    }
    // La pausa se recortó: «Y» entra antes de lo que tocaba en la toma (9 − 0,75 = 8,25 s).
    expect((s1.desde + s1.frases[1].palabras[0].desde) / FPS).toBeLessThan(7);
    // La toma 2 va detrás de la 1.
    expect(subs.find((x) => x.desde_s >= s2.desde / FPS)!.desde_s).toBeCloseTo((s2.desde + s2.frases[0].palabras[0].desde) / FPS, 6);
  });

  it('el fichero .vtt', () => {
    const vtt = vttSubtitulos(plan);
    expect(vtt.startsWith('WEBVTT\n\n1\n')).toBe(true);
    expect(vtt).toMatch(/^\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}$/m);
    expect(relojVtt(3723.4567)).toBe('01:02:03.457');
  });

  it('el ejemplo en maqueta también da subtítulos', () => {
    const p = construirPlan(ejemplo());
    const subs = subtitulosDe(p);
    expect(subs.length).toBeGreaterThan(5);
    expect(subs[subs.length - 1].hasta_s).toBeLessThanOrEqual(p.duracion_s + 1e-9);
  });
});

describe('capítulos', () => {
  it('uno por toma con el bloque (o la etiqueta); las tomas seguidas con el mismo título van juntas', () => {
    const plan = construirPlan(hoja, [1, 2, 3].map(entrada), {fps: FPS});
    const caps = capitulosDe(plan, hoja);
    expect(caps.map((c) => [c.titulo, c.tomas])).toEqual([['Gancho', [1, 2]], ['Cierre', [3]]]);
    expect(caps[0].inicio_s).toBe(0);
    expect(caps[1].inicio_s).toBeCloseTo(plan.segmentos[2].desde / FPS, 3);
    expect(caps[1].fin_s).toBeCloseTo(plan.duracion_s, 2);
    expect(vttCapitulos(caps)).toContain('capitulo-2\n');
  });

  it('el ejemplo', () => {
    const p = construirPlan(ejemplo());
    expect(capitulosDe(p, ejemplo()).map((c) => c.titulo)).toEqual(['Gancho', 'Bloque 1 · El guion (1/2)', 'Bloque 1 · El guion (2/2)', 'Cierre']);
  });
});
