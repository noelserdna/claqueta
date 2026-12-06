// claqueta-regiones: saca el fotograma de entrada de cada pieza de pantalla de una toma con una rejilla numerada,
// para escribir sus regiones en <proyecto>/regiones/<vídeo>.json (docs/MONTAJE.md §7).
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {combinarRegiones, construirPlan, parteEn, segundoEnRitmo} from '../plan';
import type {Montaje, PiezaMontaje, Region, Regiones} from '../plan';
import {desdeRecorte} from '../plan/clip';
import type {PropsRejilla} from '../escenas/Rejilla';
import {carpetaDelVideo, descubrir} from './descubrir';
import {medirMedios} from './medir';
import {prepararPublica, RAIZ} from './publica';

const AYUDA = `claqueta-regiones <vídeo> --proyecto <carpeta> --toma N [opciones]

  Saca un PNG por pieza de pantalla de la toma N (captura_señalada, inserto o con «pantalla» en la hoja):
  el fotograma en que entra, con una rejilla numerada de 0 a 1 y, si ya las hay, las regiones que tiene.
  Con eso se escriben las regiones en <proyecto>/regiones/<vídeo>.json (ver docs/MONTAJE.md §7).

  --tomas <carpeta>       carpeta de tomas del grabador
  --tiempos <carpeta>     carpeta hecho/ del procesador
  --regiones <fichero>    por defecto <proyecto>/regiones/<vídeo>.json
  --salida <carpeta>      por defecto out/regiones/<vídeo>/toma-NN
  --pieza <id>            solo esa pieza
  --retraso <s>           cuánto después de la entrada se toma el fotograma (0.5)
  --crear                 si no existe el fichero de regiones, lo crea con una entrada vacía por pieza
`;

const fallo = (m: string): never => {
  console.error(`\n✗ ${m}\n`);
  process.exit(1);
};

const dos = (n: number) => String(n).padStart(2, '0');

