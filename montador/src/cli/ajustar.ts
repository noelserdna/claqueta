// claqueta-ajustar-montaje: lee lo que el presentador dijo de verdad (tiempos.json del procesador, trozos ya compuestos)
// y lo compara con la hoja de montaje. Deja un informe y una propuesta de hoja «según lo dicho»:
//  - piezas cuya frase ancla no se dijo: si lo que enseñan se dice en otro sitio, `entra_en_dicho` con lo que dijo;
//    si no, se marcan para quitar o mover (no se tocan);
//  - rótulos y slides que repiten una frase que él dijo con otras palabras: su frase real, para revisar el texto (los
//    glosarios no: su texto es la definición fija de GLOSARIO.md);
//  - frases no dichas, dichas con otras palabras y añadidos largos (¿piden apoyo visual?);
//  - posibles tropiezos (candidatos a `quitar` si los repite justo después) y pausas largas (las recorta el montador).
// Sin --aplicar no toca el proyecto: escribe <salida>/<vídeo>.ajuste.md y <vídeo>.ajustado.json.
import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {alinearLocal, buscarEnDicho, buscarFraseAprox, clavesDe} from '../plan/dicho';
import type {EntradaToma, FraseTiempos, Montaje, PalabraTiempos, PiezaMontaje, TomaMontaje} from '../plan/tipos';
import {carpetaDelVideo, descubrir} from './descubrir';

const AYUDA = `claqueta-ajustar-montaje <vídeo> --proyecto <carpeta> --tomas <carpeta> --tiempos <carpeta> [--salida <carpeta>] [--aplicar]

  Compara lo dicho con la hoja de montaje y deja <salida>/<vídeo>.ajuste.md (informe) y <vídeo>.ajustado.json
  (propuesta). Con --aplicar, además, guarda la propuesta en <proyecto>/montaje/<vídeo>.json (antes, una copia
  <vídeo>.antes-ajuste.json al lado).`;

const reloj = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const comillas = (s: string, n = 140) => `«${s.length > n ? `${s.slice(0, n)}…` : s}»`;

export interface Hallazgo {
  toma: number;
  t: number | null;
  tipo: 'ancla' | 'texto' | 'no-dicha' | 'otras-palabras' | 'añadido' | 'tropiezo' | 'pausas';
  que: string;
  dijo?: string;
  propuesta: string;
  aplicado?: boolean;
}

/** Texto de lo dicho entre dos segundos. */
const dichoEntre = (dichas: PalabraTiempos[], a: number, b: number) =>
  dichas.filter((w) => w.inicio >= a - 1e-6 && w.fin <= b + 1e-6).map((w) => w.w).join(' ');

/** ¿El texto visible de la pieza repite (casi) la frase del guion? */
const repiteFrase = (texto: string, frase: string): boolean => {
  const t = clavesDe(texto.replace(/\n/g, ' '));
  if (t.length < 3) return false;
  const r = alinearLocal(t, clavesDe(frase));
  return Boolean(r && r.cobertura >= 0.6);
};

/** Una pieza que no se ancló en lo que se dijo: lo que enseña (su texto o su frase), buscado en todo lo dicho de la toma. */
const buscarPieza = (p: PiezaMontaje, frase: string | null, dichas: PalabraTiempos[]) => {
  const intentos = [frase, p.texto?.split('\n')[0]].filter((x): x is string => Boolean(x && x.trim()));
  for (const x of intentos) {
    const r = buscarEnDicho(dichas, x, -Infinity, 0.6);
    if (r) return r;
  }
  return null;
};

/** «el gesto, el gesto» → «el gesto,»: la primera mitad, si el trozo es lo mismo dos veces seguidas (2 palabras o más). */
export const repeticionInmediata = (texto: string): string | null => {
  const ws = texto.trim().split(/\s+/);
  if (ws.length < 4 || ws.length % 2) return null;
  const a = ws.slice(0, ws.length / 2);
  const b = ws.slice(ws.length / 2);
  return clavesDe(a.join(' ')).join(' ') === clavesDe(b.join(' ')).join(' ') && clavesDe(a.join(' ')).length >= 2 ? a.join(' ') : null;
};

