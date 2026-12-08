import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {construirPlan} from './construir';
import type {EntradaToma, Montaje, PiezaMontaje, Tiempos, TomaMontaje} from './tipos';

const ejemplo: Montaje = JSON.parse(
  readFileSync(new URL('../../ejemplo/montaje/01-demo.json', import.meta.url), 'utf8'),
);

const pieza = (p: Partial<PiezaMontaje> & {id: number}): PiezaMontaje => ({
  tipo: 'rotulo_inferior',
  entra_en_frase: null,
  texto: 'texto',
  duracion_s: null,
  glosario_n: null,
  montaje: '',
  recurso: null,
  ...p,
});

const toma = (t: Partial<TomaMontaje> = {}): TomaMontaje => ({
  n: 1,
  bloque: 'Bloque',
  plano: 'camara',
  duracion_estimada_s: 10,
  texto: ['uno dos', 'tres cuatro cinco seis', 'siete ocho nueve diez'],
  piezas: [],
  ...t,
});

/** Tiempos reales de la toma de arriba: voz de 1,00 a 9,00 s en una toma de 10 s. */
const tiempos: Tiempos = {
  toma: 1,
  intento: 2,
  duracion_s: 10,
  veredicto: 'ok',
  voz: {inicio: 1, fin: 9},
  frases: [
    {i: 0, texto: 'uno dos', inicio: 1, fin: 2, palabras: [{w: 'uno', inicio: 1, fin: 1.5}, {w: 'dos', inicio: 1.5, fin: 2}]},
    {i: 1, texto: 'tres cuatro cinco seis', inicio: 3, fin: 5},
    {i: 2, texto: 'siete ocho nueve diez', inicio: 6, fin: 9},
  ],
};

describe('modo maqueta (sin tiempos.json)', () => {
  it('usa duracion_estimada_s y reparte las frases por palabras', () => {
    const plan = construirPlan({tomas: [toma()]});
    const [s] = plan.segmentos;
    expect(plan.maqueta).toBe(true);
    expect(s.tiempos).toBe('estimados');
    expect(s.duracion).toBe(300);
    // 2, 4 y 4 palabras de 10 → 2 s, 4 s y 4 s.
    expect(s.frases.map((f) => [f.desde, f.hasta])).toEqual([[0, 60], [60, 180], [180, 300]]);
    expect(s.frases[0].palabras.map((w) => w.w)).toEqual(['uno', 'dos']);
    expect(s.frases[0].palabras[1].hasta).toBe(60);
  });

  it('sin duracion_estimada_s tira del ritmo de lectura', () => {
    const plan = construirPlan({tomas: [toma({duracion_estimada_s: null})]}, [], {palabras_por_segundo: 2});
    expect(plan.segmentos[0].duracion).toBe(150); // 10 palabras a 2 por segundo
  });

  it('si no se admite maqueta, la falta de tiempos es un error', () => {
    expect(() => construirPlan({tomas: [toma()]}, [], {maqueta: false})).toThrow(/Faltan los tiempos de las tomas 1/);
  });

  it('es determinista', () => {
    expect(construirPlan(ejemplo)).toEqual(construirPlan(ejemplo));
  });
});

