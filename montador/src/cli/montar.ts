// claqueta-montar: hoja de montaje + tomas + tiempos → plan.json → MP4.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {combinarRegiones, construirPlan} from '../plan';
import type {Montaje, Plan, Regiones} from '../plan';
import {avisosTema, opcionesPlanDelTema, resolverTema} from '../escenas/tema';
import {escribirTextosWeb, paraWeb} from './web';
import {resumenVerificacion, verificarPlan} from '../escenas/verificar';
import type {TemaProyecto} from '../escenas/tema';
import {colorearCodigo} from './codigo';
import {carpetaDelVideo, descubrir} from './descubrir';
import {medirMedios} from './medir';
import {prepararPublica} from './publica';
import {prepararFuentes} from './fuentes';
import {normalizar} from './normalizar';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONCURRENCIA_MAXIMA = 4;

const AYUDA = `claqueta-montar <vídeo> --proyecto <carpeta> [opciones]

  <vídeo>                 nombre de la hoja sin extensión, p. ej. 15-1.3.70
  --proyecto <carpeta>    carpeta de proyecto (dentro: montaje/<vídeo>.json y, si quiere, tema.json)
  --tema <fichero.json>   usa este tema en vez de <proyecto>/tema.json («no» = tema por defecto)
  --tomas <carpeta>       carpeta de tomas del grabador (dentro: <vídeo>/toma-NN/intento-K/)
  --tiempos <carpeta>     carpeta hecho/ del procesador (dentro: <vídeo>/toma-NN-intento-K/tiempos.json)
  --hoja <fichero.json>   monta esta hoja en vez de <proyecto>/montaje/<vídeo>.json (p. ej. la de claqueta-ajustar-montaje)
  --regiones <fichero>    regiones fijadas tras grabar (por defecto <proyecto>/regiones/<vídeo>.json; «no» = sin)
  --repos <carpeta>       carpeta con los clones de los repos citados como repo@ref:ruta (código con git show)
  --maqueta               lo que falte (tiempos, clips, voz) se pinta como animática en vez de dar error
  --salida <fichero.mp4>  por defecto out/<vídeo>.mp4 (out/<vídeo>-maqueta.mp4 en maqueta)
  --desde-toma N          primera toma que entra
  --hasta-toma M          última toma que entra
  --estudio               abre Remotion Studio con el plan en vez de renderizar
  --solo-plan             calcula y guarda el plan, y no renderiza
  --subtitulos            subtítulos palabra a palabra
  --marcadores / --sin-marcadores   fuerza o quita los marcadores de «falta recurso»
  --variante <id>         monta las piezas marcadas con solo_variante = <id>
  --margen <s>            aire antes y después de la voz de cada toma (0.25)
  --sin-proxy             monta con los clips de cámara originales aunque haya camara.proxy.mp4
  --pausa-max <s|no>      pausa más larga dentro de una toma; lo que pase se corta, disimulado (0.4; la hoja: pausa_max_s)
  --fps <n>               30
  --concurrencia <n>      pestañas de render a la vez (máximo y valor por defecto: ${CONCURRENCIA_MAXIMA})
  --escala <n>            1 = 1920×1080; 0.5 para una prueba rápida
  --crf <n>               calidad H.264 (18; más alto = más pequeño)
  --sin-normalizar        no pasa el audio a −16 LUFS al acabar
  --web                   salida para la web: el MP4 en H.264 1080p30 con faststart y audio AAC mono, y junto a él
                          <vídeo>.vtt (subtítulos), <vídeo>.capitulos.json y <vídeo>.capitulos.vtt (con --solo-plan,
                          solo los textos)
  --sin-verificar         renderiza aunque la verificación del plan encuentre errores (presentador tapado o
                          fuera, textos que se pisan, cosas fuera de pantalla, zonas sin tapar)
`;

const fallo = (mensaje: string): never => {
  console.error(`\n✗ ${mensaje}\n`);
  process.exit(1);
};

