import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {FrasePlan} from '../plan/tipos';
import {useTema} from './contexto';
import {css} from './tema';
import {encoger} from './texto';

/** Subtítulos palabra a palabra: la frase en curso, con lo ya dicho resaltado. */
export const Subtitulos: React.FC<{frases: FrasePlan[]}> = ({frases}) => {
  const frame = useCurrentFrame();
  const tema = useTema();
  const frase = frases.find((f) => f.desde <= frame && frame < f.hasta);
  if (!frase) return null;
  return (
    <div style={{position: 'absolute', left: 0, right: 0, bottom: 56, display: 'flex', justifyContent: 'center'}}>
      <div
        style={{
          fontFamily: tema.tipografia.familia,
          ...css(tema, 'h3', encoger(tema.estilo.h3.tam, {caracteres: frase.texto.length, maxCaracteres: 64})),
          lineHeight: 1.25,
          textAlign: 'center',
          maxWidth: 1400,
          background: tema.color.placa,
          borderRadius: tema.radio.placa,
          padding: '12px 26px 14px',
        }}
      >
        {frase.palabras.map((w, k) => (
          <span key={k} style={{color: frame >= w.desde ? tema.color.tinta : tema.color.tintaSuave}}>
            {w.w}{' '}
          </span>
        ))}
      </div>
    </div>
  );
};
