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
  /** Qué hacer sobre la grabación de pantalla o el recurso (zoom, marcas, tapar, código). Ver docs/MONTAJE.md §6. */
  pantalla?: PantallaMontaje | null;
  /** Fuerza el plano de composición: `camara`, `dividido`, `pantalla`, `dato` o `sin_presentador` (`completa`, nombre antiguo, vale). */
  plano?: string | null;
  /** true: mientras está la pieza no se ve el logotipo del tema (portadas, pantallas de cierre). */
  sin_logo?: boolean | null;
  /** La pieza sale cuando acaba esta frase de la toma (manda sobre `duracion_s`). */
  sale_en_frase?: string | null;
  /**
   * Lo que el presentador dice de verdad cuando entra la pieza (un trozo de lo dicho, tal cual o casi): manda sobre
   * `entra_en_frase`. Lo escribe `claqueta-ajustar-montaje` (o la pasada editorial) cuando dijo otra cosa que el guion.
   */
  entra_en_dicho?: string | null;
  /** La pieza sale cuando acaba de decir esto (manda sobre `sale_en_frase`). */
  sale_en_dicho?: string | null;
  /** Clip o imagen del proyecto que enseña la pieza, con su tramo, velocidad, recorte y lo que se tapa. Ver docs/MONTAJE.md §6.5. */
  clip?: ClipMontaje | null;
  /** Lo que se monta en su lugar mientras el fichero de `clip` no exista (p. ej. un rótulo o una slide). */
  respaldo?: Partial<Omit<PiezaMontaje, 'id' | 'clip' | 'respaldo'>> | null;
}

/** Tramo de un clip que va a otra velocidad (o se corta), en segundos del fichero. */
export interface AcelerarClip {
  desde: number;
  hasta: number;
  /** Veces más rápido; `corte` lo quita. Por defecto 4. */
  velocidad?: number | 'corte' | null;
}

/** Región que se tapa en un clip, con el intervalo en segundos del fichero (en una imagen, desde que entra la pieza). */
export interface TaparClip {
  que?: string | null;
  region: RegionEntrada;
  modo?: 'desenfoque' | 'bloque' | string;
  /** Segundo del fichero en que empieza (por defecto, el inicio del tramo). */
  desde?: number | null;
  /** Segundo del fichero en que acaba (por defecto, o si pasa del final del tramo: hasta que sale la pieza). */
  hasta?: number | null;
}

/** Referencia estructurada a un clip (vídeo) o imagen del proyecto. Ver docs/MONTAJE.md §6.5. */
export interface ClipMontaje {
  /** Ruta relativa al proyecto, p. ej. `recursos/01-1.1.20/toma-02-chat.mov`. */
  fichero: string;
  /** Tramo del fichero que se usa, en segundos (por defecto, todo). */
  desde?: number | null;
  hasta?: number | null;
  /** Veces más rápido, o `ajustar` (por defecto): el tramo se acelera lo justo para caber en la pieza (de ×1 a `velocidad_max`). */
  velocidad?: number | 'ajustar' | null;
  /** Tope de `ajustar` (6). */
  velocidad_max?: number | null;
  /** Tramos de espera que van más rápidos o se cortan. */
  acelerar?: AcelerarClip[] | null;
  /** Parte del fichero que se enseña, [x, y, ancho, alto] de 0 a 1 (quita barras de ventana). Las regiones se siguen escribiendo sobre el fichero entero. */
  recorte?: RegionEntrada | null;
  tapar?: TaparClip[] | null;
  /** Texto libre (de dónde sale, qué se ve en cada segundo). No se usa. */
  nota?: string | null;
}

// --- escenas de pantalla (docs/MONTAJE.md §6) ---------------------------------------
/** Región en fracciones del fotograma de la fuente: [x, y, ancho, alto], de 0 a 1 desde arriba a la izquierda. */
export type Region = [number, number, number, number];
/** Como se puede escribir una región: [x, y, w, h] o {x, y, w, h}; en fracciones o en tanto por ciento. */
export type RegionEntrada = Region | {x: number; y: number; w: number; h: number};

export type TipoMarca = 'recuadro' | 'subrayado' | 'flecha' | 'foco';

