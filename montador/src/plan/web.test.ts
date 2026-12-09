import {describe, expect, it} from 'vitest';
import {construirPlan} from './construir';
import {ejemplo} from './regresion.casos';
import type {EntradaToma, Montaje, Tiempos} from './tipos';
import {capitulosDe, palabrasDe, relojVtt, subtitulosDe, vttCapitulos, vttSubtitulos} from './web';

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

describe('subtítulos con el texto del guion', () => {
  // Lo que dijo el ASR: sin puntuación ni mayúsculas, sin tildes en «qué» y con «Cloud» por «Claude».
  const G1 = '¿Y qué hace Claude Code, exactamente, cuando le pedís algo?';
  const ASR1 = 'y que hace cloud code exactamente cuando le pedis algo';
  const G2 = 'Lo veremos, paso a paso, en la próxima lección.';
  const ASR2 = 'nada que ver con el guion aquí';
  const t: Tiempos = {
    duracion_s: 10,
    voz: {inicio: 1, fin: 8},
    frases: [
      {i: 0, texto: G1, inicio: 1, fin: 4, dicho: palabras(ASR1, 1, 0.3)},
      {i: 1, texto: G2, inicio: 5, fin: 8, dicho: palabras(ASR2, 5, 0.5)},
    ],
  };
  const h: Montaje = {tomas: [{n: 1, plano: 'camara', texto: [G1, G2]}]};
  const plan = construirPlan(h, [{n: 1, tiempos: t, ficha: {toma: 1, pistas: {voz: {fichero: 'voz.wav', inicio_s: 0}}}, clips: {voz: 'v.wav'}}], {fps: FPS, pausa_max_s: null});
  const subs = subtitulosDe(plan);
  const texto = subs.map((s) => s.lineas.join(' ')).join(' ');
  const seg = plan.segmentos[0];
  const enVideo = (f: number) => (seg.desde + f) / FPS;

  it('con su puntuación, sus mayúsculas y sus tildes, aunque el ASR oyera otra cosa', () => {
    expect(texto).toBe(`${G1} ${G2}`);
    for (const s of subs) for (const l of s.lineas) expect(l.length).toBeLessThanOrEqual(42);
  });

  it('cada palabra con el reloj de la dicha que le corresponde; la mal oída, entre sus vecinas', () => {
    const f = seg.frases[0];
    // «¿Y» empieza con «y» dicha; «Claude» (que el ASR oyó «cloud») cae entre «hace» y «code».
    expect(subs[0].desde_s).toBeCloseTo(enVideo(f.palabras[0].desde), 6);
    const ws = palabrasDe(plan);
    const de = (w: string) => ws.find((x) => x.w === w)!;
    const dicha = (k: number) => ({desde: enVideo(f.palabras[k].desde), hasta: enVideo(f.palabras[k].hasta)});
    expect(de('qué').desde_s).toBeCloseTo(dicha(1).desde, 6);
    expect(de('exactamente,').desde_s).toBeCloseTo(dicha(5).desde, 6);
    expect(de('Claude').desde_s).toBeCloseTo(dicha(2).hasta, 6);
    expect(de('Claude').hasta_s).toBeCloseTo(dicha(4).desde, 6);
    const tras = subs.find((s) => s.lineas.join(' ').startsWith('Lo veremos'))!;
    expect(tras).toBeDefined();
    // La frase que no casa en nada se reparte por toda la frase: empieza con ella y acaba con ella.
    const f2 = seg.frases[1];
    expect(tras.desde_s).toBeCloseTo(enVideo(f2.desde), 6);
    expect(subs[subs.length - 1].hasta_s).toBeCloseTo(enVideo(f2.hasta), 6);
  });

  it('corta tras los signos de puntuación', () => {
    // La primera frase no cabe en una línea: las líneas acaban en coma o en el cierre.
    const lineas = subs.filter((s) => s.lineas.join(' ').includes('Claude')).flatMap((s) => s.lineas);
    expect(lineas.length).toBeGreaterThan(1);
    expect(lineas.slice(0, -1).every((l) => /[,?]$/.test(l))).toBe(true);
  });
});
