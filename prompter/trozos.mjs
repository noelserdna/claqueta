// Trozos de una toma: lo que cabe entero en una pantalla del cristal (docs/CONTRATO.md §1b).
// Sin dependencias: lo usan el servidor (validar y guardar el reparto) y la página (medir y repartir).

/** Una frase acaba aquí: punto, cierre de interrogación o exclamación, puntos suspensivos (y comillas o paréntesis que cierren). */
const RE_FIN_FRASE = /[.?!…]["'»”)\]]*\s*$/;
const palabrasDe = (s) => String(s).split(/\s+/).filter(Boolean).length;

/**
 * Líneas que se enseñan de una toma, con su índice en `toma.lineas`. Con `ocultarAcciones` (la demo ya está
 * grabada: piezas con clip, o «solo cámara») se quitan las acciones `>>`. Sin pausas al principio ni al final,
 * ni dos seguidas.
 * @returns {Array<{i:number, l:{tipo:string, texto:string}}>}
 */
export function lineasVisibles(lineas, ocultarAcciones = false) {
  const vis = [];
  lineas.forEach((l, i) => {
    if (ocultarAcciones && l.tipo === 'accion') return;
    if (l.tipo === 'pausa' && (!vis.length || vis.at(-1).l.tipo === 'pausa')) return;
    vis.push({ i, l });
  });
  while (vis.length && vis.at(-1).l.tipo === 'pausa') vis.pop();
  return vis;
}

/** ¿Esta línea es una frase con algo que decir? (Las que solo tienen una nota `(( ))` no cuentan.) */
const hablada = (l) => l.tipo === 'frase' && l.texto.replace(/\(\(.*?\)\)/g, '').trim() !== '';

/**
 * Dónde se puede cortar entre la línea c−1 y la c: «parrafo» (hay una pausa o empieza una variante),
 * «frase» (la frase anterior termina ahí) o null (sería cortar a mitad de frase).
 */
export function cortesPosibles(vis) {
  const cortes = new Array(vis.length + 1).fill(null);
  for (let c = 1; c < vis.length; c++) {
    const antes = vis[c - 1].l, despues = vis[c].l;
    if (antes.tipo === 'variante') continue; // la cabecera de una variante va con lo que la sigue
    if (antes.tipo === 'pausa' || despues.tipo === 'pausa' || despues.tipo === 'variante') { cortes[c] = 'parrafo'; continue; }
    let j = c - 1;
    while (j >= 0 && (vis[j].l.tipo === 'accion' || vis[j].l.tipo === 'nota')) j--;
    if (j >= 0 && vis[j].l.tipo === 'frase' && RE_FIN_FRASE.test(vis[j].l.texto.replace(/\(\(.*?\)\)\s*$/, '').trim())) cortes[c] = 'frase';
  }
  return cortes;
}

/**
 * Reparte las líneas visibles en trozos que quepan en `alto` px. Primero, lo menos posible fuera de la pantalla
 * (un párrafo sin cortes posibles más alto que ella no cabe de ninguna manera: se deja solo, sin juntarle más);
 * luego, los menos trozos; luego, los más parejos y con cortes entre párrafos antes que entre frases.
 * Mismo texto y mismas alturas → mismo reparto.
 * @param {Array} vis       lineasVisibles(…)
 * @param {Array<{top:number,bottom:number}>} cajas   posición de cada línea visible, medida en una columna
 * @param {number} alto     alto útil de la pantalla
 * @returns {Array<[number, number]>}   rangos [desde, hasta) de índices de `vis`, sin pausas en los bordes
 */
export function repartir(vis, cajas, alto, { penalFrase = 0.15 } = {}) {
  const n = vis.length;
  if (!n) return [];
  const cortes = cortesPosibles(vis);
  const recortar = (p, q) => {
    let a = p, b = q;
    while (a < b && vis[a].l.tipo === 'pausa') a++;
    while (b > a && vis[b - 1].l.tipo === 'pausa') b--;
    return [a, b];
  };
  const conFrase = (a, b) => vis.slice(a, b).some((x) => hablada(x.l));
  const mejor = new Array(n + 1).fill(null);
  mejor[0] = { fuera: 0, k: 0, coste: 0, prev: -1 };
  const gana = (x, y) => !y || x.fuera < y.fuera - 0.5 || (Math.abs(x.fuera - y.fuera) <= 0.5 && (x.k < y.k || (x.k === y.k && x.coste < y.coste - 1e-9)));
  for (let q = 1; q <= n; q++) {
    if (q < n && !cortes[q]) continue;
    for (let p = 0; p < q; p++) {
      if (!mejor[p] || (p > 0 && !cortes[p])) continue;
      const [a, b] = recortar(p, q);
      if (a >= b || !conFrase(a, b)) continue;
      const h = cajas[b - 1].bottom - cajas[a].top;
      const cand = {
        fuera: mejor[p].fuera + Math.max(0, h - alto),
        k: mejor[p].k + 1,
        coste: mejor[p].coste + (h / alto) ** 2 + (p > 0 && cortes[p] === 'frase' ? penalFrase : 0),
        prev: p,
      };
      if (gana(cand, mejor[q])) mejor[q] = cand;
    }
  }
  if (!mejor[n]) return [recortar(0, n)];
  const rangos = [];
  for (let q = n; q > 0; q = mejor[q].prev) rangos.unshift(recortar(mejor[q].prev, q));
  return rangos;
}

/** De rangos sobre las líneas visibles a rangos [a, b) sobre `toma.lineas`. */
export const aLineas = (vis, rangos) => rangos.map(([a, b]) => [vis[a].i, vis[b - 1].i + 1]);

/**
 * Comprueba un reparto (rangos [a, b) sobre `toma.lineas`) y le pone a cada trozo sus frases y palabras
 * (índices en `toma.texto` y en sus palabras, [desde, hasta)). Lanza un Error si no vale.
 */
export function describirReparto(toma, rangos) {
  if (!Array.isArray(rangos) || !rangos.length) throw new Error('reparto vacío');
  // Índice en toma.texto de cada línea hablada.
  const enTexto = new Map();
  let t = 0;
  toma.lineas.forEach((l, i) => { if (hablada(l)) enTexto.set(i, t++); });
  if (t !== toma.texto.length) throw new Error('las líneas no casan con el texto de la toma');
  const acumulado = [0];
  for (const f of toma.texto) acumulado.push(acumulado.at(-1) + palabrasDe(f));
  let fin = 0;
  const trozos = rangos.map((r, k) => {
    const [a, b] = Array.isArray(r) ? r.map(Number) : [NaN, NaN];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < fin || b <= a || b > toma.lineas.length) throw new Error(`trozo ${k + 1}: rango no válido`);
    for (let i = fin; i < a; i++) if (enTexto.has(i)) throw new Error(`la línea ${i} no está en ningún trozo`);
    fin = b;
    const frases = [...enTexto.entries()].filter(([i]) => i >= a && i < b).map(([, x]) => x);
    if (!frases.length) throw new Error(`el trozo ${k + 1} no tiene nada que decir`);
    const [f0, f1] = [frases[0], frases.at(-1) + 1];
    return { k: k + 1, lineas: [a, b], frases: [f0, f1], palabras: [acumulado[f0], acumulado[f1]] };
  });
  for (let i = fin; i < toma.lineas.length; i++) if (enTexto.has(i)) throw new Error(`la línea ${i} no está en ningún trozo`);
  return trozos;
}

const GRAVEDAD = { ok: 0, revisar: 1, falsa: 2, error: 3 };
/** El veredicto de una toma a partir de los de sus trozos: el peor; null si alguno aún no lo tiene. */
export function veredictoConjunto(veredictos) {
  if (!veredictos.length || veredictos.some((v) => !(v in GRAVEDAD))) {
    // Si alguno ya es malo, se dice aunque falten otros.
    const malos = veredictos.filter((v) => GRAVEDAD[v] > 0);
    return malos.length ? malos.sort((x, y) => GRAVEDAD[y] - GRAVEDAD[x])[0] : null;
  }
  return veredictos.reduce((p, v) => (GRAVEDAD[v] > GRAVEDAD[p] ? v : p), 'ok');
}
