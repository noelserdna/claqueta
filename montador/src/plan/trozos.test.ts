import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {descubrir} from '../cli/descubrir';
import {trozosDePista} from '../escenas/Pantalla';
import {construirPlan, ZOOM_CORTE} from './construir';
import {AIRE_ANTES_S, AIRE_DESPUES_S, componerTrozos, parteEn} from './trozos';
import type {Montaje, PiezaMontaje, Tiempos, TomaMontaje} from './tipos';
import type {TrozoGrabado} from './trozos';

// Una toma de 6 frases grabada en 3 trozos de 2 frases. Cada trozo: 8 s de voz.wav, voz de 1 a 7 s.
const TEXTO = ['uno a', 'uno b', 'dos a', 'dos b', 'tres a', 'tres b'];
const tiemposTrozo = (k: number): Tiempos => ({
  toma: 4,
  duracion_s: 8,
  veredicto: k === 2 ? 'revisar' : 'ok',
  voz: {inicio: 1, fin: 7},
  frases: [0, 1].map((i) => ({
    i,
    texto: TEXTO[(k - 1) * 2 + i],
    inicio: 1 + i * 3,
    fin: 3.5 + i * 3,
    palabras: TEXTO[(k - 1) * 2 + i].split(' ').map((w, j) => ({w, inicio: 1 + i * 3 + j, fin: 1.8 + i * 3 + j})),
  })),
});
const trozo = (k: number): TrozoGrabado => ({
  k,
  carpeta: `tomas/toma-04/trozo-${k}/intento-1`,
  ficha: {
    toma: 4,
    texto: TEXTO.slice((k - 1) * 2, k * 2),
    duracion_s: 8,
    trozo: {k, de: 3, reparto: 'r1', frases: [(k - 1) * 2, k * 2]},
    // La cámara arranca 0,1 s antes que la voz en cada trozo.
    pistas: {camara: {fichero: 'camara.mov', inicio_s: 0, fps: 30, ancho: 3840, alto: 2160}, voz: {fichero: 'voz.wav', inicio_s: 0.1}},
  },
  tiempos: tiemposTrozo(k),
});

