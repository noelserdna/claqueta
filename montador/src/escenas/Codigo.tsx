// Escena de código: Shiki (los colores los pone el CLI), líneas resaltadas y paso animado entre dos versions.
// Todo sale del número de fotograma: mismo fotograma, misma imagen.
import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import type {PiezaPlan, TokenCodigo, VersionCodigo} from '../plan/tipos';
import {useEntradaSalida} from './animacion';
import {useCaja, useTema} from './contexto';
import {suavizar} from './encuadre';
import {conAlfa, css, mezclar} from './tema';

/** Fotogramas que dura el paso de una versión a otra. */
export const DURACION_CAMBIO = 27;

/** Tokens de una versión: los de Shiki o, si no los hay, una línea entera por token. */
export const tokensDe = (v: VersionCodigo, tinta: string): TokenCodigo[] =>
  v.tokens ?? v.texto.split('\n').map((t, l) => ({k: `${v.fichero}:${l}:${t}`, t, l, x: 0, c: tinta}));

const lineasDe = (v: VersionCodigo) => v.texto.split('\n');

/** Tamaño de letra para que quepan las líneas y la más larga en el área. */
export const tamCodigo = (versiones: VersionCodigo[], ancho: number, alto: number, base: number): number => {
  const n = Math.max(1, ...versiones.map((v) => lineasDe(v).length));
  const columnas = Math.max(20, ...versiones.flatMap((v) => lineasDe(v).map((l) => l.length)));
  const digitos = String(Math.max(...versiones.map((v) => v.primera + lineasDe(v).length))).length;
  const porAlto = alto / (n * 1.5);
  const porAncho = ancho / ((columnas + digitos + 2.5) * 0.6);
  return Math.max(14, Math.floor(Math.min(base, porAlto, porAncho)));
};

const ESTILO_FUENTE = (e?: number): React.CSSProperties => ({
  fontStyle: e && e & 1 ? 'italic' : undefined,
  fontWeight: e && e & 2 ? 700 : undefined,
  textDecoration: e && e & 4 ? 'underline' : undefined,
});

