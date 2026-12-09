// El aspecto de las escenas. Lo marca el PROYECTO con su `tema.json` (ver docs/MONTAJE.md);
import type {Esquina} from '../plan/tipos';
// si el proyecto no trae tema, se usa el de Claqueta, que es este de aquí abajo.
// Todo son funciones puras: tema.json → Tema.
import {SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S} from '../plan/composicion';

export interface Estilo {
  /** Tamaño en píxeles sobre un cuadro de 1080 de alto. */
  tam: number;
  peso: number;
  interlineado: number;
  mayusculas?: boolean;
}

/** Proporciones de los planos de composición (docs/MONTAJE.md §3). Fracciones del cuadro salvo donde dice px. */
export interface Planos {
  /** Duración de las transiciones entre planos, en fotogramas a 30 fps. */
  transicion: number;
  tarjeta: {radio: number; borde: number};
  dividido: {
    /** Ancho del contenido, en fracción del cuadro. */
    contenido: number;
    /** Tarjeta vertical del presentador: [x, y, ancho, alto]. */
    tarjeta: [number, number, number, number];
  };
  pantalla: {
    /** Margen del área de la captura, en px. */
    margen: number;
    tarjeta: {ancho: number; aspecto: number; margen: number};
    /**
     * Columna propia para la tarjeta: la captura se encoge a la izquierda y la tarjeta va a la derecha, sin taparla nunca
     * (solo esquinas de la derecha). Por defecto, false: la captura ocupa todo y la tarjeta va encima, en una esquina.
     */
    reservar_tarjeta?: boolean;
    /** Orden de preferencia de las esquinas. */
    esquinas: Array<'abajo-derecha' | 'abajo-izquierda' | 'arriba-derecha' | 'arriba-izquierda'>;
  };
  camara: {
    /** Hueco libre junto al presentador para un elemento gráfico: [x, y, ancho, alto]. */
    hueco: [number, number, number, number];
  };
  /** Plano `sin_presentador`: la captura ocupa todo el cuadro, sin tarjeta, con este margen en px (0 = a sangre). */
  sin_presentador: {margen: number};
  fondo: {brillo: boolean; reticula: boolean};
}

export interface Tema {
  nombre: string;
  /** Logotipo (ruta en la carpeta pública), arriba a la derecha en todo el vídeo. */
  logo: string | null;
  /** Esquina del logotipo: `arriba-derecha` (por defecto), `abajo-derecha`, `abajo-izquierda` o `arriba-izquierda`. */
  logoPosicion: Esquina;
  /** Zoom lento de las capturas sin zoom propio: cuánto crecen a lo largo de la pieza (0,05 = 5 %; 0 = quietas). */
  kenBurns: number;
  planos: Planos;
  /** Reglas automáticas de transición (docs/MONTAJE.md §3). */
  transiciones: {
    /** Cambios de la tarjeta a menos de estos segundos → lo de en medio, en `sin_presentador`. null = apagada. */
    sin_presentador_si_zooms_juntos_s: number | null;
  };
  color: {
    /** Detrás de todo (bandas al encajar una pantalla que no es 16:9). */
    fondo: string;
    /** Fondo de slides, tablas y tarjetas. */
    papel: string;
    papelAlto: string;
    tinta: string;
    tintaSuave: string;
    titulo: string;
    /** Color de énfasis (el `h2` del tema): cabecera de tabla, barra, viñetas. */
    acento: string;
    sobreAcento: string;
    /** Dos colores del degradado de marca, o null si el tema no tiene. */
    degradado: [string, string] | null;
    /** Texto sobre el degradado. */
    sobreDegradado: string;
    /** Placa de los rótulos que van encima del vídeo. */
    placa: string;
    linea: string;
    codigo: string;
    sobreCodigo: string;
    aviso: {fondo: string; borde: string; tinta: string};
    /** Velo que oscurece el fondo detrás de una tarjeta. */
    velo: string;
    marcador: string;
    maqueta: {fondo: string; tinta: string; suave: string; banda: string};
  };
  /** Colores de nodo de diagrama (para escenas futuras). */
  nodos: {nombre: string; fondo: string; borde: string}[];
  tipografia: {
    /** Pila de familias CSS; la primera es la que se carga como fichero. */
    familia: string;
    codigo: string;
    /** Monoespaciada de la escena de código (las columnas se alinean por carácter). */
    mono: string;
    /** letter-spacing en em. */
    tracking: number;
  };
  estilo: Record<'eyebrow' | 'h1' | 'entradilla' | 'h2' | 'h3' | 'parrafo' | 'codigo' | 'pie', Estilo>;
  radio: {placa: number; tarjeta: number; pastilla: number};
  /** Márgenes de seguridad respecto al borde del cuadro. */
  margen: {x: number; y: number};
  camara: {diametro: number; borde: number; margen: number};
  /** En fotogramas a 30 fps; se escalan solos con otros fps. */
  tiempo: {entrada: number; salida: number; escalonado: number; desplazamiento: number};
}