export const ajustar = (montaje: Montaje, entradas: EntradaToma[], pausaMax = 0.4): {hoja: Montaje; hallazgos: Hallazgo[]} => {
  const hoja: Montaje = JSON.parse(JSON.stringify(montaje));
  const hallazgos: Hallazgo[] = [];
  const porN = new Map(entradas.map((e) => [e.n, e]));
  for (const toma of hoja.tomas as TomaMontaje[]) {
    const t = porN.get(toma.n)?.tiempos;
    if (!t) continue;
    const frases: FraseTiempos[] = t.frases;
    const dichas = frases.flatMap((f) => f.dicho ?? []);
    if (!dichas.length) continue; // tiempos.json de antes de montar con lo dicho
    const deFrase = (texto: string | null | undefined): FraseTiempos | null => {
      if (!texto) return null;
      const k = buscarFraseAprox(frases.map((f) => f.texto), texto);
      return k >= 0 ? frases[k] : null;
    };
    const dijo = (f: FraseTiempos) => (f.dicho ?? []).map((w) => w.w).join(' ');

    // 1. Lo dicho frente al guion.
    for (const f of frases) {
      if (f.omitida) hallazgos.push({toma: toma.n, t: f.inicio, tipo: 'no-dicha', que: f.texto, propuesta: 'no se dijo: lo que dependa de ella va por proximidad'});
      else if (f.dicho?.length) {
        const r = alinearLocal(clavesDe(f.texto), clavesDe(dijo(f)));
        const extra = (f.dicho?.length ?? 0) - clavesDe(f.texto).length;
        if (r && r.cobertura < 0.8) hallazgos.push({toma: toma.n, t: f.inicio, tipo: 'otras-palabras', que: f.texto, dijo: dijo(f), propuesta: 'montar con lo que dijo'});
        else if (extra >= 10) hallazgos.push({toma: toma.n, t: f.inicio, tipo: 'añadido', que: f.texto, dijo: dijo(f), propuesta: '¿pide apoyo visual (ejemplo, cifra, término nuevo)? si se queda en cámara, bien'});
      }
    }
    // 2. Piezas.
    for (const p of toma.piezas ?? []) {
      if (!p.entra_en_frase || p.entra_en_dicho) continue;
      const f = deFrase(p.entra_en_frase);
      if (!f || f.omitida) {
        const r = buscarPieza(p, p.entra_en_frase, dichas);
        if (r) {
          const snippet = dichoEntre(dichas, r.inicio, r.fin);
          p.entra_en_dicho = snippet;
          hallazgos.push({toma: toma.n, t: r.inicio, tipo: 'ancla', que: `pieza ${p.id} (${p.tipo}): «${p.entra_en_frase}» no se dijo así`, dijo: snippet, propuesta: 'entra donde lo dice (entra_en_dicho)', aplicado: true});
        } else {
          hallazgos.push({toma: toma.n, t: f?.inicio ?? null, tipo: 'ancla', que: `pieza ${p.id} (${p.tipo}): «${p.entra_en_frase}» no se dijo`, propuesta: 'no se dice lo que enseña: quitarla o moverla donde tenga sentido (el montador la deja en el sitio equivalente y avisa)'});
        }
        continue;
      }
      const visible = (p.texto ?? '').trim();
      if (visible && ['rotulo_inferior', 'aviso', 'slide'].includes(String(p.tipo)) && repiteFrase(visible, f.texto)) {
        // Solo si el texto casa mejor con el guion que con lo que dijo (lo que no está en ninguno, p. ej. «Reto ·», no cuenta).
        const v = clavesDe(visible.replace(/\n/g, ' '));
        const conGuion = alinearLocal(v, clavesDe(f.texto))?.cobertura ?? 0;
        const conDicho = alinearLocal(v, clavesDe(dijo(f)))?.cobertura ?? 0;
        if (conDicho < conGuion - 0.1) {
          hallazgos.push({toma: toma.n, t: f.inicio, tipo: 'texto', que: `pieza ${p.id} (${p.tipo}) repite el guion: ${comillas(visible.replace(/\n/g, ' / '))}`, dijo: dijo(f), propuesta: 'ajustar el texto visible a lo que dijo (nombres técnicos y órdenes, exactos)'});
        }
      }
    }
    // 3. Tropiezos (notas del procesador) y pausas.
    for (const n of t.notas ?? []) {
      const m = /posible tropiezo en ([\d:.]+): «(.+)»/.exec(n);
      const yaQuitado = m && (toma.quitar ?? []).some((q) => clavesDe(m[2]).join(' ').includes(clavesDe(q.dicho).join(' ')));
      if (!m || yaQuitado) continue;
      const que = `${n.split(':')[0]} (${m[1]})`;
      const primera = repeticionInmediata(m[2]);
      // «el gesto, el gesto»: lo mismo dos veces seguidas y el guion no lo repite → se quita la primera vez.
      if (primera && !clavesDe((toma.texto ?? []).join(' ')).join(' ').includes(clavesDe(m[2]).join(' '))) {
        toma.quitar = [...(toma.quitar ?? []), {dicho: primera, motivo: `repetición: «${m[2]}»`}];
        hallazgos.push({toma: toma.n, t: null, tipo: 'tropiezo', que, dijo: m[2], propuesta: `quitar la primera vez: «${primera}» (quitar)`, aplicado: true});
      } else {
        hallazgos.push({toma: toma.n, t: null, tipo: 'tropiezo', que, dijo: m[2], propuesta: 'si lo repite justo después, quitar la primera vez (`quitar: [{dicho}]`); si no, se deja'});
      }
    }
    const largas = (t.silencios ?? []).filter((s) => s.fin - s.inicio > pausaMax + 0.1);
    if (largas.length) {
      const total = largas.reduce((x, s) => x + s.fin - s.inicio - pausaMax, 0);
      hallazgos.push({toma: toma.n, t: null, tipo: 'pausas', que: `${largas.length} pausa(s) de más de ${pausaMax} s`, propuesta: `el montador las deja en ${pausaMax} s (≈ ${total.toFixed(1)} s menos)`});
    }
  }
  return {hoja, hallazgos};
};

