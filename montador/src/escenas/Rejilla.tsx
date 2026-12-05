// Fotograma con rejilla numerada para fijar regiones a ojo (lo usa bin/claqueta-regiones.mjs).
import React from 'react';
import {Video} from '@remotion/media';
import {AbsoluteFill, Img, useVideoConfig} from 'remotion';
import type {MarcaPlan, Region, TaparPlan} from '../plan/tipos';
import {contener} from './encuadre';
import {url} from './Pantalla';

export type PropsRejilla = {
  /** Ruta pública de la imagen o el vídeo. */
  src: string;
  /** Segundo del vídeo que se enseña. */
  segundo: number;
  aspecto: number;
  titulo: string;
  nota: string;
  /** Lo que ya hay en regiones/<vídeo>.json para esta pieza, para comprobarlo. */
  zoom?: Region | null;
  marcas?: Pick<MarcaPlan, 'tipo' | 'region'>[];
  tapar?: Pick<TaparPlan, 'region'>[];
};

export const CABECERA_REJILLA = 150;
const COLORES: Record<string, string> = {zoom: '#FFD400', recuadro: '#00E676', subrayado: '#00E676', flecha: '#FF4081', foco: '#40C4FF', tapar: '#FF1744'};

const Caja: React.FC<{r: Region; color: string; texto: string}> = ({r, color, texto}) => (
  <div
    style={{
      position: 'absolute',
      left: `${r[0] * 100}%`,
      top: `${r[1] * 100}%`,
      width: `${r[2] * 100}%`,
      height: `${r[3] * 100}%`,
      border: `3px dashed ${color}`,
      boxSizing: 'border-box',
    }}
  >
    <div style={{position: 'absolute', left: -3, top: -30, background: color, color: '#000', fontSize: 20, fontWeight: 700, padding: '2px 8px'}}>{texto}</div>
  </div>
);

export const Rejilla: React.FC<PropsRejilla> = ({src, segundo, aspecto, titulo, nota, zoom, marcas = [], tapar = []}) => {
  const {fps, width, height} = useVideoConfig();
  const alto = height - CABECERA_REJILLA;
  const caja = contener(aspecto, width, alto);
  const lineas = Array.from({length: 19}, (_, i) => (i + 1) / 20);
  const etiqueta: React.CSSProperties = {position: 'absolute', fontSize: 18, fontWeight: 700, color: '#000', background: 'rgba(255,255,255,0.85)', padding: '1px 5px', fontFamily: 'monospace'};
  return (
    <AbsoluteFill style={{background: '#111', fontFamily: 'Inter, Arial, sans-serif'}}>
      <div style={{height: CABECERA_REJILLA, padding: '18px 28px', color: '#fff', boxSizing: 'border-box'}}>
        <div style={{fontSize: 34, fontWeight: 700}}>{titulo}</div>
        <div style={{fontSize: 22, color: '#bbb', marginTop: 8, lineHeight: 1.3, maxHeight: 60, overflow: 'hidden'}}>{nota}</div>
      </div>
      <div style={{position: 'absolute', top: CABECERA_REJILLA, left: caja.x, width: caja.w, height: caja.h, marginTop: caja.y}}>
        {/\.(mp4|mov|webm|mkv|m4v)$/i.test(src) ? (
          <Video src={url(src)} trimBefore={Math.round(segundo * fps)} muted objectFit="fill" style={{width: '100%', height: '100%'}} />
        ) : (
          <Img src={url(src)} style={{width: '100%', height: '100%', objectFit: 'fill'}} />
        )}
        {lineas.map((v, i) => {
          const fuerte = i % 2 === 1;
          const color = fuerte ? 'rgba(255,0,170,0.75)' : 'rgba(255,0,170,0.3)';
          return (
            <React.Fragment key={i}>
              <div style={{position: 'absolute', left: `${v * 100}%`, top: 0, bottom: 0, width: fuerte ? 2 : 1, background: color}} />
              <div style={{position: 'absolute', top: `${v * 100}%`, left: 0, right: 0, height: fuerte ? 2 : 1, background: color}} />
              {fuerte ? (
                <>
                  <div style={{...etiqueta, left: `calc(${v * 100}% + 4px)`, top: 4}}>{v.toFixed(1)}</div>
                  <div style={{...etiqueta, top: `calc(${v * 100}% + 4px)`, left: 4}}>{v.toFixed(1)}</div>
                </>
              ) : null}
            </React.Fragment>
          );
        })}
        {zoom ? <Caja r={zoom} color={COLORES.zoom} texto="zoom" /> : null}
        {marcas.map((m, k) => (
          <Caja key={`m${k}`} r={m.region} color={COLORES[m.tipo] ?? '#fff'} texto={m.tipo} />
        ))}
        {tapar.map((t, k) => (
          <Caja key={`t${k}`} r={t.region} color={COLORES.tapar} texto="tapar" />
        ))}
      </div>
    </AbsoluteFill>
  );
};