/** Tema de Claqueta: sobrio, oscuro, con un solo color de énfasis. */
export const TEMA_POR_DEFECTO: Tema = {
  nombre: 'Claqueta',
  logo: null,
  logoPosicion: 'arriba-derecha',
  kenBurns: 0.05,
  planos: {
    transicion: 18,
    tarjeta: {radio: 28, borde: 3},
    dividido: {contenido: 0.6, tarjeta: [0.625, 0.1, 0.335, 0.8]},
    pantalla: {margen: 40, tarjeta: {ancho: 0.2, aspecto: 0.8, margen: 40}, esquinas: ['abajo-derecha', 'abajo-izquierda', 'arriba-derecha', 'arriba-izquierda']},
    camara: {hueco: [0.05, 0.12, 0.3, 0.6]},
    sin_presentador: {margen: 0},
    fondo: {brillo: true, reticula: true},
  },
  // La regla de los zooms juntos viene encendida (2,5 s); un tema la apaga con null.
  transiciones: {sin_presentador_si_zooms_juntos_s: SIN_PRESENTADOR_SI_ZOOMS_JUNTOS_S},
  color: {
    fondo: '#0B0E12',
    papel: '#11161D',
    papelAlto: '#1A212B',
    tinta: '#F4F1EA',
    tintaSuave: '#B4BCC8',
    titulo: '#F4F1EA',
    acento: '#F2B544',
    sobreAcento: '#14110A',
    degradado: null,
    sobreDegradado: '#14110A',
    placa: 'rgba(13, 17, 23, 0.94)',
    linea: 'rgba(244, 241, 234, 0.16)',
    codigo: '#232B36',
    sobreCodigo: '#F4F1EA',
    aviso: {fondo: '#F2B544', borde: '#F2B544', tinta: '#1A1405'},
    velo: 'rgba(8, 10, 14, 0.78)',
    marcador: '#7FD1FF',
    maqueta: {fondo: '#1B212A', tinta: '#EEF1F5', suave: '#8B95A3', banda: '#0B0E12'},
  },
  nodos: [],
  tipografia: {
    familia: "Inter, 'Helvetica Neue', Arial, sans-serif",
    codigo: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    mono: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace",
    tracking: -0.012,
  },
  estilo: {
    eyebrow: {tam: 26, peso: 700, interlineado: 1.2, mayusculas: true},
    h1: {tam: 84, peso: 800, interlineado: 1.1},
    entradilla: {tam: 48, peso: 400, interlineado: 1.28},
    h2: {tam: 62, peso: 700, interlineado: 1.18},
    h3: {tam: 44, peso: 700, interlineado: 1.2},
    parrafo: {tam: 38, peso: 400, interlineado: 1.3},
    codigo: {tam: 30, peso: 400, interlineado: 1.3},
    pie: {tam: 32, peso: 400, interlineado: 1.3},
  },
  radio: {placa: 14, tarjeta: 24, pastilla: 999},
  margen: {x: 72, y: 64},
  camara: {diametro: 300, borde: 6, margen: 56},
  tiempo: {entrada: 10, salida: 8, escalonado: 5, desplazamiento: 28},
};

// --- tema.json del proyecto ------------------------------------------------------

export interface EstiloProyecto {
  tam?: number;
  peso?: number;
  interlineado?: number;
  /** Alternativa a `interlineado`: alto de línea en px de web. */
  interlineado_px?: number;
  mayusculas?: boolean;
  familia?: string;
}

