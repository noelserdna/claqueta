// Escena de código: de dónde sale, qué líneas se enseñan y cuáles se resaltan. Funciones puras.
import type {CodigoMontaje, VersionCodigo} from './tipos';

/** Líneas que caben cómodas en el cuadro. Un fichero más largo se enseña por ventana. */
export const MAXIMO_LINEAS = 24;

const LENGUAJES: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', mts: 'typescript', tsx: 'tsx',
  json: 'json', jsonl: 'jsonl', md: 'markdown', mdx: 'mdx', py: 'python', sh: 'bash', bash: 'bash', zsh: 'bash',
  ps1: 'powershell', yaml: 'yaml', yml: 'yaml', toml: 'toml', html: 'html', css: 'css', sql: 'sql', go: 'go',
  rs: 'rust', java: 'java', rb: 'ruby', swift: 'swift', txt: 'text', log: 'log', env: 'dotenv',
};

export const EXT_CODIGO = new RegExp(`\\.(${Object.keys(LENGUAJES).join('|')})$`, 'i');

export const lenguajeDe = (ruta: string): string => {
  const ext = /\.([a-z0-9]+)$/i.exec(ruta)?.[1]?.toLowerCase() ?? '';
  return LENGUAJES[ext] ?? (/(^|\/)(Dockerfile|Makefile)$/.test(ruta) ? 'docker' : 'text');
};

export interface CitaCodigo {
  repo: string | null;
  ref: string | null;
  ruta: string;
}

/**
 * Busca en un texto libre la cita de un fichero de código: `repo@ref:ruta/fichero.ext` o `ruta/fichero.ext`.
 * «demo-incidencias@v1.3.90:hooks/tras-editar.mjs (26 líneas)» → {repo, ref, ruta}.
 */
export const citaDeCodigo = (texto: string | null | undefined): CitaCodigo | null => {
  if (!texto) return null;
  const ext = Object.keys(LENGUAJES).join('|');
  const m = new RegExp(`(?:([\\w.-]+)@([\\w./-]+):)?((?:[\\w.-]+/)*[\\w.-]+\\.(?:${ext}))(?![\\w])`, 'i').exec(texto);
  if (!m) return null;
  return {repo: m[1] ?? null, ref: m[2] ?? null, ruta: m[3]};
};

/** «Líneas 8-11 y 13-18», «línea 21», «(líneas 15 y 18)» → [[8, 11], [13, 18]], [[21, 21]]… */
export const lineasDeNota = (nota: string | null | undefined): Array<[number, number]> => {
  if (!nota) return [];
  const salida: Array<[number, number]> = [];
  const patron = /l[íi]neas?\s+((?:\d+(?:\s*[-–]\s*\d+)?)(?:\s*(?:,|y|e)\s*\d+(?:\s*[-–]\s*\d+)?)*)/gi;
  for (const m of nota.matchAll(patron)) {
    for (const trozo of m[1].split(/\s*(?:,|\by\b|\be\b)\s*/)) {
      const [a, b] = trozo.split(/\s*[-–]\s*/).map(Number);
      if (Number.isFinite(a)) salida.push([a, Number.isFinite(b) ? Math.max(a, b) : a]);
    }
  }
  return salida;
};

/** Texto entre ```: {lenguaje, texto}. null si el texto no es un bloque de código cercado. */
export const codigoCercado = (texto: string | null | undefined): {lenguaje: string; texto: string} | null => {
  const m = /^\s*```([\w+-]*)[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(texto ?? '');
  return m ? {lenguaje: m[1] || 'text', texto: m[2]} : null;
};

export const aIntervalos = (r: CodigoMontaje['resaltar']): Array<[number, number]> =>
  (r ?? [])
    .map((x): [number, number] | null =>
      typeof x === 'number' ? [x, x] : Array.isArray(x) && x.length === 2 ? [Math.min(x[0], x[1]), Math.max(x[0], x[1])] : null,
    )
    .filter((x): x is [number, number] => x !== null);

/**
 * Una versión del código lista para pintar: solo las líneas que caben.
 * Ventana: `lineas` si se da; si no, el fichero entero si cabe; si no, desde un poco antes del primer resaltado.
 */
export const versionDeCodigo = (
  texto: string,
  fichero: string,
  lenguaje: string,
  resaltar: Array<[number, number]>,
  lineas?: [number, number] | null,
): VersionCodigo => {
  const todas = texto.replace(/\t/g, '  ').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  let a = 1;
  let b = todas.length;
  if (lineas && lineas[0] >= 1) {
    a = Math.min(lineas[0], todas.length);
    b = Math.min(Math.max(lineas[1], a), todas.length);
  } else if (todas.length > MAXIMO_LINEAS) {
    const primera = resaltar.length ? Math.min(...resaltar.map((r) => r[0])) : 1;
    const ultima = resaltar.length ? Math.max(...resaltar.map((r) => r[1])) : 1;
    a = Math.max(1, primera - 3);
    if (ultima + 2 > a + MAXIMO_LINEAS - 1) a = Math.max(1, Math.min(primera, ultima + 3 - MAXIMO_LINEAS));
    a = Math.min(a, todas.length - MAXIMO_LINEAS + 1);
    b = Math.min(todas.length, a + MAXIMO_LINEAS - 1);
  }
  return {
    fichero,
    lenguaje,
    texto: todas.slice(a - 1, b).join('\n'),
    primera: a,
    resaltar: resaltar.filter(([x, y]) => y >= a && x <= b),
  };
};
