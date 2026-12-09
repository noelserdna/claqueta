import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame} from 'remotion';
import type {Carril, PiezaPlan, Plan, Segmento} from '../plan/tipos';
import {bajoRotulo, haySubtitulos, tramosSinSubtitulos} from './capas';
import {Animatica, Voz} from './Fondo';
import {ProveedorCaja, ProveedorTema, useTema} from './contexto';
import {areaDe, estadoEn, seVe, tarjetaEn} from './encuadre';
import {areaCapturaEn, disponer, esFicha, opacidadPantalla, tramosDe, vaEnHueco} from './cajas';
import {pintaComoDato} from '../plan/composicion';
import type {Rect} from './encuadre';
import {CapaPantalla, IndicadorRitmo} from './Pantalla';
import {FondoTema, Logo, TarjetaPresentador} from './Planos';
import {cargarFuentes, FUENTES_POR_DEFECTO} from './fuentes';
import type {Fuente} from './fuentes';
import {Dato, ESCENAS} from './Piezas';
import {Subtitulos} from './Subtitulos';
import {resolverTema} from './tema';
import type {TemaProyecto} from './tema';


const Pieza: React.FC<{pieza: PiezaPlan; lleno?: boolean; ancho?: number}> = ({pieza, lleno, ancho}) => {
  // Una slide que pide el plano «dato» se pinta como dato (cifra enorme + infografía).
  const Escena = pintaComoDato(pieza) ? Dato : ESCENAS[pieza.escena];
  return (
    <Sequence
      from={pieza.desde}
      durationInFrames={pieza.duracion}
      layout={lleno ? 'absolute-fill' : 'none'}
      name={`${pieza.tipo} ${pieza.id}`}
    >
      <Escena pieza={pieza} ancho={ancho} />
    </Sequence>
  );
};

/**
 * Una pieza de contenido dentro del hueco que le deja el presentador en su plano. Si no cabe, se pinta más pequeña
 * (`escala`), partida en el mismo ancho: así no se sale del hueco ni pisa el rótulo o el aviso que salen a la vez.
 */
const PiezaEnCaja: React.FC<{pieza: PiezaPlan; area: Rect; escala?: number}> = ({pieza, area, escala = 1}) => (
  <div style={{position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h}}>
    <div style={{position: 'absolute', left: 0, top: 0, width: area.w, height: area.h / escala, transform: escala < 1 ? `scale(${escala})` : undefined, transformOrigin: '0 0'}}>
      <ProveedorCaja caja={{w: area.w, h: area.h / escala, enCaja: true}}>
        <Pieza pieza={pieza} lleno />
      </ProveedorCaja>
    </div>
  </div>
);

