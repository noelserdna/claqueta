import {describe, expect, it} from 'vitest';
import {citaDeCodigo, codigoCercado, lenguajeDe, lineasDeNota, versionDeCodigo} from './codigo';
import {composicionDePieza, elegirEsquina, esDato, tramosDeComposicion} from './composicion';
import {construirPlan} from './construir';
import {aRegion, combinarRegiones, marcasDe, taparSinRegion} from './regiones';
import {construirRitmo, factorDe, fotogramaEnRitmo, resolverAcelerar, segundoEnRitmo} from './ritmo';
import type {EntradaToma, Montaje, PiezaMontaje, Tiempos, TomaMontaje} from './tipos';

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

/** Voz de 1 a 29 s con una espera larga (de 4 a 20 s) entre la segunda y la tercera frase. */
const tiempos: Tiempos = {
  duracion_s: 30,
  voz: {inicio: 1, fin: 29},
  frases: [
    {i: 0, texto: 'uno dos', inicio: 1, fin: 2},
    {i: 1, texto: 'tres cuatro cinco seis', inicio: 2.5, fin: 4},
    {i: 2, texto: 'siete ocho nueve diez', inicio: 20, fin: 29},
  ],
};
const grabada: EntradaToma = {
  n: 1,
  tiempos,
  ficha: {toma: 1, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, pantalla: {fichero: 'pantalla.mov', inicio_s: 0, ancho: 2880, alto: 1800}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: 'tomas/c.mov', pantalla: 'tomas/p.mov', voz: 'tomas/v.wav'},
};

describe('regiones', () => {
  it('lee [x,y,w,h], {x,y,w,h} y tanto por ciento, y recorta al cuadro', () => {
    expect(aRegion([0.1, 0.2, 0.3, 0.4])).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(aRegion({x: 10, y: 20, w: 30, h: 40})).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(aRegion([0.8, 0.8, 0.5, 0.5])).toEqual([0.8, 0.8, 0.2, 0.2]);
    expect(aRegion([0.1, 0.1, 0, 0.2])).toBeNull();
    expect(aRegion(null)).toBeNull();
  });

  it('los atajos recuadro, flecha… se convierten en marcas', () => {
    const m = marcasDe({recuadro: [0.1, 0.1, 0.2, 0.2], flecha: [[0, 0, 0.1, 0.1], [0.5, 0.5, 0.1, 0.1]], marcas: [{tipo: 'foco', region: [0, 0, 1, 0.5]}]});
    expect(m.map((x) => x.tipo)).toEqual(['foco', 'recuadro', 'flecha', 'flecha']);
  });

  it('combinar: pantalla se mezcla, tapar se suma, acelerar se sustituye; «_» se ignora', () => {
    const hoja: Montaje = {
      tomas: [toma({piezas: [pieza({id: 4, pantalla: {fuente: 'toma'}})], tapar: ['correo'], acelerar: [{desde_frase: 'uno dos'}]})],
    };
    const avisos: string[] = [];
    const r = combinarRegiones(
      hoja,
      {
        tomas: {
          '1': {
            piezas: {'4': {zoom: [0, 0, 0.5, 0.5], _nota: 'x', plano: 'pantalla'} as never, '9': {}},
            tapar: [{que: 'correo', region: [0, 0, 0.2, 0.05]}],
            acelerar: [{desde_frase: null, factor: 8}],
          },
          '7': {},
        },
      },
      (m) => avisos.push(m),
    );
    const t = r.tomas[0];
    expect(t.piezas![0].pantalla).toEqual({fuente: 'toma', zoom: [0, 0, 0.5, 0.5]});
    expect(t.piezas![0].plano).toBe('pantalla');
    expect(t.tapar).toHaveLength(2);
    expect(taparSinRegion(t.tapar!)).toEqual([]);
    expect(t.acelerar).toEqual([{desde_frase: null, factor: 8}]);
    expect(avisos).toEqual(['regiones: la toma 1 no tiene pieza 9', 'regiones: la hoja no tiene toma 7']);
    expect(hoja.tomas[0].piezas![0].pantalla).toEqual({fuente: 'toma'}); // la hoja no se toca
  });
});

