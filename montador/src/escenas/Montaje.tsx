import React from 'react';
import {AbsoluteFill, Sequence} from 'remotion';
import type {Carril, PiezaPlan, Plan, Segmento} from '../plan/tipos';
import {Fondo, Voz} from './Fondo';
import {cargarFuentes} from './fuentes';
import {ESCENAS} from './Piezas';
import {Subtitulos} from './Subtitulos';
import {tema} from './tema';

cargarFuentes();

const Pieza: React.FC<{pieza: PiezaPlan; lleno?: boolean}> = ({pieza, lleno}) => {
  const Escena = ESCENAS[pieza.escena];
  return (
    <Sequence
      from={pieza.desde}
      durationInFrames={pieza.duracion}
      layout={lleno ? 'absolute-fill' : 'none'}
      name={`${pieza.tipo} ${pieza.id}`}
    >
      <Escena pieza={pieza} />
    </Sequence>
  );
};

const SegmentoVista: React.FC<{segmento: Segmento; plan: Plan}> = ({segmento, plan}) => {
  const del = (carril: Carril) => segmento.piezas.filter((p) => p.carril === carril);
  const zona: React.CSSProperties = {position: 'absolute', display: 'flex', flexDirection: 'column', gap: 16};
  return (
    <AbsoluteFill>
      {/* 1. Fondo: cámara, pantalla o animática */}
      {segmento.fondo.map((tramo) => (
        <Sequence key={tramo.desde} from={tramo.desde} durationInFrames={tramo.duracion} name={`Fondo ${tramo.plano}`}>
          <Fondo segmento={segmento} tramo={tramo} video={plan.video} />
        </Sequence>
      ))}
      {segmento.clips.voz ? <Voz clip={segmento.clips.voz} /> : null}

      {/* 2. Slides, tablas, analogías y recursos a pantalla completa */}
      {del('slide').map((p) => (
        <Pieza key={p.id} pieza={p} lleno />
      ))}

      {/* 3. Arriba a la izquierda: avisos y marcadores de «falta recurso» */}
      <div style={{...zona, left: tema.margen.x, top: tema.margen.y, alignItems: 'flex-start'}}>
        {del('aviso').map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
        {plan.marcadores ? del('marcador').map((p) => <Pieza key={p.id} pieza={p} />) : null}
      </div>

      {/* 4. Arriba a la derecha: glosario */}
      <div style={{...zona, right: tema.margen.x, top: tema.margen.y, alignItems: 'flex-end'}}>
        {del('glosario').map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
      </div>

      {/* 5. Abajo a la izquierda: rótulo inferior (sube si hay subtítulos) */}
      <div style={{...zona, left: tema.margen.x, bottom: plan.subtitulos ? 200 : 84, alignItems: 'flex-start'}}>
        {del('rotulo').map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
      </div>

      {plan.subtitulos ? <Subtitulos frases={segmento.frases} /> : null}
    </AbsoluteFill>
  );
};

/** El vídeo entero: un segmento por toma, uno detrás de otro. */
export const Montaje: React.FC<{plan: Plan}> = ({plan}) => (
  <AbsoluteFill style={{background: tema.color.fondo}}>
    {plan.segmentos.map((s) => (
      <Sequence key={s.toma} from={s.desde} durationInFrames={s.duracion} name={`Toma ${s.toma} · ${s.bloque}`}>
        <SegmentoVista segmento={s} plan={plan} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
