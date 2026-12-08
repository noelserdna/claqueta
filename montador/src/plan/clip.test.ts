import {describe, expect, it} from 'vitest';
import {desdeRecorte, enRecorte, intervaloTapar, planDeClip} from './clip';
import {construirPlan} from './construir';
import {combinarRegiones} from './regiones';
import type {EntradaToma, Montaje, PiezaMontaje, Tiempos, TomaMontaje} from './tipos';

const FPS = 30;

const pieza = (p: Partial<PiezaMontaje> & {id: number}): PiezaMontaje => ({
  tipo: 'captura_señalada',
  entra_en_frase: null,
  texto: null,
  duracion_s: null,
  glosario_n: null,
  montaje: '',
  recurso: null,
  ...p,
});
const toma = (t: Partial<TomaMontaje> = {}): TomaMontaje => ({
  n: 1,
  plano: 'demo',
  duracion_estimada_s: 10,
  texto: ['uno dos', 'tres cuatro cinco seis', 'siete ocho nueve diez'],
  piezas: [],
  ...t,
});
const tiempos: Tiempos = {
  duracion_s: 30,
  voz: {inicio: 1, fin: 29},
  frases: [
    {i: 0, texto: 'uno dos', inicio: 1, fin: 2},
    {i: 1, texto: 'tres cuatro cinco seis', inicio: 2.5, fin: 4},
    {i: 2, texto: 'siete ocho nueve diez', inicio: 20, fin: 29},
  ],
};
const SRC = 'proyecto/recursos/v/clip.mov';
/** Grabada con cámara y voz, sin pantalla (como las tomas con `grabar_pantalla: false`). */
const soloCamara = (extra: Partial<EntradaToma> = {}): EntradaToma => ({
  n: 1,
  tiempos,
  ficha: {toma: 1, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: 'tomas/c.mov', pantalla: null, voz: 'tomas/v.wav'},
  recursos: {'1': SRC},
  medios: {[SRC]: {ancho: 1600, alto: 932, duracion_s: 40}},
  ...extra,
});
const plan = (t: TomaMontaje, e?: EntradaToma) => construirPlan({tomas: [t]} as Montaje, e ? [e] : [], {fps: FPS});

