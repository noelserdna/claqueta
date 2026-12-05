import React from 'react';
import {Video} from '@remotion/media';
import {AbsoluteFill, Img, staticFile} from 'remotion';
import type {PiezaPlan} from '../plan/tipos';
import {useEntradaSalida, useEscalonado} from './animacion';
import {tema} from './tema';
import {encoger, leerGlosario, leerTabla, lineas, recortar} from './texto';

const base: React.CSSProperties = {
  fontFamily: tema.tipografia.familia,
  color: tema.color.tinta,
  fontKerning: 'normal',
};

export interface PropsPieza {
  pieza: PiezaPlan;
}

// --- Rótulo inferior ----------------------------------------------------------
/** Placa abajo a la izquierda. Deja libre la esquina derecha para el círculo de la cámara. */
export const RotuloInferior: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const [primera, ...resto] = lineas(pieza.texto);
  return (
    <div
      style={{
        ...base,
        opacity: opacidad,
        translate: `0px ${desplazamiento}px`,
        display: 'flex',
        maxWidth: 1340,
        background: tema.color.placa,
        borderRadius: tema.radio.placa,
        overflow: 'hidden',
        boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
      }}
    >
      <div style={{width: 12, background: tema.color.acento, flexShrink: 0}} />
      <div style={{padding: '22px 36px 24px 28px'}}>
        <div
          style={{
            fontSize: encoger(tema.cuerpo.rotulo, {caracteres: primera?.length ?? 0, maxCaracteres: 52}),
            fontWeight: tema.tipografia.peso.fuerte,
            lineHeight: 1.18,
            letterSpacing: '-0.01em',
          }}
        >
          {primera}
        </div>
        {resto.map((l, k) => (
          <div
            key={k}
            style={{
              fontSize: tema.cuerpo.rotuloSegunda,
              fontWeight: tema.tipografia.peso.normal,
              color: tema.color.tintaSuave,
              lineHeight: 1.25,
              marginTop: 6,
            }}
          >
            {l}
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Slide ----------------------------------------------------------------------
const LineaSlide: React.FC<{k: number; duracion: number; cuerpo: number; children: React.ReactNode}> = ({
  k,
  duracion,
  cuerpo,
  children,
}) => {
  const {avance, desplazamiento} = useEscalonado(k + 1, duracion);
  return (
    <div
      style={{
        opacity: avance,
        translate: `${desplazamiento}px 0px`,
        fontSize: cuerpo,
        fontWeight: tema.tipografia.peso.normal,
        lineHeight: 1.25,
        color: tema.color.tinta,
      }}
    >
      {children}
    </div>
  );
};

/** Slide a pantalla completa: la primera línea es el título; el resto, hasta 4 líneas cómodas. */
export const Slide: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad, avance} = useEntradaSalida(pieza.duracion);
  const [titulo = '', ...resto] = lineas(pieza.texto);
  const largo = Math.max(0, ...resto.map((l) => l.length));
  const cuerpo = encoger(tema.cuerpo.slideLinea, {lineas: resto.length, caracteres: largo, maxLineas: 4, maxCaracteres: 58});
  const cuerpoTitulo = encoger(tema.cuerpo.slideTitulo, {caracteres: titulo.length, maxCaracteres: 30});
  return (
    <AbsoluteFill
      style={{
        ...base,
        opacity: opacidad,
        background: tema.color.papel,
        justifyContent: 'center',
        padding: `${tema.margen.y + 40}px ${tema.margen.x + 72}px`,
      }}
    >
      <div style={{width: 120 * avance, height: 10, background: tema.color.acento, borderRadius: 5, marginBottom: 36}} />
      <div
        style={{
          fontSize: cuerpoTitulo,
          fontWeight: tema.tipografia.peso.titulo,
          lineHeight: 1.1,
          letterSpacing: '-0.02em',
          textWrap: 'balance',
        }}
      >
        {titulo}
      </div>
      {resto.length > 0 ? (
        <div style={{display: 'flex', flexDirection: 'column', gap: Math.round(cuerpo * 0.5), marginTop: 56}}>
          {resto.map((l, k) => (
            <LineaSlide key={k} k={k} duracion={pieza.duracion} cuerpo={cuerpo}>
              {l}
            </LineaSlide>
          ))}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// --- Tabla ----------------------------------------------------------------------
export const Tabla: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad} = useEntradaSalida(pieza.duracion);
  const tabla = leerTabla(pieza.texto);
  const columnas = Math.max(1, tabla.cabecera?.length ?? 0, ...tabla.filas.map((f) => f.length));
  const largo = Math.max(
    0,
    ...[tabla.cabecera ?? [], ...tabla.filas].map((f) => f.reduce((a, c) => a + Math.max(6, c.length), 0)),
  );
  const cuerpo = encoger(tema.cuerpo.tabla, {
    lineas: tabla.filas.length + (tabla.cabecera ? 1 : 0),
    caracteres: largo,
    maxLineas: 6,
    maxCaracteres: 62,
  });
  const celda: React.CSSProperties = {padding: `${Math.round(cuerpo * 0.42)}px ${Math.round(cuerpo * 0.7)}px`, textAlign: 'left'};
  return (
    <AbsoluteFill
      style={{
        ...base,
        opacity: opacidad,
        background: tema.color.papel,
        justifyContent: 'center',
        padding: `${tema.margen.y + 24}px ${tema.margen.x + 56}px`,
      }}
    >
      {tabla.titulo.map((l, k) => (
        <div key={k} style={{fontSize: 56, fontWeight: tema.tipografia.peso.titulo, marginBottom: 32, letterSpacing: '-0.02em'}}>
          {l}
        </div>
      ))}
      <div style={{borderRadius: tema.radio.tarjeta, overflow: 'hidden', border: `2px solid ${tema.color.linea}`}}>
        <table style={{width: '100%', borderCollapse: 'collapse', fontSize: cuerpo, lineHeight: 1.2}}>
          {tabla.cabecera ? (
            <thead>
              <tr style={{background: tema.color.acento, color: tema.color.sobreAcento}}>
                {Array.from({length: columnas}, (_, c) => (
                  <th key={c} style={{...celda, fontWeight: tema.tipografia.peso.fuerte}}>
                    {tabla.cabecera?.[c] ?? ''}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {tabla.filas.map((fila, f) => (
              <tr key={f} style={{background: f % 2 ? tema.color.papelAlto : tema.color.papel}}>
                {Array.from({length: columnas}, (_, c) => (
                  <td
                    key={c}
                    style={{
                      ...celda,
                      fontWeight: c === 0 ? tema.tipografia.peso.medio : tema.tipografia.peso.normal,
                      borderTop: `2px solid ${tema.color.linea}`,
                    }}
                  >
                    {fila[c] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tabla.pie.map((l, k) => (
        <div key={k} style={{fontSize: Math.round(cuerpo * 0.8), color: tema.color.tintaSuave, marginTop: 28}}>
          {l}
        </div>
      ))}
    </AbsoluteFill>
  );
};

// --- Glosario -------------------------------------------------------------------
/** Ficha arriba a la derecha con el número de entrada del glosario. */
export const Glosario: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const g = leerGlosario(pieza.texto);
  return (
    <div
      style={{
        ...base,
        opacity: opacidad,
        translate: `${desplazamiento}px 0px`,
        width: 640,
        background: tema.color.placa,
        borderRadius: tema.radio.tarjeta,
        borderTop: `10px solid ${tema.color.acento}`,
        padding: '26px 34px 30px',
        boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
      }}
    >
      <div
        style={{
          fontSize: tema.cuerpo.etiqueta,
          fontWeight: tema.tipografia.peso.fuerte,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: tema.color.acento,
        }}
      >
        Glosario{pieza.glosario_n !== null ? ` · n.º ${pieza.glosario_n}` : ''}
      </div>
      <div
        style={{
          fontSize: encoger(tema.cuerpo.glosarioTermino, {caracteres: g.termino.length, maxCaracteres: 24}),
          fontWeight: tema.tipografia.peso.titulo,
          lineHeight: 1.15,
          marginTop: 12,
          letterSpacing: '-0.01em',
        }}
      >
        {g.termino}
      </div>
      {g.definicion ? (
        <div
          style={{
            fontSize: encoger(tema.cuerpo.glosarioDefinicion, {caracteres: g.definicion.length, maxCaracteres: 110}),
            lineHeight: 1.3,
            marginTop: 12,
          }}
        >
          {g.definicion}
        </div>
      ) : null}
      {g.entradilla.map((l, k) => (
        <div key={k} style={{fontSize: 26, lineHeight: 1.3, color: tema.color.tintaSuave, marginTop: 12}}>
          {l}
        </div>
      ))}
    </div>
  );
};

// --- Aviso ----------------------------------------------------------------------
export const Aviso: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  return (
    <div
      style={{
        ...base,
        opacity: opacidad,
        translate: `0px ${-desplazamiento}px`,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
        maxWidth: 1080,
        background: tema.color.aviso,
        color: tema.color.sobreAviso,
        borderRadius: tema.radio.placa,
        padding: '20px 30px 20px 22px',
        boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          background: tema.color.sobreAviso,
          color: tema.color.aviso,
          fontSize: 40,
          fontWeight: tema.tipografia.peso.titulo,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        !
      </div>
      <div style={{fontSize: tema.cuerpo.aviso, fontWeight: tema.tipografia.peso.fuerte, lineHeight: 1.2, whiteSpace: 'pre-line'}}>
        {pieza.texto}
      </div>
    </div>
  );
};

// --- Analogía -------------------------------------------------------------------
/** Por ahora, una tarjeta con el texto sobre el fondo oscurecido. */
export const Analogia: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const [titulo = '', ...resto] = lineas(pieza.texto);
  const cuerpo = encoger(44, {lineas: resto.length, caracteres: Math.max(0, ...resto.map((l) => l.length)), maxCaracteres: 52});
  return (
    <AbsoluteFill style={{...base, opacity: opacidad, background: tema.color.velo, alignItems: 'center', justifyContent: 'center'}}>
      <div
        style={{
          translate: `0px ${desplazamiento}px`,
          maxWidth: 1440,
          background: tema.color.papel,
          border: `2px solid ${tema.color.linea}`,
          borderLeft: `14px solid ${tema.color.acento}`,
          borderRadius: tema.radio.tarjeta,
          padding: '56px 72px 60px 64px',
          boxShadow: '0 30px 80px rgba(0,0,0,0.5)',
        }}
      >
        <div
          style={{
            fontSize: encoger(resto.length ? 64 : 56, {caracteres: titulo.length, maxCaracteres: resto.length ? 36 : 60}),
            fontWeight: tema.tipografia.peso.titulo,
            lineHeight: 1.15,
            letterSpacing: '-0.015em',
            textWrap: 'balance',
          }}
        >
          {titulo}
        </div>
        {resto.map((l, k) => (
          <div key={k} style={{fontSize: cuerpo, lineHeight: 1.3, marginTop: k === 0 ? 32 : 18}}>
            {l}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// --- Captura señalada / inserto ---------------------------------------------------
const NOMBRES: Record<string, string> = {
  captura_señalada: 'Captura señalada',
  inserto: 'Inserto',
  analogia: 'Analogía',
  slide: 'Slide',
  tabla: 'Tabla',
  rotulo_inferior: 'Rótulo',
  glosario: 'Glosario',
  aviso: 'Aviso',
};

/** Recurso (imagen o vídeo) a pantalla completa. */
export const Recurso: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad} = useEntradaSalida(pieza.duracion);
  const src = pieza.recurso_src ?? '';
  const url = /^https?:/.test(src) ? src : staticFile(src);
  const estilo: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'contain'};
  return (
    <AbsoluteFill style={{opacity: opacidad, background: tema.color.fondo}}>
      {/\.(mp4|mov|webm|mkv|m4v)$/i.test(src) ? <Video src={url} muted style={estilo} /> : <Img src={url} style={estilo} />}
    </AbsoluteFill>
  );
};

/** Marcador de «falta recurso»: avisa de que ahí va algo que todavía no existe. No sale en el vídeo final. */
export const Marcador: React.FC<PropsPieza> = ({pieza}) => {
  const {opacidad} = useEntradaSalida(pieza.duracion);
  return (
    <div
      style={{
        ...base,
        opacity: opacidad,
        maxWidth: 1080,
        background: 'rgba(11, 14, 18, 0.9)',
        border: `3px dashed ${tema.color.marcador}`,
        borderRadius: tema.radio.placa,
        padding: '16px 24px 18px',
      }}
    >
      <div
        style={{
          fontSize: tema.cuerpo.etiqueta,
          fontWeight: tema.tipografia.peso.fuerte,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: tema.color.marcador,
        }}
      >
        Falta recurso · {NOMBRES[pieza.tipo] ?? pieza.tipo} · pieza {pieza.id}
        {pieza.recurso ? ` · ${recortar(pieza.recurso, 40)}` : ''}
      </div>
      {pieza.texto.trim() ? (
        <div style={{fontSize: 32, fontWeight: tema.tipografia.peso.medio, lineHeight: 1.25, marginTop: 8}}>
          {recortar(pieza.texto.replace(/\n/g, ' · '), 150)}
        </div>
      ) : null}
      {pieza.montaje ? (
        <div style={{fontSize: 24, lineHeight: 1.3, color: tema.color.tintaSuave, marginTop: 8}}>{recortar(pieza.montaje, 190)}</div>
      ) : null}
    </div>
  );
};

/** Componente que pinta cada escena del plan. */
export const ESCENAS: Record<PiezaPlan['escena'], React.FC<PropsPieza>> = {
  slide: Slide,
  tabla: Tabla,
  analogia: Analogia,
  rotulo: RotuloInferior,
  glosario: Glosario,
  aviso: Aviso,
  recurso: Recurso,
  marcador: Marcador,
};

/** Alias con los nombres de los tipos de la hoja. */
export const CapturaSenalada = Marcador;
export const Inserto = Marcador;
