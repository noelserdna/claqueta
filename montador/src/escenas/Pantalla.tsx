// Plano «pantalla»: la grabación de pantalla (o un recurso) con zoom, marcas y regiones tapadas.
import React from 'react';
import {Audio, Video} from '@remotion/media';
import {Freeze, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import type {ClipPlan, MarcaPlan, PiezaPlan, Segmento, TaparPlan, TramoRitmo} from '../plan/tipos';
import {useTema} from './contexto';
import {contener, encuadreEn, regionEnArea} from './encuadre';
import {pantallaEn, piezasDePantalla, tapasEn} from './cajas';
import type {Efecto, Encuadre, Rect} from './encuadre';
import {conAlfa, contraste, css, mezclar} from './tema';
import type {Tema} from './tema';

export const url = (src: string) => (/^https?:/.test(src) ? src : staticFile(src));
const ES_VIDEO = /\.(mp4|mov|webm|mkv|m4v)$/i;

// --- pistas al ritmo del segmento ---------------------------------------------------------

/** Tramos de ritmo de un clip: los del segmento, o uno solo a ×1 en planes sin ritmo. */
const ritmoDe = (clip: ClipPlan, ritmo: TramoRitmo[] | undefined, fps: number): {ritmo: TramoRitmo[]; desfase: number} => {
  if (ritmo?.length && clip.desfase_s !== undefined) return {ritmo, desfase: clip.desfase_s};
  return {ritmo: [{desde: clip.desde, duracion: clip.duracion, origen_s: 0, factor: 1}], desfase: clip.saltar / fps};
};

/** Fotogramas de fundido del audio en la unión entre dos trozos grabados. */
const FUNDIDO_TROZOS = 2;

/** Un trozo de pista ya colocado: fotogramas del segmento [desde, desde + duracion) y de qué fichero salen. */
export interface TrozoPista {
  desde: number;
  duracion: number;
  src: string;
  /** Fotograma del fichero en que empieza. */
  saltar: number;
  factor: number;
  escala: number;
  /** Fundido de entrada / salida del audio (unión entre trozos grabados). */
  entra: boolean;
  sale: boolean;
}

/**
 * Cómo se reproduce un clip a lo largo del segmento: un trozo por tramo de ritmo y, si la toma se grabó por trozos
 * (`partes`), además uno por cada fichero. Se exporta para poder comprobarlo sin renderizar.
 */
export const trozosDePista = (clip: ClipPlan, r: TramoRitmo[] | undefined, fps: number, audio = false): TrozoPista[] => {
  const partes = clip.partes?.length ? clip.partes : null;
  const {ritmo, desfase} = partes
    ? {ritmo: r?.length ? r : [{desde: clip.desde, duracion: clip.duracion, origen_s: clip.saltar / fps - (clip.desfase_s ?? 0), factor: 1}], desfase: 0}
    : ritmoDe(clip, r, fps);
  const salida: TrozoPista[] = [];
  // Dónde salta el reloj (un tramo cortado, p. ej. una pausa larga): ahí el audio se funde como en la unión de trozos.
  const salta = ritmo.map((t, k) => k > 0 && Math.abs(ritmo[k - 1].origen_s + (ritmo[k - 1].duracion * ritmo[k - 1].factor) / fps - t.origen_s) > 1.5 / fps);
  for (const [k, t] of ritmo.entries()) {
    const n0 = salida.length;
    const a = Math.max(t.desde, clip.desde);
    const b = Math.min(t.desde + t.duracion, clip.desde + clip.duracion);
    if (b <= a || (audio && t.factor !== 1)) continue;
    // Segundo de la toma (reloj de la voz) en el fotograma f del segmento.
    const segundoEn = (f: number) => t.origen_s + ((f - t.desde) * t.factor) / fps;
    if (!partes) {
      const segundo = Math.max(0, segundoEn(a) + desfase);
      salida.push({desde: a, duracion: b - a, src: clip.src, saltar: Math.round(segundo * fps), factor: t.factor, escala: 1, entra: audio && salta[k], sale: audio && Boolean(salta[k + 1])});
      continue;
    }
    const fotogramaDe = (s: number) => t.desde + Math.ceil(((s - t.origen_s) * fps) / t.factor - 1e-6);
    partes.forEach((p, j) => {
      const pa = j === 0 ? -Infinity : fotogramaDe(p.desde_s);
      const pb = j === partes.length - 1 ? Infinity : fotogramaDe(p.hasta_s);
      const x = Math.max(a, pa);
      const y = Math.min(b, pb);
      if (y <= x) return;
      const segundo = Math.max(0, segundoEn(x) + p.desfase_s);
      salida.push({desde: x, duracion: y - x, src: p.src, saltar: Math.round(segundo * fps), factor: t.factor, escala: p.escala ?? 1, entra: x === pa, sale: y === pb});
    });
    if (audio && salida.length > n0) {
      if (salta[k]) salida[n0].entra = true;
      if (salta[k + 1]) salida[salida.length - 1].sale = true;
    }
  }
  return clip.zooms?.length ? partirPorZoom(salida, clip.zooms) : salida;
};

/** Parte los trozos donde cambia el zoom de la cámara (cortes de trozo y de pausa) y les pone su escala. */
const partirPorZoom = (trozos: TrozoPista[], zooms: Array<{desde: number; escala: number}>): TrozoPista[] => {
  const escalaEn = (f: number) => zooms.reduce((e, z) => (z.desde <= f ? z.escala : e), 1);
  const salida: TrozoPista[] = [];
  for (const t of trozos) {
    const bordes = [t.desde, ...zooms.map((z) => z.desde).filter((d) => d > t.desde && d < t.desde + t.duracion), t.desde + t.duracion];
    for (let j = 0; j + 1 < bordes.length; j++) {
      const desde = bordes[j];
      salida.push({...t, desde, duracion: bordes[j + 1] - desde, saltar: t.saltar + Math.round((desde - t.desde) * t.factor), escala: escalaEn(desde), entra: j === 0 && t.entra, sale: j + 2 === bordes.length && t.sale});
    }
  }
  return salida;
};

/**
 * Un clip de la toma al ritmo del segmento: un trozo por tramo, a ×factor en los acelerados.
 * El audio solo suena en los tramos a ×1. Se coloca en fotogramas del segmento (el padre empieza en 0).
 * Si la toma se grabó por trozos, cada fichero va en su sitio; la cámara puede llevar un zoom por trozo y el
 * audio se funde dos fotogramas en cada unión.
 */
export const PistaConRitmo: React.FC<{
  clip: ClipPlan;
  ritmo?: TramoRitmo[];
  audio?: boolean;
  estilo?: React.CSSProperties;
  encaje?: 'cover' | 'contain' | 'fill';
  nombre: string;
}> = ({clip, ritmo, audio, estilo, encaje = 'cover', nombre}) => {
  const {fps} = useVideoConfig();
  return (
    <>
      {trozosDePista(clip, ritmo, fps, audio).map((t, k) => {
        const comun = {src: url(t.src), trimBefore: t.saltar};
        const volumen = t.entra || t.sale
          ? (f: number) => Math.min(1, t.entra ? (f + 1) / (FUNDIDO_TROZOS + 1) : 1, t.sale ? (t.duracion - f) / (FUNDIDO_TROZOS + 1) : 1)
          : undefined;
        const zoom: React.CSSProperties = t.escala !== 1 ? {transform: `scale(${t.escala})`, transformOrigin: '50% 38%'} : {};
        return (
          <Sequence key={k} from={t.desde} durationInFrames={t.duracion} layout="none" name={`${nombre}${t.factor !== 1 ? ` ×${t.factor}` : ''}${clip.partes ? ` · ${t.src.split('/').slice(-3, -1).join('/')}` : ''}`}>
            {audio ? (
              <Audio {...comun} {...(volumen ? {volume: volumen} : {})} />
            ) : (
              <Video {...comun} playbackRate={t.factor} muted objectFit={encaje} style={{width: '100%', height: '100%', ...estilo, ...zoom}} />
            )}
          </Sequence>
        );
      })}
    </>
  );
};

// --- colores de las marcas ------------------------------------------------------------------

/** «acento», el nombre de un nodo del tema («verde», «ambar», «rojo»…) o #RRGGBB. Se aclara si no se lee sobre oscuro. */
export const colorDeMarca = (nombre: string | null, tema: Tema): string => {
  const n = (nombre ?? '').trim().toLowerCase();
  const BASICOS: Record<string, string> = {rojo: '#E5484D', verde: '#46A758', ambar: '#F5A524', ámbar: '#F5A524', azul: '#3E8CF0'};
  let c = tema.color.acento;
  if (/^#[0-9a-f]{6}$/i.test(n)) c = n;
  else if (n && n !== 'acento') {
    const nodo = tema.nodos.find((x) => x.nombre.toLowerCase() === n || (n === 'ámbar' && x.nombre === 'ambar'));
    c = nodo?.borde ?? BASICOS[n] ?? (n === 'marca' && tema.color.degradado ? tema.color.degradado[1] : tema.color.acento);
  }
  return contraste(c, '#000000') < 4 ? mezclar(c, '#FFFFFF', 0.35) : c;
};

// --- marcas ---------------------------------------------------------------------------------

const ENTRADA = 9;

const Etiqueta: React.FC<{rect: Rect; texto: string; color: string; opacidad: number; junto?: boolean}> = ({rect, texto, color, opacidad, junto}) => {
  const tema = useTema();
  const arriba = rect.y > 80;
  const fondo = color;
  const tinta = contraste(fondo, '#000000') > contraste(fondo, '#FFFFFF') ? '#000000' : '#FFFFFF';
  return (
    <div
      style={{
        position: 'absolute',
        left: junto && rect.w < 0 ? rect.x : Math.max(8, rect.x),
        top: junto ? rect.y + rect.h / 2 : arriba ? rect.y - 16 : rect.y + rect.h + 16,
        transform: junto ? (rect.w < 0 ? 'translate(-100%, -50%)' : 'translateY(-50%)') : arriba ? 'translateY(-100%)' : undefined,
        ...css(tema, 'h3', Math.round(tema.estilo.pie.tam * 0.95)),
        fontFamily: tema.tipografia.familia,
        background: fondo,
        color: tinta,
        borderRadius: tema.radio.placa,
        padding: '6px 16px 8px',
        whiteSpace: 'nowrap',
        opacity: opacidad,
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
      }}
    >
      {texto}
    </div>
  );
};

const Flecha: React.FC<{rect: Rect; area: Rect; lado: MarcaPlan['lado']; color: string; avance: number}> = ({rect, area, lado, color, avance}) => {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const desde = lado ?? (cx > area.w * 0.55 ? 'izquierda' : 'derecha');
  const largo = 170;
  const hueco = 14;
  const [hx, hy, dx, dy] =
    desde === 'izquierda'
      ? [rect.x - hueco, cy, -1, 0]
      : desde === 'derecha'
        ? [rect.x + rect.w + hueco, cy, 1, 0]
        : desde === 'arriba'
          ? [cx, rect.y - hueco, 0, -1]
          : [cx, rect.y + rect.h + hueco, 0, 1];
  // Un pequeño vaivén, para que se vea viva.
  const vaiven = 6 * Math.sin(avance * Math.PI * 2);
  const px = hx + dx * vaiven;
  const py = hy + dy * vaiven;
  const tx = px + dx * largo;
  const ty = py + dy * largo;
  const dibujado = Math.min(1, avance * 3);
  const punta = 30;
  // Punta: el vértice en (px, py) y la base hacia la cola, abierta en perpendicular.
  const bx = px + dx * punta;
  const by = py + dy * punta;
  const [qx, qy] = [-dy * punta * 0.62, dx * punta * 0.62];
  return (
    <svg style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}} width={area.w} height={area.h}>
      <line
        x1={tx}
        y1={ty}
        x2={tx + (bx - tx) * dibujado}
        y2={ty + (by - ty) * dibujado}
        stroke={color}
        strokeWidth={10}
        strokeLinecap="round"
        style={{filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.5))'}}
      />
      {dibujado >= 1 ? (
        <polygon
          points={`${px},${py} ${bx + qx},${by + qy} ${bx - qx},${by - qy}`}
          fill={color}
        />
      ) : null}
    </svg>
  );
};