describe('piezas', () => {
  it('entran en el inicio de su frase y duran duracion_s', () => {
    const plan = construirPlan({
      tomas: [toma({piezas: [pieza({id: 1, entra_en_frase: 'tres cuatro cinco seis', duracion_s: 2})]})],
    });
    const [p] = plan.segmentos[0].piezas;
    expect([p.desde, p.duracion, p.carril, p.t_s]).toEqual([60, 60, 'rotulo', 2]);
  });

  it('entra_en_frase null = inicio de la toma; sin duración, hasta el final', () => {
    const plan = construirPlan({tomas: [toma({piezas: [pieza({id: 1})]})]});
    const [p] = plan.segmentos[0].piezas;
    expect([p.desde, p.duracion]).toEqual([0, 300]);
  });

  it('dos rótulos a la vez: el nuevo sustituye al anterior', () => {
    const plan = construirPlan({
      tomas: [
        toma({
          piezas: [
            pieza({id: 1, entra_en_frase: 'uno dos', duracion_s: 8}),
            pieza({id: 2, entra_en_frase: 'tres cuatro cinco seis', duracion_s: 3}),
          ],
        }),
      ],
    });
    const [a, b] = plan.segmentos[0].piezas;
    expect([a.desde, a.duracion]).toEqual([0, 60]);
    expect([b.desde, b.duracion]).toEqual([60, 90]);
  });

  it('carriles distintos no se pisan', () => {
    const plan = construirPlan({
      tomas: [
        toma({
          piezas: [
            pieza({id: 1, entra_en_frase: 'uno dos', duracion_s: 8}),
            pieza({id: 2, tipo: 'glosario', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 3, glosario_n: 4}),
            pieza({id: 3, tipo: 'aviso', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 3}),
          ],
        }),
      ],
    });
    const p = plan.segmentos[0].piezas;
    expect(p.map((x) => x.carril)).toEqual(['rotulo', 'glosario', 'aviso']);
    expect(p[0].duracion).toBe(240);
    expect(p[1].glosario_n).toBe(4);
  });

  it('dos piezas del mismo carril en la misma frase se ponen en fila', () => {
    const plan = construirPlan({
      tomas: [
        toma({
          piezas: [
            pieza({id: 1, entra_en_frase: 'uno dos', duracion_s: 2}),
            pieza({id: 2, entra_en_frase: 'uno dos', duracion_s: 2}),
          ],
        }),
      ],
    });
    expect(plan.segmentos[0].piezas.map((p) => [p.id, p.desde, p.duracion])).toEqual([[1, 0, 60], [2, 60, 60]]);
  });

  it('ninguna pieza pasa del final de su toma', () => {
    const plan = construirPlan({
      tomas: [toma({piezas: [pieza({id: 1, entra_en_frase: 'siete ocho nueve diez', duracion_s: 30})]})],
    });
    const [p] = plan.segmentos[0].piezas;
    expect(p.desde + p.duracion).toBe(300);
  });

  it('una slide «antes de la voz» abre la toma ya con la voz: no alarga la línea de tiempo (el presentador sale siempre)', () => {
    const portada = pieza({id: 1, tipo: 'slide', duracion_s: 3, montaje: 'Portada: va ANTES de la voz de la toma 1.'});
    const otra = pieza({id: 3, tipo: 'slide', duracion_s: 2, montaje: 'portada'});
    const rotulo = pieza({id: 2, entra_en_frase: 'uno dos', duracion_s: 1});
    const plan = construirPlan({tomas: [toma({piezas: [portada, otra, rotulo]}), toma({n: 2})]});
    const [s1, s2] = plan.segmentos;
    expect(s1.antes).toBe(0);
    expect(s1.duracion).toBe(300);
    expect(s1.piezas.find((p) => p.id === 1)).toMatchObject({desde: 0, duracion: 90, antes_de_la_voz: true, carril: 'slide'});
    // Las portadas van en fila.
    expect(s1.piezas.find((p) => p.id === 3)).toMatchObject({desde: 90, duracion: 60});
    expect(s1.piezas.find((p) => p.id === 2)).toMatchObject({desde: 0});
    expect(s1.frases[0].desde).toBe(0);
    expect(s2.desde).toBe(300);
    expect(plan.duracion).toBe(600);
  });

  it('una slide que entra al inicio pero no es portada no alarga nada', () => {
    const plan = construirPlan({
      tomas: [toma({piezas: [pieza({id: 1, tipo: 'slide', duracion_s: 5, montaje: 'Toda la toma.'})]})],
    });
    expect(plan.segmentos[0].antes).toBe(0);
    expect(plan.segmentos[0].duracion).toBe(300);
  });

  it('captura sin recurso, pieza sin texto y tipo desconocido quedan como marcador', () => {
    const plan = construirPlan({
      tomas: [
        toma({
          piezas: [
            pieza({id: 1, tipo: 'captura_señalada', duracion_s: 2}),
            pieza({id: 2, tipo: 'analogia', texto: '', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 2}),
            pieza({id: 3, tipo: 'holograma', entra_en_frase: 'siete ocho nueve diez', duracion_s: 2}),
          ],
        }),
      ],
    });
    expect(plan.segmentos[0].piezas.map((p) => p.escena)).toEqual(['marcador', 'marcador', 'marcador']);
    expect(plan.marcadores).toBe(true);
    expect(plan.avisos.join('\n')).toMatch(/tipo «holograma» desconocido/);
  });

  it('con el recurso resuelto, la captura se enseña a pantalla completa', () => {
    const plan = construirPlan(
      {tomas: [toma({piezas: [pieza({id: 7, tipo: 'captura_señalada', recurso: 'capturas/a.png', duracion_s: 2})]})]},
      [{n: 1, recursos: {'7': 'proyecto/capturas/a.png'}}],
    );
    expect(plan.segmentos[0].piezas[0]).toMatchObject({
      escena: 'pantalla',
      carril: 'slide',
      recurso_src: 'proyecto/capturas/a.png',
      composicion: 'pantalla',
      pantalla: {fuente: 'recurso', zoom: null, marcas: []},
    });
  });

  it('duracion_s 0 es una nota de montaje, no una pieza', () => {
    const plan = construirPlan({tomas: [toma({piezas: [pieza({id: 1, tipo: 'inserto', texto: '', duracion_s: 0, montaje: 'Sin rótulo.'})]})]});
    expect(plan.segmentos[0].piezas).toHaveLength(0);
    expect(plan.segmentos[0].notas[0]).toMatch(/pieza 1 \(inserto\)/);
  });

  it('una frase que no existe avisa y entra al inicio', () => {
    const plan = construirPlan({tomas: [toma({piezas: [pieza({id: 1, entra_en_frase: 'no está', duracion_s: 1})]})]});
    expect(plan.segmentos[0].piezas[0].desde).toBe(0);
    expect(plan.avisos[0]).toMatch(/toma 1: pieza 1: la frase «no está»/);
  });

  it('las piezas de una variante no elegida no se montan', () => {
    const t = toma({piezas: [pieza({id: 1, solo_variante: 'A', duracion_s: 1}), pieza({id: 2, solo_variante: 'B', duracion_s: 1})]});
    expect(construirPlan({tomas: [t]}).segmentos[0].piezas).toHaveLength(0);
    expect(construirPlan({tomas: [t]}, [], {variante: 'B'}).segmentos[0].piezas.map((p) => p.id)).toEqual([2]);
  });
});