const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const resumen = (plan: Plan) => {
  console.log(`\n${plan.video} · ${plan.titulo}`);
  console.log(`${plan.segmentos.length} toma(s) · ${reloj(plan.duracion_s)} · ${plan.ancho}×${plan.alto} a ${plan.fps} fps${plan.maqueta ? ' · MAQUETA' : ''}${plan.presentador === false ? ' · SIN PRESENTADOR' : ''}\n`);
  for (const s of plan.segmentos) {
    const clips = (['camara', 'pantalla', 'voz'] as const).filter((c) => s.clips[c]).join('+') || 'sin clips';
    console.log(
      `  ${reloj(s.desde / plan.fps).padStart(5)}  toma ${String(s.toma).padStart(2)}  ${s.plano.padEnd(8)} ${(s.duracion / plan.fps).toFixed(1).padStart(6)} s  ${s.tiempos.padEnd(9)} ${clips}`,
    );
    for (const p of s.piezas) {
      const texto = p.texto.replace(/\n/g, ' / ');
      console.log(
        `         ${reloj(p.t_s).padStart(5)}  +${(p.duracion / plan.fps).toFixed(1).padStart(5)} s  ${p.carril.padEnd(8)} ${String(p.id).padStart(3)} ${p.tipo.padEnd(16)} ${texto.slice(0, 60)}${texto.length > 60 ? '…' : ''}`,
      );
    }
  }
  if (plan.avisos.length) {
    console.log(`\nAvisos (${plan.avisos.length}):`);
    for (const a of plan.avisos) console.log(`  · ${a}`);
  }
  const notas = plan.segmentos.reduce((n, s) => n + s.notas.length, 0);
  if (notas) console.log(`\n${notas} nota(s) de montaje que esta versión no aplica sola (tapar, acelerar…): están en el plan, en «notas».`);
};