describe('acelerar', () => {
  it('factor: explícito, «×N» del motivo, corte, o 4', () => {
    expect(factorDe({desde_frase: null, factor: 8})).toBe(8);
    expect(factorDe({desde_frase: null, motivo: 'tecleo a mano, ×3'})).toBe(3);
    expect(factorDe({desde_frase: null, motivo: 'espera del agente: corte'})).toBe(Infinity);
    expect(factorDe({desde_frase: null, motivo: 'acelerar o cortar'})).toBe(4);
  });

  it('acelera la espera que sigue a la frase, con medio segundo de aire', () => {
    const {tramos} = resolverAcelerar([{desde_frase: 'tres cuatro cinco seis'}], toma().texto, tiempos.frases, 0.75, 29.25);
    expect(tramos).toEqual([{desde_s: 4.5, hasta_s: 19.5, factor: 4}]);
  });

  it('desde_frase null coge la espera más larga; sin espera, nota', () => {
    expect(resolverAcelerar([{desde_frase: null}], toma().texto, tiempos.frases, 0, 30).tramos[0].desde_s).toBe(4.5);
    const r = resolverAcelerar([{desde_frase: 'uno dos'}], toma().texto, tiempos.frases, 0, 30);
    expect(r.tramos).toEqual([]);
    expect(r.notas[0]).toMatch(/no hay espera/);
  });

  it('el ritmo comprime el tramo y el reloj sigue siendo continuo', () => {
    const ritmo = construirRitmo(0, 30, [{desde_s: 10, hasta_s: 20, factor: 4}], 30, 0);
    expect(ritmo.map((r) => [r.desde, r.duracion, r.factor])).toEqual([[0, 300, 1], [300, 75, 4], [375, 300, 1]]);
    expect(fotogramaEnRitmo(ritmo, 15, 30)).toBe(300 + 38);
    expect(fotogramaEnRitmo(ritmo, 25, 30)).toBe(375 + 150);
    expect(segundoEnRitmo(ritmo, 375 + 150, 30)).toBe(25);
    const corte = construirRitmo(0, 30, [{desde_s: 10, hasta_s: 20, factor: Infinity}], 30, 0);
    expect(corte.map((r) => [r.desde, r.duracion, r.origen_s])).toEqual([[0, 300, 0], [300, 300, 20]]);
  });

  it('en el plan: el segmento se acorta y las frases de después se adelantan', () => {
    const sin = construirPlan({tomas: [toma()]}, [grabada]).segmentos[0];
    const con = construirPlan({tomas: [toma({acelerar: [{desde_frase: 'tres cuatro cinco seis', motivo: '×5'}]})]}, [grabada]).segmentos[0];
    // 15 s a ×5 = 3 s: 12 s menos.
    expect(sin.duracion - con.duracion).toBe(360);
    expect(con.ritmo!.map((r) => r.factor)).toEqual([1, 5, 1]);
    expect(sin.frases[2].desde - con.frases[2].desde).toBe(360);
    expect(con.notas.some((n) => n.startsWith('acelerar'))).toBe(false);
  });
});

