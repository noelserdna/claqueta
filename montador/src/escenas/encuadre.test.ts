import {describe, expect, it} from 'vitest';
import {areaDe, contener, encuadreDeZoom, encuadreEn, estadoEn, IDENTIDAD, regionEnArea, tarjetaDe, tarjetaEn, visibilidad} from './encuadre';
import type {Efecto} from './encuadre';
import {resolverTema, TEMA_POR_DEFECTO} from './tema';

describe('encuadre', () => {
  it('contener encaja la fuente sin deformarla', () => {
    expect(contener(16 / 9, 1600, 900)).toEqual({x: 0, y: 0, w: 1600, h: 900});
    expect(contener(16 / 10, 1600, 900)).toEqual({x: 80, y: 0, w: 1440, h: 900});
  });

  it('el zoom lleva la región al centro y nunca deja huecos', () => {
    const caja = {x: 0, y: 0, w: 1600, h: 900};
    const e = encuadreDeZoom([0.4, 0.4, 0.2, 0.2], caja, 1600, 900);
    const r = regionEnArea([0.4, 0.4, 0.2, 0.2], caja, e);
    expect(r.x + r.w / 2).toBeCloseTo(800);
    expect(r.y + r.h / 2).toBeCloseTo(450);
    // Una región en la esquina: el encuadre se pega al borde en vez de enseñar fuera de la captura.
    const esquina = encuadreDeZoom([0, 0, 0.1, 0.1], caja, 1600, 900);
    expect(esquina.tx).toBeCloseTo(0);
    expect(esquina.ty).toBeCloseTo(0);
    expect(esquina.s).toBe(3);
  });

  it('las transiciones no dan saltos', () => {
    const caja = {x: 0, y: 0, w: 1600, h: 900};
    const efectos: Efecto[] = [
      {desde: 30, hasta: 90, zoom: [0.5, 0.5, 0.2, 0.2], caja, kenBurns: false},
      {desde: 90, hasta: 150, zoom: null, caja, kenBurns: true},
    ];
    expect(encuadreEn(0, efectos, 1600, 900, 20)).toEqual(IDENTIDAD);
    let anterior = encuadreEn(0, efectos, 1600, 900, 20);
    for (let f = 1; f < 190; f++) {
      const e = encuadreEn(f, efectos, 1600, 900, 20);
      expect(Math.abs(e.s - anterior.s)).toBeLessThan(0.31); // 2 de escala en 20 fotogramas, con curva suave
      anterior = e;
    }
    expect(encuadreEn(80, efectos, 1600, 900, 20)).toEqual(encuadreDeZoom([0.5, 0.5, 0.2, 0.2], caja, 1600, 900));
  });
});

describe('planos', () => {
  const tema = TEMA_POR_DEFECTO;
  const tramos = [
    {desde: 0, duracion: 30, composicion: 'camara' as const, pieza: null, esquina: 'abajo-derecha' as const},
    {desde: 30, duracion: 60, composicion: 'dividido' as const, pieza: 1, esquina: 'abajo-derecha' as const},
  ];

  it('la tarjeta: pantalla completa en cámara, vertical a la derecha en dividido, pequeña en su esquina en pantalla', () => {
    expect(tarjetaDe('camara', 'abajo-derecha', tema)).toMatchObject({x: 0, y: 0, w: 1920, h: 1080, marco: 0});
    const d = tarjetaDe('dividido', 'abajo-derecha', tema);
    expect(d.x).toBeGreaterThan(1100);
    expect(d.h).toBeGreaterThan(d.w);
    const p = tarjetaDe('pantalla', 'arriba-izquierda', tema);
    expect([p.x, p.y]).toEqual([40, 40]);
    expect(p.w).toBeCloseTo(384);
    // El contenido del dividido no pisa la tarjeta.
    const a = areaDe('dividido', tema);
    expect(a.x + a.w).toBeLessThan(d.x);
  });

  it('entre planos, la tarjeta crece o encoge desde donde estaba', () => {
    const a = tarjetaEn(estadoEn(29, tramos, 18), tema);
    const medio = tarjetaEn(estadoEn(38, tramos, 18), tema);
    const b = tarjetaEn(estadoEn(60, tramos, 18), tema);
    expect(a.w).toBe(1920);
    expect(medio.w).toBeLessThan(1920);
    expect(medio.w).toBeGreaterThan(b.w);
    expect(visibilidad(estadoEn(60, tramos, 18), (t) => t.composicion === 'dividido')).toBe(1);
  });

  it('las proporciones salen de tema.json (planos)', () => {
    const t = resolverTema({planos: {dividido: {tarjeta: [0.6, 0.05, 0.38, 0.9]}, pantalla: {tarjeta: {ancho: 0.25}}}});
    expect(tarjetaDe('dividido', 'abajo-derecha', t)).toMatchObject({x: 0.6 * 1920, w: 0.38 * 1920});
    expect(tarjetaDe('pantalla', 'abajo-derecha', t).w).toBeCloseTo(480);
    expect(t.planos.pantalla.margen).toBe(TEMA_POR_DEFECTO.planos.pantalla.margen);
  });
});