describe('planDeClip', () => {
  it('tapar redondea hacia fuera: con el clip acelerado no queda ningún fotograma con el dato a la vista', () => {
    // ×2,4: el segundo 33,35 cae entre los fotogramas 4 (33,32 s) y 5 (33,4 s); el 4 todavía lo enseña.
    const pc = planDeClip({fichero: 'x.mov', desde: 33, hasta: 43.8}, 135, FPS);
    expect(pc.tramos[0].factor).toBe(2.4);
    expect(intervaloTapar({region: [0, 0, 1, 1], desde: 5.3, hasta: 33.35}, pc, 135, 43.8)).toEqual([0, 5]);
    expect(intervaloTapar({region: [0, 0, 1, 1], desde: 33.37, hasta: 40}, pc, 135, 43.8)).toEqual([4, 88]);
  });

  it('ajustar: si el tramo no cabe, va más rápido lo justo; si sobra pieza, ×1 y se congela', () => {
    const largo = planDeClip({fichero: 'x.mov', desde: 10, hasta: 40}, 300, FPS);
    expect(largo.ajuste).toBe(3);
    expect(largo.tramos).toEqual([{desde: 0, duracion: 300, origen_s: 10, factor: 3}]);
    expect(largo.reproduce).toBe(300);
    const corto = planDeClip({fichero: 'x.mov', desde: 0, hasta: 5}, 300, FPS);
    expect(corto.ajuste).toBe(1);
    expect(corto.reproduce).toBe(150);
    expect(corto.congelar_s).toBeCloseTo(5 - 1 / FPS);
  });

  it('ajustar tiene tope (velocidad_max) y una velocidad fija no se ajusta', () => {
    expect(planDeClip({fichero: 'x.mov', desde: 0, hasta: 100}, 150, FPS).ajuste).toBe(6);
    expect(planDeClip({fichero: 'x.mov', desde: 0, hasta: 100, velocidad_max: 2}, 150, FPS).ajuste).toBe(2);
    const fija = planDeClip({fichero: 'x.mov', desde: 0, hasta: 100, velocidad: 2}, 150, FPS);
    expect(fija.tramos[0]).toEqual({desde: 0, duracion: 150, origen_s: 0, factor: 2});
  });

  it('acelerar parte el tramo y corte lo quita; el reloj del fichero sigue a los trozos', () => {
    const p = planDeClip({fichero: 'x.mov', desde: 0, hasta: 30, acelerar: [{desde: 5, hasta: 25, velocidad: 4}]}, 900, FPS);
    expect(p.tramos.map((t) => [t.desde, t.duracion, t.origen_s, t.factor])).toEqual([
      [0, 150, 0, 1],
      [150, 150, 5, 4],
      [300, 150, 25, 1],
    ]);
    expect(p.fotograma(15)).toBe(225);
    expect(p.fotograma(30)).toBe(900);
    const c = planDeClip({fichero: 'x.mov', desde: 0, hasta: 30, acelerar: [{desde: 5, hasta: 25, velocidad: 'corte'}]}, 900, FPS);
    expect(c.tramos.map((t) => t.origen_s)).toEqual([0, 25]);
    expect(c.fotograma(10)).toBe(150);
  });

  it('el recorte pasa regiones del fichero entero al recorte y vuelta', () => {
    const r: [number, number, number, number] = [0, 0.0343, 1, 0.9657];
    const dentro = enRecorte([0.1, 0.5, 0.2, 0.1], r)!;
    expect(desdeRecorte(dentro, r).map((v) => Math.round(v * 1000) / 1000)).toEqual([0.1, 0.5, 0.2, 0.1]);
    expect(enRecorte([0, 0, 1, 0.03], r)).toBeNull();
  });
});

describe('piezas con clip', () => {
  it('toma sin pantalla.mov: de fondo, la cámara; el clip llena la pieza a su ritmo, con recorte y tapar en segundos del fichero', () => {
    const t = toma({
      grabar_pantalla: false,
      piezas: [
        pieza({
          id: 1,
          sale_en_frase: 'tres cuatro cinco seis',
          clip: {fichero: 'recursos/v/clip.mov', desde: 2, hasta: 8, recorte: [0, 0.0343, 1, 0.9657], tapar: [{que: 'correo', region: [0.1, 0.5, 0.2, 0.1], desde: 5}]},
        }),
      ],
      tapar: ['correo'],
    });
    const s = plan(t, soloCamara()).segmentos[0];
    expect(s.fondo.every((f) => f.plano === 'camara')).toBe(true);
    const p = s.piezas[0];
    // De 0,75 s (inicio del recorte) a 4 s (fin de la segunda frase): 0,25 s de aire + 3,25 s.
    expect(p.escena).toBe('pantalla');
    expect(p.duracion).toBe(Math.round((4 - 0.75) * FPS));
    expect(p.pantalla!.inicio_s).toBe(2);
    expect(p.pantalla!.aspecto).toBeCloseTo((1600 / 932) / 0.9657, 3);
    expect(p.pantalla!.recorte).toEqual([0, 0.0343, 1, 0.9657]);
    expect(p.pantalla!.tramos![0].origen_s).toBe(2);
    expect(p.pantalla!.tramos![0].factor).toBeGreaterThan(1);
    expect(s.tapar).toHaveLength(1);
    expect(s.tapar![0].desde).toBeGreaterThan(p.desde);
    expect(s.notas.some((n) => n.startsWith('tapar:'))).toBe(false);
    // Sin pantalla.mov, pero sin_presentador: no es maqueta.
    expect(s.composicion!.some((c) => c.composicion === 'pantalla' && c.pieza === 1)).toBe(true);
  });

  it('sin el fichero del clip va el respaldo; con él, el clip', () => {
    const t = toma({
      piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/falta.mov'}, respaldo: {tipo: 'rotulo_inferior', texto: 'Aquí va la web del fork', plano: 'camara'}})],
    });
    const sin = plan(t, soloCamara({recursos: {}})).segmentos[0];
    expect(sin.piezas[0].tipo).toBe('rotulo_inferior');
    expect(sin.piezas[0].texto).toBe('Aquí va la web del fork');
    expect(sin.notas.some((n) => n.includes('respaldo'))).toBe(true);
    const con = plan(t, soloCamara()).segmentos[0];
    expect(con.piezas[0].escena).toBe('pantalla');
  });

  it('regiones: «clip» se mezcla sobre el clip de la hoja', () => {
    const m: Montaje = {tomas: [toma({piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 1}})]})]};
    const c = combinarRegiones(m, {tomas: {'1': {piezas: {'1': {clip: {recorte: [0, 0.1, 1, 0.9]}, recuadro: [0.1, 0.1, 0.2, 0.2]}}}}});
    const p = c.tomas[0].piezas![0];
    expect(p.clip).toEqual({fichero: 'recursos/v/clip.mov', desde: 1, recorte: [0, 0.1, 1, 0.9]});
    expect(p.pantalla?.recuadro).toEqual([0.1, 0.1, 0.2, 0.2]);
  });
});