describe('código', () => {
  it('cita, lenguaje, líneas de la nota y bloque cercado', () => {
    expect(citaDeCodigo('demo-incidencias@v1.3.90:hooks/tras-editar.mjs (26 líneas)')).toEqual({
      repo: 'demo-incidencias',
      ref: 'v1.3.90',
      ruta: 'hooks/tras-editar.mjs',
    });
    expect(citaDeCodigo('src/entrada.mjs (referencia: etiqueta v1.3.60)')).toEqual({repo: null, ref: null, ruta: 'src/entrada.mjs'});
    expect(citaDeCodigo('clip-3')).toBeNull();
    expect(lenguajeDe('a/b.jsonl')).toBe('jsonl');
    expect(lineasDeNota('tres recuadros: (líneas 8-11), (13-18) · Líneas 15 y 18 · línea 21')).toEqual([[8, 11], [15, 15], [18, 18], [21, 21]]);
    expect(codigoCercado('```json\n{"a": 1}\n```')).toEqual({lenguaje: 'json', texto: '{"a": 1}'});
    expect(codigoCercado('texto normal')).toBeNull();
  });

  it('un fichero largo se enseña por ventana alrededor del resaltado', () => {
    const texto = Array.from({length: 100}, (_, i) => `linea ${i + 1}`).join('\n');
    const v = versionDeCodigo(texto, 'a.txt', 'text', [[50, 52]]);
    expect(v.primera).toBe(47);
    expect(v.texto.split('\n')).toHaveLength(24);
    expect(versionDeCodigo('a\n\tb\n', 'x', 'text', []).texto).toBe('a\n  b');
  });

  it('en el plan: un inserto con código prefiere el código a la pantalla; una captura, la pantalla', () => {
    const codigos = {'2': {fichero: 'src/a.mjs', texto: 'const a = 1;\nconst b = 2;', lenguaje: 'javascript'}, '3': {fichero: 'b.json', texto: '{}', lenguaje: 'json'}};
    const t = toma({
      piezas: [
        pieza({id: 2, tipo: 'inserto', montaje: 'resaltar la línea 2', entra_en_frase: 'uno dos'}),
        pieza({id: 3, entra_en_frase: 'tres cuatro cinco seis'}),
      ],
    });
    // Con la regla de los zooms juntos apagada: aquí se mira el plano que pide cada pieza, no la regla.
    const [s] = construirPlan({tomas: [t]}, [{...grabada, codigos}], {sin_presentador_si_zooms_juntos_s: null}).segmentos;
    const [a, b] = s.piezas;
    expect(a).toMatchObject({escena: 'codigo', composicion: 'dividido'});
    expect(a.codigo!.antes).toMatchObject({fichero: 'src/a.mjs', primera: 1, resaltar: [[2, 2]]});
    expect(b).toMatchObject({escena: 'pantalla', composicion: 'pantalla', pantalla: {fuente: 'toma', aspecto: 1.6}});
    // Sin grabar (maqueta), la captura cae al código.
    const [m] = construirPlan({tomas: [t]}, [{n: 1, codigos}]).segmentos;
    expect(m.piezas.map((p) => p.escena)).toEqual(['codigo', 'codigo']);
  });
});

describe('escena de pantalla en el plan', () => {
  it('zoom, marcas con su frase y tapar en fotogramas', () => {
    const t = toma({
      tapar: ['correo', {que: 'correo', region: [0.8, 0, 0.2, 0.05], modo: 'bloque', desde_frase: 'tres cuatro cinco seis'}, 'modelo'],
      piezas: [
        pieza({
          id: 5,
          entra_en_frase: 'uno dos',
          pantalla: {
            zoom: [0.1, 0.5, 0.4, 0.2],
            recuadro: [0.12, 0.55, 0.2, 0.05],
            marcas: [{tipo: 'flecha', region: [0.3, 0.6, 0.05, 0.05], en_frase: 'tres cuatro cinco seis', etiqueta: 'aquí', lado: 'derecha'}],
            tapar: [{region: [0, 0, 0.1, 0.1]}],
          },
        }),
      ],
    });
    const plan = construirPlan({tomas: [t]}, [grabada]);
    const [s] = plan.segmentos;
    const [p] = s.piezas;
    expect(p.pantalla!.zoom).toEqual([0.1, 0.5, 0.4, 0.2]);
    expect(p.pantalla!.marcas.map((m) => [m.tipo, m.desde])).toEqual([
      ['flecha', s.frases[1].desde - p.desde],
      ['recuadro', 0],
    ]);
    expect(p.pantalla!.marcas[0]).toMatchObject({etiqueta: 'aquí', lado: 'derecha'});
    expect(s.tapar).toEqual([
      {region: [0, 0, 0.1, 0.1], modo: 'desenfoque', desde: p.desde, duracion: p.duracion},
      {region: [0.8, 0, 0.2, 0.05], modo: 'bloque', desde: s.frases[1].desde, duracion: s.duracion - s.frases[1].desde},
    ]);
    // «correo» queda resuelto; «modelo» sigue sin región y, como la toma está grabada, avisa.
    expect(s.notas).toEqual(['tapar: modelo']);
    expect(plan.avisos.some((a) => /tapar «modelo»/.test(a))).toBe(true);
  });

  it('una captura sin región en una toma grabada: pantalla de la toma, sin marcas ni zoom', () => {
    const [s] = construirPlan({tomas: [toma({piezas: [pieza({id: 1})]})]}, [grabada]).segmentos;
    expect(s.piezas[0]).toMatchObject({escena: 'pantalla', pantalla: {fuente: 'toma', zoom: null, marcas: []}});
  });
});