/** Formato de `<proyecto>/tema.json`. Todo es opcional. */
export interface TemaProyecto {
  nombre?: string;
  modo?: 'oscuro' | 'claro';
  color?: Record<string, string | string[]>;
  papel?: Partial<
    Record<'oscuro' | 'claro', {fondo?: string; texto?: string; titulo?: string; h2?: string; enlace?: string; codigo_fondo?: string}>
  >;
  nodos?: {nombre: string; fondo: string; borde: string}[];
  /** Ruta del logotipo, relativa al proyecto. */
  logo?: string;
  /** Esquina del logotipo (por defecto, arriba a la derecha). */
  logo_posicion?: string;
  /** Zoom lento de las capturas (0,05 por defecto; 0 = quietas). */
  ken_burns?: number;
  /** Proporciones de los planos: cualquier trozo de `Planos` (`completa`, nombre antiguo de `sin_presentador`, vale). */
  planos?: DeepPartial<Planos> & {completa?: {margen?: number}};
  tipografia?: {
    familia?: string;
    fuente_google?: string;
    ficheros?: {peso?: number | string; estilo?: string; fichero: string}[];
    tracking_em?: number;
    estilos_web_px?: Partial<Record<keyof Tema['estilo'], EstiloProyecto>>;
    escala_video?: number;
  };
  /** Ajustes finos del montador: cualquier trozo de `Tema` (radios, márgenes, tiempos, colores ya resueltos). */
  montador?: DeepPartial<Tema>;
  /** false: los vídeos del proyecto van sin presentador (la hoja, con su `presentador`, manda sobre esto). */
  presentador?: boolean;
  /** Reglas automáticas de transición. Ver docs/MONTAJE.md §3. */
  transiciones?: {
    /**
     * Si dos o más cambios de plano caen a menos de estos segundos, lo de en medio va en `sin_presentador`.
     * Sin decirlo, 2,5 s; null (o 0) = apagada.
     */
    sin_presentador_si_zooms_juntos_s?: number | null;
    /** Nombre antiguo de `sin_presentador_si_zooms_juntos_s` (se acepta, con aviso). */
    completa_si_zooms_juntos_s?: number | null;
  };
  [otro: string]: unknown;
}

type DeepPartial<T> = {[K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K]};

