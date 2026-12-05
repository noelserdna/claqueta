// Único sitio donde se decide el aspecto. Cambia aquí colores, tipografía, radios y tiempos.

export const tema = {
  color: {
    /** Detrás de todo (bandas al encajar una pantalla que no es 16:9). */
    fondo: '#0B0E12',
    /** Fondo de las slides, tablas y tarjetas. */
    papel: '#11161D',
    papelAlto: '#1A212B',
    tinta: '#F4F1EA',
    tintaSuave: '#B4BCC8',
    acento: '#F2B544',
    sobreAcento: '#14110A',
    /** Placa de los rótulos que van encima del vídeo. */
    placa: 'rgba(13, 17, 23, 0.94)',
    linea: 'rgba(244, 241, 234, 0.16)',
    aviso: '#F2B544',
    sobreAviso: '#1A1405',
    /** Velo que oscurece el fondo detrás de una tarjeta. */
    velo: 'rgba(8, 10, 14, 0.78)',
    marcador: '#7FD1FF',
    maqueta: {fondo: '#1B212A', tinta: '#EEF1F5', suave: '#8B95A3', banda: '#0B0E12'},
  },
  tipografia: {
    /** Familia cargada en fuentes.ts; lo que sigue son las de reserva. */
    familia: "Inter, 'Helvetica Neue', Arial, sans-serif",
    mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    peso: {normal: 400, medio: 600, fuerte: 700, titulo: 800},
  },
  /** Tamaños en píxeles sobre 1920×1080. */
  cuerpo: {
    slideTitulo: 84,
    slideLinea: 50,
    tabla: 40,
    rotulo: 46,
    rotuloSegunda: 34,
    glosarioTermino: 40,
    glosarioDefinicion: 32,
    aviso: 36,
    etiqueta: 22,
    subtitulo: 44,
    animatica: 68,
  },
  radio: {placa: 14, tarjeta: 24, chapa: 999},
  /** Márgenes de seguridad respecto al borde del cuadro. */
  margen: {x: 72, y: 64},
  camara: {diametro: 300, borde: 6, margen: 56},
  /** En fotogramas a 30 fps; se escalan solos con otros fps. */
  tiempo: {entrada: 10, salida: 8, escalonado: 5, desplazamiento: 28},
} as const;

export type Tema = typeof tema;