/** Dónde queda la cola de la flecha (para poner allí su etiqueta y no tapar lo señalado). */
export const colaDeFlecha = (rect: Rect, area: Rect, lado: MarcaPlan['lado']): Rect => {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const desde = lado ?? (cx > area.w * 0.55 ? 'izquierda' : 'derecha');
  const d = 14 + 170;
  const x = desde === 'izquierda' ? rect.x - d : desde === 'derecha' ? rect.x + rect.w + d : cx;
  const y = desde === 'arriba' ? rect.y - d : desde === 'abajo' ? rect.y + rect.h + d : cy;
  // w < 0: la etiqueta acaba en la cola (la flecha viene de la izquierda).
  return {x: x + (desde === 'derecha' ? 12 : desde === 'izquierda' ? -12 : 0), y: y - 4, w: desde === 'izquierda' ? -1 : 0, h: 8};
};

/** Una marca sobre la captura, ya en coordenadas del área. `f`: fotogramas desde que entró la marca. */
export const Marca: React.FC<{marca: MarcaPlan; rect: Rect; area: Rect; f: number}> = ({marca, rect, area, f}) => {
  const tema = useTema();
  const {fps} = useVideoConfig();
  const color = colorDeMarca(marca.color, tema);
  const entra = interpolate(f, [0, ENTRADA], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const sale = interpolate(f, [marca.duracion - 6, marca.duracion], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const op = Math.min(entra, sale);
  const pad = 8;
  const r = {x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad};
  let cuerpo: React.ReactNode = null;
  if (marca.tipo === 'recuadro') {
    const escala = 1 + 0.06 * (1 - entra);
    cuerpo = (
      <div
        style={{
          position: 'absolute',
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          border: `5px solid ${color}`,
          borderRadius: 12,
          boxShadow: `0 0 0 2px rgba(0,0,0,0.35), 0 0 28px ${conAlfa(color, 0.55)}`,
          opacity: op,
          transform: `scale(${escala})`,
        }}
      />
    );
  } else if (marca.tipo === 'subrayado') {
    cuerpo = (
      <div
        style={{
          position: 'absolute',
          left: rect.x,
          top: rect.y + rect.h + 4,
          width: rect.w * entra,
          height: 7,
          borderRadius: 4,
          background: color,
          opacity: sale,
          boxShadow: '0 3px 10px rgba(0,0,0,0.45)',
        }}
      />
    );
  } else if (marca.tipo === 'foco') {
    cuerpo = (
      <div
        style={{
          position: 'absolute',
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          borderRadius: 14,
          boxShadow: `0 0 0 4000px rgba(0,0,0,${0.62 * op})`,
          outline: `2px solid ${conAlfa(color, 0.7 * op)}`,
        }}
      />
    );
  } else if (marca.tipo === 'flecha') {
    cuerpo = (
      <div style={{position: 'absolute', inset: 0, opacity: sale}}>
        <Flecha rect={rect} area={area} lado={marca.lado} color={color} avance={f / (fps * 1.2)} />
      </div>
    );
  }
  return (
    <>
      {cuerpo}
      {marca.etiqueta ? (
        <Etiqueta rect={marca.tipo === 'flecha' ? colaDeFlecha(rect, area, marca.lado) : r} texto={marca.etiqueta} color={color} opacidad={op} junto={marca.tipo === 'flecha'} />
      ) : null}
    </>
  );
};

/** Región tapada: desenfoque de lo que hay debajo, o bloque del color de código del tema. */
// Sin fundidos: lo tapado se tapa entero en todos los fotogramas. Un fundido de entrada o salida dejaba ver el dato
// unos fotogramas al empezar la pieza, al pasar de una pieza a la siguiente (dos tapas seguidas en la misma región)
// y en la cola quieta al cambiar de plano. Lo que aparece y desaparece es la captura, y la tapa con ella.
const Tapa: React.FC<{tapa: TaparPlan; rect: Rect}> = ({tapa, rect}) => {
  const tema = useTema();
  const pad = 4;
  const base: React.CSSProperties = {
    position: 'absolute',
    left: rect.x - pad,
    top: rect.y - pad,
    width: rect.w + 2 * pad,
    height: rect.h + 2 * pad,
    borderRadius: 8,
  };
  return tapa.modo === 'bloque' ? (
    <div style={{...base, background: tema.color.codigo, border: `1px solid ${tema.color.linea}`}} />
  ) : (
    <div style={{...base, backdropFilter: 'blur(22px) saturate(0.6)', WebkitBackdropFilter: 'blur(22px)', background: conAlfa(tema.color.fondo, 0.18)}} />
  );
};

// --- la capa ------------------------------------------------------------------------------------

/** Lo que se ve en el área cuando la toma no tiene pantalla.mov: un hueco con la frase (maqueta). */
const SinPantalla: React.FC<{segmento: Segmento}> = ({segmento}) => {
  const tema = useTema();
  const frame = useCurrentFrame();
  const frase = [...segmento.frases].reverse().find((f) => f.desde <= frame) ?? segmento.frases[0];
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: tema.color.codigo,
        border: `3px dashed ${tema.color.marcador}`,
        borderRadius: tema.radio.tarjeta,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '0 120px',
        fontFamily: tema.tipografia.familia,
        color: tema.color.sobreCodigo,
      }}
    >
      <div style={{...css(tema, 'eyebrow'), color: tema.color.marcador}}>Pantalla · toma {segmento.toma} · sin grabar</div>
      <div style={{...css(tema, 'h2', Math.round(tema.estilo.h2.tam * 0.8)), marginTop: 24, maxWidth: 1100}}>{frase?.texto ?? ''}</div>
    </div>
  );
};

