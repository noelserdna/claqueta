import {describe, expect, it} from 'vitest';
import {construirPlan} from '../plan/construir';
import type {EntradaToma, Montaje, PiezaMontaje, Plan, Tiempos, TomaMontaje} from '../plan/tipos';
import {disponer, rectCara, tarjetasDurante} from './cajas';
import {tarjetaDe} from './encuadre';
import {resolverTema} from './tema';
import {verificarPlan} from './verificar';

const FPS = 30;
const tema = resolverTema({tipografia: {familia: 'Poppins'}});

const pieza = (p: Partial<PiezaMontaje> & {id: number | string}): PiezaMontaje => ({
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
  plano: 'demo',
  grabar_pantalla: false,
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
    {i: 1, texto: 'tres cuatro cinco seis', inicio: 2.5, fin: 12},
    {i: 2, texto: 'siete ocho nueve diez', inicio: 20, fin: 29},
  ],
};
const SRC = 'proyecto/recursos/v/clip.mov';
const entrada = (extra: Partial<EntradaToma> = {}): EntradaToma => ({
  n: 1,
  tiempos,
  ficha: {toma: 1, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: 'tomas/c.mov', pantalla: null, voz: 'tomas/v.wav'},
  recursos: {'1': SRC, '5': SRC},
  medios: {[SRC]: {ancho: 1920, alto: 1080, duracion_s: 40}},
  ...extra,
});
const montar = (t: TomaMontaje, e: EntradaToma = entrada()): {plan: Plan; hoja: Montaje} => {
  const hoja = {tomas: [t]} as Montaje;
  return {plan: construirPlan(hoja, [e], {fps: FPS}), hoja};
};
const errores = (plan: Plan, hoja?: Montaje) => verificarPlan(plan, tema, {hoja}).filter((i) => i.nivel === 'error');

const SLIDE = pieza({id: 2, tipo: 'slide', texto: 'Petición = tarea concreta + cómo sabré que está bien\n«Hazme una página» → lo que él quiera\n«Hazme esta tabla… sabré que está bien si veo cinco filas»', entra_en_frase: 'uno dos', sale_en_frase: 'tres cuatro cinco seis'});
const GLOSARIO = pieza({id: 3, tipo: 'glosario', texto: 'PETICIÓN\nTarea concreta + «sabré que está bien si…»', glosario_n: 20, entra_en_frase: 'tres cuatro cinco seis', duracion_s: 5});