describe('planos de composición', () => {
  it('cada tipo de pieza pide su plano; se puede forzar', () => {
    expect(composicionDePieza({escena: 'slide', tipo: 'slide', texto: 'Título\nuna línea'}, null, 'camara')).toBe('dividido');
    expect(composicionDePieza({escena: 'slide', tipo: 'slide', texto: 'Casi la mitad\n49 % · no ha comenzado'}, null, 'camara')).toBe('dato');
    expect(composicionDePieza({escena: 'glosario', tipo: 'glosario', texto: 'A: b'}, null, 'camara')).toBe('dividido');
    expect(composicionDePieza({escena: 'glosario', tipo: 'glosario', texto: 'A: b'}, null, 'pantalla')).toBeNull();
    expect(composicionDePieza({escena: 'rotulo', tipo: 'rotulo_inferior', texto: 'x'}, null, 'camara')).toBeNull();
    expect(composicionDePieza({escena: 'slide', tipo: 'slide', texto: 'x'}, 'camara', 'camara')).toBe('camara');
    expect(esDato('Título\n21% · implementando')).toBe(true);
    expect(esDato('12 de 12 válidas')).toBe(false);
    expect(esDato('9.0 · Validar no es opinar\nUn script dice sí o no')).toBe(false);
  });

  it('la tarjeta va a la esquina que no pisa lo señalado', () => {
    expect(elegirEsquina([], null)).toBe('abajo-derecha');
    expect(elegirEsquina([{region: [0.8, 0.8, 0.15, 0.1]}], null)).toBe('abajo-izquierda');
    expect(elegirEsquina([{region: [0.8, 0.8, 0.15, 0.1]}, {region: [0.05, 0.8, 0.15, 0.1]}], null)).toBe('arriba-derecha');
  });

  it('tramos: base de la toma y, encima, lo que piden las piezas', () => {
    const tramos = tramosDeComposicion(
      100,
      [{desde: 0, duracion: 100, plano: 'camara'}],
      [
        {id: 1, carril: 'slide', desde: 20, duracion: 30, composicion: 'dividido'},
        {id: 2, carril: 'glosario', desde: 40, duracion: 20, composicion: 'dividido'},
        {id: 3, carril: 'rotulo', desde: 0, duracion: 100, composicion: null},
      ],
    );
    expect(tramos.map((t) => [t.desde, t.duracion, t.composicion, t.pieza])).toEqual([
      [0, 20, 'camara', null],
      [20, 30, 'dividido', 1],
      [50, 10, 'dividido', 2],
      [60, 40, 'camara', null],
    ]);
  });

  it('en el plan: toma de demo → pantalla; una slide la pasa a dividido', () => {
    const t = toma({piezas: [pieza({id: 1, tipo: 'slide', texto: 'Hola\nmundo', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 2})]});
    // Regla de los zooms juntos apagada: la slide de 2 s va en dividido.
    const [s] = construirPlan({tomas: [t]}, [grabada], {sin_presentador_si_zooms_juntos_s: null}).segmentos;
    expect(s.composicion!.map((c) => c.composicion)).toEqual(['pantalla', 'dividido', 'pantalla']);
    // Con la regla por defecto (2,5 s), los dos cambios (entra y sale) van a menos de 2,5 s: sin presentador.
    const [e] = construirPlan({tomas: [t]}, [grabada]).segmentos;
    expect(e.composicion!.map((c) => c.composicion)).toEqual(['pantalla', 'sin_presentador', 'pantalla']);
  });
});
