import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {FrasePlan} from '../plan/tipos';
import {useTema} from './contexto';
import {css} from './tema';
import {encoger, pesosPalabra} from './texto';

/**
 * Subtítulos palabra a palabra: la frase en curso, con lo ya dicho resaltado.
 * `ocultos`: tramos [desde, hasta) del segmento en que no salen (el fondo es la animática, que ya la pinta).
 */
export const Subtitulos: React.FC<{frases: FrasePlan[]; ocultos?: Array<[number, number]>; derecha?: number}> = ({frases, ocultos = [], derecha = 0}) => {
  const frame = useCurrentFrame();
  const tema = useTema();
  if (ocultos.some(([a, b]) => a <= frame && frame < b)) return null;
  const frase = frases.find((f) => f.desde <= frame && frame < f.hasta);
  if (!frase) return null;
  const peso = pesosPalabra(tema.estilo.h3.peso);
  return (
    // `derecha`: px que ocupa la tarjeta del presentador; los subtítulos se centran en lo que queda.
    <div style={{position: 'absolute', left: 0, right: derecha ? derecha + 24 : 0, bottom: 56, display: 'flex', justifyContent: 'center'}}>
      <div
        style={{
          fontFamily: tema.tipografia.familia,
          ...css(tema, 'h3', encoger(tema.estilo.h3.tam, {caracteres: frase.texto.length, maxCaracteres: 64})),
          lineHeight: 1.25,
          textAlign: 'center',
          maxWidth: derecha ? 1920 - derecha - 140 : 1400,
          background: tema.color.placa,
          borderRadius: tema.radio.placa,
          padding: '12px 26px 14px',
        }}
      >
        {frase.palabras.map((w, k) => (
          <span
            key={k}
            style={{color: frame >= w.desde ? tema.color.tinta : tema.color.tintaSuave, fontWeight: w.enfasis ? peso.enfasis : peso.normal}}
          >
            {w.w}{' '}
          </span>
        ))}
      </div>
    </div>
  );
};
