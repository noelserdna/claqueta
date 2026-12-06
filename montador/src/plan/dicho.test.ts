// Montar con lo que se dijo (casos de la grabación de 1.1.20): anclas en lo dicho, frases no dichas por proximidad
// con aviso, subtítulos con las palabras reales y pausas largas recortadas.
import {describe, expect, it} from 'vitest';
import {trozosDePista} from '../escenas/Pantalla';
import {verificarPlan} from '../escenas/verificar';
import {TEMA_POR_DEFECTO} from '../escenas/tema';
import {construirPlan} from './construir';
import {buscarEnDicho, buscarFraseAprox} from './dicho';
import {cortesDePausas} from './ritmo';
import type {EntradaToma, PalabraTiempos, PiezaMontaje, Tiempos, TomaMontaje} from './tipos';

const palabras = (texto: string, desde: number, paso = 0.4): PalabraTiempos[] =>
  texto.split(' ').map((w, k) => ({w, inicio: desde + k * paso, fin: desde + k * paso + paso * 0.8}));

describe('buscar en lo dicho', () => {
  const dichas = palabras(
    'Además tiene una razón práctica y es que es la única pantalla que se ve exactamente igual en Windows, en Mac y en Linux',
    1,
  );
  it('encuentra una frase del guion dicha con otras palabras', () => {
    const r = buscarEnDicho(dichas, '¿Y por qué? Pues por una razón muy práctica:');
    expect(r?.inicio).toBeCloseTo(1.8); // «una razón práctica»
  });
  it('encuentra un trozo de lo dicho tal cual', () => {
    expect(buscarEnDicho(dichas, 'igual en Windows, en Mac y en Linux')?.inicio).toBeCloseTo(1 + 16 * 0.4);
  });
  it('no se inventa una coincidencia', () => {
    expect(buscarEnDicho(dichas, 'el enlace está debajo del vídeo')).toBeNull();
  });
  it('casa una frase de la hoja con otra puntuación o una palabra distinta', () => {
    const texto = ['Os doy un aviso de la casa.', 'En este máster vais a oír la palabra «token» con dos significados,'];
    expect(buscarFraseAprox(texto, 'En este máster vais a oír la palabra token con dos sentidos')).toBe(1);
    expect(buscarFraseAprox(texto, 'Nada que ver con esto')).toBe(-1);
  });
});

const pieza = (p: Partial<PiezaMontaje> & {id: number}): PiezaMontaje => ({
  tipo: 'rotulo_inferior',
  entra_en_frase: null,
  texto: 'texto',
  duracion_s: 3,
  glosario_n: null,
  montaje: '',
  recurso: null,
  ...p,
});

// Toma 13 (trozo 2) de 1.1.20: «El enlace está debajo del vídeo.» no se dijo; el resto, a su manera.
const TEXTO = [
  'El enlace está debajo del vídeo.',
  'Y ahora os toca a vosotros, porque no quiero que paséis al siguiente vídeo sin vuestra ficha de cuatro líneas.',
  'La tenéis en pantalla.',
];
const dicho1 = palabras('Y ahora os toca a vosotros, porque no quiero que paséis el siguiente vídeo sin vuestra ficha de cuatro líneas,', 1);
const dicho2 = palabras('la tenéis en pantalla, os lo he dejado ahí mismo.', 8);
const tiempos: Tiempos = {
  toma: 13,
  duracion_s: 12,
  veredicto: 'ok',
  voz: {inicio: 1, fin: 11.2},
  frases: [
    {i: 0, texto: TEXTO[0], inicio: 1, fin: 1, omitida: true, palabras: []},
    {i: 1, texto: TEXTO[1], inicio: 1, fin: 7.7, dicho: dicho1},
    {i: 2, texto: TEXTO[2], inicio: 8, fin: 11.2, dicho: dicho2},
  ],
  silencios: [{inicio: 7.7, fin: 8.0}, {inicio: 4.0, fin: 5.2}],
  notas: ['frase 1 no dicha: «El enlace está debajo del vídeo.»'],
};
const entrada: EntradaToma = {
  n: 13,
  tiempos,
  ficha: {toma: 13, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: 'tomas/c.mov', voz: 'tomas/v.wav'},
};
const toma = (piezas: PiezaMontaje[], extra: Partial<TomaMontaje> = {}): TomaMontaje => ({n: 13, plano: 'camara', texto: TEXTO, piezas, ...extra});