export interface MarcaMontaje {
  tipo: TipoMarca | string;
  region: RegionEntrada;
  /** Entra cuando empieza esta frase de la toma (si no, al entrar la pieza). */
  en_frase?: string | null;
  /** Segundos desde que entra la pieza. */
  desde_s?: number | null;
  /** Segundos en pantalla (si no, hasta que acaba la pieza). */
  duracion_s?: number | null;
  /** «acento» (por defecto), nombre de un nodo del tema («verde», «ambar», «rojo»…) o color #RRGGBB. */
  color?: string | null;
  /** Texto corto en una pastilla junto a la marca. */
  etiqueta?: string | null;
  /** Solo flecha: de qué lado llega («izquierda», «derecha», «arriba», «abajo»). */
  lado?: string | null;
}

export interface TaparMontaje {
  /** El texto de `tapar` de la hoja que esta región resuelve (para quitar el aviso). */
  que?: string | null;
  region: RegionEntrada;
  /** `desenfoque` (por defecto) o `bloque` (color del tema). */
  modo?: 'desenfoque' | 'bloque' | string;
  desde_frase?: string | null;
  hasta_frase?: string | null;
  /** Segundos de la toma (reloj de tiempos.json). */
  desde_s?: number | null;
  hasta_s?: number | null;
}

export interface CodigoMontaje {
  /** Cita del fichero: `ruta.ext`, `repo@ref:ruta.ext`. La resuelve el CLI. */
  fichero?: string | null;
  /** O el código tal cual. */
  texto?: string | null;
  lenguaje?: string | null;
  /** Líneas del fichero que se enseñan, [primera, última] (1 = primera). */
  lineas?: [number, number] | null;
  /** Líneas resaltadas: números o intervalos [a, b], del fichero. */
  resaltar?: Array<number | [number, number]> | null;
  /** Segunda versión: el código se transforma en esta (magic move). */
  despues?: Omit<CodigoMontaje, 'despues' | 'cambia_en_frase' | 'cambia_s'> | null;
  cambia_en_frase?: string | null;
  /** Segundos desde que entra la pieza. */
  cambia_s?: number | null;
}

export interface PantallaMontaje {
  /** `toma` (pantalla.mov), `codigo`, o la ruta de un recurso del proyecto. Si falta, se elige solo. */
  fuente?: string | null;
  /** Segundo del recurso de vídeo en que empieza (por defecto 0). */
  inicio_s?: number | null;
  /** Zoom suave a esta región mientras dura la pieza. */
  zoom?: RegionEntrada | null;
  marcas?: MarcaMontaje[] | null;
  /** Atajos: una región o una lista de regiones por tipo de marca. */
  recuadro?: RegionEntrada | RegionEntrada[] | null;
  subrayado?: RegionEntrada | RegionEntrada[] | null;
  flecha?: RegionEntrada | RegionEntrada[] | null;
  foco?: RegionEntrada | RegionEntrada[] | null;
  /** Tapar solo mientras dura la pieza. */
  tapar?: TaparMontaje[] | null;
  codigo?: CodigoMontaje | null;
}

export interface AcelerarMontaje {
  desde_frase: string | null;
  hasta_frase?: string | null;
  /** Segundos de la toma (reloj de tiempos.json); mandan sobre las frases. */
  desde_s?: number | null;
  hasta_s?: number | null;
  /** Veces más rápido, o `corte` para quitar el tramo. Si falta: el «×N» del motivo, o 4. */
  factor?: number | 'corte' | null;
  motivo?: string;
}

/** `<proyecto>/regiones/<vídeo>.json`: lo que se fija después de grabar. Ver docs/MONTAJE.md §7. */
export interface Regiones {
  video?: string;
  tomas?: Record<
    string,
    {
      /** id de pieza → lo que se añade o cambia de su `pantalla` (y, con `clip`, de su clip: recorte, tapar…). */
      piezas?: Record<string, PantallaMontaje & {plano?: string; clip?: Partial<ClipMontaje>}>;
      /** Regiones que tapar (se suman a las de la hoja). */
      tapar?: TaparMontaje[];
      /** Si está, sustituye al `acelerar` de la hoja para esa toma. */
      acelerar?: AcelerarMontaje[];
    }
  >;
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
  /** Texto libre (queda como nota hasta que tenga región) o una región que tapar. */
  tapar?: Array<string | TaparMontaje>;
  acelerar?: AcelerarMontaje[];
  /** `plano` puede ser también `sin_presentador`: desde ahí, la pantalla de la toma ocupa todo el cuadro, sin presentador. */
  cambios_plano?: {tras_frase: string | null; tras_dicho?: string | null; plano: Plano | string}[];
  /** Pausa más larga que se deja dentro de la toma (s); lo que pase se corta. null = no se corta. Manda sobre la del vídeo. */
  /** Segundos de imagen tras la última palabra de la toma (silencio): p. ej. para dejar ver una respuesta que acaba. */
  margen_final_s?: number | null;
  pausa_max_s?: number | null;
  /**
   * Trozos de lo dicho que se quitan (una salida en falso que se repite justo después): `dicho` es el trozo tal cual
   * se dijo; se corta desde su primera palabra hasta la palabra que lo sigue. El corte se disimula como una pausa.
   */
  quitar?: Array<{dicho: string; motivo?: string}>;
  variantes?: unknown[];
  pendientes?: string[];
  /** false: la toma se graba solo con cámara y voz (lo de pantalla sale de los clips de las piezas); el prompter no pide ventana. */
  grabar_pantalla?: boolean | null;
}