/** Medio de una pieza con recurso (imagen o clip), dentro de su caja. Con `tramos` (clip estructurado), cada trozo a su
 * velocidad y, al acabar, el último fotograma quieto. Con `recorte`, solo esa parte del fichero llena la caja. */
const MedioDeRecurso: React.FC<{pieza: PiezaPlan}> = ({pieza}) => {
  const {fps} = useVideoConfig();
  const src = pieza.recurso_src ?? '';
  const pl = pieza.pantalla;
  const estilo: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'fill', display: 'block'};
  let medio: React.ReactNode;
  if (!ES_VIDEO.test(src)) medio = <Img src={url(src)} style={estilo} />;
  else if (pl?.tramos?.length) {
    const reproduce = pl.reproduce ?? pieza.duracion;
    medio = (
      <>
        {pl.tramos.map((t, k) => (
          <Sequence key={k} from={t.desde} durationInFrames={Math.max(1, t.duracion)} layout="none" name={`Clip ${pieza.id}${t.factor !== 1 ? ` ×${t.factor}` : ''}`}>
            <Video src={url(src)} trimBefore={Math.round(t.origen_s * fps)} playbackRate={t.factor} muted objectFit="fill" style={estilo} />
          </Sequence>
        ))}
        {reproduce < pieza.duracion ? (
          <Sequence from={reproduce} durationInFrames={pieza.duracion - reproduce} layout="none" name={`Clip ${pieza.id} quieto`}>
            <Freeze frame={0}>
              <Video src={url(src)} trimBefore={Math.round((pl.congelar_s ?? 0) * fps)} muted objectFit="fill" style={estilo} />
            </Freeze>
          </Sequence>
        ) : null}
      </>
    );
  } else medio = <Video src={url(src)} trimBefore={Math.round((pl?.inicio_s ?? 0) * fps)} muted objectFit="fill" style={estilo} />;
  const r = pl?.recorte;
  if (!r) return <>{medio}</>;
  return (
    <div style={{position: 'absolute', inset: 0, overflow: 'hidden'}}>
      <div style={{position: 'absolute', left: `${(-r[0] / r[2]) * 100}%`, top: `${(-r[1] / r[3]) * 100}%`, width: `${100 / r[2]}%`, height: `${100 / r[3]}%`}}>
        {medio}
      </div>
    </div>
  );
};

