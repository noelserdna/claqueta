// Parser de los guiones de prompter (docs/CONTRATO.md §1).
// Sin dependencias: sirve igual en Node y en el navegador.

export const PLANOS = ['cámara', 'pantalla', 'demo'];

const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Devuelve el plano canónico («cámara», «pantalla», «demo») o null. Admite «camara» sin tilde y mayúsculas. */
export function normalizarPlano(texto) {
  const t = sinTildes(String(texto ?? '').trim().toLowerCase());
  return PLANOS.find((p) => sinTildes(p) === t) ?? null;
}

/** Quita las notas `(( … ))` de una frase y deja lo que se dice. */
export function textoHablado(frase) {
  return frase
    .replace(/\(\(.*?\)\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?…])/g, '$1')
    .trim();
}

const RE_CABECERA = /^===\s*(.*?)\s*===$/;
const RE_VARIANTE = /^---\s*(.+?)\s*---$/;
const RE_NOTA = /^\(\(\s*(.*?)\s*\)\)$/;
const RE_TECLEAR = /^teclear:\s*(.*)$/i;

/**
 * Analiza un guion y devuelve las tomas y los avisos de formato.
 * @returns {{tomas: Array, avisos: Array<{linea:number, nivel:'error'|'aviso', mensaje:string}>}}
 */
export function analizarGuion(contenido) {
  const tomas = [];
  const avisos = [];
  const aviso = (linea, nivel, mensaje) => avisos.push({ linea, nivel, mensaje });
  const renglones = String(contenido).replace(/^﻿/, '').split(/\r\n|\n|\r/);
  let toma = null;

  renglones.forEach((crudo, i) => {
    const nl = i + 1;
    const linea = crudo.trim();

    if (linea.startsWith('===')) {
      const m = RE_CABECERA.exec(linea);
      const campos = m ? m[1].split(/\s+·\s+/) : [];
      const num = /^TOMA\s+(\d+)$/i.exec(campos[0] ?? '');
      if (!m || !num) {
        aviso(nl, 'error', `cabecera de toma mal formada: «${linea}»`);
        return;
      }
      let plano = campos.length > 1 ? normalizarPlano(campos.at(-1)) : null;
      let etiqueta;
      if (plano) {
        etiqueta = campos.slice(1, -1).join(' · ');
        if (!etiqueta) aviso(nl, 'aviso', 'cabecera sin etiqueta');
      } else {
        etiqueta = campos.slice(1).join(' · ');
        aviso(nl, 'error', `el último campo de la cabecera no es un plano (${PLANOS.join(', ')}): «${campos.at(-1)}»`);
        plano = 'cámara';
      }
      toma = { n: Number(num[1]), etiqueta, plano, lineas: [], texto: [], linea: nl };
      const esperado = tomas.length ? tomas.at(-1).n + 1 : 1;
      if (tomas.some((t) => t.n === toma.n)) aviso(nl, 'error', `número de toma repetido: ${toma.n}`);
      else if (toma.n !== esperado) aviso(nl, 'aviso', `numeración no consecutiva: toma ${toma.n}, se esperaba ${esperado}`);
      tomas.push(toma);
      return;
    }

    if (!toma) {
      if (linea) aviso(nl, 'error', `texto antes de la primera toma: «${linea.slice(0, 60)}»`);
      return;
    }

    if (!linea) {
      // Varias líneas en blanco seguidas cuentan como una sola pausa.
      if (toma.lineas.length && toma.lineas.at(-1).tipo !== 'pausa') toma.lineas.push({ tipo: 'pausa', texto: '' });
      return;
    }

    // «▸ …» es como se pinta una acción: si llega así al guion, también es una acción (no se lee).
    if (linea.startsWith('>>') || linea.startsWith('▸')) {
      if (/^>>(?!\s)/.test(linea)) aviso(nl, 'aviso', 'acción sin espacio tras «>>»');
      const texto = linea.replace(/^(>>|▸)\s*/, '');
      const accion = { tipo: 'accion', texto };
      const t = RE_TECLEAR.exec(texto);
      if (t) {
        // «+ Intro» al final es la tecla, no parte de lo que se teclea.
        accion.copiar = t[1].replace(/\s+\+\s+(intro|enter)$/i, '');
      }
      toma.lineas.push(accion);
      return;
    }

    if (linea.startsWith('---')) {
      const v = RE_VARIANTE.exec(linea);
      if (v) {
        toma.lineas.push({ tipo: 'variante', texto: v[1] });
        return;
      }
      aviso(nl, 'aviso', `línea que empieza por «---» pero no es una cabecera de variante: «${linea.slice(0, 60)}»`);
    }

    const nota = RE_NOTA.exec(linea);
    if (nota && !nota[1].includes('))')) {
      toma.lineas.push({ tipo: 'nota', texto: nota[1] });
      return;
    }

    const abre = linea.split('((').length - 1;
    const cierra = linea.split('))').length - 1;
    if (abre !== cierra) aviso(nl, 'aviso', 'nota «(( ))» sin abrir o sin cerrar');

    const hablado = textoHablado(linea);
    toma.lineas.push({ tipo: 'frase', texto: linea });
    if (hablado) toma.texto.push(hablado);
  });

  for (const t of tomas) {
    while (t.lineas.length && t.lineas.at(-1).tipo === 'pausa') t.lineas.pop();
    if (!t.lineas.length) aviso(t.linea, 'error', `la toma ${t.n} está vacía`);
    else if (!t.texto.length) aviso(t.linea, 'aviso', `la toma ${t.n} no tiene texto hablado`);
    delete t.linea;
  }
  if (!tomas.length) aviso(1, 'error', 'el fichero no tiene ninguna toma («=== TOMA n · etiqueta · plano ===»)');

  return { tomas, avisos };
}

/** Convierte un guion en la lista de tomas. */
export function parsearGuion(contenido) {
  return analizarGuion(contenido).tomas;
}