export interface Montaje {
  codigo?: string;
  /** Texto de la pastilla de las slides; por defecto, el `codigo`. `""` = sin pastilla (p. ej. si el código interno no es el que ve el alumno). */
  etiqueta?: string | null;
  titulo?: string;
  /** Pausa más larga dentro de las tomas (s); lo que pase se corta, disimulado. null = no se corta. */
  pausa_max_s?: number | null;
  /**
   * false: vídeo entero sin presentador (todo en el plano `sin_presentador`, sin tarjeta). Manda sobre el `presentador`
   * del tema. Ver docs/MONTAJE.md §3.
   */
  presentador?: boolean | null;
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
  /** Lo que se dijo de verdad en esa frase (palabras del ASR con sus tiempos): subtítulos y texto en pantalla. */
  dicho?: PalabraTiempos[];
  /** La frase del guion no se dijo: `inicio == fin` es el sitio equivalente (donde empieza la siguiente dicha). */
  omitida?: boolean;
}
export interface Tiempos {
  toma?: number;
  intento?: number;
  duracion_s: number;
  veredicto?: string;
  voz: {inicio: number; fin: number};
  frases: FraseTiempos[];
  /** Pausas (VAD), en segundos de la toma. */
  silencios?: Array<{inicio: number; fin: number}>;
  /** Notas del procesador para personas (improvisaciones, posibles tropiezos). Solo informan. */
  notas?: string[];
  /** Si la toma se grabó por trozos: dónde cae este trozo en la toma (lo copia el procesador de toma.json). */
  trozo?: TrozoFicha | null;
}

/** Contrato §1b: un trozo de una toma grabada por trozos (rangos [desde, hasta) de la toma). */
export interface TrozoFicha {
  k: number;
  de: number;
  reparto?: string;
  lineas?: [number, number];
  frases: [number, number];
  palabras?: [number, number] | null;
}

/**
 * Un trozo de fichero dentro de una toma compuesta (grabada por trozos): de `desde_s` a `hasta_s` de la toma
 * (reloj de la voz compuesta) suena o se ve `src`, en el segundo `t + desfase_s` del fichero.
 */
export interface ParteClip {
  src: string;
  desde_s: number;
  hasta_s: number;
  desfase_s: number;
  /** Zoom de la cámara en esta parte (1 = sin zoom): disimula el corte entre trozos. */
  escala?: number;
}

/** Lo que el montador sabe de una toma grabada. Todo es opcional: lo que falte se maqueta. */
export interface EntradaToma {
  n: number;
  tiempos?: Tiempos | null;
  ficha?: FichaToma | null;
  /** Rutas (relativas a la carpeta pública del render) de los ficheros que existen. */
  clips?: {camara?: string | null; pantalla?: string | null; voz?: string | null};
  /** Toma grabada por trozos: cada pista es una sucesión de ficheros (los trozos buenos, en orden). */
  partes?: {camara?: ParteClip[] | null; pantalla?: ParteClip[] | null; voz?: ParteClip[] | null};
  /** Toma grabada por trozos: segundos de la toma compuesta en que se pasa de un trozo al siguiente. */
  cortes?: number[];
  /** Recursos de pieza ya resueltos: id de pieza → ruta de imagen o vídeo. */
  recursos?: Record<string, string>;
  /** Código de pieza ya leído: id de pieza → texto (y su segunda versión, si la hay). */
  codigos?: Record<string, CodigoLeido>;
  /** Tamaño y duración de los medios, por ruta (si se conocen). */
  medios?: Record<string, {ancho?: number; alto?: number; duracion_s?: number}>;
}

