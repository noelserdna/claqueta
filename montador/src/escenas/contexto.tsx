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

/** Caja en la que se pinta una pieza de contenido (el hueco que deja el presentador). */
export interface Caja {
  w: number;
  h: number;
  /** true dentro de un plano con presentador: sin fondo propio (se ve el del plano). */
  enCaja: boolean;
}
const CCaja = createContext<Caja>({w: 1920, h: 1080, enCaja: false});
export const ProveedorCaja: React.FC<{caja: Caja; children: React.ReactNode}> = ({caja, children}) => (
  <CCaja.Provider value={caja}>{children}</CCaja.Provider>
);
export const useCaja = (): Caja => useContext(CCaja);
