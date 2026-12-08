// Plano «sin_presentador» (pantalla a todo el cuadro, sin presentador): vídeo entero sin presentador (uso 1), tramos en
// sin_presentador dentro de un vídeo con presentador (uso 2) y la regla automática de los zooms juntos.
import {describe, expect, it} from 'vitest';
import {construirPlan} from '../plan/construir';
import type {EntradaToma, Montaje, PiezaMontaje, Plan, Segmento, Tiempos, TomaMontaje} from '../plan/tipos';
import {areaCapturaEn, disponer, opacidadPantalla, piezasDePantalla, tarjetasDurante, tramosDe} from './cajas';
import {ENCOGE_FUNDIDO, estadoEn, seVe, tarjetaEn} from './encuadre';
import {avisosTema, opcionesPlanDelTema, resolverTema} from './tema';
import type {TemaProyecto} from './tema';
import {verificarPlan} from './verificar';

const FPS = 30;
const tema = resolverTema({tipografia: {familia: 'Poppins'}});
const T = tema.planos.transicion;

const FRASES = ['uno dos', 'tres cuatro', 'cinco seis', 'siete ocho', 'nueve diez', 'once doce', 'trece catorce'];
/** Siete frases de 2 s (de 1 a 15 s) en una toma de 16 s. */
const tiempos: Tiempos = {
  duracion_s: 16,
  voz: {inicio: 1, fin: 15},
  frases: FRASES.map((texto, i) => ({i, texto, inicio: 1 + 2 * i, fin: 2.8 + 2 * i})),
};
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
const toma = (t: Partial<TomaMontaje> = {}): TomaMontaje => ({n: 1, plano: 'camara', texto: FRASES, piezas: [], ...t});
const SRC = 'proyecto/recursos/v/clip.mov';
const conCamara = (n = 1): EntradaToma => ({
  n,
  tiempos,
  ficha: {toma: n, pistas: {camara: {fichero: 'camara.mov', inicio_s: 0}, pantalla: {fichero: 'pantalla.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: 'tomas/c.mov', pantalla: 'tomas/p.mov', voz: 'tomas/v.wav'},
  recursos: {'1': SRC, '2': SRC, '3': SRC},
  medios: {[SRC]: {ancho: 1920, alto: 1080, duracion_s: 40}},
});
/** Grabada solo con voz y pantalla: sin cámara. */
const sinCamara = (n = 1): EntradaToma => ({
  ...conCamara(n),
  ficha: {toma: n, pistas: {pantalla: {fichero: 'pantalla.mov', inicio_s: 0}, voz: {fichero: 'voz.wav', inicio_s: 0}}},
  clips: {camara: null, pantalla: 'tomas/p.mov', voz: 'tomas/v.wav'},
});
const incidencias = (plan: Plan, hoja: Montaje) => verificarPlan(plan, tema, {hoja});
const errores = (plan: Plan, hoja: Montaje) => incidencias(plan, hoja).filter((i) => i.nivel === 'error');
const fotogramas = (s: Segmento) => Array.from({length: s.duracion}, (_, f) => f);
const CUADRO = {x: 0, y: 0, w: 1920, h: 1080};

const SLIDE = pieza({id: 4, tipo: 'slide', texto: 'Tres ideas\nuna\ndos', entra_en_frase: 'cinco seis', duracion_s: 3});
const DATO = pieza({id: 5, tipo: 'slide', texto: 'El dato\n49 % · no ha empezado', entra_en_frase: 'nueve diez', duracion_s: 3, plano: 'dividido'});
const ROTULO = pieza({id: 6, texto: 'Un rótulo', entra_en_frase: 'tres cuatro', duracion_s: 2});

describe('uso 1: vídeo entero sin presentador', () => {
  const hoja: Montaje = {
    presentador: false,
    tomas: [
      toma({piezas: [SLIDE, DATO, ROTULO, pieza({id: 7, tipo: 'slide', texto: 'A cámara\nforzada', entra_en_frase: 'once doce', duracion_s: 2, plano: 'camara'})]}),
      toma({n: 2, plano: 'demo', piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'tres cuatro', duracion_s: 4})]}),
    ],
  };
  const plan = construirPlan(hoja, [sinCamara(1), sinCamara(2)], {fps: FPS, maqueta: false});

  it('tomas solo con voz + pantalla montan sin maqueta', () => {
    expect(plan.maqueta).toBe(false);
    expect(plan.presentador).toBe(false);
    expect(plan.segmentos.every((s) => s.sin_presentador)).toBe(true);
  });

  it('todo va en sin_presentador: también la toma de cámara y las piezas forzadas a cámara o dividido', () => {
    for (const s of plan.segmentos) {
      expect(tramosDe(s).every((t) => t.composicion === 'sin_presentador')).toBe(true);
      for (const p of s.piezas) expect([null, 'sin_presentador']).toContain(p.composicion ?? null);
    }
    const [s1] = plan.segmentos;
    expect(s1.piezas.find((p) => p.id === 7)!.composicion).toBe('sin_presentador');
    expect(s1.piezas.find((p) => p.id === 6)!.composicion).toBeNull(); // el rótulo va encima, como siempre
  });

  it('sin tarjeta en ningún fotograma y la captura ocupa el cuadro entero', () => {
    for (const s of plan.segmentos) {
      const tramos = tramosDe(s);
      for (const f of fotogramas(s)) expect(seVe(tarjetaEn(estadoEn(f, tramos, T), tema))).toBe(0);
      expect(areaCapturaEn(s, 0, tema)).toEqual(CUADRO);
      // Ni la tarjeta aparta rótulos ni avisos.
      expect(tarjetasDurante(s, 0, s.duracion, tema)).toEqual([]);
    }
    const s2 = plan.segmentos[1];
    expect(piezasDePantalla(s2).map((p) => p.id)).toEqual([1]);
    const clip = s2.piezas.find((p) => p.id === 1)!;
    expect(opacidadPantalla(s2, clip.desde + 2, tema)).toBe(1);
  });

  it('la slide va en el hueco de todo el cuadro (con los márgenes del tema); la de datos, como dato', () => {
    const s = plan.segmentos[0];
    const d = disponer(s, tema, 'v');
    const h = d.huecos.get(s.piezas.find((p) => p.id === 4)!)!;
    expect(h.area.x).toBe(tema.margen.x);
    expect(h.area.w).toBe(1920 - 2 * tema.margen.x);
  });

  it('la verificación no anota la cámara ni el presentador tapado', () => {
    const inc = incidencias(plan, hoja);
    expect(inc.filter((i) => i.regla === 'camara')).toEqual([]);
    expect(inc.filter((i) => i.nivel === 'error')).toEqual([]);
  });

  it('el tema puede decirlo (presentador: false) y la hoja manda sobre el tema', () => {
    const sinHoja: Montaje = {tomas: hoja.tomas};
    const delTema = construirPlan(sinHoja, [sinCamara(1), sinCamara(2)], {fps: FPS, ...opcionesPlanDelTema({presentador: false})});
    expect(delTema.presentador).toBe(false);
    const manda = construirPlan({...sinHoja, presentador: true}, [conCamara(1), conCamara(2)], {fps: FPS, presentador: false});
    expect(manda.presentador).toBeUndefined();
    expect(manda.segmentos[0].sin_presentador).toBeUndefined();
  });

  it('toma solo con voz (sin pantalla): no es maqueta y donde no hay pieza va la animática, sin errores', () => {
    const soloVoz: EntradaToma = {...sinCamara(1), ficha: {toma: 1, pistas: {voz: {fichero: 'voz.wav', inicio_s: 0}}}, clips: {voz: 'tomas/v.wav'}};
    const h: Montaje = {presentador: false, tomas: [toma({piezas: [SLIDE]})]};
    const p = construirPlan(h, [soloVoz], {fps: FPS, maqueta: false});
    expect(p.maqueta).toBe(false);
    expect(errores(p, h)).toEqual([]);
  });
});