describe('componer una toma grabada por trozos', () => {
  const c = componerTrozos(4, [trozo(1), trozo(2), trozo(3)]);
  // Trozo 1: de 0 a 7,3 s (todo lo de delante, aire detrás). Trozo 2: de 0,75 a 7,3 (6,55 s). Trozo 3: de 0,75 al final.
  const o2 = 7 + AIRE_DESPUES_S;
  const o3 = o2 + (7 + AIRE_DESPUES_S) - (1 - AIRE_ANTES_S);

  it('une las frases en orden, con los tiempos desplazados', () => {
    expect(c.tiempos.frases.map((f) => f.i)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(c.tiempos.frases.map((f) => f.texto)).toEqual(TEXTO);
    expect(c.cortes).toEqual([o2, o3].map((x) => Math.round(x * 1000) / 1000));
    expect(c.tiempos.frases[2].inicio).toBeCloseTo(o2 + AIRE_ANTES_S);
    expect(c.tiempos.frases[5].palabras![1].inicio).toBeCloseTo(o3 + AIRE_ANTES_S + 3 + 1);
    expect(c.tiempos.voz.inicio).toBe(1);
    expect(c.tiempos.voz.fin).toBeCloseTo(o3 + AIRE_ANTES_S + 6);
    expect(c.tiempos.veredicto).toBe('revisar');
  });

  it('cada pista es una sucesión de ficheros, sincronizada con su voz', () => {
    const cam = c.partes.camara!;
    const voz = c.partes.voz!;
    expect(cam.map((p) => p.src)).toEqual([1, 2, 3].map((k) => `tomas/toma-04/trozo-${k}/intento-1/camara.mov`));
    // Palabra «dos» (trozo 2, frase 0, palabra 0) a 1 s de su voz.wav: misma hora en la cámara del trozo 2 + 0,1 s.
    const t = c.tiempos.frases[2].palabras![0].inicio;
    const pc = parteEn(cam, t);
    const pv = parteEn(voz, t);
    expect(pc.src).toContain('trozo-2');
    expect(t + pv.desfase_s).toBeCloseTo(1);
    expect(t + pc.desfase_s).toBeCloseTo(1.1);
    // Sin huecos ni solapes.
    for (let j = 1; j < cam.length; j++) expect(cam[j].desde_s).toBe(cam[j - 1].hasta_s);
    expect(c.ficha.pistas?.camara?.inicio_s).toBe(0);
  });
});

const pieza = (p: Partial<PiezaMontaje> & {id: number}): PiezaMontaje => ({
  tipo: 'rotulo_inferior', entra_en_frase: null, texto: 'texto', duracion_s: 2, glosario_n: null, montaje: '', recurso: null, ...p,
});
const tomaHoja = (t: Partial<TomaMontaje> = {}): TomaMontaje => ({n: 4, bloque: 'B', plano: 'camara', texto: TEXTO, piezas: [], ...t});

describe('plan de una toma compuesta', () => {
  const c = componerTrozos(4, [trozo(1), trozo(2), trozo(3)]);
  const entrada = {n: 4, tiempos: c.tiempos, ficha: c.ficha, clips: c.clips, partes: c.partes, cortes: c.cortes};

  it('las piezas ancladas a palabras de un trozo caen en su sitio', () => {
    const plan = construirPlan({tomas: [tomaHoja({piezas: [pieza({id: 1, entra_en_frase: 'tres a'})]})]}, [entrada], {margen_antes_s: 0.5, margen_despues_s: 0.5});
    const [s] = plan.segmentos;
    const p = s.piezas.find((x) => x.id === 1)!;
    expect(p.desde).toBe(s.frases[4].desde);
    // Recorte de 0,5 s a la toma: la frase 4 empieza en (o3 + 0,25) − 0,5 s del segmento.
    expect(p.desde).toBe(Math.round((c.tiempos.frases[4].inicio - 0.5) * 30));
    expect(s.clips.camara?.partes).toHaveLength(3);
    expect(s.clips.voz?.partes).toHaveLength(3);
  });

  it('sin cambio de plano cerca, el corte va con zoom (y vuelve en el siguiente)', () => {
    const plan = construirPlan({tomas: [tomaHoja()]}, [entrada], {margen_antes_s: 0.5, margen_despues_s: 0.5});
    const [s] = plan.segmentos;
    expect(s.cortes?.map((x) => x.disimulo)).toEqual(['zoom', 'zoom']);
    expect(s.clips.camara!.partes!.map((p) => p.escala)).toEqual([1, ZOOM_CORTE, 1]);
    expect(s.notas.some((n) => /grabada en 3 trozos/.test(n))).toBe(true);
  });

  it('si entra una pieza que mueve al presentador justo después, el cambio coincide con el corte', () => {
    // Una slide que entra con «dos b» (≈ 3,25 s después del corte 1) no está cerca; otra con «dos a» (0,25 s después) sí.
    const hoja = tomaHoja({piezas: [pieza({id: 1, tipo: 'slide', texto: 'Una slide', entra_en_frase: 'dos a', duracion_s: 3})]});
    const plan = construirPlan({tomas: [hoja]}, [entrada], {margen_antes_s: 0.5, margen_despues_s: 0.5});
    const [s] = plan.segmentos;
    expect(s.cortes![0].disimulo).toBe('plano');
    const corte = s.cortes![0].desde;
    const cambio = s.composicion!.find((t, k) => k > 0 && t.desde <= corte && corte - t.desde <= 12);
    expect(cambio).toBeTruthy();
    expect(s.clips.camara!.partes![1].escala).toBe(1);
  });

  it('cada fichero suena y se ve en su tramo, también con un tramo acelerado', () => {
    const plan = construirPlan({tomas: [tomaHoja()]}, [entrada], {margen_antes_s: 0.5, margen_despues_s: 0.5});
    const [s] = plan.segmentos;
    const cam = trozosDePista(s.clips.camara!, s.ritmo, 30);
    expect(cam.map((t) => t.src.split('/')[2])).toEqual(['trozo-1', 'trozo-2', 'trozo-3']);
    for (let j = 1; j < cam.length; j++) expect(cam[j].desde).toBe(cam[j - 1].desde + cam[j - 1].duracion);
    // Primer fotograma del trozo 2: segundo (a2 = 0,75) de su voz + 0,1 s de desfase de la cámara.
    const t2 = s.ritmo![0].origen_s + (cam[1].desde - s.ritmo![0].desde) / 30;
    expect(t2 - c.cortes[0]).toBeGreaterThanOrEqual(0);
    expect(t2 - c.cortes[0]).toBeLessThan(1 / 30);
    expect(Math.abs(cam[1].saltar - (t2 - c.cortes[0] + 1 - AIRE_ANTES_S + 0.1) * 30)).toBeLessThanOrEqual(0.5);
    const voz = trozosDePista(s.clips.voz!, s.ritmo, 30, true);
    expect(voz.map((t) => [t.entra, t.sale])).toEqual([[false, true], [true, true], [true, false]]);
    // Con un tramo acelerado que cruza el corte, los ficheros siguen en su sitio.
    const ritmo = [
      {desde: 0, duracion: 150, origen_s: 0.5, factor: 1},
      {desde: 150, duracion: 30, origen_s: 5.5, factor: 4},
      {desde: 180, duracion: 400, origen_s: 9.5, factor: 1},
    ];
    const r = trozosDePista({...s.clips.camara!, desde: 0, duracion: 580}, ritmo, 30);
    expect(r.filter((t) => t.factor === 4).map((t) => t.src.split('/')[2])).toEqual(['trozo-1', 'trozo-2']);
  });
});

describe('descubrir en disco', () => {
  it('compone la toma por trozos y manda sobre una toma entera más antigua', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'claqueta-trozos-'));
    try {
      const tomas = join(raiz, 'tomas', 'v');
      const hecho = join(raiz, 'hecho', 'v');
      const escribir = (f: string, d: unknown) => {
        mkdirSync(join(f, '..'), {recursive: true});
        writeFileSync(f, JSON.stringify(d));
      };
      escribir(join(tomas, 'toma-04', 'intento-1', 'toma.json'), {toma: 4, intento: 1, estado: 'buena', texto: TEXTO, pistas: {}});
      escribir(join(hecho, 'toma-04-intento-1', 'tiempos.json'), {duracion_s: 1, voz: {inicio: 0, fin: 1}, frases: []});
      for (const k of [1, 2, 3]) {
        const t = trozo(k);
        escribir(join(tomas, 'toma-04', `trozo-${k}`, 'intento-1', 'toma.json'), {...t.ficha, estado: 'buena', inicio_reloj: `2026-12-06T10:0${k}:00`});
        writeFileSync(join(tomas, 'toma-04', `trozo-${k}`, 'intento-1', 'camara.mov'), '');
        escribir(join(hecho, `toma-04-trozo-${k}-intento-1`, 'tiempos.json'), t.tiempos);
      }
      const montaje: Montaje = {tomas: [tomaHoja()]};
      const h = descubrir(montaje, 'v', tomas, hecho, raiz);
      const [e] = h.entradas;
      expect(e.partes?.camara).toHaveLength(3);
      expect(e.tiempos?.frases).toHaveLength(6);
      expect(e.cortes).toHaveLength(2);
      // Si falta un trozo bueno, vale la toma entera de antes y se avisa.
      rmSync(join(tomas, 'toma-04', 'trozo-3'), {recursive: true});
      const h2 = descubrir(montaje, 'v', tomas, hecho, raiz);
      expect(h2.entradas[0].partes).toBeUndefined();
      expect(h2.entradas[0].ficha?.intento).toBe(1);
      expect(h2.avisos.some((a) => /2 de 3 buenos/.test(a))).toBe(true);
    } finally {
      rmSync(raiz, {recursive: true, force: true});
    }
  });
});

