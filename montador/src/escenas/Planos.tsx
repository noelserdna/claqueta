// Capas de los planos de composición: el fondo del tema y la tarjeta del presentador.
import React from 'react';
import {AbsoluteFill, Img, useCurrentFrame} from 'remotion';
import type {Segmento} from '../plan/tipos';
import {useTema} from './contexto';
import {seVe} from './encuadre';
import type {Tarjeta} from './encuadre';
import {Animatica} from './Fondo';
import {PistaConRitmo, url} from './Pantalla';
import {conAlfa, css, fondoDeMarca} from './tema';

/** Fondo de los planos con presentador: el del tema, con un brillo suave de los colores de marca y una retícula tenue. */
export const FondoTema: React.FC = () => {
  const tema = useTema();
  const frame = useCurrentFrame();
  const [a, b] = tema.color.degradado ?? [tema.color.acento, tema.color.marcador];
  // El brillo deriva muy despacio para que el fondo no parezca una foto.
  const deriva = Math.sin(frame / 240) * 4;
  return (
    <AbsoluteFill style={{background: tema.color.fondo}}>
      {tema.planos.fondo.brillo ? (
        <AbsoluteFill
          style={{
            background: [
              `radial-gradient(ellipse 60% 70% at ${18 + deriva}% ${30 - deriva}%, ${conAlfa(a, 0.2)}, transparent 70%)`,
              `radial-gradient(ellipse 55% 65% at ${80 - deriva}% ${78 + deriva}%, ${conAlfa(b, 0.18)}, transparent 70%)`,
            ].join(', '),
          }}
        />
      ) : null}
      {tema.planos.fondo.reticula ? (
        <AbsoluteFill
          style={{
            backgroundImage: `linear-gradient(${conAlfa(tema.color.tinta, 0.045)} 1px, transparent 1px), linear-gradient(90deg, ${conAlfa(tema.color.tinta, 0.045)} 1px, transparent 1px)`,
            backgroundSize: '72px 72px',
            backgroundPosition: '-1px -1px',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

/** Hueco de la cámara cuando la toma no la tiene (maqueta): una silueta, para ver la composición. */
const SinCamara: React.FC = () => {
  const tema = useTema();
  const c = tema.color.maqueta;
  return (
    <AbsoluteFill style={{background: tema.color.papelAlto, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden'}}>
      <svg viewBox="0 0 200 240" style={{width: '70%', maxHeight: '86%'}} preserveAspectRatio="xMidYMax meet">
        <circle cx="100" cy="78" r="44" fill={c.suave} opacity={0.5} />
        <path d="M10 240 C 14 160, 60 132, 100 132 C 140 132, 186 160, 190 240 Z" fill={c.suave} opacity={0.5} />
      </svg>
      <div style={{position: 'absolute', top: 18, left: 0, right: 0, textAlign: 'center', ...css(tema, 'eyebrow', 18), color: c.suave}}>cámara</div>
    </AbsoluteFill>
  );
};

/**
 * El presentador: la cámara recortada en la tarjeta del plano (a pantalla completa en «cámara»).
 * La tarjeta crece y encoge entre planos; el vídeo va recortado (cover) y centrado.
 */
export const TarjetaPresentador: React.FC<{segmento: Segmento; tarjeta: Tarjeta; video: string}> = ({segmento, tarjeta, video}) => {
  const tema = useTema();
  const camara = segmento.clips.camara;
  const lleno = tarjeta.marco < 0.02;
  // Plano sin_presentador o vídeo sin presentador: no hay tarjeta (ni vacía). Entre medias, sale o entra con un fundido.
  const opacidad = segmento.sin_presentador ? 0 : seVe(tarjeta);
  if (opacidad <= 0.001) return null;
  // Sin cámara y a pantalla completa: la animática de siempre.
  if (!camara && lleno) {
    const animatica = <Animatica segmento={segmento} tramo={{desde: 0, duracion: segmento.duracion, plano: 'camara'}} video={video} />;
    return opacidad < 1 ? <AbsoluteFill style={{opacity: opacidad}}>{animatica}</AbsoluteFill> : animatica;
  }
  const borde = tema.planos.tarjeta.borde * tarjeta.marco;
  return (
    <div
      style={{
        ...(opacidad < 1 ? {opacity: opacidad} : {}),
        position: 'absolute',
        left: tarjeta.x,
        top: tarjeta.y,
        width: tarjeta.w,
        height: tarjeta.h,
        borderRadius: tarjeta.radio,
        padding: borde,
        boxSizing: 'border-box',
        background: borde > 0 ? fondoDeMarca(tema, 135) : 'transparent',
        boxShadow: `0 ${24 * tarjeta.marco}px ${70 * tarjeta.marco}px rgba(0,0,0,${0.5 * tarjeta.marco})`,
      }}
    >
      <div style={{position: 'relative', width: '100%', height: '100%', borderRadius: Math.max(0, tarjeta.radio - borde), overflow: 'hidden', background: tema.color.fondo}}>
        {camara ? <PistaConRitmo clip={camara} ritmo={segmento.ritmo} encaje="cover" nombre="Cámara" /> : <SinCamara />}
      </div>
    </div>
  );
};

/**
 * Logotipo del tema, en la esquina `logo_posicion` del tema (arriba a la derecha si no se dice). Se oculta con un
 * fundido corto mientras hay una pieza con `sin_logo` (portadas, pantallas de cierre).
 */
export const Logo: React.FC<{segmento?: Segmento}> = ({segmento}) => {
  const tema = useTema();
  const frame = useCurrentFrame();
  if (!tema.logo) return null;
  const F = 8;
  let visible = 1;
  for (const p of segmento?.piezas ?? []) {
    if (!p.sin_logo) continue;
    const dentro = Math.min(frame - p.desde + F, p.desde + p.duracion - frame + F) / F;
    visible = Math.min(visible, 1 - Math.max(0, Math.min(1, dentro)));
  }
  if (visible <= 0) return null;
  const e = tema.logoPosicion;
  const pos: React.CSSProperties = {
    ...(e.startsWith('abajo') ? {bottom: tema.margen.y - 16} : {top: tema.margen.y - 16}),
    ...(e.endsWith('izquierda') ? {left: tema.margen.x} : {right: tema.margen.x}),
  };
  return <Img src={url(tema.logo)} style={{position: 'absolute', ...pos, height: 56, objectFit: 'contain', opacity: visible}} />;
};