describe('el plan con lo que se dijo', () => {
  it('las palabras de las frases son las dichas (subtítulos con el texto real)', () => {
    const plan = construirPlan({tomas: [toma([])]}, [entrada], {pausa_max_s: null});
    const f = plan.segmentos[0].frases[2];
    expect(f.palabras.map((w) => w.w).join(' ')).toBe('la tenéis en pantalla, os lo he dejado ahí mismo.');
    expect(plan.segmentos[0].notas).toContain('procesador: frase 1 no dicha: «El enlace está debajo del vídeo.»');
  });

  it('una pieza anclada a una frase no dicha va al sitio equivalente y la verificación avisa (no falla)', () => {
    const plan = construirPlan({tomas: [toma([pieza({id: 1, entra_en_frase: TEXTO[0]})])]}, [entrada], {pausa_max_s: null});
    const [s] = plan.segmentos;
    const p = s.piezas[0];
    expect(p.ancla_aviso).toMatch(/no se dijo/);
    expect(p.desde).toBe(s.frases[1].desde);
    expect(plan.avisos.some((a) => a.includes('no se dijo'))).toBe(true);
    const inc = verificarPlan(plan, TEMA_POR_DEFECTO).filter((i) => i.regla === 'ancla');
    expect(inc).toHaveLength(1);
    expect(inc[0].nivel).toBe('aviso');
  });

  it('entra_en_dicho ancla la pieza a lo que dijo de verdad', () => {
    const plan = construirPlan({tomas: [toma([pieza({id: 1, entra_en_frase: TEXTO[1], entra_en_dicho: 'os lo he dejado ahí mismo'})])]}, [entrada], {pausa_max_s: null});
    const [s] = plan.segmentos;
    // «os» es la quinta palabra de lo dicho en la frase 2: 8 + 4 × 0,4 = 9,6 s de la toma
    expect(s.piezas[0].desde).toBe(Math.round((9.6 - s.recorte.inicio_s) * 30));
    expect(s.piezas[0].ancla_aviso ?? null).toBeNull();
  });

  it('una frase de la hoja escrita algo distinta se encuentra igual', () => {
    const plan = construirPlan({tomas: [toma([pieza({id: 1, entra_en_frase: 'la tenéis en la pantalla'})])]}, [entrada], {pausa_max_s: null});
    expect(plan.segmentos[0].piezas[0].desde).toBe(plan.segmentos[0].frases[2].desde);
  });
});

describe('pausas largas', () => {
  it('se dejan en el tope, con la mitad a cada lado', () => {
    expect(cortesDePausas([{inicio: 4, fin: 5.2}, {inicio: 7.7, fin: 8}], 0, 12, 0.4)).toEqual([{desde_s: 4.2, hasta_s: 5, factor: Infinity}]);
  });

  it('el plan las corta, acorta la toma y disimula el corte con zoom; el audio se funde en el salto', () => {
    const sin = construirPlan({tomas: [toma([])]}, [entrada], {pausa_max_s: null}).segmentos[0];
    const plan = construirPlan({tomas: [toma([])]}, [entrada], {pausa_max_s: 0.4});
    const [s] = plan.segmentos;
    expect(sin.duracion - s.duracion).toBe(24); // 0,8 s a 30 fps
    expect(s.cortes?.map((c) => [c.por, c.disimulo])).toEqual([['pausa', 'zoom']]);
    const cam = trozosDePista(s.clips.camara!, s.ritmo, 30);
    expect(cam.map((t) => t.escala)).toEqual([1, 1.12]);
    const voz = trozosDePista(s.clips.voz!, s.ritmo, 30, true);
    expect(voz.map((t) => [t.entra, t.sale])).toEqual([[false, true], [true, false]]);
    expect(s.notas.some((n) => n.startsWith('1 pausa(s) recortada(s) a 0.4 s'))).toBe(true);
  });

  it('la hoja puede no cortarlas (pausa_max_s: null)', () => {
    const plan = construirPlan({pausa_max_s: null, tomas: [toma([])]}, [entrada]);
    expect(plan.segmentos[0].cortes ?? []).toEqual([]);
  });
});

describe('quitar una salida en falso', () => {
  // Toma 15 (trozo 2) de 1.1.20: «…donde va a vivir todo nuestro, vamos a vivir durante todo nuestro máster.»
  const dicho = palabras('y vamos a crear la carpeta donde va a vivir todo nuestro, vamos a vivir durante todo nuestro máster.', 1);
  const t: Tiempos = {
    toma: 15,
    duracion_s: 10,
    voz: {inicio: 1, fin: 8.2},
    frases: [{i: 0, texto: 'Y vamos a crear la carpeta donde va a vivir todo vuestro máster.', inicio: 1, fin: 8.2, dicho}],
  };
  const e: EntradaToma = {...entrada, n: 15, tiempos: t};
  it('se corta de su primera palabra a la que la sigue y queda «donde vamos a vivir…»', () => {
    const tm: TomaMontaje = {n: 15, plano: 'camara', texto: [t.frases[0].texto], piezas: [], quitar: [{dicho: 'va a vivir todo nuestro,', motivo: 'tropiezo'}]};
    const [s] = construirPlan({tomas: [tm]}, [e], {pausa_max_s: null}).segmentos;
    // «va» es la 8.ª palabra (1 + 7 × 0,4 = 3,8 s) y «vamos» la 13.ª (5,8 s): 2 s menos
    expect(s.ritmo?.map((r) => r.origen_s)).toEqual([0.75, 5.76]);
    expect(s.cortes?.[0].por).toBe('pausa');
    expect(s.notas).toContain('quitado «va a vivir todo nuestro,» (2.0 s): tropiezo');
  });
});