export interface CodigoLeido {
  fichero: string;
  texto: string;
  lenguaje: string;
  despues?: {fichero: string; texto: string; lenguaje: string} | null;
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
  /** Orden de preferencia de las esquinas para la tarjeta del presentador en el plano pantalla. */
  esquinas?: Esquina[];
  /** Fotogramas que dura el cambio de plano (el `planos.transicion` del tema): la tarjeta se mueve antes de que entre el contenido. */
  transicion?: number;
  /** Pausa más larga que se deja dentro de una toma (s); lo que pase se corta, disimulado. null = no se corta. */
  pausa_max_s?: number | null;
  /** false: vídeo sin presentador (el `presentador` del tema.json). La hoja (`Montaje.presentador`) manda sobre esto. */
  presentador?: boolean | null;
  /**
   * Regla automática (el `transiciones.sin_presentador_si_zooms_juntos_s` del tema): si dos o más cambios de la tarjeta del
   * presentador caen a menos de estos segundos, lo de en medio se monta en `sin_presentador`. Sin decirlo, 2,5 s;
   * null/0 = apagada.
   */
  sin_presentador_si_zooms_juntos_s?: number | null;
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
  | 'pantalla'
  | 'codigo'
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
  /** Mientras está, no se ve el logotipo del tema. */
  sin_logo?: boolean;
  /** Plano de composición que pide (null = va encima sin cambiar el plano). */
  composicion?: Composicion | null;
  /** Ficha de glosario (composicion null): arriba a la derecha sobre la captura, o abajo junto a una slide. */
  lugar?: 'arriba' | 'abajo' | null;
  /** Escena `pantalla`: qué medio, con qué encuadre y qué marcas. */
  pantalla?: PantallaPlan | null;
  /** Escena `codigo`. */
  codigo?: CodigoPlan | null;
  /** Su frase ancla no se dijo (o no se encontró): entra por proximidad y la verificación lo avisa. */
  ancla_aviso?: string | null;
}

/** Planos de composición (docs/MONTAJE.md §3). */
export type Composicion = 'camara' | 'dividido' | 'pantalla' | 'dato' | 'sin_presentador';
export type Esquina = 'abajo-derecha' | 'abajo-izquierda' | 'arriba-derecha' | 'arriba-izquierda';

export interface TramoComposicion {
  desde: number;
  duracion: number;
  composicion: Composicion;
  /** Pieza que manda en el tramo (null = el plano base de la toma). */
  pieza: number | string | null;
  /** Solo `pantalla`: esquina de la tarjeta del presentador. */
  esquina: Esquina;
}

export interface MarcaPlan {
  tipo: TipoMarca;
  region: Region;
  /** Fotogramas, relativos a la entrada de la pieza. */
  desde: number;
  duracion: number;
  color: string | null;
  etiqueta: string | null;
  lado: 'izquierda' | 'derecha' | 'arriba' | 'abajo' | null;
}

export interface TaparPlan {
  region: Region;
  modo: 'desenfoque' | 'bloque';
  /** Fotogramas del segmento. */
  desde: number;
  duracion: number;
}

export interface PantallaPlan {
  /** `toma`: la pantalla.mov de la toma, al ritmo del segmento. `recurso`: `recurso_src`. */
  fuente: 'toma' | 'recurso';
  /** Ancho / alto de la fuente. */
  aspecto: number;
  /** Segundo del recurso de vídeo en que empieza. */
  inicio_s: number;
  zoom: Region | null;
  marcas: MarcaPlan[];
  /** Clip estructurado: trozos del fichero a su velocidad (fotogramas relativos a la pieza; `origen_s` en segundos del fichero). */
  tramos?: TramoRitmo[] | null;
  /** Fotogramas en que el clip se mueve; después se queda congelado en `congelar_s` hasta que sale la pieza. */
  reproduce?: number | null;
  congelar_s?: number | null;
  /** Parte del fichero que se enseña. El aspecto ya es el del recorte, y las regiones del plan, relativas a él. */
  recorte?: Region | null;
}

export interface TokenCodigo {
  /** Clave estable entre versiones (magic move). */
  k: string;
  t: string;
  /** Línea (0 = primera enseñada) y columna, en caracteres. */
  l: number;
  x: number;
  c?: string;
  /** 1 cursiva, 2 negrita, 4 subrayado (como Shiki). */
  e?: number;
}