describe('corte de pausa que adelanta un cambio de plano', () => {
  it('la slide que salía con el cambio sale con él: no queda bajo la tarjeta en movimiento', async () => {
    const {disimularCortes} = await import('./construir');
    // dividido (slide 9.6, 772→1222) y luego cámara; corte de pausa en 1208: el cambio se adelanta a 1202.
    const composicion = [
      {desde: 0, duracion: 772, composicion: 'pantalla' as const, pieza: null, esquina: 'abajo-derecha' as const},
      {desde: 772, duracion: 450, composicion: 'dividido' as const, pieza: '9.6', esquina: 'abajo-derecha' as const},
      {desde: 1222, duracion: 258, composicion: 'camara' as const, pieza: null, esquina: 'abajo-derecha' as const},
    ];
    const slide = {desde: 772, duracion: 450, composicion: 'dividido' as const};
    const rotulo = {desde: 1100, duracion: 200, composicion: null};
    const cortes = disimularCortes([], (t) => Math.round(t * 30), 0, 1480, composicion, null, 18, 30, [1208 / 30], [slide, rotulo]);
    expect(cortes).toEqual([{desde: 1208, disimulo: 'plano', por: 'pausa'}]);
    expect(composicion[2].desde).toBe(1202);
    expect(slide.desde + slide.duracion).toBe(1202);
    expect(rotulo.duracion).toBe(200);
  });
});
