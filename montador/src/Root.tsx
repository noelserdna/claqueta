import React from 'react';
import {Composition} from 'remotion';
import ejemplo from '../ejemplo/montaje/01-demo.json';
import {Montaje} from './escenas/Montaje';
import type {PropsMontaje} from './escenas/Montaje';
import {construirPlan} from './plan';
import type {Montaje as HojaMontaje, Plan} from './plan';

// Sin props, Studio abre la maqueta del proyecto de ejemplo.
const planDeEjemplo: Plan = construirPlan(ejemplo as unknown as HojaMontaje, [], {video: '01-demo'});

export const Root: React.FC = () => (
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
);