describe('uso 2: tramos en sin_presentador dentro de un vídeo con presentador', () => {
  it('cambios_plano a sin_presentador: la tarjeta sale con un fundido (encoge poco, sin zoom) y la captura crece hasta el cuadro', () => {
    const hoja: Montaje = {tomas: [toma({plano: 'pantalla', cambios_plano: [{tras_frase: 'tres cuatro', plano: 'sin_presentador'}, {tras_frase: 'nueve diez', plano: 'pantalla'}]})]};
    const plan = construirPlan(hoja, [conCamara()], {fps: FPS, maqueta: false, transicion: T});
    const s = plan.segmentos[0];
    expect(s.fondo.map((t) => t.sin_presentador ?? false)).toEqual([false, true, false]);
    expect(tramosDe(s).map((t) => t.composicion)).toEqual(['pantalla', 'sin_presentador', 'pantalla']);
    const entra = tramosDe(s)[1].desde;
    const tramos = tramosDe(s);
    const antes = tarjetaEn(estadoEn(entra - 1, tramos, T), tema);
    let previa = 1;
    for (let f = entra; f < entra + T; f++) {
      const t = tarjetaEn(estadoEn(f, tramos, T), tema);
      expect(seVe(t)).toBeLessThanOrEqual(previa);
      previa = seVe(t);
      // Encoge como mucho un 6 % sobre su sitio: no se va a otra esquina ni crece.
      expect(t.w).toBeGreaterThanOrEqual(antes.w * ENCOGE_FUNDIDO - 1e-6);
      expect(t.x + t.w / 2).toBeCloseTo(antes.x + antes.w / 2, 5);
    }
    expect(seVe(tarjetaEn(estadoEn(entra + T, tramos, T), tema))).toBe(0);
    // La captura pasa del margen del plano pantalla al cuadro entero, sin saltos.
    expect(areaCapturaEn(s, entra - 1, tema).x).toBe(tema.planos.pantalla.margen);
    expect(areaCapturaEn(s, entra + T, tema)).toEqual(CUADRO);
    for (let f = entra; f < entra + T; f++) {
      const a = areaCapturaEn(s, f - 1, tema).x;
      const b = areaCapturaEn(s, f, tema).x;
      expect(b).toBeLessThanOrEqual(a);
      expect(a - b).toBeLessThan(10);
    }
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('de la cámara a sin_presentador: fundido encadenado (la captura entra mientras la tarjeta sale), nunca queda el fondo vacío', () => {
    const hoja: Montaje = {tomas: [toma({cambios_plano: [{tras_frase: 'tres cuatro', plano: 'sin_presentador'}, {tras_frase: 'nueve diez', plano: 'camara'}]})]};
    const plan = construirPlan(hoja, [conCamara()], {fps: FPS, maqueta: false, transicion: T});
    const s = plan.segmentos[0];
    const tramos = tramosDe(s);
    expect(tramos.map((t) => t.composicion)).toEqual(['camara', 'sin_presentador', 'camara']);
    for (const k of [1, 2]) {
      for (let f = tramos[k].desde - 1; f <= tramos[k].desde + T; f++) {
        const tarjeta = seVe(tarjetaEn(estadoEn(f, tramos, T), tema));
        expect(tarjeta + opacidadPantalla(s, f, tema)).toBeCloseTo(1, 5);
      }
    }
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('pieza.plano sin_presentador: la captura de la pieza va a todo el cuadro, sin tarjeta, y vuelve la cámara después', () => {
    const hoja: Montaje = {tomas: [toma({piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'cinco seis', duracion_s: 4, plano: 'sin_presentador'})]})]};
    const plan = construirPlan(hoja, [conCamara()], {fps: FPS, maqueta: false, transicion: T});
    const s = plan.segmentos[0];
    const p = s.piezas[0];
    expect(p.composicion).toBe('sin_presentador');
    expect(tramosDe(s).map((t) => t.composicion)).toEqual(['camara', 'sin_presentador', 'camara']);
    expect(piezasDePantalla(s)).toEqual([p]);
    const tramos = tramosDe(s);
    expect(seVe(tarjetaEn(estadoEn(p.desde + 5, tramos, T), tema))).toBe(0);
    expect(areaCapturaEn(s, p.desde + 5, tema)).toEqual(CUADRO);
    expect(opacidadPantalla(s, p.desde + tema.tiempo.entrada, tema)).toBe(1);
    expect(errores(plan, hoja)).toEqual([]);
  });
});

describe('regla automática: sin_presentador si los zooms van muy juntos', () => {
  // Dos capturas cortas seguidas con una slide en medio: cámara → pantalla → dividido → pantalla → cámara.
  const hoja: Montaje = {
    tomas: [
      toma({
        piezas: [
          pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'tres cuatro', duracion_s: 1.5}),
          pieza({id: 4, tipo: 'slide', texto: 'Entre medias\nuna idea', entra_en_frase: 'cinco seis', duracion_s: 1.5}),
          pieza({id: 2, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'siete ocho', duracion_s: 1.5}),
        ],
      }),
    ],
  };
  const montar = (n?: number | null) => construirPlan(hoja, [conCamara()], {fps: FPS, maqueta: false, transicion: T, sin_presentador_si_zooms_juntos_s: n});

  it('apagada (null o 0): cada pieza va en su plano, con sus zooms', () => {
    const base = montar(null);
    expect(montar(0)).toEqual(base);
    expect(tramosDe(base.segmentos[0]).map((t) => t.composicion)).toEqual(['camara', 'pantalla', 'camara', 'dividido', 'camara', 'pantalla', 'camara']);
  });

  it('por defecto va encendida a 2,5 s (sin la opción, igual que con 2,5); el tema la apaga con null', () => {
    expect(montar(undefined)).toEqual(montar(2.5));
    expect(montar(undefined)).not.toEqual(montar(null));
    expect(resolverTema(null).transiciones.sin_presentador_si_zooms_juntos_s).toBe(2.5);
    expect(resolverTema({}).transiciones.sin_presentador_si_zooms_juntos_s).toBe(2.5);
    expect(resolverTema({transiciones: {sin_presentador_si_zooms_juntos_s: null}}).transiciones.sin_presentador_si_zooms_juntos_s).toBeNull();
    expect(opcionesPlanDelTema(null)).toEqual({sin_presentador_si_zooms_juntos_s: 2.5});
    expect(opcionesPlanDelTema({})).toEqual({sin_presentador_si_zooms_juntos_s: 2.5});
    expect(opcionesPlanDelTema({transiciones: {sin_presentador_si_zooms_juntos_s: null}})).toEqual({sin_presentador_si_zooms_juntos_s: null});
    expect(opcionesPlanDelTema({transiciones: {sin_presentador_si_zooms_juntos_s: 0}})).toEqual({sin_presentador_si_zooms_juntos_s: null});
    expect(opcionesPlanDelTema({presentador: false, transiciones: {sin_presentador_si_zooms_juntos_s: 4}})).toEqual({presentador: false, sin_presentador_si_zooms_juntos_s: 4});
  });

  it('encendida: los cambios a menos de N s van en sin_presentador (la tarjeta sale una vez y vuelve al final)', () => {
    const plan = montar(2.5);
    const s = plan.segmentos[0];
    const comp = tramosDe(s).map((t) => t.composicion);
    expect(comp[0]).toBe('camara');
    expect(comp[comp.length - 1]).toBe('camara');
    expect(comp).not.toContain('pantalla');
    expect(comp).not.toContain('dividido');
    expect(s.piezas.filter((p) => p.composicion).every((p) => p.composicion === 'sin_presentador')).toBe(true);
    expect(s.notas.some((n) => n.includes('cambios de plano muy seguidos'))).toBe(true);
    expect(errores(plan, hoja)).toEqual([]);
  });

  it('encendida con un umbral más corto que la separación: no cambia nada', () => {
    expect(montar(0.5)).toEqual(montar(null));
  });
});

