import React from 'react';
import {Composition} from 'remotion';
import {CABECERA_REJILLA, Rejilla} from './escenas/Rejilla';
import type {PropsRejilla} from './escenas/Rejilla';
import ejemplo from '../ejemplo/montaje/01-demo.json';
import {Montaje} from './escenas/Montaje';
import type {PropsMontaje} from './escenas/Montaje';
import {construirPlan} from './plan';
import type {Montaje as HojaMontaje, Plan} from './plan';

// Sin props, Studio abre la maqueta del proyecto de ejemplo.
const planDeEjemplo: Plan = construirPlan(ejemplo as unknown as HojaMontaje, [], {video: '01-demo'});

const rejillaDeEjemplo: PropsRejilla = {src: '', segundo: 0, aspecto: 16 / 9, titulo: '', nota: ''};

export const Root: React.FC = () => (
  <>
  <Composition
    id="Montaje"
    component={Montaje}
    defaultProps={{plan: planDeEjemplo, tema: null, fuentes: []}}
    durationInFrames={planDeEjemplo.duracion}
    fps={planDeEjemplo.fps}
    width={planDeEjemplo.ancho}
    height={planDeEjemplo.alto}
    calculateMetadata={({props}) => ({
      durationInFrames: Math.max(1, props.plan.duracion),
      fps: props.plan.fps,
      width: props.plan.ancho,
      height: props.plan.alto,
    })}
  />
  <Composition
    id="Rejilla"
    component={Rejilla}
    defaultProps={rejillaDeEjemplo}
    durationInFrames={1}
    fps={30}
    width={1920}
    height={1080 + CABECERA_REJILLA}
  />
  </>
);