export const Codigo: React.FC<{pieza: PiezaPlan}> = ({pieza}) => {
  const frame = useCurrentFrame();
  const tema = useTema();
  const {opacidad, desplazamiento} = useEntradaSalida(pieza.duracion);
  const plan = pieza.codigo;
  if (!plan) return null;
  const {antes, despues} = plan;
  const fondo = antes.fondo ?? tema.color.codigo;
  const tinta = antes.tinta ?? tema.color.sobreCodigo;
  const cambio = despues && plan.cambia !== null ? suavizar((frame - plan.cambia) / DURACION_CAMBIO) : 0;
  const versiones = despues ? [antes, despues] : [antes];
  const cabecera = 78;
  const relleno = 40;
  // El área la pone el padre (la caja del plano).
  const caja = useCaja();
  const ancho = caja.w;
  const alto = caja.h;
  const tam = tamCodigo(versiones, ancho - 2 * relleno, alto - cabecera - 2 * relleno, Math.round(tema.estilo.codigo.tam * 1.05));
  const lh = Math.round(tam * 1.5);
  const digitos = String(Math.max(...versiones.map((v) => v.primera + lineasDe(v).length))).length;
  const margenNum = `${digitos + 1.6}ch`;

  // Tokens de las dos versiones, casados por clave (magic move).
  const a = tokensDe(antes, tinta);
  const b = despues ? tokensDe(despues, tinta) : [];
  const enB = new Map(b.map((t) => [t.k, t]));
  const enA = new Set(a.map((t) => t.k));
  const resaltadas = (v: VersionCodigo, l: number) => v.resaltar.some(([x, y]) => v.primera + l >= x && v.primera + l <= y);
  const atenuar = (v: VersionCodigo, l: number) => (v.resaltar.length && !resaltadas(v, l) ? 0.42 : 1);
  const barrido = interpolate(frame, [10, 24], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  const bandas = (v: VersionCodigo, op: number) =>
    v.resaltar.map(([x, y], k) => {
      const l0 = Math.max(0, x - v.primera);
      const l1 = Math.min(lineasDe(v).length - 1, y - v.primera);
      if (l1 < l0) return null;
      return (
        <div
          key={`${v.fichero}-${k}`}
          style={{
            position: 'absolute',
            left: -14,
            top: l0 * lh - 2,
            width: `calc(${barrido * 100}% + 28px)`,
            height: (l1 - l0 + 1) * lh + 4,
            background: conAlfa(tema.color.acento, 0.16),
            borderLeft: `5px solid ${tema.color.acento}`,
            borderRadius: 8,
            opacity: op,
          }}
        />
      );
    });

  const numeros = (v: VersionCodigo, op: number) =>
    lineasDe(v).map((_, l) => (
      <div
        key={`${v.fichero}-n${l}`}
        style={{position: 'absolute', left: 0, top: l * lh, width: `${digitos}ch`, textAlign: 'right', color: conAlfa(tinta, 0.38), opacity: op * atenuar(v, l)}}
      >
        {v.primera + l}
      </div>
    ));

  const piezaDeTexto = (t: TokenCodigo, x: number, l: number, color: string | undefined, op: number) => (
    <span
      key={t.k}
      style={{position: 'absolute', left: `${x}ch`, top: l * lh, whiteSpace: 'pre', color: color ?? tinta, opacity: op, ...ESTILO_FUENTE(t.e)}}
    >
      {t.t}
    </span>
  );

  const tokens: React.ReactNode[] = [];
  for (const t of a) {
    const d = enB.get(t.k);
    if (d && despues) {
      const x = t.x + (d.x - t.x) * cambio;
      const l = t.l + (d.l - t.l) * cambio;
      const op = atenuar(antes, t.l) + (atenuar(despues, d.l) - atenuar(antes, t.l)) * cambio;
      const color = t.c && d.c ? mezclar(t.c, d.c, cambio) : d.c;
      tokens.push(piezaDeTexto(t, x, l, color, op));
    } else {
      tokens.push(piezaDeTexto(t, t.x, t.l, t.c, atenuar(antes, t.l) * Math.max(0, 1 - cambio * 2)));
    }
  }
  if (despues) {
    for (const t of b) if (!enA.has(t.k)) tokens.push(piezaDeTexto(t, t.x, t.l, t.c, atenuar(despues, t.l) * Math.max(0, cambio * 2 - 1)));
  }
  const fichero = (cambio > 0.5 && despues ? despues : antes).fichero;

  return (
    <AbsoluteFill style={{justifyContent: 'center', opacity: opacidad, translate: `0px ${desplazamiento}px`}}>
      <div
        style={{
          background: fondo,
          borderRadius: tema.radio.tarjeta,
          border: `2px solid ${tema.color.linea}`,
          boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
          overflow: 'hidden',
          maxHeight: '100%',
        }}
      >
        <div
          style={{
            height: cabecera,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: `0 ${relleno}px`,
            borderBottom: `1px solid ${conAlfa(tinta, 0.12)}`,
            fontFamily: tema.tipografia.familia,
            color: conAlfa(tinta, 0.75),
          }}
        >
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
            <div key={c} style={{width: 16, height: 16, borderRadius: 8, background: c, opacity: 0.85}} />
          ))}
          <div style={{...css(tema, 'pie', Math.round(tema.estilo.pie.tam * 0.85)), marginLeft: 12, fontFamily: tema.tipografia.mono}}>{fichero || antes.lenguaje}</div>
        </div>
        <div
          style={{
            position: 'relative',
            margin: relleno,
            height: Math.max(...versiones.map((v) => lineasDe(v).length)) * lh,
            fontFamily: tema.tipografia.mono,
            fontSize: tam,
            lineHeight: `${lh}px`,
            fontVariantLigatures: 'none',
          }}
        >
          {bandas(antes, 1 - cambio)}
          {despues ? bandas(despues, cambio) : null}
          {numeros(antes, 1 - cambio)}
          {despues ? numeros(despues, cambio) : null}
          <div style={{position: 'absolute', left: margenNum, top: 0, right: 0, bottom: 0}}>{tokens}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
