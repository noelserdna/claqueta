import React from 'react';
import {Audio, Video} from '@remotion/media';
import {AbsoluteFill, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import type {ClipPlan, Segmento, TramoFondo} from '../plan/tipos';
import {useTema} from './contexto';
import {css} from './tema';
import type {Tema} from './tema';
import {encoger, pesosPalabra, recortar} from './texto';

/** ¿Se pinta la animática en este tramo? (falta el clip del plano, o la toma es solo de voz) */
export const esAnimatica = (segmento: Segmento, tramo: TramoFondo): boolean =>
  tramo.plano === 'camara' ? !segmento.clips.camara : !segmento.clips.pantalla;

const url = (src: string) => (/^https?:/.test(src) ? src : staticFile(src));

/** Un clip de vídeo colocado dentro de un tramo que empieza en `tramoDesde` (fotogramas del segmento). */
const ClipVideo: React.FC<{clip: ClipPlan; tramoDesde: number; nombre: string; estilo: React.CSSProperties; encaje: 'cover' | 'contain'}> = ({
  clip,
  tramoDesde,
  nombre,
  estilo,
  encaje,
}) => (
  <Sequence from={Math.max(0, clip.desde - tramoDesde)} layout="none" name={nombre}>
    <Video
      src={url(clip.src)}
      trimBefore={clip.saltar + Math.max(0, tramoDesde - clip.desde)}
      muted
      objectFit={encaje}
      style={estilo}
    />
  </Sequence>
);

const lleno: React.CSSProperties = {position: 'absolute', inset: 0, width: '100%', height: '100%'};

const circulo = (tema: Tema): React.CSSProperties => ({
  position: 'absolute',
  right: tema.camara.margen,
  bottom: tema.camara.margen,
  width: tema.camara.diametro,
  height: tema.camara.diametro,
  borderRadius: '50%',
  overflow: 'hidden',
  boxSizing: 'border-box',
});

/** Voz de la toma. */
export const Voz: React.FC<{clip: ClipPlan}> = ({clip}) => (
  <Sequence from={clip.desde} durationInFrames={clip.duracion} layout="none" name="Voz">
    <Audio src={url(clip.src)} trimBefore={clip.saltar} />
  </Sequence>
);

/**
 * Fondo de un tramo:
 * - `camara`: la cámara a pantalla completa.
 * - `pantalla` y `demo`: la pantalla a pantalla completa y, si hay cámara, en un círculo abajo a la derecha.
 * Si falta el clip que toca, se pinta la animática.
 */
export const Fondo: React.FC<{segmento: Segmento; tramo: TramoFondo; video: string}> = ({segmento, tramo, video}) => {
  const tema = useTema();
  const {camara, pantalla} = segmento.clips;
  if (tramo.plano === 'camara') {
    return camara ? (
      <AbsoluteFill style={{background: tema.color.fondo}}>
        <ClipVideo clip={camara} tramoDesde={tramo.desde} nombre="Cámara" estilo={lleno} encaje="cover" />
      </AbsoluteFill>
    ) : (
      <Animatica segmento={segmento} tramo={tramo} video={video} />
    );
  }
  if (!pantalla) return <Animatica segmento={segmento} tramo={tramo} video={video} />;
  return (
    <AbsoluteFill style={{background: tema.color.fondo}}>
      <ClipVideo clip={pantalla} tramoDesde={tramo.desde} nombre="Pantalla" estilo={lleno} encaje="contain" />
      {camara ? (
        <div style={{...circulo(tema), border: `${tema.camara.borde}px solid ${tema.color.tinta}`, boxShadow: '0 10px 36px rgba(0,0,0,0.45)'}}>
          <ClipVideo clip={camara} tramoDesde={tramo.desde} nombre="Cámara (círculo)" estilo={{width: '100%', height: '100%'}} encaje="cover" />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const NOMBRE_PLANO = {camara: 'cámara', pantalla: 'pantalla', demo: 'demo'} as const;

const reloj = (segundos: number) => {
  const s = Math.max(0, Math.floor(segundos));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Animática: fondo neutro con la frase que se está diciendo en grande.
 * Sirve para ver el vídeo antes de grabarlo (o mientras falta un clip).
 */
export const Animatica: React.FC<{segmento: Segmento; tramo: TramoFondo; video: string}> = ({segmento, tramo, video}) => {
  const frame = useCurrentFrame() + tramo.desde; // fotograma del segmento
  const {fps} = useVideoConfig();
  const tema = useTema();
  const c = tema.color.maqueta;
  const {frases} = segmento;
  let actual = 0;
  for (let k = 0; k < frases.length; k++) if (frases[k].desde <= frame) actual = k;
  const frase = frases[actual];
  const acciones = segmento.acciones.filter((a) => a.desde <= frame && frame < a.desde + a.duracion);
  const cuerpo = encoger(tema.estilo.h2.tam, {caracteres: frase?.texto.length ?? 0, maxCaracteres: 70});
  const peso = pesosPalabra(tema.estilo.h2.peso);
  return (
    <AbsoluteFill style={{background: c.fondo, fontFamily: tema.tipografia.familia, color: c.tinta}}>
      {/* Arranca a media altura para no pisar los avisos y marcadores de arriba. */}
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-start', padding: '372px 220px 0'}}>
        <div style={{...css(tema, 'eyebrow'), color: c.suave}}>
          Toma {segmento.toma}
          {segmento.bloque ? ` · ${segmento.bloque}` : ''} · {NOMBRE_PLANO[tramo.plano]}
        </div>
        {frase ? (
          <div
            style={{
              ...css(tema, 'h2', cuerpo),
              lineHeight: 1.22,
              textAlign: 'center',
              textWrap: 'balance',
              marginTop: 28,
              maxWidth: 1480,
            }}
          >
            {frase.palabras.map((w, k) => (
              <span key={k} style={{color: frame >= w.desde ? c.tinta : c.suave, fontWeight: w.enfasis ? peso.enfasis : peso.normal}}>
                {w.w}{' '}
              </span>
            ))}
          </div>
        ) : null}
        <div style={{display: 'flex', flexDirection: 'column', gap: 12, marginTop: 44, minHeight: 120, alignItems: 'center'}}>
          {acciones.map((a, k) => (
            <div
              key={k}
              style={{
                fontFamily: tema.tipografia.codigo,
                fontSize: tema.estilo.codigo.tam,
                lineHeight: 1.3,
                color: tema.color.sobreCodigo,
                background: tema.color.codigo,
                borderRadius: tema.radio.placa,
                padding: '10px 20px',
                maxWidth: 1300,
              }}
            >
              <span style={{color: tema.color.acento}}>»</span> {a.accion}
              {a.detalle ? `: ${recortar(a.detalle, 120)}` : ''}
            </div>
          ))}
        </div>
      </AbsoluteFill>
      {tramo.plano !== 'camara' && !segmento.sin_camara ? (
        <div
          style={{
            ...circulo(tema),
            border: `4px dashed ${c.suave}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 24,
            color: c.suave,
          }}
        >
          cámara
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 40,
          background: c.banda,
          color: tema.color.sobreCodigo,
          opacity: 0.9,
          fontSize: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span>
          {segmento.solo_voz ? 'SOLO VOZ' : 'MAQUETA'} · {video} · toma {segmento.toma} · frase {Math.min(actual + 1, frases.length)}/
          {frases.length} · {segmento.tiempos === 'estimados' ? 'tiempos estimados' : segmento.solo_voz ? 'sin cámara' : 'falta el clip'}
        </span>
        <span>{reloj((segmento.desde + frame) / fps)}</span>
      </div>
    </AbsoluteFill>
  );
};