/**
 * El área de la captura en el plano «pantalla». Lleva:
 * - la pantalla de la toma al ritmo del segmento (o el hueco de maqueta);
 * - encima, el recurso de la pieza activa si lo trae;
 * - el encuadre (zoom a la región o ken burns) con transiciones suaves;
 * - las regiones tapadas y las marcas de la pieza activa, en coordenadas del área (no engordan con el zoom).
 */
export const CapaPantalla: React.FC<{
  segmento: Segmento;
  area: Rect;
  opacidad: number;
  maqueta?: boolean;
  /** Radio de las esquinas (por defecto, el de la captura en el plano pantalla; 0 a todo el cuadro en sin_presentador). */
  radio?: number;
  /** Lo que se ve cuando la toma no tiene pantalla.mov y no es maqueta (p. ej. la animática de una toma solo con voz). */
  vacio?: React.ReactNode;
}> = ({segmento, area, opacidad, maqueta = true, radio, vacio = null}) => {
  const frame = useCurrentFrame();
  const tema = useTema();
  const transicion = Math.round(tema.planos.transicion * 1.2);
  const piezas = piezasDePantalla(segmento);
  const cajaToma = contener(segmento.aspecto_pantalla ?? 16 / 9, area.w, area.h);
  const cajaDe = (p: PiezaPlan) => (p.pantalla!.fuente === 'toma' ? cajaToma : contener(p.pantalla!.aspecto, area.w, area.h));
  // Al salir del plano pantalla, la captura se desvanece quieta en el último fotograma de su pieza (con lo tapado):
  // nunca asoma el hueco vacío de la toma ni un destello del fondo.
  const cola = (p: PiezaPlan) => {
    const fin = p.desde + p.duracion;
    const siguiente = Math.min(...piezas.filter((q) => q.desde >= fin).map((q) => q.desde), Infinity);
    return Math.max(0, Math.min(transicion, siguiente - fin));
  };
  const efectos: Efecto[] = piezas.map((p) => ({
    desde: p.desde,
    hasta: p.desde + p.duracion + cola(p),
    zoom: p.pantalla!.zoom,
    caja: cajaDe(p),
    kenBurns: !p.pantalla!.zoom && tema.kenBurns > 0,
    kenBurnsCuanto: tema.kenBurns,
  }));
  if (opacidad <= 0.001) return null;
  const e: Encuadre = encuadreEn(frame, efectos, area.w, area.h, transicion);
  const vista = pantallaEn(segmento, frame, tema);
  const activa = vista?.pieza ?? null;
  const caja = activa ? cajaDe(activa) : cajaToma;
  const tapas = tapasEn(segmento, frame, tema);
  const pantalla = segmento.clips.pantalla;
  return (
    <div
      style={{
        position: 'absolute',
        left: area.x,
        top: area.y,
        width: area.w,
        height: area.h,
        opacity: opacidad,
        transform: `scale(${0.96 + 0.04 * opacidad})`,
        overflow: 'hidden',
        borderRadius: radio ?? tema.radio.tarjeta * 0.6,
        boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{position: 'absolute', left: 0, top: 0, width: area.w, height: area.h, transformOrigin: '0 0', transform: `translate(${e.tx}px, ${e.ty}px) scale(${e.s})`}}>
        <div style={{position: 'absolute', left: cajaToma.x, top: cajaToma.y, width: cajaToma.w, height: cajaToma.h, background: tema.color.fondo}}>
          {pantalla ? (
            <PistaConRitmo clip={pantalla} ritmo={segmento.ritmo} encaje="fill" nombre="Pantalla" />
          ) : maqueta ? (
            <SinPantalla segmento={segmento} />
          ) : (
            vacio
          )}
        </div>
        {piezas
          .filter((p) => p.pantalla!.fuente === 'recurso' && p.recurso_src)
          .map((p) => {
            const c = cajaDe(p);
            return (
              <Sequence key={String(p.id)} from={p.desde} durationInFrames={p.duracion + cola(p)} layout="none" name={`Recurso ${p.id}`}>
                <div style={{position: 'absolute', left: 0, top: 0, width: area.w, height: area.h, background: tema.color.fondo}}>
                  <div style={{position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h}}>
                    <Quieto desde={p.duracion}>
                      <MedioDeRecurso pieza={p} />
                    </Quieto>
                  </div>
                </div>
              </Sequence>
            );
          })}
      </div>
      {tapas.map((t, k) => (
        <Tapa key={k} tapa={t} rect={regionEnArea(t.region, caja, e)} />
      ))}
      {activa && vista && !vista.quieta
        ? activa.pantalla!.marcas
            .filter((m) => m.desde <= vista.f && vista.f < m.desde + m.duracion)
            .map((m, k) => <Marca key={k} marca={m} rect={regionEnArea(m.region, caja, e)} area={area} f={vista.f - m.desde} />)
        : null}
    </div>
  );
};

/** A partir del fotograma `desde` (de su secuencia), el contenido se queda quieto en el anterior. */
const Quieto: React.FC<{desde: number; children: React.ReactNode}> = ({desde, children}) => {
  const f = useCurrentFrame();
  return f >= desde ? <Freeze frame={Math.max(0, desde - 1)}>{children}</Freeze> : <>{children}</>;
};

/** «×4» mientras la pantalla va acelerada. */
export const IndicadorRitmo: React.FC<{segmento: Segmento}> = ({segmento}) => {
  const frame = useCurrentFrame();
  const tema = useTema();
  // El ritmo de la toma o, si no, el del clip de la pieza de pantalla que está en el cuadro (desde ×1,5).
  const deClip = (): TramoRitmo | undefined => {
    for (const p of segmento.piezas) {
      if (!p.pantalla?.tramos?.length || frame < p.desde || frame >= p.desde + p.duracion) continue;
      const enPlano = (segmento.composicion ?? []).some((c) => c.pieza === p.id && (c.composicion === 'pantalla' || c.composicion === 'sin_presentador') && c.desde <= frame && frame < c.desde + c.duracion);
      if (!enPlano) continue;
      const x = p.pantalla.tramos.find((r) => r.factor >= 1.5 && p.desde + r.desde <= frame && frame < p.desde + r.desde + r.duracion);
      if (x) return {...x, desde: p.desde + x.desde, factor: Math.round(x.factor * 10) / 10};
    }
    return undefined;
  };
  const t = (segmento.ritmo ?? []).find((r) => r.factor !== 1 && r.desde <= frame && frame < r.desde + r.duracion) ?? deClip();
  if (!t) return null;
  const op = Math.min(
    interpolate(frame - t.desde, [0, 6], [0, 1], {extrapolateRight: 'clamp'}),
    interpolate(t.desde + t.duracion - frame, [0, 6], [0, 1], {extrapolateRight: 'clamp'}),
  );
  const factor = Number.isInteger(t.factor) ? String(t.factor) : t.factor.toFixed(1).replace('.', ',');
  // Con un aviso arriba (banda ancha arriba a la izquierda), la pastilla baja para no pisarlo.
  const hayAviso = segmento.piezas.some((p) => p.carril === 'aviso' && p.desde <= frame && frame < p.desde + p.duracion);
  return (
    <div style={{position: 'absolute', top: tema.margen.y + (hayAviso ? 190 : 0), left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: op}}>
      <div
        style={{
          ...css(tema, 'h3', Math.round(tema.estilo.h3.tam * 0.8)),
          fontFamily: tema.tipografia.familia,
          fontVariantNumeric: 'tabular-nums',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          background: tema.color.placa,
          color: tema.color.tinta,
          border: `2px solid ${tema.color.linea}`,
          borderRadius: tema.radio.pastilla,
          padding: '8px 22px 10px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        }}
      >
        {/* El ▶▶ va en SVG y no como texto: la fuente del tema no tiene el glifo y el respaldo del navegador
            a veces no carga en las pestañas del render (salía la caja «NO GLYPH» en algunos tramos). */}
        <svg viewBox="0 0 20 10" style={{width: '1.15em', height: '0.58em', flex: 'none'}} aria-hidden>
          <path d="M0 0 L9 5 L0 10 Z M10 0 L19 5 L10 10 Z" fill={tema.color.acento} />
        </svg>
        <span>×{factor}</span>
      </div>
    </div>
  );
};