const TITULOS: Record<Hallazgo['tipo'], string> = {
  ancla: 'Piezas cuya frase no se dijo',
  texto: 'Texto visible que repite el guion (él lo dijo de otra manera)',
  'no-dicha': 'Frases del guion que no se dijeron',
  'otras-palabras': 'Frases dichas con otras palabras',
  añadido: 'Añadidos largos',
  tropiezo: 'Posibles tropiezos',
  pausas: 'Pausas largas',
};

export const informe = (video: string, hallazgos: Hallazgo[]): string => {
  const out = [`# ${video} · ajuste del montaje según lo dicho`, '', `Generado por claqueta-ajustar-montaje el ${new Date().toISOString().slice(0, 16).replace('T', ' ')}. Tiempos: segundos de la toma compuesta (trozos unidos).`, ''];
  for (const tipo of Object.keys(TITULOS) as Hallazgo['tipo'][]) {
    const hs = hallazgos.filter((h) => h.tipo === tipo);
    if (!hs.length) continue;
    out.push(`## ${TITULOS[tipo]} (${hs.length})`, '');
    for (const h of hs) {
      out.push(`- toma ${h.toma}${h.t !== null ? ` · ${reloj(h.t)}` : ''}: ${h.que}${h.dijo ? `\n  - dijo: ${comillas(h.dijo, 400)}` : ''}\n  - ${h.aplicado ? 'propuesto: ' : ''}${h.propuesta}`);
    }
    out.push('');
  }
  if (!hallazgos.length) out.push('Nada que ajustar: lo dicho casa con la hoja.');
  return out.join('\n');
};

const principal = async () => {
  const {values: o, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      proyecto: {type: 'string'},
      tomas: {type: 'string'},
      tiempos: {type: 'string'},
      salida: {type: 'string'},
      aplicar: {type: 'boolean', default: false},
      'pausa-max': {type: 'string'},
      ayuda: {type: 'boolean', default: false},
    },
  });
  const video = positionals[0];
  if (o.ayuda || !video || !o.proyecto || !o.tiempos) {
    console.log(AYUDA);
    process.exit(o.ayuda ? 0 : 2);
  }
  const proyecto = resolve(o.proyecto!);
  const ruta = join(proyecto, 'montaje', `${video}.json`);
  const original: Montaje = JSON.parse(readFileSync(ruta, 'utf8'));
  const {entradas} = descubrir(original, video, carpetaDelVideo(o.tomas, video), carpetaDelVideo(o.tiempos, video), proyecto);
  const pausa = o['pausa-max'] ? Number(o['pausa-max']) : typeof original.pausa_max_s === 'number' ? original.pausa_max_s : 0.4;
  const {hoja, hallazgos} = ajustar(original, entradas, pausa);
  const salida = resolve(o.salida ?? '.');
  mkdirSync(salida, {recursive: true});
  writeFileSync(join(salida, `${video}.ajuste.md`), informe(video, hallazgos));
  writeFileSync(join(salida, `${video}.ajustado.json`), `${JSON.stringify(hoja, null, 1)}\n`);
  console.log(`${hallazgos.length} hallazgo(s) · ${hallazgos.filter((h) => h.aplicado).length} propuesto(s) en la hoja`);
  console.log(`  ${join(salida, `${video}.ajuste.md`)}\n  ${join(salida, `${video}.ajustado.json`)}`);
  if (o.aplicar) {
    const copia = join(proyecto, 'montaje', `${video}.antes-ajuste.json`);
    if (!existsSync(copia)) copyFileSync(ruta, copia);
    writeFileSync(ruta, `${JSON.stringify(hoja, null, 1)}\n`);
    console.log(`  aplicado a ${ruta} (copia en ${copia})`);
  }
};

if (process.argv[1] && /ajustar/.test(process.argv[1])) await principal();