const main = async () => {
  const {values: o, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      proyecto: {type: 'string'},
      tomas: {type: 'string'},
      tiempos: {type: 'string'},
      hoja: {type: 'string'},
      regiones: {type: 'string'},
      repos: {type: 'string'},
      maqueta: {type: 'boolean', default: false},
      salida: {type: 'string'},
      'desde-toma': {type: 'string'},
      'hasta-toma': {type: 'string'},
      estudio: {type: 'boolean', default: false},
      'solo-plan': {type: 'boolean', default: false},
      subtitulos: {type: 'boolean', default: false},
      marcadores: {type: 'boolean'},
      'sin-marcadores': {type: 'boolean'},
      variante: {type: 'string'},
      tema: {type: 'string'},
      margen: {type: 'string'},
      'pausa-max': {type: 'string'},
      'sin-proxy': {type: 'boolean', default: false},
      fps: {type: 'string'},
      concurrencia: {type: 'string'},
      escala: {type: 'string'},
      crf: {type: 'string'},
      'sin-normalizar': {type: 'boolean', default: false},
      web: {type: 'boolean', default: false},
      'sin-verificar': {type: 'boolean', default: false},
      ayuda: {type: 'boolean', short: 'h', default: false},
      help: {type: 'boolean', default: false},
    },
  });
  if (o.ayuda || o.help) return void console.log(AYUDA);
  const video = positionals[0]?.replace(/\.(json|txt)$/, '');
  if (!video || !o.proyecto) return fallo(`Falta el vídeo o --proyecto.\n\n${AYUDA}`);
  const numero = (nombre: string, valor: string | undefined): number | undefined => {
    if (valor === undefined) return undefined;
    const n = Number(valor);
    return Number.isFinite(n) ? n : fallo(`--${nombre} tiene que ser un número.`);
  };

  // 1. Leer la hoja y lo que haya grabado.
  const proyecto = resolve(o.proyecto);
  const rutaHoja = o.hoja ? resolve(o.hoja) : join(proyecto, 'montaje', `${video}.json`);
  if (!existsSync(rutaHoja)) return fallo(`No existe la hoja de montaje ${rutaHoja}`);
  let montaje: Montaje;

  try {
    montaje = JSON.parse(readFileSync(rutaHoja, 'utf8'));
  } catch (e) {
    return fallo(`La hoja ${rutaHoja} no es JSON válido: ${(e as Error).message}`);
  }
  // 1b. Regiones fijadas después de grabar (zoom, marcas, tapar, acelerar): se combinan con la hoja.
  const avisosRegiones: string[] = [];
  const rutaRegiones = o.regiones === 'no' ? null : resolve(o.regiones ?? join(proyecto, 'regiones', `${video}.json`));
  if (rutaRegiones && existsSync(rutaRegiones)) {
    let regiones: Regiones;
    try {
      regiones = JSON.parse(readFileSync(rutaRegiones, 'utf8'));
    } catch (e) {
      return fallo(`Las regiones ${rutaRegiones} no son JSON válido: ${(e as Error).message}`);
    }
    montaje = combinarRegiones(montaje, regiones, (m) => avisosRegiones.push(m));
    console.log(`Regiones: ${rutaRegiones}`);
  } else if (o.regiones && o.regiones !== 'no') return fallo(`No existe el fichero de regiones ${rutaRegiones}`);

  // 1c. Tema: lo marca el proyecto (también decide las esquinas preferidas de la tarjeta).
  const rutaTema = o.tema === 'no' ? null : resolve(o.tema ?? join(proyecto, 'tema.json'));
  let tema: TemaProyecto | null = null;
  if (rutaTema && existsSync(rutaTema)) {
    try {
      tema = JSON.parse(readFileSync(rutaTema, 'utf8'));
    } catch (e) {
      return fallo(`El tema ${rutaTema} no es JSON válido: ${(e as Error).message}`);
    }
  } else if (o.tema && o.tema !== 'no') return fallo(`No existe el tema ${rutaTema}`);
  const temaResuelto = resolverTema(tema);

  const tomasVideo = carpetaDelVideo(o.tomas, video);
  const tiemposVideo = carpetaDelVideo(o.tiempos, video);
  if (o.tomas && !tomasVideo) console.warn(`  · no existe la carpeta de tomas ${o.tomas}`);
  if (o.tiempos && !tiemposVideo) console.warn(`  · no existe la carpeta de tiempos ${o.tiempos}`);
  const {entradas, avisos: avisosDisco, enDisco} = descubrir(montaje, video, tomasVideo, tiemposVideo, proyecto, 'tomas', o.repos ? resolve(o.repos) : null, !o['sin-proxy']);
  const medios = await medirMedios(enDisco);
  for (const e of entradas) e.medios = medios;

  // 2. Calcular el plan.
  const margen = numero('margen', o.margen);
  let plan: Plan;
  try {
    plan = construirPlan(montaje, entradas, {
      video,
      fps: numero('fps', o.fps),
      maqueta: o.maqueta,
      desde_toma: numero('desde-toma', o['desde-toma']),
      hasta_toma: numero('hasta-toma', o['hasta-toma']),
      margen_antes_s: margen,
      margen_despues_s: margen,
      subtitulos: o.subtitulos,
      marcadores: o['sin-marcadores'] ? false : o.marcadores,
      variante: o.variante ?? (typeof montaje.variante === 'string' ? montaje.variante : null),
      esquinas: temaResuelto.planos.pantalla.esquinas,
      transicion: temaResuelto.planos.transicion,
      // Vídeo sin presentador y regla de los zooms juntos (el tema; la hoja, con su `presentador`, manda).
      ...opcionesPlanDelTema(tema),
      ...(o['pausa-max'] === undefined ? {} : {pausa_max_s: o['pausa-max'] === 'no' ? null : numero('pausa-max', o['pausa-max'])}),
    });
  } catch (e) {
    return fallo((e as Error).message);
  }
  plan.avisos.unshift(...avisosTema(tema), ...avisosRegiones, ...avisosDisco);
  plan.avisos.push(...(await colorearCodigo(plan, temaResuelto.color.codigo, typeof tema?.shiki === 'string' ? tema.shiki : null)));
  if (plan.maqueta && !o.maqueta) {
    resumen(plan);
    return fallo('Falta algún clip o la voz de alguna toma (mira los avisos). Con --maqueta se monta igual, con animática.');
  }

  // 2b. Verificar el plan antes de renderizar: presentador siempre en imagen, textos sin pisarse, nada fuera de la
  //     pantalla y lo que hay que tapar, tapado todo el rato que se ve.
  const incidencias = verificarPlan(plan, temaResuelto, {hoja: montaje});
  const errores = incidencias.filter((i) => i.nivel === 'error').length;
  plan.verificacion = {errores, avisos: incidencias.length - errores, incidencias};

  // 3. Guardar el plan, a la vista.
  const salida = resolve(o.salida ?? join('out', `${video}${plan.maqueta ? '-maqueta' : ''}.mp4`));
  const rutaPlan = salida.replace(/\.[^.]+$/, '') + '.plan.json';
  const trabajo = join(dirname(salida), '.claqueta', basename(salida).replace(/\.[^.]+$/, ''));
  mkdirSync(trabajo, {recursive: true});
  writeFileSync(rutaPlan, JSON.stringify(plan, null, 2));
  resumen(plan);
  console.log(`\n${resumenVerificacion(incidencias)}`);
  console.log(`\nPlan: ${rutaPlan}`);
  // Para la web: subtítulos y capítulos ya con la línea de tiempo final (no hace falta el render).
  if (o.web) for (const f of escribirTextosWeb(plan, montaje, salida.replace(/\.[^.]+$/, ''))) console.log(`Web: ${f}`);
  if (errores && !o['sin-verificar']) {
    return fallo(`La verificación del plan encontró ${errores} error(es) (arriba). Corrige la hoja o las regiones; --sin-verificar renderiza igual.`);
  }
  if (o['solo-plan']) return;

  // 3b. Aspecto: el tema lo pone el proyecto.
  const publica = prepararPublica(trabajo, tomasVideo, proyecto);
  const {fuentes: fuentesTema, avisos: avisosFuentes} = await prepararFuentes(tema, proyecto, publica);
  // Monoespaciada de la escena de código (OFL), con la misma caché: solo si hay código.
  const hayCodigo = plan.segmentos.some((s) => s.piezas.some((p) => p.codigo));
  const mono = hayCodigo
    ? await prepararFuentes({tipografia: {familia: 'JetBrains Mono', fuente_google: 'JetBrains Mono:wght@400;700'}}, proyecto, publica)
    : {fuentes: [], avisos: []};
  const fuentes = [...fuentesTema, ...mono.fuentes];
  avisosFuentes.push(...mono.avisos);
  for (const a of avisosFuentes) console.warn(`  · ${a}`);
  console.log(`Tema: ${tema ? `${tema.nombre ?? 'del proyecto'} (${rutaTema})` : 'el de Claqueta (el proyecto no trae tema.json)'}`);
  const inputProps = {plan, tema, fuentes};
  const rutaProps = join(trabajo, 'props.json');
  writeFileSync(rutaProps, JSON.stringify(inputProps));

  // 4a. Studio.
  if (o.estudio) {
    console.log('\nAbriendo Remotion Studio (Ctrl+C para cerrar)…');
    const hijo = spawn(
      join(RAIZ, 'node_modules', '.bin', 'remotion'),
      ['studio', 'src/index.ts', `--props=${rutaProps}`, `--public-dir=${publica}`],
      {cwd: RAIZ, stdio: 'inherit'},
    );
    await new Promise<void>((ok) => hijo.on('close', () => ok()));
    return;
  }

  // 4b. Render.
  const concurrencia = Math.max(1, Math.min(CONCURRENCIA_MAXIMA, numero('concurrencia', o.concurrencia) ?? CONCURRENCIA_MAXIMA));
  const {bundle} = await import('@remotion/bundler');
  const {renderMedia, selectComposition} = await import('@remotion/renderer');
  const t0 = Date.now();
  process.stdout.write('\nEmpaquetando… ');
  const serveUrl = await bundle({entryPoint: join(RAIZ, 'src', 'index.ts'), publicDir: publica, onProgress: () => undefined});
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s`);

  const composition = await selectComposition({serveUrl, id: 'Montaje', inputProps, logLevel: 'error'});
  const t1 = Date.now();
  let ultimo = -1;
  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    codec: 'h264',
    audioCodec: 'aac',
    outputLocation: salida,
    concurrency: concurrencia,
    crf: numero('crf', o.crf) ?? 18,
    pixelFormat: 'yuv420p',
    imageFormat: 'jpeg',
    jpegQuality: 92,
    scale: numero('escala', o.escala) ?? 1,
    enforceAudioTrack: true,
    logLevel: 'error',
    overwrite: true,
    onProgress: ({progress, renderedFrames}) => {
      const p = Math.floor(progress * 20);
      if (p !== ultimo) {
        ultimo = p;
        process.stdout.write(`\rRenderizando… ${String(Math.round(progress * 100)).padStart(3)} %  (${renderedFrames}/${plan.duracion} fotogramas)`);
      }
    },
  });
  const render_s = (Date.now() - t1) / 1000;
  console.log(`\rRenderizado en ${render_s.toFixed(1)} s con ${concurrencia} pestaña(s): ${(render_s / (plan.duracion_s / 60)).toFixed(1)} s por minuto de vídeo.            `);
  rmSync(serveUrl, {recursive: true, force: true});

  // 5. Sonoridad.
  if (!o['sin-normalizar'] && plan.segmentos.some((s) => s.clips.voz)) {
    process.stdout.write('Normalizando a −16 LUFS… ');
    const r = await normalizar(salida);
    console.log(r.hecho ? `hecho (estaba a ${r.medido_lufs} LUFS)` : `no hace falta: ${r.motivo}`);
  }
  if (o.web) {
    process.stdout.write('Para la web (H.264 1080p30, AAC mono, faststart)… ');
    const r = await paraWeb(salida, {ancho: Math.round(plan.ancho * (numero('escala', o.escala) ?? 1)), alto: Math.round(plan.alto * (numero('escala', o.escala) ?? 1)), fps: plan.fps});
    console.log(r.recodificado ? 'hecho (recodificado a 1920×1080 a 30 fps)' : 'hecho');
  }
  console.log(`\n✓ ${salida}  (${(statSync(salida).size / 1e6).toFixed(1)} MB)`);
  writeFileSync(
    join(trabajo, 'render.json'),
    JSON.stringify({video, salida, duracion_s: plan.duracion_s, render_s, s_por_minuto: render_s / (plan.duracion_s / 60), concurrencia}, null, 2),
  );
};

main().catch((e) => fallo(e?.stack ?? String(e)));