// --- color -----------------------------------------------------------------------
const aRgb = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number];
};
const aHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Mezcla `a` con `b`: 0 = todo a, 1 = todo b. */
export const mezclar = (a: string, b: string, t: number): string => {
  const x = aRgb(a);
  const y = aRgb(b);
  return x && y ? aHex(x.map((v, k) => v + (y[k] - v) * t)) : a;
};
export const conAlfa = (color: string, alfa: number): string => {
  const c = aRgb(color);
  return c ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alfa})` : color;
};
/** Luminancia relativa (WCAG), de 0 a 1. */
export const luminancia = (color: string): number => {
  const c = aRgb(color);
  if (!c) return 0;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a: string, b: string): number => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** De `opciones`, el color que mejor se lee encima de `fondo`. */
export const legibleSobre = (fondo: string, opciones: string[]): string =>
  opciones.reduce((mejor, c) => (contraste(fondo, c) > contraste(fondo, mejor) ? c : mejor));

const esColor = (v: unknown): v is string => typeof v === 'string' && aRgb(v) !== null;

const mezclarProfundo = <T,>(base: T, extra: unknown): T => {
  if (extra === undefined || extra === null) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base) || typeof extra !== 'object' || Array.isArray(extra)) {
    return extra as T;
  }
  const salida: Record<string, unknown> = {...(base as Record<string, unknown>)};
  for (const [k, v] of Object.entries(extra as Record<string, unknown>)) salida[k] = mezclarProfundo(salida[k], v);
  return salida as T;
};

/**
 * Convierte el `tema.json` de un proyecto en el tema que usan las escenas.
 * Lo que el proyecto no diga se queda como en el tema por defecto.
 */
export const resolverTema = (proyecto: TemaProyecto | null | undefined): Tema => {
  if (!proyecto || typeof proyecto !== 'object') return TEMA_POR_DEFECTO;
  const p = sinAliasTema(proyecto).tema;
  const d = TEMA_POR_DEFECTO;
  const modo = p.modo === 'claro' ? 'claro' : 'oscuro';
  const papel = p.papel?.[modo] ?? {};
  const nombrado = (k: string) => (esColor(p.color?.[k]) ? (p.color![k] as string) : undefined);

  const fondo = esColor(papel.fondo) ? papel.fondo : nombrado('fondo') ?? (modo === 'claro' ? '#FFFFFF' : d.color.fondo);
  const tinta = esColor(papel.texto) ? papel.texto : nombrado('texto') ?? (modo === 'claro' ? '#111111' : d.color.tinta);
  const titulo = esColor(papel.titulo) ? papel.titulo : tinta;
  const deg = p.color?.degradado;
  const degradado: [string, string] | null =
    Array.isArray(deg) && deg.length >= 2 && esColor(deg[0]) && esColor(deg[1]) ? [deg[0], deg[1]] : null;
  const acento = esColor(papel.h2) ? papel.h2 : nombrado('acento') ?? degradado?.[0] ?? d.color.acento;
  const enlace = esColor(papel.enlace) ? papel.enlace : degradado?.[1] ?? d.color.marcador;
  const codigo = esColor(papel.codigo_fondo) ? papel.codigo_fondo : nombrado('gris_codigo') ?? mezclar(fondo, tinta, 0.14);
  const extremos = ['#000000', '#FFFFFF', fondo, tinta];
  const ambar = (p.nodos ?? []).find((n) => /^(ambar|ámbar|aviso)$/i.test(n.nombre));

  const t = p.tipografia ?? {};
  const escala = typeof t.escala_video === 'number' && t.escala_video > 0 ? t.escala_video : 2.6;
  const estilo = {...d.estilo};
  for (const k of Object.keys(estilo) as (keyof Tema['estilo'])[]) {
    const e = t.estilos_web_px?.[k];
    if (!e) continue;
    const tam = typeof e.tam === 'number' ? Math.round(e.tam * escala) : d.estilo[k].tam;
    estilo[k] = {
      tam,
      peso: e.peso ?? d.estilo[k].peso,
      // En vídeo se lee a golpe de vista: el interlineado de web (1,5-1,6) se queda en 1,4 como mucho.
      interlineado: Math.min(1.4, e.interlineado ?? (e.interlineado_px && e.tam ? e.interlineado_px / e.tam : d.estilo[k].interlineado)),
      mayusculas: e.mayusculas ?? d.estilo[k].mayusculas,
    };
  }
  const familiaCodigo = t.estilos_web_px?.codigo?.familia;

  const tema: Tema = {
    ...d,
    nombre: p.nombre ?? 'Tema del proyecto',
    color: {
      fondo,
      papel: fondo,
      papelAlto: mezclar(fondo, tinta, 0.07),
      tinta,
      tintaSuave: mezclar(tinta, fondo, 0.34),
      titulo,
      acento,
      sobreAcento: legibleSobre(acento, extremos),
      degradado,
      sobreDegradado: degradado ? legibleSobre(mezclar(degradado[0], degradado[1], 0.5), extremos) : legibleSobre(acento, extremos),
      placa: conAlfa(fondo, 0.94),
      linea: conAlfa(tinta, 0.18),
      codigo,
      sobreCodigo: legibleSobre(codigo, [tinta, fondo, '#FFFFFF', '#000000']),
      aviso: ambar
        ? {fondo: ambar.fondo, borde: ambar.borde, tinta: legibleSobre(ambar.fondo, extremos)}
        : d.color.aviso,
      velo: conAlfa(modo === 'claro' ? tinta : '#000000', 0.78),
      marcador: enlace,
      maqueta: {fondo, tinta, suave: mezclar(tinta, fondo, 0.45), banda: codigo},
    },
    nodos: Array.isArray(p.nodos) ? p.nodos.filter((n) => n && esColor(n.fondo) && esColor(n.borde)) : [],
    tipografia: {
      familia: t.familia ? `'${t.familia}', ${d.tipografia.familia}` : d.tipografia.familia,
      codigo: familiaCodigo ? `'${familiaCodigo}', ${d.tipografia.codigo}` : d.tipografia.codigo,
      mono: d.tipografia.mono,
      tracking: typeof t.tracking_em === 'number' ? t.tracking_em : d.tipografia.tracking,
    },
    estilo,
    logo: typeof p.logo === 'string' && p.logo && !p.logo.includes('..') ? `proyecto/${p.logo.replace(/^\.?\//, '')}` : null,
    logoPosicion: (['arriba-derecha', 'abajo-derecha', 'abajo-izquierda', 'arriba-izquierda'] as const).find((e) => e === p.logo_posicion) ?? d.logoPosicion,
    kenBurns: typeof p.ken_burns === 'number' && p.ken_burns >= 0 && p.ken_burns <= 0.3 ? p.ken_burns : d.kenBurns,
    planos: mezclarProfundo(d.planos, p.planos),
    transiciones: {sin_presentador_si_zooms_juntos_s: umbralZooms(p)},
  };
  const final = mezclarProfundo(tema, p.montador);
  const pant = final.planos.pantalla;
  if (pant.reservar_tarjeta) {
    // Con columna propia, la tarjeta solo puede ir a la derecha (la captura ocupa la izquierda).
    const derecha = pant.esquinas.filter((e) => e.endsWith('derecha'));
    pant.esquinas = derecha.length ? derecha : ['abajo-derecha', 'arriba-derecha'];
  }
  return final;
};

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `planos.completa` → `planos.sin_presentador` (nombre antiguo del plano), sin pisar el nuevo si vienen los dos. */
const planosSinAlias = (planos: unknown, donde: string, avisos: string[]): unknown => {
  if (!esObjeto(planos) || !('completa' in planos)) return planos;
  const {completa, ...resto} = planos;
  avisos.push(`tema: «${donde}.completa» ahora se llama «${donde}.sin_presentador» (se acepta el nombre antiguo)`);
  return {...resto, sin_presentador: esObjeto(resto.sin_presentador) ? {...(completa as Objeto), ...resto.sin_presentador} : completa};
};