describe('tomas grabadas (tiempos.json y toma.json)', () => {
  const entrada: EntradaToma = {
    n: 1,
    tiempos,
    ficha: {
      toma: 1,
      pistas: {
        camara: {fichero: 'camara.mov', inicio_s: 0},
        pantalla: {fichero: 'pantalla.mov', inicio_s: 0.9},
        voz: {fichero: 'voz.wav', inicio_s: 0.1},
      },
    },
    clips: {camara: 'tomas/toma-01/intento-2/camara.mov', pantalla: 'tomas/toma-01/intento-2/pantalla.mov', voz: 'tomas/toma-01/intento-2/voz.wav'},
  };

  it('recorta de voz.inicio − margen a voz.fin + margen', () => {
    const plan = construirPlan({tomas: [toma()]}, [entrada], {maqueta: false});
    const [s] = plan.segmentos;
    expect(s.recorte).toEqual({inicio_s: 0.75, fin_s: 9.25});
    expect(s.duracion).toBe(255);
    expect(s.tiempos).toBe('reales');
    expect(plan.maqueta).toBe(false);
    expect(plan.marcadores).toBe(false);
  });

  it('el recorte no se sale de la toma', () => {
    const justo: Tiempos = {...tiempos, voz: {inicio: 0.1, fin: 9.9}};
    const [s] = construirPlan({tomas: [toma()]}, [{...entrada, tiempos: justo}]).segmentos;
    expect(s.recorte).toEqual({inicio_s: 0, fin_s: 10});
  });

  it('las frases salen en fotogramas del segmento', () => {
    const [s] = construirPlan({tomas: [toma()]}, [entrada]).segmentos;
    // (t − 0,75) × 30
    expect(s.frases.map((f) => f.desde)).toEqual([8, 68, 158]);
    expect(s.frases[0].palabras).toEqual([{w: 'uno', desde: 8, hasta: 23}, {w: 'dos', desde: 23, hasta: 38}]);
    // Sin palabras en tiempos.json, se reparten dentro de la frase.
    expect(s.frases[1].palabras).toHaveLength(4);
  });

  it('cada pista se desplaza según su desfase respecto a la voz', () => {
    const [s] = construirPlan({tomas: [toma()]}, [entrada]).segmentos;
    // voz: 0,75 s → 22,5 → 23 fotogramas (redondeo)
    expect(s.clips.voz).toEqual({src: entrada.clips!.voz, desde: 0, duracion: 255, saltar: 23, desfase_s: 0});
    // cámara: 0,75 + 0,1 − 0 = 0,85 s → 26 fotogramas
    expect(s.clips.camara).toMatchObject({desde: 0, saltar: 26});
    // pantalla: 0,75 + 0,1 − 0,9 = −0,05 s → empieza 2 fotogramas tarde
    expect(s.clips.pantalla).toMatchObject({desde: 2, saltar: 0, duracion: 253});
  });

  it('con portada, la voz y la cámara empiezan con la toma: la portada va encima', () => {
    const portada = pieza({id: 1, tipo: 'slide', duracion_s: 2, montaje: 'portada'});
    const [s] = construirPlan({tomas: [toma({piezas: [portada]})]}, [entrada]).segmentos;
    expect(s.antes).toBe(0);
    expect(s.clips.voz?.desde).toBe(0);
    expect(s.clips.camara?.desde).toBe(0);
    expect(s.piezas[0]).toMatchObject({desde: 0, duracion: 60, composicion: 'dividido'});
  });

  it('si falta el clip del plano, el plan queda como maqueta aunque haya tiempos', () => {
    const plan = construirPlan({tomas: [toma({plano: 'demo'})]}, [{...entrada, clips: {voz: 'v.wav', camara: 'c.mov'}}]);
    expect(plan.segmentos[0].tiempos).toBe('reales');
    expect(plan.maqueta).toBe(true);
  });

  it('una toma grabada solo con voz no es maqueta: el fondo es la animática', () => {
    const soloVoz: EntradaToma = {
      n: 1,
      tiempos,
      ficha: {toma: 1, pistas: {voz: {fichero: 'voz.wav', inicio_s: 0}}},
      clips: {camara: null, pantalla: null, voz: 'tomas/toma-01/intento-2/voz.wav'},
    };
    const plan = construirPlan({tomas: [toma(), toma({n: 2, plano: 'demo'})]}, [soloVoz, {...soloVoz, n: 2}], {maqueta: false});
    expect(plan.maqueta).toBe(false);
    expect(plan.marcadores).toBe(false);
    expect(plan.segmentos.map((s) => s.solo_voz)).toEqual([true, true]);
    expect(plan.segmentos.map((s) => s.sin_camara)).toEqual([true, true]);
    expect(plan.segmentos[0].clips.voz).toMatchObject({desde: 0, saltar: 23});
    // Si la ficha dice que había cámara y no está el fichero, sigue faltando el clip.
    const sinFichero = {...soloVoz, ficha: {toma: 1, pistas: {...soloVoz.ficha!.pistas, camara: {fichero: 'camara.mov', inicio_s: 0}}}};
    const otro = construirPlan({tomas: [toma()]}, [sinFichero]);
    expect(otro.segmentos[0].solo_voz).toBeUndefined();
    expect(otro.maqueta).toBe(true);
  });

  it('las palabras del plan son las del guion (puntuación y énfasis), con el reloj del procesador', () => {
    const t = toma({texto: ['Uno, DOS.', 'tres cuatro cinco seis', 'siete ocho nueve diez']});
    const conTexto: Tiempos = {...tiempos, frases: [{...tiempos.frases[0], texto: 'Uno, DOS.'}, tiempos.frases[1], tiempos.frases[2]]};
    const [s] = construirPlan({tomas: [t]}, [{...entrada, tiempos: conTexto}]).segmentos;
    expect(s.frases[0].palabras).toEqual([
      {w: 'Uno,', desde: 8, hasta: 23},
      {w: 'dos.', enfasis: true, desde: 23, hasta: 38},
    ]);
    expect(s.sin_camara).toBeUndefined();
  });

  it('si las frases de tiempos.json no cuadran, se casan por texto', () => {
    const raro: Tiempos = {...tiempos, frases: [tiempos.frases[0], tiempos.frases[2]]};
    const plan = construirPlan({tomas: [toma()]}, [{...entrada, tiempos: raro}]);
    const [s] = plan.segmentos;
    expect(s.frases[0].desde).toBe(8);
    expect(s.frases[2].desde).toBe(158);
    expect(plan.avisos.join('\n')).toMatch(/trae 2 frases y la hoja 3/);
  });

  it('el veredicto del procesador solo informa: lo marcado como bueno se monta sin avisos ni errores', () => {
    const plan = construirPlan({tomas: [toma()]}, [{...entrada, tiempos: {...tiempos, veredicto: 'falsa'}}]);
    expect(plan.avisos.some((a) => a.includes('falsa'))).toBe(false);
    expect(plan.segmentos[0].tiempos).toBe('reales');
    expect(plan.segmentos[0].notas.some((n) => /«falsa» \(solo informa\)/.test(n))).toBe(true);
  });
});

