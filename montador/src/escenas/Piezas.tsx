import React from 'react';
import {Video} from '@remotion/media';
import {AbsoluteFill, Img, staticFile} from 'remotion';
import type {PiezaPlan} from '../plan/tipos';
import {useEntradaSalida, useEscalonado} from './animacion';
import {useEtiqueta, useTema} from './contexto';
import {css, fondoDeMarca} from './tema';
import type {Tema} from './tema';
import {encoger, leerGlosario, leerTabla, lineas, recortar} from './texto';

export interface PropsPieza {
  pieza: PiezaPlan;
}

const base = (tema: Tema): React.CSSProperties => ({
  fontFamily: tema.tipografia.familia,
  color: tema.color.tinta,
  letterSpacing: `${tema.tipografia.tracking}em`,
  fontKerning: 'normal',
});

const SOMBRA = '0 12px 40px rgba(0,0,0,0.35)';

/** Texto con `código` entre acentos graves: lo de dentro va sobre el gris de código. */
export const Texto: React.FC<{children: string}> = ({children}) => {
  const tema = useTema();
  const trozos = children.split('`');
  if (trozos.length < 3) return <>{children}</>;
  return (
    <>
      {trozos.map((t, k) =>
        k % 2 === 1 ? (
          <span
            key={k}
            style={{
              fontFamily: tema.tipografia.codigo,
              fontSize: '0.86em',
              background: tema.color.codigo,
              color: tema.color.sobreCodigo,
              borderRadius: '0.25em',
              padding: '0.08em 0.36em',
            }}
          >
            {t}
          </span>
        ) : (
          <React.Fragment key={k}>{t}</React.Fragment>
        ),
      )}
    </>
  );
};

/** Pastilla «eyebrow»: mayúsculas pequeñas sobre el degradado (o el color de énfasis) del tema. */
export const Pastilla: React.FC<{children: React.ReactNode; tam?: number; estilo?: React.CSSProperties}> = ({children, tam, estilo}) => {
  const tema = useTema();
  const t = tam ?? tema.estilo.eyebrow.tam;
  return (
    <div
      style={{
        ...css(tema, 'eyebrow', t),
        display: 'inline-block',
        alignSelf: 'flex-start',
        background: fondoDeMarca(tema),
        color: tema.color.sobreDegradado,
        borderRadius: tema.radio.pastilla,
        padding: `${Math.round(t * 0.3)}px ${Math.round(t * 0.8)}px`,
        whiteSpace: 'nowrap',
        ...estilo,
      }}
    >
      {children}
    </div>
  );
};