describe('solapes', () => {
  it('una pieza al inicio de la toma y otra en la primera frase van en fila (no se descarta la primera)', () => {
    const t = toma({
      grabar_pantalla: false,
      piezas: [
        pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 3}, duracion_s: 3}),
        pieza({id: 2, tipo: 'slide', texto: 'Título\nlínea', entra_en_frase: 'uno dos'}),
      ],
    });
    const s = plan(t, soloCamara()).segmentos[0];
    expect(s.piezas.map((p) => p.id)).toEqual([1, 2]);
    expect(s.piezas[1].desde).toBe(s.piezas[0].desde + 90);
  });

  it('dos piezas a pantalla con un hueco corto entre ellas: la primera aguanta hasta la segunda', () => {
    const t = toma({
      grabar_pantalla: false,
      piezas: [
        pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 3, tapar: [{que: 'nombre', region: [0, 0.9, 0.1, 0.1]}]}, entra_en_frase: 'uno dos', duracion_s: 1}),
        pieza({id: 2, clip: {fichero: 'recursos/v/clip.mov', desde: 3, hasta: 6}, entra_en_frase: 'tres cuatro cinco seis', duracion_s: 3}),
      ],
    });
    const s = plan(t, soloCamara({recursos: {'1': SRC, '2': SRC}})).segmentos[0];
    const [a, b] = s.piezas;
    expect(b.desde - a.desde).toBeLessThan(60);
    expect(a.desde + a.duracion).toBe(b.desde);
    expect((s.tapar ?? []).filter((x) => x.desde === a.desde).length).toBeGreaterThan(0);
    expect((s.tapar ?? []).filter((x) => x.desde === a.desde).every((x) => x.desde + x.duracion === b.desde)).toBe(true);
    expect((s.composicion ?? []).every((c) => c.composicion === 'pantalla' || c.desde + c.duracion <= a.desde || c.desde >= b.desde + b.duracion)).toBe(true);
  });

  it('un glosario encima de una pieza a pantalla va como tarjeta, no a medio cuadro', () => {
    const t = toma({
      grabar_pantalla: false,
      piezas: [
        pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 6}, entra_en_frase: 'uno dos', duracion_s: 6}),
        pieza({id: 2, tipo: 'glosario', texto: 'Término\ndefinición', glosario_n: 3, entra_en_frase: 'tres cuatro cinco seis'}),
        pieza({id: 3, tipo: 'glosario', texto: 'Otro\ndefinición', glosario_n: 4, entra_en_frase: 'siete ocho nueve diez'}),
      ],
    });
    const s = plan(t, soloCamara()).segmentos[0];
    const [, g1, g2] = s.piezas;
    expect(g1.composicion).toBeNull();
    expect(g2.composicion).toBe('dividido');
  });
});