const main = async () => {
  const {values: o, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      proyecto: {type: 'string'},
      tomas: {type: 'string'},
      tiempos: {type: 'string'},
      regiones: {type: 'string'},
      salida: {type: 'string'},
      toma: {type: 'string'},
      pieza: {type: 'string'},
      retraso: {type: 'string'},
      crear: {type: 'boolean', default: false},
      ayuda: {type: 'boolean', short: 'h', default: false},
    },
  });
  if (o.ayuda) return void console.log(AYUDA);
  const video = positionals[0]?.replace(/\.json$/, '');
  const n = Number(o.toma);
  if (!video || !o.proyecto || !Number.isInteger(n)) return fallo(`Faltan el vídeo, --proyecto o --toma.\n\n${AYUDA}`);
  const proyecto = resolve(o.proyecto);
  const rutaHoja = join(proyecto, 'montaje', `${video}.json`);
  if (!existsSync(rutaHoja)) return fallo(`No existe la hoja ${rutaHoja}`);
  const hoja: Montaje = JSON.parse(readFileSync(rutaHoja, 'utf8'));
  const tomaHoja = hoja.tomas.find((t) => t.n === n);
  if (!tomaHoja) return fallo(`La hoja no tiene toma ${n}`);
  const rutaRegiones = resolve(o.regiones ?? join(proyecto, 'regiones', `${video}.json`));
  const regiones: Regiones | null = existsSync(rutaRegiones) ? JSON.parse(readFileSync(rutaRegiones, 'utf8')) : null;
  const montaje = combinarRegiones(hoja, regiones);

  const tomasVideo = carpetaDelVideo(o.tomas, video);
  const {entradas, enDisco} = descubrir(montaje, video, tomasVideo, carpetaDelVideo(o.tiempos, video), proyecto);
  const medios = await medirMedios(enDisco);
  for (const e of entradas) e.medios = medios;
  const plan = construirPlan(montaje, entradas, {video, desde_toma: n, hasta_toma: n, maqueta: true});
  const [s] = plan.segmentos;
  const retraso = Math.round(Number(o.retraso ?? 0.5) * plan.fps);

  const deHoja = new Map((tomaHoja.piezas ?? []).map((p) => [String(p.id), p] as [string, PiezaMontaje]));
  const elegidas = s.piezas.filter((p) => p.escena === 'pantalla' && p.pantalla && (!o.pieza || String(p.id) === o.pieza));
  const sinFuente = (tomaHoja.piezas ?? []).filter(
    (p) => (p.tipo === 'captura_señalada' || p.tipo === 'inserto') && !s.piezas.some((x) => x.id === p.id && (x.escena === 'pantalla' || x.escena === 'codigo')),
  );
  for (const p of sinFuente) console.log(`  · pieza ${p.id}: sin pantalla.mov ni recurso; no hay fotograma que sacar`);
  if (elegidas.length === 0) return fallo('No hay ninguna pieza de pantalla con fuente en esta toma.');

  const salida = resolve(o.salida ?? join('out', 'regiones', video, `toma-${dos(n)}`));
  mkdirSync(salida, {recursive: true});
  const trabajo = join(salida, '.claqueta');
  const publica = prepararPublica(trabajo, tomasVideo, proyecto);

  const {bundle} = await import('@remotion/bundler');
  const {renderStill, selectComposition} = await import('@remotion/renderer');
  process.stdout.write('Empaquetando… ');
  const serveUrl = await bundle({entryPoint: join(RAIZ, 'src', 'index.ts'), publicDir: publica, onProgress: () => undefined});
  console.log('hecho');

  const resumen: Array<Record<string, unknown>> = [];
  for (const p of elegidas) {
    const f = Math.min(p.desde + retraso, p.desde + p.duracion - 1);
    let src: string;
    let segundo = 0;
    if (p.pantalla!.fuente === 'toma') {
      const clip = s.clips.pantalla!;
      const t = s.ritmo ? segundoEnRitmo(s.ritmo, f, plan.fps) : (f - clip.desde + clip.saltar) / plan.fps;
      // Toma grabada por trozos: el fichero del trozo que se ve en ese momento.
      const parte = clip.partes?.length ? parteEn(clip.partes, t) : null;
      segundo = Math.max(0, t + (parte ? parte.desfase_s : (clip.desfase_s ?? 0)));
      src = parte ? parte.src : clip.src;
    } else {
      src = p.recurso_src!;
      const d = f - p.desde;
      const t = p.pantalla!.tramos?.find((x) => x.desde <= d && d < x.desde + x.duracion);
      segundo = t ? t.origen_s + ((d - t.desde) / plan.fps) * t.factor : p.pantalla!.tramos?.length ? (p.pantalla!.congelar_s ?? 0) : p.pantalla!.inicio_s + retraso / plan.fps;
    }
    // Las regiones del plan van en el recorte del clip; la rejilla enseña el fichero entero.
    const entero = (r: Region) => desdeRecorte(r, p.pantalla!.recorte);
    const h = deHoja.get(String(p.id));
    const props: PropsRejilla = {
      src,
      segundo,
      aspecto: p.pantalla!.recorte ? (p.pantalla!.aspecto * p.pantalla!.recorte[3]) / p.pantalla!.recorte[2] : p.pantalla!.aspecto,
      titulo: `${video} · toma ${n} · pieza ${p.id} (${p.tipo}) · entra a los ${(p.desde / plan.fps).toFixed(1)} s de la toma montada · ${segundo.toFixed(2)} s de ${src.split('/').pop()}`,
      nota: [h?.texto, h?.montaje].filter(Boolean).join(' — ').replace(/\n/g, ' · ').slice(0, 260),
      zoom: p.pantalla!.zoom ? entero(p.pantalla!.zoom) : null,
      marcas: [
        ...p.pantalla!.marcas.map((m) => ({tipo: m.tipo, region: entero(m.region)})),
        ...(p.pantalla!.recorte ? [{tipo: 'recuadro' as const, region: p.pantalla!.recorte}] : []),
      ],
      tapar: (s.tapar ?? []).filter((t) => t.desde <= f && f < t.desde + t.duracion).map((t) => ({region: entero(t.region)})),
    };
    const composition = await selectComposition({serveUrl, id: 'Rejilla', inputProps: props, logLevel: 'error'});
    const png = join(salida, `pieza-${p.id}.png`);
    await renderStill({composition, serveUrl, inputProps: props, output: png, imageFormat: 'png', logLevel: 'error', overwrite: true});
    console.log(`  ✓ ${png}`);
    resumen.push({id: p.id, tipo: p.tipo, png, fuente: src, segundo: Math.round(segundo * 100) / 100, nota: h?.montaje ?? '', texto: h?.texto ?? ''});
  }
  rmSync(serveUrl, {recursive: true, force: true});
  rmSync(trabajo, {recursive: true, force: true});
  writeFileSync(join(salida, 'piezas.json'), JSON.stringify(resumen, null, 2));

  if (o.crear && !existsSync(rutaRegiones)) {
    const esqueleto: Regiones = {
      video,
      tomas: {
        [String(n)]: {
          piezas: Object.fromEntries(resumen.map((r) => [String(r.id), {_nota: String(r.nota).slice(0, 200), _imagen: r.png} as never])),
          tapar: [],
        },
      },
    };
    mkdirSync(join(rutaRegiones, '..'), {recursive: true});
    writeFileSync(rutaRegiones, JSON.stringify(esqueleto, null, 2));
    console.log(`\nCreado ${rutaRegiones}: rellena zoom, recuadro, flecha, foco y tapar de cada pieza.`);
  }
  console.log(`\nRejillas en ${salida}. Las regiones van en ${rutaRegiones} como [x, y, ancho, alto] de 0 a 1 (las líneas gruesas, cada 0,1).`);
};

main().catch((e) => fallo(e?.stack ?? String(e)));