// --- Rótulo inferior ----------------------------------------------------------
/** Placa abajo a la izquierda. Deja libre la esquina derecha para el círculo de la cámara. */
export const RotuloInferior: React.FC<PropsPieza> = ({pieza}) => {
  const tema = useTema();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const [primera = '', ...resto] = lineas(pieza.texto);
  return (
    <div
      style={{
        ...base(tema),
        opacity: opacidad,
        translate: `0px ${desplazamiento}px`,
        display: 'flex',
        maxWidth: 1340,
        background: tema.color.placa,
        border: `2px solid ${tema.color.linea}`,
        borderRadius: tema.radio.placa,
        overflow: 'hidden',
        boxShadow: SOMBRA,
      }}
    >
      <div style={{width: 8, background: fondoDeMarca(tema, 180), flexShrink: 0}} />
      <div style={{padding: '22px 36px 24px 28px'}}>
        <div style={css(tema, 'h3', encoger(tema.estilo.h3.tam, {caracteres: primera.length, maxCaracteres: 52}))}>
          <Texto>{primera}</Texto>
        </div>
        {resto.map((l, k) => (
          <div key={k} style={{...css(tema, 'pie'), color: tema.color.tintaSuave, marginTop: 6}}>
            <Texto>{l}</Texto>
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Slide ----------------------------------------------------------------------
const LineaSlide: React.FC<{k: number; duracion: number; tam: number; children: string}> = ({k, duracion, tam, children}) => {
  const tema = useTema();
  const {avance, desplazamiento} = useEscalonado(k + 1, duracion);
  return (
    <div style={{...css(tema, 'entradilla', tam), opacity: avance, translate: `${desplazamiento}px 0px`}}>
      <Texto>{children}</Texto>
    </div>
  );
};

/** «1.1.20 · Título» → pastilla «1.1.20» y título «Título». Si no, la pastilla es el código del vídeo. */
const partirTitulo = (linea: string, etiqueta: string): {pastilla: string; titulo: string} => {
  const k = linea.indexOf(' · ');
  if (k > 0 && k <= 18 && !linea.slice(0, k).includes(' ')) return {pastilla: linea.slice(0, k), titulo: linea.slice(k + 3)};
  return {pastilla: etiqueta, titulo: linea};
};

/** Slide a pantalla completa: pastilla, título (primera línea) y hasta 4 líneas cómodas. */
export const Slide: React.FC<PropsPieza> = ({pieza}) => {
  const tema = useTema();
  const etiqueta = useEtiqueta();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const [primera = '', ...resto] = lineas(pieza.texto);
  const {pastilla, titulo} = partirTitulo(primera, etiqueta);
  const largo = Math.max(0, ...resto.map((l) => l.length));
  const tam = encoger(tema.estilo.entradilla.tam, {lineas: resto.length, caracteres: largo, maxLineas: 4, maxCaracteres: 58});
  return (
    <AbsoluteFill
      style={{
        ...base(tema),
        opacity: opacidad,
        background: tema.color.papel,
        justifyContent: 'center',
        padding: `${tema.margen.y + 40}px ${tema.margen.x + 72}px`,
      }}
    >
      {pastilla ? <Pastilla estilo={{marginBottom: 34, translate: `${-desplazamiento}px 0px`}}>{pastilla}</Pastilla> : null}
      <div
        style={{
          ...css(tema, 'h1', encoger(tema.estilo.h1.tam, {caracteres: titulo.length, maxCaracteres: 34})),
          color: tema.color.titulo,
          textWrap: 'balance',
        }}
      >
        <Texto>{titulo}</Texto>
      </div>
      {resto.length > 0 ? (
        <div style={{display: 'flex', flexDirection: 'column', gap: Math.round(tam * 0.46), marginTop: 56}}>
          {resto.map((l, k) => (
            <LineaSlide key={k} k={k} duracion={pieza.duracion} tam={tam}>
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
  const tema = useTema();
  const {opacidad} = useEntradaSalida(pieza.duracion);
  const tabla = leerTabla(pieza.texto);
  const columnas = Math.max(1, tabla.cabecera?.length ?? 0, ...tabla.filas.map((f) => f.length));
  const largo = Math.max(
    0,
    ...[tabla.cabecera ?? [], ...tabla.filas].map((f) => f.reduce((a, c) => a + Math.max(6, c.length), 0)),
  );
  const tam = encoger(tema.estilo.parrafo.tam, {
    lineas: tabla.filas.length + (tabla.cabecera ? 1 : 0),
    caracteres: largo,
    maxLineas: 6,
    maxCaracteres: 62,
  });
  const celda: React.CSSProperties = {padding: `${Math.round(tam * 0.42)}px ${Math.round(tam * 0.7)}px`, textAlign: 'left'};
  return (
    <AbsoluteFill
      style={{
        ...base(tema),
        opacity: opacidad,
        background: tema.color.papel,
        justifyContent: 'center',
        padding: `${tema.margen.y + 24}px ${tema.margen.x + 56}px`,
      }}
    >
      {tabla.titulo.map((l, k) => (
        <div key={k} style={{...css(tema, 'h2'), color: tema.color.titulo, marginBottom: 32}}>
          <Texto>{l}</Texto>
        </div>
      ))}
      <div style={{borderRadius: tema.radio.tarjeta, overflow: 'hidden', border: `2px solid ${tema.color.linea}`}}>
        <table style={{width: '100%', borderCollapse: 'collapse', fontSize: tam, lineHeight: 1.2}}>
          {tabla.cabecera ? (
            <thead>
              <tr style={{background: tema.color.acento, color: tema.color.sobreAcento}}>
                {Array.from({length: columnas}, (_, c) => (
                  <th key={c} style={{...celda, fontWeight: tema.estilo.h3.peso}}>
                    <Texto>{tabla.cabecera?.[c] ?? ''}</Texto>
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
                      fontWeight: c === 0 ? tema.estilo.h3.peso : tema.estilo.parrafo.peso,
                      borderTop: `2px solid ${tema.color.linea}`,
                    }}
                  >
                    <Texto>{fila[c] ?? ''}</Texto>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tabla.pie.map((l, k) => (
        <div key={k} style={{...css(tema, 'pie'), color: tema.color.tintaSuave, marginTop: 28}}>
          <Texto>{l}</Texto>
        </div>
      ))}
    </AbsoluteFill>
  );
};

// --- Glosario -------------------------------------------------------------------
/** Ficha arriba a la derecha, con el número de entrada del glosario en una pastilla. */
export const Glosario: React.FC<PropsPieza> = ({pieza}) => {
  const tema = useTema();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const g = leerGlosario(pieza.texto);
  return (
    <div
      style={{
        ...base(tema),
        opacity: opacidad,
        translate: `${desplazamiento}px 0px`,
        display: 'flex',
        flexDirection: 'column',
        width: 680,
        background: tema.color.placa,
        border: `2px solid ${tema.color.linea}`,
        borderRadius: tema.radio.tarjeta,
        padding: '28px 34px 32px',
        boxShadow: SOMBRA,
      }}
    >
      <Pastilla tam={Math.round(tema.estilo.eyebrow.tam * 0.8)}>
        Glosario{pieza.glosario_n !== null ? ` · n.º ${pieza.glosario_n}` : ''}
      </Pastilla>
      <div
        style={{
          ...css(tema, 'h2', encoger(Math.min(tema.estilo.h2.tam, 54), {caracteres: g.termino.length, maxCaracteres: 18})),
          color: tema.color.acento,
          marginTop: 18,
        }}
      >
        {g.termino}
      </div>
      {g.definicion ? (
        <div
          style={{
            ...css(tema, 'parrafo', encoger(Math.min(tema.estilo.parrafo.tam, 34), {caracteres: g.definicion.length, maxCaracteres: 110})),
            lineHeight: 1.3,
            marginTop: 12,
          }}
        >
          <Texto>{g.definicion}</Texto>
        </div>
      ) : null}
      {g.entradilla.map((l, k) => (
        <div key={k} style={{fontSize: 26, lineHeight: 1.3, color: tema.color.tintaSuave, marginTop: 12}}>
          <Texto>{l}</Texto>
        </div>
      ))}
    </div>
  );
};

// --- Aviso ----------------------------------------------------------------------
export const Aviso: React.FC<PropsPieza> = ({pieza}) => {
  const tema = useTema();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const c = tema.color.aviso;
  const conBorde = c.borde !== c.fondo;
  return (
    <div
      style={{
        ...base(tema),
        opacity: opacidad,
        translate: `0px ${-desplazamiento}px`,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
        maxWidth: 1080,
        background: c.fondo,
        color: c.tinta,
        border: `3px solid ${c.borde}`,
        borderRadius: tema.radio.placa,
        padding: '18px 30px 18px 20px',
        boxShadow: SOMBRA,
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          background: conBorde ? c.borde : c.tinta,
          color: c.fondo,
          fontSize: 40,
          fontWeight: 700,
          lineHeight: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        !
      </div>
      <div
        style={{
          ...css(tema, 'h3', encoger(Math.min(tema.estilo.h3.tam, 40), {caracteres: pieza.texto.length, maxCaracteres: 90})),
          whiteSpace: 'pre-line',
        }}
      >
        <Texto>{pieza.texto}</Texto>
      </div>
    </div>
  );
};

// --- Analogía -------------------------------------------------------------------
/** Por ahora, una tarjeta con el texto sobre el fondo oscurecido. */
export const Analogia: React.FC<PropsPieza> = ({pieza}) => {
  const tema = useTema();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const [titulo = '', ...resto] = lineas(pieza.texto);
  const tam = encoger(tema.estilo.entradilla.tam, {lineas: resto.length, caracteres: Math.max(0, ...resto.map((l) => l.length)), maxCaracteres: 52});
  return (
    <AbsoluteFill style={{...base(tema), opacity: opacidad, background: tema.color.velo, alignItems: 'center', justifyContent: 'center'}}>
      <div
        style={{
          translate: `0px ${desplazamiento}px`,
          display: 'flex',
          maxWidth: 1440,
          background: tema.color.papel,
          border: `2px solid ${tema.color.linea}`,
          borderRadius: tema.radio.tarjeta,
          overflow: 'hidden',
          boxShadow: '0 30px 80px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{width: 12, background: fondoDeMarca(tema, 180), flexShrink: 0}} />
        <div style={{padding: '54px 72px 58px 56px'}}>
          <div
            style={{
              ...css(tema, 'h2', encoger(tema.estilo.h2.tam, {caracteres: titulo.length, maxCaracteres: resto.length ? 38 : 60})),
              color: tema.color.titulo,
              textWrap: 'balance',
            }}
          >
            <Texto>{titulo}</Texto>
          </div>
          {resto.map((l, k) => (
            <div key={k} style={{...css(tema, 'entradilla', tam), marginTop: k === 0 ? 32 : 16}}>
              <Texto>{l}</Texto>
            </div>
          ))}
        </div>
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
  const tema = useTema();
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
  const tema = useTema();
  const {opacidad} = useEntradaSalida(pieza.duracion);
  return (
    <div
      style={{
        ...base(tema),
        opacity: opacidad,
        maxWidth: 1080,
        background: tema.color.placa,
        border: `3px dashed ${tema.color.marcador}`,
        borderRadius: tema.radio.placa,
        padding: '16px 24px 18px',
      }}
    >
      <div style={{fontSize: 22, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: tema.color.marcador}}>
        Falta recurso · {NOMBRES[pieza.tipo] ?? pieza.tipo} · pieza {pieza.id}
        {pieza.recurso ? ` · ${recortar(pieza.recurso, 40)}` : ''}
      </div>
      {pieza.texto.trim() ? (
        <div style={{fontSize: 32, fontWeight: 600, lineHeight: 1.25, marginTop: 8}}>
          {recortar(pieza.texto.replace(/\n/g, ' · '), 130)}
        </div>
      ) : null}
      {pieza.montaje ? (
        <div style={{fontSize: 24, lineHeight: 1.3, color: tema.color.tintaSuave, marginTop: 8}}>{recortar(pieza.montaje, 84)}</div>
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
