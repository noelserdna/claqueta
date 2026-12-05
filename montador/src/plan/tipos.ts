// Tipos de entrada (hoja de montaje, ficha de toma, tiempos) y de salida (plan).
// Entrada: ver docs/MONTAJE.md y docs/CONTRATO.md §2 y §6.

export type Plano = 'camara' | 'pantalla' | 'demo';

export type TipoPieza =
  | 'rotulo_inferior'
  | 'slide'
  | 'tabla'
  | 'glosario'
  | 'aviso'
  | 'captura_señalada'
  | 'analogia'
  | 'inserto';

export interface PiezaMontaje {
  id: number | string;
  tipo: TipoPieza | string;
  entra_en_frase: string | null;
  texto?: string | null;
  duracion_s?: number | null;
  glosario_n?: number | null;
  montaje?: string | null;
  recurso?: string | null;
  solo_variante?: string | null;
}

export interface AccionMontaje {
  tras_frase: string | null;
  accion: string;
  detalle?: string | null;
}

export interface TomaMontaje {
  n: number;
  bloque?: string;
  plano: Plano | string;
  palabras?: number;
  duracion_estimada_s?: number | null;
  texto: string[];
  acciones?: AccionMontaje[];
  piezas?: PiezaMontaje[];
  tapar?: string[];
  acelerar?: {desde_frase: string | null; motivo?: string}[];
  cambios_plano?: {tras_frase: string | null; plano: Plano | string}[];
  variantes?: unknown[];
  pendientes?: string[];
}

export interface Montaje {
  codigo?: string;
  titulo?: string;
  tomas: TomaMontaje[];
  [otro: string]: unknown;
}

// --- contrato §2: toma.json -------------------------------------------------
export interface PistaFicha {
  fichero: string;
  inicio_s: number;
  fps?: number;
  ancho?: number;
  alto?: number;
}
export interface FichaToma {
  video?: string;
  toma: number;
  intento?: number;
  plano?: string;
  texto?: string[];
  duracion_s?: number;
  pistas?: {camara?: PistaFicha; pantalla?: PistaFicha; voz?: PistaFicha};
}

// --- contrato §6: tiempos.json ----------------------------------------------
export interface PalabraTiempos {
  w: string;
  inicio: number;
  fin: number;
}
export interface FraseTiempos {
  i: number;
  texto: string;
  inicio: number;
  fin: number;
  palabras?: PalabraTiempos[];
}
export interface Tiempos {
  toma?: number;
  intento?: number;
  duracion_s: number;
  veredicto?: string;
  voz: {inicio: number; fin: number};
  frases: FraseTiempos[];
}

/** Lo que el montador sabe de una toma grabada. Todo es opcional: lo que falte se maqueta. */
export interface EntradaToma {
  n: number;
  tiempos?: Tiempos | null;
  ficha?: FichaToma | null;
  /** Rutas (relativas a la carpeta pública del render) de los ficheros que existen. */
  clips?: {camara?: string | null; pantalla?: string | null; voz?: string | null};
  /** Recursos de pieza ya resueltos: id de pieza → ruta de imagen o vídeo. */
  recursos?: Record<string, string>;
}

export interface OpcionesPlan {
  video?: string;
  fps?: number;
  ancho?: number;
  alto?: number;
  /** Aire antes de la primera palabra y después de la última. */
  margen_antes_s?: number;
  margen_despues_s?: number;
  /** Si es false, una toma sin tiempos es un error en vez de maquetarse. */
  maqueta?: boolean;
  desde_toma?: number;
  hasta_toma?: number;
  /** Duración de una slide «antes de la voz» que no trae duracion_s. */
  duracion_portada_s?: number;
  /** Ritmo de lectura para tomas sin duracion_estimada_s. */
  palabras_por_segundo?: number;
  /** Pinta los marcadores de «falta recurso». Por defecto, solo si hay alguna toma maquetada. */
  marcadores?: boolean;
  subtitulos?: boolean;
  /** Piezas con solo_variante distinto de este valor se omiten. */
  variante?: string | null;
}

// --- salida -------------------------------------------------------------------
export type Carril = 'slide' | 'rotulo' | 'glosario' | 'aviso' | 'marcador';

/** Cómo se pinta la pieza. */
export type Escena =
  | 'slide'
  | 'tabla'
  | 'analogia'
  | 'rotulo'
  | 'glosario'
  | 'aviso'
  | 'recurso'
  | 'marcador';

export interface PiezaPlan {
  id: number | string;
  tipo: string;
  carril: Carril;
  escena: Escena;
  /** Fotograma de entrada, relativo al inicio del segmento. */
  desde: number;
  duracion: number;
  /** Segundo del vídeo final en que entra (solo para leer el plan). */
  t_s: number;
  texto: string;
  glosario_n: number | null;
  recurso: string | null;
  /** Ruta de imagen o vídeo si el recurso existe como fichero. */
  recurso_src: string | null;
  montaje: string;
  antes_de_la_voz: boolean;
}

export interface PalabraPlan {
  /** La palabra del guion, con su puntuación (las MAYÚSCULAS de énfasis, en minúscula). */
  w: string;
  desde: number;
  hasta: number;
  /** Estaba en MAYÚSCULAS en el guion: se pinta en negrita. */
  enfasis?: true;
}
export interface FrasePlan {
  i: number;
  texto: string;
  desde: number;
  hasta: number;
  palabras: PalabraPlan[];
}

export interface ClipPlan {
  src: string;
  /** Fotograma del segmento en que empieza a verse u oírse. */
  desde: number;
  duracion: number;
  /** Fotogramas del fichero que se saltan al principio. */
  saltar: number;
}

export interface TramoFondo {
  desde: number;
  duracion: number;
  plano: Plano;
}

export interface AccionPlan {
  desde: number;
  duracion: number;
  accion: string;
  detalle: string;
}

export interface Segmento {
  toma: number;
  bloque: string;
  plano: Plano;
  /** Fotograma del vídeo final en que empieza. */
  desde: number;
  duracion: number;
  /** Fotogramas añadidos delante de la voz (portadas). */
  antes: number;
  tiempos: 'reales' | 'estimados';
  /** Trozo de la toma que se usa, en segundos de voz.wav. */
  recorte: {inicio_s: number; fin_s: number};
  fondo: TramoFondo[];
  clips: {camara: ClipPlan | null; pantalla: ClipPlan | null; voz: ClipPlan | null};
  /**
   * true si la toma se grabó a propósito solo con voz (su toma.json no trae pista de cámara ni de
   * pantalla): el fondo es la animática y no cuenta como que falte nada.
   */
  solo_voz?: boolean;
  /** true si la toma se grabó y su toma.json no trae pista de cámara: no se dibuja el hueco de la cámara. */
  sin_camara?: boolean;
  frases: FrasePlan[];
  piezas: PiezaPlan[];
  acciones: AccionPlan[];
  /** Lo que la hoja pide y el montador v1 no hace solo (tapar, acelerar, notas). */
  notas: string[];
}

export interface Plan {
  version: 1;
  video: string;
  /** Código corto del vídeo (el `codigo` de la hoja). */
  codigo: string;
  titulo: string;
  fps: number;
  ancho: number;
  alto: number;
  /** Duración total en fotogramas. */
  duracion: number;
  duracion_s: number;
  /** true si alguna toma va con tiempos estimados o sin su clip. */
  maqueta: boolean;
  marcadores: boolean;
  subtitulos: boolean;
  segmentos: Segmento[];
  avisos: string[];
}
