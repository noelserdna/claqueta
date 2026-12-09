// Preparación del texto de las piezas. Funciones puras.

export const lineas = (texto: string): string[] =>
  texto
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

/** Tamaño de letra que encoge cuando hay muchas líneas o son muy largas. */
export const encoger = (base: number, opciones: {lineas?: number; caracteres?: number; maxLineas?: number; maxCaracteres?: number}) => {
  const {lineas: n = 1, caracteres = 0, maxLineas = 4, maxCaracteres = 60} = opciones;
  let factor = 1;
  if (n > maxLineas) factor = Math.min(factor, maxLineas / n + 0.12);
  if (caracteres > maxCaracteres) factor = Math.min(factor, Math.max(0.62, maxCaracteres / caracteres + 0.1));
  return Math.round(base * Math.max(0.55, factor));
};

export interface TablaLeida {
  titulo: string[];
  cabecera: string[] | null;
  filas: string[][];
  pie: string[];
}

const esSeparador = (celdas: string[]) => celdas.every((c) => /^:?-{2,}:?$/.test(c));

const partirFila = (linea: string): string[] =>
  linea
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|')
    .map((c) => c.trim());

/**
 * Lee una tabla escrita como Markdown («a | b | c», con o sin barras en los extremos,
 * con o sin la fila «---»). Las líneas sin barra de antes son título; las de después, pie.
 * Una sola línea sin barras se parte por « · ».
 */
export const leerTabla = (texto: string): TablaLeida => {
  const todas = lineas(texto);
  const conBarra = todas.map((l) => l.includes('|'));
  if (!conBarra.some(Boolean)) {
    const filas = todas.map((l) => l.split(' · ').map((c) => c.trim()));
    return {titulo: [], cabecera: filas.length > 1 ? filas[0] : null, filas: filas.length > 1 ? filas.slice(1) : filas, pie: []};
  }
  const primera = conBarra.indexOf(true);
  const ultima = conBarra.lastIndexOf(true);
  const cuerpo = todas
    .slice(primera, ultima + 1)
    .filter((l) => l.includes('|'))
    .map(partirFila)
    .filter((f) => !esSeparador(f));
  return {
    titulo: todas.slice(0, primera),
    cabecera: cuerpo.length > 1 ? cuerpo[0] : null,
    filas: cuerpo.length > 1 ? cuerpo.slice(1) : cuerpo,
    pie: todas.slice(ultima + 1),
  };
};

export interface GlosarioLeido {
  entradilla: string[];
  termino: string;
  definicion: string;
}

/** Quita de una línea la marca «Glosario · n.º 7 —» (y deja lo que venga detrás, que suele ser la definición). */
const sinMarcaGlosario = (l: string): string =>
  /^glosario\b/i.test(l) ? l.replace(/^glosario\s*[·:]?\s*(n\.?\s*º\s*)?[\d\s·,y]*\s*[—–:·-]?\s*/i, '').trim() : l;

const esMayusculas = (s: string) => s === s.toUpperCase() && /\p{L}/u.test(s);

/**
 * Término y definición de un glosario. Formatos de las hojas:
 * - «TÉRMINO: definición», con líneas sueltas delante;
 * - «TÉRMINO» en la primera línea (sin dos puntos) y la definición en la segunda;
 * - «Glosario · n.º 31 — Término» con la definición en la línea siguiente (lo de delante queda de entradilla);
 * - «TÉRMINO = definición» en una sola línea;
 * - si la marca «Glosario · n.º 7 — …» es la última línea, lo que traiga detrás es definición.
 */
export const leerGlosario = (texto: string): GlosarioLeido => {
  const todas = lineas(texto).map((l) => ({texto: sinMarcaGlosario(l), marca: /^glosario\b/i.test(l)})).filter((l) => l.texto);
  const utiles = todas.map((l) => l.texto);
  // «Glosario · n.º 31 — Ventana de contexto» seguida de la definición: el título de la marca es el término.
  const conTitulo = todas.findIndex((l, i) => l.marca && i < todas.length - 1 && l.texto.length <= 60 && !l.texto.includes(':'));
  if (conTitulo >= 0) {
    return {
      termino: utiles[conTitulo],
      definicion: utiles[conTitulo + 1],
      entradilla: [...utiles.slice(0, conTitulo), ...utiles.slice(conTitulo + 2)],
    };
  }
  // «AGENTE DE PROGRAMACIÓN = modelo + herramientas…» sola (o con raya: «alucinación — el modelo predice…»).
  // (Los dos puntos dentro de la definición no cuentan: «Etiqueta (tag) = una foto… No se edita: se parte de ella».)
  const sep = (l: string) => Math.max(l.indexOf(' = '), l.indexOf(' — '));
  const antesDeDosPuntos = (l: string) => !l.includes(':') || (sep(l) >= 0 && sep(l) < l.indexOf(':'));
  const igual = utiles.length === 1 && antesDeDosPuntos(utiles[0]) ? /^(.{1,48}?)\s+[=—]\s+(\S.*)$/.exec(utiles[0]) : null;
  if (igual) return {termino: igual[1].trim(), definicion: igual[2].trim(), entradilla: []};
  // Si hay varias líneas con dos puntos, manda la que trae el término en mayúsculas.
  const candidatas = utiles.map((l) => /^([^:]{1,48}):\s+\S/.exec(l)?.[1] ?? null);
  const enMayusculas = candidatas.findIndex((c) => c !== null && esMayusculas(c));
  const primeraSola = utiles.length > 1 && candidatas[0] === null;
  if (enMayusculas < 0 && (primeraSola || (utiles.length > 0 && candidatas.every((c) => c === null)))) {
    return {termino: utiles[0], definicion: utiles[1] ?? '', entradilla: utiles.slice(2)};
  }
  const k = enMayusculas >= 0 ? enMayusculas : candidatas.findIndex((c) => c !== null);
  if (k < 0) return {entradilla: utiles.slice(1), termino: utiles[0] ?? '', definicion: ''};
  const [, termino, definicion] = /^([^:]+):\s+(.*)$/.exec(utiles[k])!;
  const resto = [...utiles.slice(0, k), ...utiles.slice(k + 1)];
  return {entradilla: resto, termino: termino.trim(), definicion: definicion.trim()};
};

export const recortar = (texto: string, max: number): string =>
  texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`;

/**
 * Pesos de las frases palabra a palabra (animática y subtítulos): las palabras de énfasis del guion
 * van a 600; las demás, al peso del estilo o, si este ya es 600 o más, a 400 para que se note.
 */
export const pesosPalabra = (base: number): {normal: number; enfasis: number} => ({
  normal: base >= 600 ? 400 : base,
  enfasis: 600,
});
