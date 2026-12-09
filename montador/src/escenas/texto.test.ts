import {describe, expect, it} from 'vitest';
import {encoger, leerGlosario, leerTabla} from './texto';

describe('leerTabla', () => {
  it('sin barras en los extremos', () => {
    const t = leerTabla('Script | Cuándo\nnpm test | hoy\nnpm run eval | 1.3.60');
    expect(t.cabecera).toEqual(['Script', 'Cuándo']);
    expect(t.filas).toEqual([['npm test', 'hoy'], ['npm run eval', '1.3.60']]);
  });
  it('con barras, separador, título y pie', () => {
    const t = leerTabla('Resultados\n| # | Cat |\n|---|:--|\n| 1 | a |\ntotal: 1');
    expect(t).toEqual({titulo: ['Resultados'], cabecera: ['#', 'Cat'], filas: [['1', 'a']], pie: ['total: 1']});
  });
  it('una línea con « · » es una fila', () => {
    expect(leerTabla('Lectura 4 · Tras compactar · (cifra)').filas).toEqual([['Lectura 4', 'Tras compactar', '(cifra)']]);
  });
});

describe('leerGlosario', () => {
  it('separa término y definición y quita la línea «Glosario · n.º»', () => {
    expect(leerGlosario('TERMINAL: una ventana de órdenes\nGlosario · n.º 7')).toEqual({
      entradilla: [],
      termino: 'TERMINAL',
      definicion: 'una ventana de órdenes',
    });
  });
  it('conserva la línea de entradilla', () => {
    const g = leerGlosario('Windows: PowerShell\nPOWERSHELL: la terminal de Windows\nGlosario · n.º 9');
    expect(g.termino).toBe('POWERSHELL');
    expect(g.entradilla).toEqual(['Windows: PowerShell']);
  });
  it('término en la primera línea y definición en la segunda', () => {
    expect(leerGlosario('PETICIÓN\nTarea concreta + «sabré que está bien si…»')).toEqual({
      termino: 'PETICIÓN',
      definicion: 'Tarea concreta + «sabré que está bien si…»',
      entradilla: [],
    });
    // Aunque la definición traiga dos puntos, el término es la primera línea en mayúsculas.
    expect(leerGlosario('MODO MANUAL / MODO AUTOMÁTICO\nAutomático: el de arranque · Manual: pregunta').termino).toBe('MODO MANUAL / MODO AUTOMÁTICO');
    expect(leerGlosario('/rewind\nDeshace lo que el agente editó')).toMatchObject({termino: '/rewind', definicion: 'Deshace lo que el agente editó'});
  });
  it('la marca «Glosario · n.º» se quita y lo de detrás es la definición', () => {
    expect(leerGlosario('EVAL\nGlosario · n.º 109 — un examen con plantilla')).toMatchObject({termino: 'EVAL', definicion: 'un examen con plantilla'});
  });
  it('«Glosario · n.º N — Término» con la definición en la línea siguiente', () => {
    expect(leerGlosario('Glosario · 31 — Ventana de contexto\nLa mesa: todo lo que el modelo tiene delante.')).toEqual({
      termino: 'Ventana de contexto',
      definicion: 'La mesa: todo lo que el modelo tiene delante.',
      entradilla: [],
    });
    expect(leerGlosario('Glosario · n.º 2 · Puertas de Claude Code\nLas cuatro formas de entrar.')).toMatchObject({termino: 'Puertas de Claude Code', definicion: 'Las cuatro formas de entrar.'});
    // Lo de delante de la marca queda de entradilla.
    expect(leerGlosario('SCOPES = para qué puertas vale esta llave\nGlosario · 47 — Scopes\nLas casillas del token.')).toEqual({
      termino: 'Scopes',
      definicion: 'Las casillas del token.',
      entradilla: ['SCOPES = para qué puertas vale esta llave'],
    });
  });
  it('término en minúsculas en la primera línea aunque la definición traiga dos puntos', () => {
    expect(leerGlosario('claude --version\nResponde un número de versión: Claude Code está instalado')).toMatchObject({
      termino: 'claude --version',
      definicion: 'Responde un número de versión: Claude Code está instalado',
    });
  });
  it('«TÉRMINO = definición» en una sola línea', () => {
    expect(leerGlosario('AGENTE DE PROGRAMACIÓN = modelo + herramientas, trabajando en tu carpeta\nGlosario · n.º 1')).toEqual({
      termino: 'AGENTE DE PROGRAMACIÓN',
      definicion: 'modelo + herramientas, trabajando en tu carpeta',
      entradilla: [],
    });
    expect(leerGlosario('ESC = FRENO\nPara al agente a mitad').termino).toBe('ESC = FRENO');
  });
  it('«TÉRMINO = definición» con dos puntos dentro de la definición', () => {
    expect(leerGlosario('Glosario 61 · Etiqueta (tag) = una foto con nombre. No se edita: se parte de ella.')).toMatchObject({
      termino: 'Etiqueta (tag)',
      definicion: 'una foto con nombre. No se edita: se parte de ella.',
    });
  });
  it('«Glosario · n.º N · término — definición»', () => {
    expect(leerGlosario('Glosario · n.º 100 · alucinación — el modelo predice lo más probable')).toMatchObject({
      termino: 'alucinación',
      definicion: 'el modelo predice lo más probable',
    });
  });
  it('solo la marca y el término: sin definición', () => {
    expect(leerGlosario('Glosario · n.º 3 · token del modelo')).toMatchObject({termino: 'token del modelo', definicion: ''});
  });
  it('sin dos puntos, todo es el término', () => {
    expect(leerGlosario('Contexto').termino).toBe('Contexto');
  });
});

describe('encoger', () => {
  it('no toca lo que cabe y reduce lo que no', () => {
    expect(encoger(50, {lineas: 3, caracteres: 40})).toBe(50);
    expect(encoger(50, {lineas: 8})).toBeLessThan(40);
    expect(encoger(50, {caracteres: 140})).toBeGreaterThanOrEqual(28);
  });
});
