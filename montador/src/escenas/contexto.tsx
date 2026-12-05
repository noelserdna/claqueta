import React, {createContext, useContext} from 'react';
import {TEMA_POR_DEFECTO} from './tema';
import type {Tema} from './tema';

interface Contexto {
  tema: Tema;
  /** Código del vídeo: va en la pastilla de las slides que no traen la suya. */
  etiqueta: string;
}

const C = createContext<Contexto>({tema: TEMA_POR_DEFECTO, etiqueta: ''});

export const ProveedorTema: React.FC<Contexto & {children: React.ReactNode}> = ({tema, etiqueta, children}) => (
  <C.Provider value={{tema, etiqueta}}>{children}</C.Provider>
);

export const useTema = (): Tema => useContext(C).tema;
export const useEtiqueta = (): string => useContext(C).etiqueta;
