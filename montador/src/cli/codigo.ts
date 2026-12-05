// Colorea el código de las escenas de código con Shiki y casa los tokens de las dos versiones (magic move).
// Se hace aquí, en Node, una sola vez: el render solo pinta tokens ya calculados.
import {codeToKeyedTokens, syncTokenKeys} from '@shikijs/magic-move/core';
import type {KeyedTokensInfo} from '@shikijs/magic-move/types';
import {bundledLanguages, createHighlighter, createJavaScriptRegexEngine} from 'shiki';
import type {BundledLanguage} from 'shiki';
import type {Plan, TokenCodigo, VersionCodigo} from '../plan';
import {luminancia} from '../escenas/tema';

/** Tema de Shiki según lo claro u oscuro que sea el fondo de código del tema del proyecto. */
export const temaShiki = (fondoCodigo: string, pedido?: string | null): string =>
  pedido || (luminancia(fondoCodigo) < 0.35 ? 'github-dark' : 'github-light');

/** Tokens con su línea y columna (en caracteres) a partir del desplazamiento en el texto. */
export const aTokens = (info: KeyedTokensInfo): TokenCodigo[] => {
  const inicios = [0];
  for (let i = 0; i < info.code.length; i++) if (info.code[i] === '\n') inicios.push(i + 1);
  const linea = (offset: number) => {
    let l = 0;
    while (l + 1 < inicios.length && inicios[l + 1] <= offset) l++;
    return l;
  };
  const salida: TokenCodigo[] = [];
  for (const t of info.tokens) {
    if (!t.content || t.content === '\n') continue;
    // Un token que cruza líneas se parte (Shiki rara vez los da).
    let offset = t.offset;
    t.content.split('\n').forEach((trozo, k) => {
      if (trozo) {
        const l = linea(offset);
        salida.push({k: k ? `${t.key}~${k}` : t.key, t: trozo, l, x: offset - inicios[l], ...(t.color ? {c: t.color} : {}), ...(t.fontStyle ? {e: t.fontStyle} : {})});
      }
      offset += trozo.length + 1;
    });
  }
  return salida;
};

/**
 * Pone `tokens`, `fondo` y `tinta` en todas las escenas de código del plan.
 * Si Shiki falla (lenguaje raro), la escena sale sin colores y se avisa.
 */
export const colorearCodigo = async (plan: Plan, fondoCodigo: string, pedido?: string | null): Promise<string[]> => {
  const piezas = plan.segmentos.flatMap((s) => s.piezas.filter((p) => p.codigo));
  if (piezas.length === 0) return [];
  const avisos: string[] = [];
  const tema = temaShiki(fondoCodigo, pedido);
  const lang = (l: string) => (l in bundledLanguages ? l : 'text') as BundledLanguage | 'text';
  const langs = [...new Set(piezas.flatMap((p) => [p.codigo!.antes, p.codigo!.despues].filter(Boolean).map((v) => lang(v!.lenguaje))))].filter((l) => l !== 'text');
  const resaltador = await createHighlighter({themes: [tema], langs, engine: createJavaScriptRegexEngine({forgiving: true})});
  const keyed = (v: VersionCodigo) => codeToKeyedTokens(resaltador, v.texto, {lang: lang(v.lenguaje), theme: tema});
  for (const p of piezas) {
    const c = p.codigo!;
    try {
      let a = keyed(c.antes);
      let b = c.despues ? keyed(c.despues) : null;
      if (b) ({from: a, to: b} = syncTokenKeys(a, b, {enhanceMatching: true}));
      c.antes.tokens = aTokens(a);
      c.antes.fondo = fondoCodigo;
      c.antes.tinta = a.fg;
      if (b && c.despues) {
        c.despues.tokens = aTokens(b);
        c.despues.fondo = fondoCodigo;
        c.despues.tinta = b.fg;
      }
    } catch (e) {
      avisos.push(`pieza ${p.id}: no pude colorear el código (${(e as Error).message}); sale sin colores`);
    }
  }
  resaltador.dispose();
  return avisos;
};
