import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import type {Carril, PiezaPlan, Plan, Segmento, TramoComposicion} from '../plan/tipos';
import {bajoRotulo, haySubtitulos, tramosSinSubtitulos} from './capas';
import {Voz} from './Fondo';
import {ProveedorCaja, ProveedorTema, useTema} from './contexto';
import {areaDe, estadoEn, tarjetaEn, visibilidad} from './encuadre';
import type {Rect} from './encuadre';
import {CapaPantalla, IndicadorRitmo} from './Pantalla';
import {FondoTema, Logo, TarjetaPresentador} from './Planos';
import {cargarFuentes, FUENTES_POR_DEFECTO} from './fuentes';
import type {Fuente} from './fuentes';
import {Dato, ESCENAS} from './Piezas';
import {Subtitulos} from './Subtitulos';
import {resolverTema} from './tema';
import type {TemaProyecto} from './tema';


const Pieza: React.FC<{pieza: PiezaPlan; lleno?: boolean}> = ({pieza, lleno}) => {
  // Una slide que pide el plano «dato» se pinta como dato (cifra enorme + infografía).
  const Escena = pieza.composicion === 'dato' && pieza.escena === 'slide' ? Dato : ESCENAS[pieza.escena];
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

/** Una pieza de contenido dentro del hueco que le deja el presentador en su plano. */
const PiezaEnCaja: React.FC<{pieza: PiezaPlan; area: Rect}> = ({pieza, area}) => (
  <div style={{position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h}}>
    <ProveedorCaja caja={{w: area.w, h: area.h, enCaja: true}}>
      <Pieza pieza={pieza} lleno />
    </ProveedorCaja>
  </div>
);

/** Planos de un segmento sin la información de composición (planes viejos): todo en el plano base. */
const composicionDe = (segmento: Segmento): TramoComposicion[] =>
  segmento.composicion?.length
    ? segmento.composicion
    : [{desde: 0, duracion: segmento.duracion, composicion: segmento.plano === 'camara' ? 'camara' : 'pantalla', pieza: null, esquina: 'abajo-derecha'}];

const SegmentoVista: React.FC<{segmento: Segmento; plan: Plan}> = ({segmento, plan}) => {
  const tema = useTema();
  const frame = useCurrentFrame(); // fotograma del segmento
  const del = (carril: Carril) => segmento.piezas.filter((p) => p.carril === carril);
  const zona: React.CSSProperties = {position: 'absolute', display: 'flex', flexDirection: 'column', gap: 16};
  const tramos = composicionDe(segmento);
  const estado = estadoEn(frame, tramos, tema.planos.transicion);
  const tarjeta = tarjetaEn(estado, tema);
  const verPantalla = visibilidad(estado, (t) => t.composicion === 'pantalla');
  // Piezas que se pintan en el hueco de su plano (la de pantalla la pinta su capa).
  const contenido = segmento.piezas.filter(
    (p) => p.composicion && p.composicion !== 'pantalla' && (p.carril === 'slide' || p.carril === 'glosario'),
  );
  const fichasGlosario = del('glosario').filter((p) => !p.composicion);
  const arriba = tema.margen.y + (tema.logo ? 72 : 0);
  // Piezas antiguas sin composición (planes viejos) siguen a pantalla completa.
  const sueltas = del('slide').filter((p) => !p.composicion);
  return (
    <AbsoluteFill>
      {/* 1. Fondo del tema (se ve alrededor de la tarjeta y del contenido) */}
      <FondoTema />
      {segmento.clips.voz ? <Voz clip={segmento.clips.voz} ritmo={segmento.ritmo} /> : null}

      {/* 2. Plano pantalla: la captura grande, con zoom, marcas y tapas */}
      <CapaPantalla segmento={segmento} area={areaDe('pantalla', tema)} opacidad={verPantalla} />

      {/* 3. Contenido en el hueco del plano dividido o dato: slides, tablas, analogías, código, glosario grande.
             Va debajo de la tarjeta: mientras esta encoge, lo va descubriendo. */}
      {contenido.filter((p) => p.composicion !== 'camara').map((p) => (
        <PiezaEnCaja key={`${p.carril}-${p.id}`} pieza={p} area={areaDe(p.composicion!, tema)} />
      ))}

      {/* 4. El presentador, en su tarjeta (o a pantalla completa) */}
      <TarjetaPresentador segmento={segmento} tarjeta={tarjeta} video={plan.video} />

      {/* 4b. Elemento gráfico en el hueco libre junto al presentador a pantalla completa (encima de él) */}
      {contenido.filter((p) => p.composicion === 'camara').map((p) => (
        <PiezaEnCaja key={`${p.carril}-${p.id}`} pieza={p} area={areaDe('camara', tema)} />
      ))}
      {sueltas.map((p) => (
        <Pieza key={p.id} pieza={p} lleno />
      ))}

      {/* 5. Arriba a la izquierda: avisos y marcadores de «falta recurso» */}
      <div style={{...zona, left: tema.margen.x, top: tema.margen.y, alignItems: 'flex-start'}}>
        {del('aviso').map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
        {plan.marcadores ? del('marcador').map((p) => <Pieza key={p.id} pieza={p} />) : null}
      </div>

      {/* 6. Arriba a la derecha (debajo del logotipo): la ficha de glosario cuando no cambia el plano */}
      <div style={{...zona, right: tema.margen.x, top: arriba, alignItems: 'flex-end'}}>
        {fichasGlosario.map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
      </div>

      {/* 7. Abajo a la izquierda: rótulo inferior (sube solo si debajo hay subtítulos) */}
      <div style={{...zona, left: tema.margen.x, bottom: bajoRotulo(haySubtitulos(plan, segmento, frame)), alignItems: 'flex-start'}}>
        {del('rotulo').map((p) => (
          <Pieza key={p.id} pieza={p} />
        ))}
      </div>

      <IndicadorRitmo segmento={segmento} />
      <Logo />

      {plan.subtitulos ? (
        <Subtitulos frases={segmento.frases} ocultos={tramosSinSubtitulos(segmento)} derecha={tarjeta.marco > 0.5 && tarjeta.y + tarjeta.h > 900 ? 1920 - tarjeta.x : 0} />
      ) : null}
    </AbsoluteFill>
  );
};

export type PropsMontaje = {
  plan: Plan;
  /** Contenido de `<proyecto>/tema.json`, o null para el tema por defecto. */
  tema?: TemaProyecto | null;
  /** Ficheros de fuente del tema, ya en la carpeta pública. */
  fuentes?: Fuente[];
};

/** El vídeo entero: un segmento por toma, uno detrás de otro. */
export const Montaje: React.FC<PropsMontaje> = ({plan, tema: temaProyecto, fuentes}) => {
  const tema = useMemo(() => resolverTema(temaProyecto), [temaProyecto]);
  cargarFuentes(fuentes?.length ? [...FUENTES_POR_DEFECTO, ...fuentes] : FUENTES_POR_DEFECTO);
  return (
    <ProveedorTema tema={tema} etiqueta={plan.codigo}>
      <AbsoluteFill style={{background: tema.color.fondo}}>
        {plan.segmentos.map((s) => (
          <Sequence key={s.toma} from={s.desde} durationInFrames={s.duracion} name={`Toma ${s.toma} · ${s.bloque}`}>
            <SegmentoVista segmento={s} plan={plan} />
          </Sequence>
        ))}
      </AbsoluteFill>
    </ProveedorTema>
  );
};