const SegmentoVista: React.FC<{segmento: Segmento; plan: Plan}> = ({segmento, plan}) => {
  const tema = useTema();
  const frame = useCurrentFrame(); // fotograma del segmento
  const del = (carril: Carril) => segmento.piezas.filter((p) => p.carril === carril);
  const zona: React.CSSProperties = {position: 'absolute', display: 'flex', flexDirection: 'column', gap: 16};
  const tramos = tramosDe(segmento);
  const estado = estadoEn(frame, tramos, tema.planos.transicion);
  const tarjeta = tarjetaEn(estado, tema);
  // La captura se desvanece al salir; al entrar, aparece cuando la tarjeta ya está quieta (no entra debajo de ella).
  const verPantalla = opacidadPantalla(segmento, frame, tema);
  // La captura: en el plano pantalla, con su margen; en sin_presentador, todo el cuadro (y entre ambos crece o encoge).
  const areaCaptura = areaCapturaEn(segmento, frame, tema);
  const margenSinPresentador = tema.planos.sin_presentador.margen;
  const radioCaptura = (() => {
    const radio = tema.radio.tarjeta * 0.6;
    if (margenSinPresentador > 0) return radio;
    // A sangre en sin_presentador: sin esquinas redondeadas (las va perdiendo mientras crece).
    const m = tema.planos.pantalla.margen;
    return m > 0 ? radio * Math.min(1, Math.max(0, areaCaptura.x / m)) : 0;
  })();
  // Vídeo sin presentador y toma grabada solo con voz: donde no hay captura ni pieza, la animática.
  const vacio = segmento.sin_presentador && segmento.solo_voz ? <Animatica segmento={segmento} tramo={{desde: 0, duracion: segmento.duracion, plano: segmento.plano}} video={plan.video} /> : null;
  // Dónde va cada pieza para no pisar a otra ni al presentador (lo mismo que comprueba la verificación del plan).
  const disp = useMemo(() => disponer(segmento, tema, plan.codigo, {subtitulos: plan.subtitulos}), [segmento, tema, plan.codigo, plan.subtitulos]);
  // Piezas que se pintan en el hueco de su plano (la de pantalla la pinta su capa).
  const contenido = segmento.piezas.filter(vaEnHueco);
  const enHueco = (p: PiezaPlan) => {
    const h = disp.huecos.get(p);
    return <PiezaEnCaja key={`${p.carril}-${p.id}`} pieza={p} area={h?.area ?? areaDe(p.composicion!, tema)} escala={h?.escala} />;
  };
  const encima = (p: PiezaPlan, abajo?: number) => {
    const r = disp.cajas.get(p);
    if (!r) return null;
    return (
      <div key={`${p.carril}-${p.id}`} style={{position: 'absolute', left: r.x, ...(abajo !== undefined ? {bottom: abajo} : {top: r.y}), display: 'flex', flexDirection: 'column', alignItems: 'flex-start'}}>
        <Pieza pieza={p} ancho={disp.anchos.get(p)} />
      </div>
    );
  };
  // Piezas antiguas sin composición (planes viejos) siguen a pantalla completa.
  const sueltas = del('slide').filter((p) => !p.composicion);
  return (
    <AbsoluteFill>
      {/* 1. Fondo del tema (se ve alrededor de la tarjeta y del contenido) */}
      <FondoTema />
      {segmento.clips.voz ? <Voz clip={segmento.clips.voz} ritmo={segmento.ritmo} /> : null}

      {/* 2. Plano pantalla: la captura grande, con zoom, marcas y tapas */}
      <CapaPantalla segmento={segmento} area={areaCaptura} opacidad={verPantalla} maqueta={plan.maqueta} radio={radioCaptura} vacio={vacio} />

      {/* 3. Contenido en el hueco del plano dividido o dato: slides, tablas, analogías, código, glosario grande.
             Va debajo de la tarjeta: mientras esta encoge, lo va descubriendo. */}
      {contenido.filter((p) => p.composicion !== 'camara').map(enHueco)}

      {/* 4. El presentador, en su tarjeta (o a pantalla completa) */}
      <TarjetaPresentador segmento={segmento} tarjeta={tarjeta} video={plan.video} />

      {/* 4b. Elemento gráfico en el hueco libre junto al presentador a pantalla completa (encima de él) */}
      {contenido.filter((p) => p.composicion === 'camara').map(enHueco)}
      {sueltas.map((p) => (
        <Pieza key={p.id} pieza={p} lleno />
      ))}

      {/* 5. Arriba a la izquierda: avisos (a la derecha de la tarjeta si está en esa esquina) y marcadores de «falta recurso» */}
      {del('aviso').map((p) => encima(p))}
      {plan.marcadores ? (
        <div style={{...zona, left: tema.margen.x, top: tema.margen.y + (del('aviso').some((p) => p.desde <= frame && frame < p.desde + p.duracion) ? 200 : 0), alignItems: 'flex-start'}}>
          {del('marcador').map((p) => <Pieza key={p.id} pieza={p} />)}
        </div>
      ) : null}

      {/* 6. Arriba a la derecha: la ficha de glosario sobre la captura (a la izquierda de la tarjeta si está en esa esquina) */}
      {segmento.piezas.filter((p) => esFicha(p) && p.lugar !== 'abajo').map((p) => encima(p))}
      {/* 6b. Abajo, junto a una slide: la ficha de glosario que coincide con ella */}
      {segmento.piezas.filter((p) => esFicha(p) && p.lugar === 'abajo').map((p) => {
        const r = disp.cajas.get(p);
        return r ? encima(p, 1080 - (r.y + r.h)) : null;
      })}

      {/* 7. Abajo: el rótulo inferior, fuera de la tarjeta (sube solo si debajo hay subtítulos) */}
      {del('rotulo').map((p) => encima(p, bajoRotulo(haySubtitulos(plan, segmento, frame))))}

      <IndicadorRitmo segmento={segmento} />
      <Logo segmento={segmento} />

      {plan.subtitulos ? (
        <Subtitulos frases={segmento.frases} ocultos={tramosSinSubtitulos(segmento)} derecha={tarjeta.marco > 0.5 && seVe(tarjeta) > 0.5 && !segmento.sin_presentador && tarjeta.y + tarjeta.h > 900 ? 1920 - tarjeta.x : 0} />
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
    <ProveedorTema tema={tema} etiqueta={plan.etiqueta ?? plan.codigo}>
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