/**
 * Nombres antiguos del tema.json (el plano se llamaba `completa`): `planos.completa`, `montador.planos.completa` y
 * `transiciones.completa_si_zooms_juntos_s` se aceptan como alias del nombre nuevo, con un aviso.
 */
export const sinAliasTema = (p: TemaProyecto): {tema: TemaProyecto; avisos: string[]} => {
  const avisos: string[] = [];
  const tema: TemaProyecto = {...p};
  if (p.planos !== undefined) tema.planos = planosSinAlias(p.planos, 'planos', avisos) as TemaProyecto['planos'];
  if (esObjeto(p.montador) && 'planos' in p.montador) {
    tema.montador = {...p.montador, planos: planosSinAlias(p.montador.planos, 'montador.planos', avisos)} as TemaProyecto['montador'];
  }
  const tr = p.transiciones;
  if (esObjeto(tr) && 'completa_si_zooms_juntos_s' in tr) {
    const {completa_si_zooms_juntos_s: antiguo, ...resto} = tr;
    avisos.push('tema: «transiciones.completa_si_zooms_juntos_s» ahora se llama «transiciones.sin_presentador_si_zooms_juntos_s» (se acepta el nombre antiguo)');
    tema.transiciones = 'sin_presentador_si_zooms_juntos_s' in resto ? resto : {...resto, sin_presentador_si_zooms_juntos_s: antiguo};
  }
  return {tema, avisos};
};

/** Umbral de la regla de los zooms juntos: lo que diga el tema (null o 0 la apagan) o, sin decirlo, el de por defecto. */
const umbralZooms = (p: TemaProyecto): number | null => {
  const tr = p.transiciones;
  if (!esObjeto(tr) || !('sin_presentador_si_zooms_juntos_s' in tr)) return TEMA_POR_DEFECTO.transiciones.sin_presentador_si_zooms_juntos_s;
  const n = tr.sin_presentador_si_zooms_juntos_s;
  return typeof n === 'number' && n > 0 ? n : null;
};

/** Fondo CSS de las piezas «de marca»: el degradado si lo hay; si no, el color de énfasis. */
export const fondoDeMarca = (tema: Tema, angulo = 90): string =>
  tema.color.degradado ? `linear-gradient(${angulo}deg, ${tema.color.degradado[0]}, ${tema.color.degradado[1]})` : tema.color.acento;

/** Propiedades CSS de un estilo de texto del tema. */
export const css = (tema: Tema, nombre: keyof Tema['estilo'], tam?: number): Record<string, string | number> => {
  const e = tema.estilo[nombre];
  return {
    fontSize: tam ?? e.tam,
    fontWeight: e.peso,
    lineHeight: e.interlineado,
    letterSpacing: e.mayusculas ? '0.08em' : `${tema.tipografia.tracking}em`,
    ...(e.mayusculas ? {textTransform: 'uppercase'} : {}),
  };
};

/** Lo que el tema.json decide del plan (no del aspecto): si hay presentador y la regla de los zooms juntos. */
export const opcionesPlanDelTema = (p: TemaProyecto | null | undefined): {presentador?: boolean; sin_presentador_si_zooms_juntos_s: number | null} => {
  const tema = p && typeof p === 'object' ? sinAliasTema(p).tema : {};
  return {
    ...(typeof tema.presentador === 'boolean' ? {presentador: tema.presentador} : {}),
    sin_presentador_si_zooms_juntos_s: umbralZooms(tema),
  };
};

/** Avisos del tema.json para el plan (nombres antiguos que se aceptan como alias). */
export const avisosTema = (p: TemaProyecto | null | undefined): string[] => (p && typeof p === 'object' ? sinAliasTema(p).avisos : []);