export interface VersionCodigo {
  fichero: string;
  lenguaje: string;
  /** Solo las líneas que se enseñan. */
  texto: string;
  /** Número de línea en el fichero de la primera que se enseña. */
  primera: number;
  /** Intervalos de líneas resaltadas, en números del fichero. */
  resaltar: Array<[number, number]>;
  /** Los pone el CLI con Shiki; sin ellos el código sale sin colores. */
  tokens?: TokenCodigo[];
  fondo?: string;
  tinta?: string;
}

export interface CodigoPlan {
  antes: VersionCodigo;
  despues: VersionCodigo | null;
  /** Fotograma, relativo a la pieza, en que empieza la transición. */
  cambia: number | null;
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
  /** Segundo del fichero = segundo de la toma (reloj de la voz) + desfase_s. */
  desfase_s?: number;
  /** Toma grabada por trozos: el clip son varios ficheros seguidos (`src` es el primero). */
  partes?: ParteClip[];
  /** Zoom de la cámara desde cada fotograma del segmento (disimula los cortes entre trozos y de pausas). Manda sobre `partes[].escala`. */
  zooms?: Array<{desde: number; escala: number}>;
}

/** Paso de un trozo grabado al siguiente, en fotogramas del segmento, y cómo se disimula el corte de cámara. */
export interface CorteTrozo {
  desde: number;
  /** `trozo`: unión entre dos trozos grabados; `pausa`: se quitó una pausa larga. */
  por?: 'trozo' | 'pausa';
  /** `zoom`: cambio de encuadre (punch-in o vuelta); `plano`: coincide con un cambio de plano o la entrada de una pieza. */
  disimulo: 'zoom' | 'plano';
}

/** Tramo de la línea de tiempo con un ritmo: `duracion` fotogramas desde `origen_s` de la toma, a ×`factor`. */
export interface TramoRitmo {
  desde: number;
  duracion: number;
  origen_s: number;
  factor: number;
}

export interface TramoFondo {
  desde: number;
  duracion: number;
  plano: Plano;
  /** Plano `sin_presentador`: la pantalla de la toma ocupa todo el cuadro y no hay tarjeta del presentador. */
  sin_presentador?: true;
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
  /** true si el vídeo va sin presentador (`presentador: false`): todo en `sin_presentador`, la cámara no se pinta ni se pide. */
  sin_presentador?: boolean;
  frases: FrasePlan[];
  piezas: PiezaPlan[];
  acciones: AccionPlan[];
  /** Ritmo de las pistas (acelerar): tramos seguidos que cubren el cuerpo del segmento. Sin acelerar, uno a ×1. */
  ritmo?: TramoRitmo[];
  /** Toma grabada por trozos: dónde se pasa de uno a otro. */
  cortes?: CorteTrozo[];
  /** Regiones de la pantalla que se tapan, en fotogramas del segmento. */
  tapar?: TaparPlan[];
  /** Ancho / alto de pantalla.mov. */
  aspecto_pantalla?: number;
  /** Plano de composición en cada momento. */
  composicion?: TramoComposicion[];
  /** Lo que la hoja pide y el montador no hace solo (tapar sin región, acelerar sin espera, notas). */
  notas: string[];
}

export interface Plan {
  version: 1;
  video: string;
  /** Código corto del vídeo (el `codigo` de la hoja). */
  codigo: string;
  /** Texto de la pastilla de las slides (`etiqueta` de la hoja; si no, el código). Vacío = sin pastilla. */
  etiqueta?: string;
  titulo: string;
  fps: number;
  ancho: number;
  alto: number;
  /** Duración total en fotogramas. */
  duracion: number;
  duracion_s: number;
  /** true si alguna toma va con tiempos estimados o sin su clip. */
  maqueta: boolean;
  /** false si el vídeo va sin presentador (solo se escribe entonces). */
  presentador?: false;
  marcadores: boolean;
  subtitulos: boolean;
  segmentos: Segmento[];
  avisos: string[];
  /** Resultado de la verificación antes de renderizar (escenas/verificar.ts). */
  verificacion?: {
    errores: number;
    avisos: number;
    incidencias: Array<{nivel: 'error' | 'aviso'; regla: string; toma: number; t_s: number; dura_s: number; mensaje: string}>;
  };
}