describe('el montador reparte el cuadro', () => {
  it('un glosario que entra durante una slide la interrumpe y la slide vuelve después: no se pintan a la vez', () => {
    const {plan, hoja} = montar(toma({piezas: [SLIDE, GLOSARIO]}));
    const s = plan.segmentos[0];
    const g = s.piezas.find((p) => p.id === 3)!;
    const trozos = s.piezas.filter((p) => String(p.id).startsWith('2'));
    expect(g.composicion).toBe('dividido');
    expect(trozos.map((p) => p.id)).toEqual([2, '2~2']);
    for (const t of trozos) expect(t.desde + t.duracion <= g.desde || t.desde >= g.desde + g.duracion).toBe(true);
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('un glosario que entra sobre la captura va de ficha y se acaba con ella, fuera de la tarjeta', () => {
    const {plan, hoja} = montar(
      toma({
        piezas: [
          pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'uno dos', duracion_s: 6}),
          pieza({...GLOSARIO, duracion_s: 12}),
        ],
      }),
    );
    const s = plan.segmentos[0];
    const [c, g] = [s.piezas.find((p) => p.id === 1)!, s.piezas.find((p) => p.id === 3)!];
    expect(g.composicion).toBeNull();
    expect(g.desde + g.duracion).toBe(c.desde + c.duracion);
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('la portada abre la toma con el presentador: la cámara cubre todo el segmento', () => {
    const portada = pieza({id: 9, tipo: 'slide', texto: '1.1.50 · Una página\nun sí y un no', duracion_s: 14, montaje: 'Portada: antes de la voz'});
    const {plan, hoja} = montar(toma({plano: 'camara', piezas: [portada]}));
    const s = plan.segmentos[0];
    expect(s.clips.camara).toMatchObject({desde: 0, duracion: s.duracion});
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('el rótulo se aparta de la tarjeta (abajo a la izquierda, se pone a su derecha) y el aviso de la cara', () => {
    const {plan} = montar(
      toma({
        piezas: [
          pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'uno dos', duracion_s: 8, pantalla: {recuadro: [0.8, 0.1, 0.15, 0.2]}}),
          pieza({id: 4, texto: 'Un rótulo bastante largo para que llegue a la esquina de la tarjeta del presentador', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 4}),
        ],
      }),
    );
    const s = plan.segmentos[0];
    const d = disponer(s, tema, '');
    const rotulo = d.cajas.get(s.piezas.find((p) => p.id === 4)!)!;
    for (const t of tarjetasDurante(s, 0, s.duracion, tema)) expect(rotulo.x >= t.x + t.w || rotulo.x + rotulo.w <= t.x || rotulo.y + rotulo.h <= t.y).toBe(true);
    const cara = rectCara();
    const aviso = pieza({id: 7, tipo: 'aviso', texto: '--dangerously-skip-permissions · ✘ no se usa en este máster · qué desactiva → 1.3.80', entra_en_frase: 'siete ocho nueve diez', duracion_s: 5});
    const {plan: p2} = montar(toma({plano: 'camara', piezas: [aviso]}));
    const r = disponer(p2.segmentos[0], tema, '').cajas.values().next().value!;
    expect(r.x + r.w).toBeLessThanOrEqual(cara.x);
  });
});

describe('verificarPlan', () => {
  it('cámara: un tramo sin clip de cámara es un error (el presentador no sale)', () => {
    const {plan} = montar(toma({plano: 'camara'}));
    plan.segmentos[0].clips.camara = {...plan.segmentos[0].clips.camara!, desde: 60, duracion: plan.segmentos[0].duracion - 60};
    const e = errores(plan);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({regla: 'camara', t_s: 0, dura_s: 2});
  });

  it('solape: dos piezas en el hueco a la vez (como el glosario sobre la slide de la prueba)', () => {
    const {plan} = montar(toma({piezas: [SLIDE, GLOSARIO]}));
    const s = plan.segmentos[0];
    // Se deshace el reparto: la slide entera y el glosario encima.
    const slide = s.piezas.find((p) => p.id === 2)!;
    slide.duracion = s.piezas.find((p) => p.id === '2~2')!.desde + s.piezas.find((p) => p.id === '2~2')!.duracion - slide.desde;
    s.piezas = s.piezas.filter((p) => p.id !== '2~2');
    const e = errores(plan);
    expect(e.some((i) => i.regla === 'solape' && i.mensaje.includes('slide 2') && i.mensaje.includes('glosario 3'))).toBe(true);
  });

  it('solape: un glosario grande mientras el plano es pantalla (se pintaría encima de la captura)', () => {
    const {plan} = montar(
      toma({piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'uno dos', duracion_s: 6}), GLOSARIO]}),
    );
    const g = plan.segmentos[0].piezas.find((p) => p.id === 3)!;
    g.composicion = 'dividido';
    expect(errores(plan).some((i) => i.regla === 'solape' && i.mensaje.includes('glosario 3 (dividido)'))).toBe(true);
  });

  it('fuera: una tarjeta que se sale del cuadro', () => {
    const {plan} = montar(toma({piezas: [SLIDE]}));
    const raro = resolverTema({tipografia: {familia: 'Poppins'}, planos: {dividido: {tarjeta: [0.7, 0.1, 0.4, 0.8]}}});
    const e = verificarPlan(plan, raro).filter((i) => i.nivel === 'error');
    expect(e.some((i) => i.regla === 'fuera' && i.mensaje.includes('tarjeta'))).toBe(true);
  });

  it('tapar: lo que pide el clip está tapado todo el rato, también con la captura quieta al salir; si falta, error', () => {
    const t = toma({
      piezas: [
        pieza({
          id: 1,
          clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 20, tapar: [{que: 'correo', region: [0.1, 0.1, 0.2, 0.05]}, {que: 'token', region: [0.5, 0.5, 0.2, 0.05], desde: 3, hasta: 7.3}]},
          entra_en_frase: 'uno dos',
          duracion_s: 5,
        }),
      ],
    });
    const {plan, hoja} = montar(t);
    expect(errores(plan, hoja)).toEqual([]);
    // Sin la región del correo: se ve desde que entra la pieza hasta que la captura se desvanece.
    const s = plan.segmentos[0];
    s.tapar = s.tapar!.filter((x) => x.region[0] !== 0.1);
    const e = errores(plan, hoja);
    expect(e).toHaveLength(1);
    expect(e[0].regla).toBe('tapar');
    const p = s.piezas[0];
    expect(e[0].dura_s).toBeGreaterThan(p.duracion / FPS);
  });

  it('la tarjeta de cada plano no se sale y el plan del ejemplo pasa limpio', () => {
    for (const c of ['dividido', 'pantalla'] as const) {
      const r = tarjetaDe(c, 'abajo-derecha', tema);
      expect(r.x + r.w).toBeLessThanOrEqual(1920);
    }
    const {plan, hoja} = montar(toma({piezas: [SLIDE, GLOSARIO, pieza({id: 4, texto: 'Corto, sí · pero con criterio', entra_en_frase: 'tres cuatro cinco seis', duracion_s: 4})]}));
    expect(errores(plan, hoja)).toEqual([]);
  });
});