describe('nombre antiguo «completa»: se acepta como alias, con aviso', () => {
  it('en la hoja: toma.plano, cambios_plano[].plano y pieza.plano', () => {
    const nueva: Montaje = {tomas: [toma({cambios_plano: [{tras_frase: 'tres cuatro', plano: 'sin_presentador'}, {tras_frase: 'nueve diez', plano: 'camara'}]})]};
    const vieja: Montaje = {tomas: [toma({cambios_plano: [{tras_frase: 'tres cuatro', plano: 'completa'}, {tras_frase: 'nueve diez', plano: 'camara'}]})]};
    const a = construirPlan(nueva, [conCamara()], {fps: FPS, maqueta: false}).segmentos[0];
    const b = construirPlan(vieja, [conCamara()], {fps: FPS, maqueta: false}).segmentos[0];
    expect(b.composicion).toEqual(a.composicion);
    expect(b.fondo).toEqual(a.fondo);
    expect(b.notas.filter((n) => !a.notas.includes(n))).toEqual(['cambios_plano[0].plano «completa» ahora se llama «sin_presentador» (se acepta el nombre antiguo)']);

    const conPieza = (plano: string): Montaje => ({
      tomas: [toma({plano: plano === 'completa' ? 'completa' : 'sin_presentador', piezas: [pieza({id: 1, clip: {fichero: 'recursos/v/clip.mov', desde: 0, hasta: 8}, entra_en_frase: 'cinco seis', duracion_s: 4, plano})]})],
    });
    const c = construirPlan(conPieza('sin_presentador'), [conCamara()], {fps: FPS, maqueta: false}).segmentos[0];
    const d = construirPlan(conPieza('completa'), [conCamara()], {fps: FPS, maqueta: false}).segmentos[0];
    expect(d.piezas[0].composicion).toBe('sin_presentador');
    expect(d.composicion).toEqual(c.composicion);
    expect(d.notas.filter((n) => n.includes('«completa»'))).toEqual([
      'plano «completa» ahora se llama «sin_presentador» (se acepta el nombre antiguo)',
      'pieza 1: plano «completa» ahora se llama «sin_presentador» (se acepta el nombre antiguo)',
    ]);
  });

  it('en el tema: planos.completa, montador.planos.completa y transiciones.completa_si_zooms_juntos_s', () => {
    const viejo: TemaProyecto = {planos: {completa: {margen: 24}}, transiciones: {completa_si_zooms_juntos_s: null}};
    expect(resolverTema(viejo).planos.sin_presentador.margen).toBe(24);
    expect(resolverTema({montador: {planos: {completa: {margen: 12}}}} as never).planos.sin_presentador.margen).toBe(12);
    expect(resolverTema(viejo).transiciones.sin_presentador_si_zooms_juntos_s).toBeNull();
    expect(opcionesPlanDelTema(viejo)).toEqual({sin_presentador_si_zooms_juntos_s: null});
    expect(opcionesPlanDelTema({transiciones: {completa_si_zooms_juntos_s: 3}})).toEqual({sin_presentador_si_zooms_juntos_s: 3});
    // El nombre nuevo manda si vienen los dos.
    expect(opcionesPlanDelTema({transiciones: {completa_si_zooms_juntos_s: 3, sin_presentador_si_zooms_juntos_s: 1}})).toEqual({sin_presentador_si_zooms_juntos_s: 1});
    expect(avisosTema(viejo)).toHaveLength(2);
    expect(avisosTema({planos: {sin_presentador: {margen: 0}}})).toEqual([]);
  });
});
