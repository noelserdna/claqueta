import {describe, expect, it} from 'vitest';
import {contraste, css, fondoDeMarca, resolverTema, TEMA_POR_DEFECTO} from './tema';
import type {TemaProyecto} from './tema';

const proyecto: TemaProyecto = {
  nombre: 'Marca de prueba',
  modo: 'oscuro',
  color: {degradado: ['#00AA55', '#0088CC'], gris_codigo: '#333333'},
  papel: {
    oscuro: {fondo: '#101010', texto: '#F0F0F0', titulo: '#FFFFFF', h2: '#00AA55', enlace: '#0088CC', codigo_fondo: '#333333'},
    claro: {fondo: '#FAFAFA', texto: '#000000', h2: '#112266'},
  },
  nodos: [{nombre: 'ambar', fondo: '#4C3B2E', borde: '#D8B571'}],
  tipografia: {
    familia: 'Poppins',
    tracking_em: -0.015,
    escala_video: 2,
    estilos_web_px: {h1: {tam: 30, peso: 600, interlineado: 1.15}, parrafo: {tam: 15, peso: 400, interlineado: 1.6}, eyebrow: {tam: 12, peso: 600, mayusculas: true}},
  },
};

describe('resolverTema', () => {
  it('sin tema.json, el tema por defecto', () => {
    expect(resolverTema(null)).toBe(TEMA_POR_DEFECTO);
  });

  it('aplica colores del modo, degradado, tipografía y escala de vídeo', () => {
    const t = resolverTema(proyecto);
    expect(t.color.fondo).toBe('#101010');
    expect(t.color.maqueta.fondo).toBe('#101010');
    expect(t.color.tinta).toBe('#F0F0F0');
    expect(t.color.acento).toBe('#00AA55');
    expect(t.color.codigo).toBe('#333333');
    expect(t.color.aviso.borde).toBe('#D8B571');
    expect(fondoDeMarca(t)).toBe('linear-gradient(90deg, #00AA55, #0088CC)');
    expect(t.tipografia.familia.startsWith("'Poppins', ")).toBe(true);
    expect(t.estilo.h1).toMatchObject({tam: 60, peso: 600, interlineado: 1.15});
    expect(t.estilo.parrafo.tam).toBe(30);
    expect(t.estilo.parrafo.interlineado).toBe(1.4); // el 1,6 de web se recorta
    expect(t.estilo.h3).toEqual(TEMA_POR_DEFECTO.estilo.h3); // lo que no se dice, por defecto
    expect(css(t, 'eyebrow')).toMatchObject({fontSize: 24, textTransform: 'uppercase'});
  });

  it('modo claro usa su papel', () => {
    const t = resolverTema({...proyecto, modo: 'claro'});
    expect(t.color.fondo).toBe('#FAFAFA');
    expect(t.color.acento).toBe('#112266');
    expect(t.color.sobreAcento).toBe('#FFFFFF');
  });

  it('el texto sobre acento y degradado se lee (contraste ≥ 4,5)', () => {
    for (const t of [resolverTema(proyecto), resolverTema({...proyecto, modo: 'claro'}), TEMA_POR_DEFECTO]) {
      expect(contraste(t.color.acento, t.color.sobreAcento)).toBeGreaterThanOrEqual(4.5);
      expect(contraste(t.color.papel, t.color.tinta)).toBeGreaterThanOrEqual(7);
      expect(contraste(t.color.codigo, t.color.sobreCodigo)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('«montador» ajusta cualquier trozo del tema ya resuelto', () => {
    const t = resolverTema({...proyecto, montador: {camara: {diametro: 360}, radio: {placa: 4}}});
    expect(t.camara).toEqual({...TEMA_POR_DEFECTO.camara, diametro: 360});
    expect(t.radio.placa).toBe(4);
  });

  it('sin degradado, la marca es el color de énfasis', () => {
    expect(fondoDeMarca(TEMA_POR_DEFECTO)).toBe(TEMA_POR_DEFECTO.color.acento);
  });
});

describe('planos.pantalla.reservar_tarjeta', () => {
  it('la captura deja la columna de la tarjeta y la tarjeta solo va a la derecha', async () => {
    const {areaCapturaDe, tarjetaDe} = await import('./encuadre');
    const tema = resolverTema({planos: {pantalla: {reservar_tarjeta: true}}} as TemaProyecto);
    expect(tema.planos.pantalla.esquinas.every((e) => e.endsWith('derecha'))).toBe(true);
    const area = areaCapturaDe('pantalla', tema);
    for (const e of tema.planos.pantalla.esquinas) {
      const t = tarjetaDe('pantalla', e, tema);
      expect(area.x + area.w).toBeLessThanOrEqual(t.x - tema.planos.pantalla.margen + 0.001);
    }
    // Sin la opción, como antes.
    expect(areaCapturaDe('pantalla', TEMA_POR_DEFECTO).w).toBe(1920 - 2 * TEMA_POR_DEFECTO.planos.pantalla.margen);
  });
});