describe('fondo, acciones e intervalo', () => {
  it('cambios_plano parte el fondo al acabar la frase', () => {
    const t = toma({plano: 'demo', cambios_plano: [{tras_frase: 'uno dos', plano: 'camara'}]});
    expect(construirPlan({tomas: [t]}).segmentos[0].fondo).toEqual([
      {desde: 0, duracion: 60, plano: 'demo'},
      {desde: 60, duracion: 240, plano: 'camara'},
    ]);
  });

  it('las acciones entran al acabar su frase', () => {
    const t = toma({acciones: [{tras_frase: null, accion: 'abrir', detalle: 'x'}, {tras_frase: 'uno dos', accion: 'teclear', detalle: 'npm test'}]});
    const a = construirPlan({tomas: [t]}).segmentos[0].acciones;
    expect(a.map((x) => [x.accion, x.desde, x.duracion])).toEqual([['abrir', 0, 60], ['teclear', 60, 180]]);
  });

  it('tapar y acelerar quedan como notas', () => {
    const t = toma({tapar: ['correo'], acelerar: [{desde_frase: 'uno dos', motivo: 'espera'}]});
    expect(construirPlan({tomas: [t]}).segmentos[0].notas).toEqual(['acelerar desde «uno dos»: espera', 'tapar: correo']);
  });

  it('--desde-toma y --hasta-toma', () => {
    const plan = construirPlan(ejemplo, [], {desde_toma: 2, hasta_toma: 3});
    expect(plan.segmentos.map((s) => s.toma)).toEqual([2, 3]);
    expect(plan.segmentos[0].desde).toBe(0);
    expect(() => construirPlan(ejemplo, [], {desde_toma: 9})).toThrow(/No hay ninguna toma/);
  });

  it('el ejemplo entero', () => {
    const plan = construirPlan(ejemplo, [], {video: '01-demo'});
    expect(plan.video).toBe('01-demo');
    // La portada de 3 s ya no alarga: va encima de la primera toma.
    expect(plan.duracion).toBe((10 + 10 + 9 + 10) * 30);
    // Solo avisa de las capturas que aún no tienen ni recurso ni pantalla.
    for (const a of plan.avisos) expect(a).toMatch(/(captura_señalada|inserto)\): no hay recurso/);
    const ultimo = plan.segmentos[3];
    // «B = buena» no trae duración: dura hasta que entra «R = repetir».
    const [b, r] = ultimo.piezas.filter((p) => p.carril === 'rotulo');
    expect(b.desde + b.duracion).toBe(r.desde);
    for (const s of plan.segmentos) {
      for (const p of s.piezas) expect(p.desde + p.duracion).toBeLessThanOrEqual(s.duracion);
    }
  });
});

describe('sin_logo', () => {
  it('pasa de la hoja a la pieza del plan solo si es true', () => {
    const plan = construirPlan({tomas: [toma({piezas: [{id: 1, tipo: 'slide', entra_en_frase: null, texto: 'Portada', sin_logo: true}, {id: 2, tipo: 'slide', entra_en_frase: null, texto: 'Otra'}]})]}, [], {maqueta: true});
    const piezas = plan.segmentos[0].piezas;
    expect(piezas.find((p) => p.id === 1)?.sin_logo).toBe(true);
    expect(piezas.find((p) => p.id === 2)?.sin_logo).toBeUndefined();
  });
});

describe('margen_final_s', () => {
  it('alarga la toma tras la última palabra aunque se acabe el audio', () => {
    const sin = construirPlan({tomas: [toma()]}, [{n: 1, tiempos}]).segmentos[0];
    const con = construirPlan({tomas: [toma({margen_final_s: 3})]}, [{n: 1, tiempos}]).segmentos[0];
    expect(con.recorte.fin_s).toBeCloseTo(12, 1);
    expect(con.duracion).toBeGreaterThan(sin.duracion + 2 * 30);
  });
});
