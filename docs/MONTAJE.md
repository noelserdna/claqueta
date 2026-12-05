# Montaje

El montador (`montador/`) convierte un vídeo grabado por tomas en un MP4 de 1920×1080 a 30 fps sin colocar nada a mano. Lee tres cosas:

| Qué | Dónde | Quién lo escribe |
|---|---|---|
| Hoja de montaje | `<proyecto>/montaje/<vídeo>.json` | quien prepara el contenido |
| Clips de cada toma | `<tomas>/<vídeo>/toma-NN/intento-K/` (contrato §2) | el grabador |
| Tiempos de cada toma | `<hecho>/<vídeo>/toma-NN-intento-K/tiempos.json` (contrato §6) | el procesador |
| Tema (opcional) | `<proyecto>/tema.json` | quien lleva la identidad visual |

Con eso calcula un **plan** (la línea de tiempo, en fotogramas) y lo renderiza con [Remotion](https://www.remotion.dev). Si de una toma faltan los tiempos o los clips, la pinta como **animática** (modo maqueta): sirve para ver el vídeo antes de grabarlo.

## 1. La hoja de montaje: `montaje/<vídeo>.json`

```json
{
  "codigo": "3.2",
  "titulo": "Título del vídeo",
  "tomas": [
    {
      "n": 1,
      "bloque": "Gancho",
      "plano": "camara",
      "palabras": 95,
      "duracion_estimada_s": 41,
      "texto": ["Primera frase.", "Segunda frase."],
      "acciones": [
        { "tras_frase": "Primera frase.", "accion": "teclear", "detalle": "npm test" }
      ],
      "piezas": [
        {
          "id": 3,
          "tipo": "rotulo_inferior",
          "entra_en_frase": "Segunda frase.",
          "texto": "Texto exacto en pantalla",
          "duracion_s": 4,
          "glosario_n": null,
          "montaje": "nota libre para quien monta",
          "recurso": null
        }
      ],
      "cambios_plano": [ { "tras_frase": "Primera frase.", "plano": "pantalla" } ],
      "tapar": ["correo"],
      "acelerar": [ { "desde_frase": "Primera frase.", "motivo": "espera" } ],
      "variantes": [],
      "pendientes": []
    }
  ]
}
```

### Vídeo

| Campo | Obligatorio | Qué es |
|---|---|---|
| `tomas` | sí | Las tomas, en el orden en que salen. |
| `codigo` | no | Código corto. Sale en la pastilla de las slides. |
| `titulo` | no | Título, para los listados. |

Cualquier otro campo se conserva y se ignora.

### Toma

| Campo | Obligatorio | Qué es |
|---|---|---|
| `n` | sí | Número de toma. Casa con `toma-NN` de la carpeta de tomas. |
| `plano` | sí | `camara`, `pantalla` o `demo` (ver §3). |
| `texto` | sí | Las frases que se dicen, una por elemento, en orden. Las mismas del prompter. |
| `duracion_estimada_s` | no | Lo que durará la toma. Solo se usa en maqueta. Si falta: palabras ÷ 2,4. |
| `bloque` | no | Etiqueta libre de la toma. |
| `piezas` | no | Lo que entra en pantalla encima del plano (abajo). |
| `acciones` | no | Lo que hace el presentador con las manos. Solo se enseñan en la animática. |
| `cambios_plano` | no | Cambia el fondo al **acabar** `tras_frase` (`null` = no hace nada). |
| `tapar`, `acelerar`, `variantes`, `pendientes` | no | El montador v1 no los aplica: los copia al plan como `notas` para hacerlos a mano. |

### Pieza

| Campo | Qué es |
|---|---|
| `id` | Identificador, único dentro de la toma. |
| `tipo` | Uno de los de la tabla de abajo. Un tipo desconocido deja un marcador. |
| `entra_en_frase` | Frase de `texto` de esta toma, literal. La pieza entra cuando **empieza** esa frase. `null` = al inicio de la toma. |
| `texto` | Lo que se lee en pantalla, tal cual. Varias líneas con `\n`. Lo que vaya entre acentos graves (`` `npm test` ``) se pinta como código. |
| `duracion_s` | Segundos en pantalla. `null` = hasta que entre otra pieza de su carril o acabe la toma. `0` = no es una pieza, es una nota (va a `notas`). |
| `glosario_n` | Número de la entrada del glosario (solo `glosario`). |
| `montaje` | Nota libre. El montador solo la lee para una cosa: ver si una slide va antes de la voz. |
| `recurso` | Ruta, relativa al proyecto, de una imagen o un vídeo. Si el fichero existe, se enseña a pantalla completa en vez de la pieza. Cualquier otro texto se trata como referencia y sale en el marcador. |
| `solo_variante` | Si está, la pieza solo se monta con `--variante <valor>`. |

### Tipos de pieza

| `tipo` | Carril | Cómo se pinta |
|---|---|---|
| `slide` | slide | Pantalla completa: pastilla, título (primera línea) y hasta 4 líneas cómodas (con más, la letra encoge). Si la primera línea es `1.2 · Título`, lo de antes del punto medio va a la pastilla. |
| `tabla` | slide | Pantalla completa. Tabla Markdown: `a \| b \| c` por fila, con o sin barras en los extremos y con o sin la fila `---`. La primera fila es la cabecera. Las líneas sin barra de antes son título; las de después, pie. |
| `analogia` | slide | Tarjeta centrada con el texto sobre el fondo oscurecido (título + líneas). |
| `rotulo_inferior` | rótulo | Placa abajo a la izquierda. La primera línea, fuerte; las demás, más pequeñas. |
| `glosario` | glosario | Ficha arriba a la derecha con «Glosario · n.º N». El texto es `TÉRMINO: definición`; una línea `Glosario · n.º N` dentro del texto se descarta. |
| `aviso` | aviso | Banda con un signo de admiración, arriba a la izquierda. |
| `captura_señalada` | marcador | Con `recurso` que existe: el recurso a pantalla completa (carril slide). Sin él: marcador de «falta recurso». |
| `inserto` | marcador | Igual que `captura_señalada`. |

Una pieza de cualquier tipo sin `texto` queda también como marcador. Los **marcadores** recuerdan que ahí va algo que el montador no sabe hacer solo (un recuadro sobre la captura, un clip aparte). Salen en la maqueta y no en el vídeo final; se fuerza con `--marcadores` o `--sin-marcadores`.

## 2. Cómo se calcula la línea de tiempo

Lo hace `construirPlan(montaje, tomas, opciones)` (`montador/src/plan/`), una función pura: mismas entradas, mismo plan.

1. **Un segmento por toma**, uno detrás de otro, en el orden de la hoja (o solo de `--desde-toma` a `--hasta-toma`).
2. **Recorte.** De cada toma se usa de `voz.inicio − margen` a `voz.fin + margen` de `tiempos.json` (margen: 0,25 s, `--margen`), sin salirse de la toma.
3. **Frases.** `frases[i]` de `tiempos.json` es `texto[i]` de la hoja. Si no cuadran en número (se dijo una variante), se casan por texto y las que no casen se estiman.
4. **Pistas.** Cada clip arranca donde le toca según su desfase de `toma.json`: el segundo de la pista que corresponde al segundo `t` de la voz es `t + voz.inicio_s − pista.inicio_s`. Si sale negativo, el clip entra unos fotogramas tarde.
5. **Entrada de cada pieza** = fotograma en que empieza su frase `entra_en_frase`. Si la frase no existe, entra al inicio y el plan avisa.
6. **Salida de cada pieza** = `duracion_s`; si no trae, hasta la siguiente pieza de su carril o el final de la toma. Ninguna pieza pasa del final de su toma.
7. **Carriles y solapes.** Hay cinco carriles encima del fondo: `slide` (pantalla completa), `rotulo`, `glosario`, `aviso` y `marcador`. Carriles distintos conviven. Dentro de un carril **la pieza nueva sustituye** a la que estaba. Dos piezas del mismo carril que entran en la misma frase se ponen en fila. Lo que quede con menos de 0,4 s se descarta, con aviso.
8. **Slides antes de la voz.** Una `slide` con `entra_en_frase: null` cuya nota `montaje` contenga «portada» o «antes» no se superpone: **alarga** la línea de tiempo por delante de la toma (`duracion_s`, o 3 s). La voz y los clips empiezan cuando acaba.
9. **Maqueta.** Una toma sin `tiempos.json` dura `duracion_estimada_s`; las frases se reparten en proporción a su número de palabras, y las palabras dentro de la frase, a sus letras.

El plan se guarda en JSON al lado del MP4 (`<salida>.plan.json`). Cada segmento trae su recorte, sus clips, sus frases y sus piezas con `desde` y `duracion` en fotogramas del segmento, y `t_s` (segundo del vídeo final) para leerlo de un vistazo. `avisos` recoge lo que no cuadra; `notas`, lo que queda por hacer a mano.

## 3. Planos

| `plano` | Fondo |
|---|---|
| `camara` | `camara.mov` a pantalla completa. |
| `pantalla` | `pantalla.mov` a pantalla completa. Si hay `camara.mov`, la cámara va en un círculo abajo a la derecha. |
| `demo` | Igual que `pantalla`. |

La voz es siempre `voz.wav`; el sonido de los `.mov` no se usa. Si falta el clip del plano, ese tramo es **animática**: fondo neutro, la frase en curso en grande (se ilumina palabra a palabra), las acciones debajo y una banda con el número de toma y de frase. Si hay `voz.wav`, suena.

Una toma **grabada solo con voz** (su `toma.json` trae la pista `voz` y ninguna de `camara` ni `pantalla`) no cuenta como maqueta: monta sin `--maqueta`, con la animática como fondo previsto, la voz sonando y la banda «SOLO VOZ · … · sin cámara».

La animática y los subtítulos pintan las palabras del **guion** (`texto` de la hoja), con su puntuación; las del procesador solo dan el reloj: se casan por palabra normalizada y las que no casan se interpolan. Las MAYÚSCULAS de énfasis salen en minúscula normal y en negrita (peso 600); las siglas conocidas (IA, API, MCP…) se quedan como están. Mientras el fondo es animática no salen subtítulos (ya está la frase en grande), y si la toma no trae pista de cámara no se dibuja el hueco de la cámara. El rótulo inferior solo sube para dejar sitio cuando debajo hay subtítulos.

Zonas fijas del cuadro, para que nada se pise: avisos y marcadores arriba a la izquierda, glosario arriba a la derecha, rótulo abajo a la izquierda, cámara abajo a la derecha, subtítulos (opcionales, `--subtitulos`) abajo en el centro.

## 4. El tema: `<proyecto>/tema.json`

El aspecto lo marca el proyecto. Si `tema.json` no existe, se usa el tema de Claqueta (oscuro, sobrio, tipografía Inter). Todo es opcional: lo que el tema no diga se queda como en el de Claqueta.

```json
{
  "nombre": "Mi marca",
  "modo": "oscuro",
  "color": {
    "degradado": ["#00AA55", "#0088CC"],
    "gris_codigo": "#333333"
  },
  "papel": {
    "oscuro": { "fondo": "#101010", "texto": "#F0F0F0", "titulo": "#FFFFFF", "h2": "#00AA55", "enlace": "#0088CC", "codigo_fondo": "#333333" },
    "claro":  { "fondo": "#FAFAFA", "texto": "#000000", "titulo": "#000000", "h2": "#112266", "enlace": "#0088CC", "codigo_fondo": "#333333" }
  },
  "nodos": [ { "nombre": "ambar", "fondo": "#4C3B2E", "borde": "#D8B571" } ],
  "tipografia": {
    "familia": "Poppins",
    "fuente_google": "Poppins:wght@400;600",
    "tracking_em": -0.015,
    "estilos_web_px": {
      "eyebrow":    { "tam": 11.5, "peso": 600, "mayusculas": true },
      "h1":         { "tam": 33,   "peso": 600, "interlineado": 1.15 },
      "entradilla": { "tam": 18,   "peso": 400, "interlineado": 1.5 },
      "h2":         { "tam": 23.2, "peso": 600, "interlineado": 1.15 },
      "h3":         { "tam": 16.3, "peso": 600, "interlineado": 1.2 },
      "parrafo":    { "tam": 15,   "peso": 400, "interlineado": 1.6 },
      "codigo":     { "tam": 12.9, "peso": 400, "interlineado_px": 15 },
      "pie":        { "tam": 13.5, "peso": 400, "interlineado": 1.6 }
    },
    "escala_video": 2.6
  },
  "montador": { "camara": { "diametro": 320 } }
}
```

| Campo | Qué hace |
|---|---|
| `modo` | `oscuro` (por defecto) o `claro`: elige qué `papel` se usa. |
| `papel.<modo>.fondo` | Fondo de slides, tablas, tarjetas, placas y animática. |
| `papel.<modo>.texto`, `titulo` | Color del texto y de los títulos. |
| `papel.<modo>.h2` | Color de énfasis: cabecera de las tablas y término del glosario. |
| `papel.<modo>.enlace` | Color de los marcadores de «falta recurso». |
| `papel.<modo>.codigo_fondo` | Fondo del código, de las acciones de la animática y de su banda. |
| `color.degradado` | Dos colores. Con ellos se pintan las pastillas y la barra del rótulo y de la analogía. Sin degradado se usa el color de énfasis. |
| `nodos` | Colores de nodo de diagrama (`fondo` + `borde`). Hoy solo se usa el que se llame `ambar` (o `aviso`): es el color de los avisos. El resto queda para las escenas de diagrama. |
| `tipografia.familia` | Familia de todo el texto. |
| `tipografia.fuente_google` | Consulta de Google Fonts (`Familia:wght@400;600`). Se baja **una vez** a `montador/.cache/fuentes/` y desde ahí se copia a cada render: el render no toca la red. |
| `tipografia.ficheros` | Alternativa sin red: `[{ "peso": 400, "fichero": "fuentes/MiFuente-Regular.woff2" }]`, rutas relativas al proyecto. Manda sobre `fuente_google`. |
| `tipografia.tracking_em` | Espaciado entre letras. |
| `tipografia.estilos_web_px` | Tamaño (`tam`, en px de página web), `peso`, `interlineado` y `mayusculas` de cada estilo. |
| `tipografia.escala_video` | Por cuánto se multiplican los tamaños de web para el cuadro de 1920×1080 (2,6 si no se dice). El interlineado se limita a 1,4. |
| `montador` | Ajuste fino: cualquier trozo del tema ya resuelto (`radio`, `margen`, `camara`, `tiempo`, `color`…), ver `montador/src/escenas/tema.ts`. |

Los colores con nombre de `color` (`verde`, `marino`…) son para quien lee el fichero; el montador solo mira `degradado`, `gris_codigo`, `fondo`, `texto` y `acento`. Campos que no conoce (`origen`, notas) se ignoran.

Qué estilo usa cada escena:

| Escena | Estilos |
|---|---|
| Slide | pastilla `eyebrow` + `h1` + líneas en `entradilla` |
| Tabla | `parrafo`; cabecera sobre el color de énfasis; título en `h2` |
| Rótulo inferior | `h3`; líneas siguientes en `pie`; barra fina de degradado a la izquierda |
| Glosario | pastilla `eyebrow` con el n.º + término en `h2` (color de énfasis) + definición en `parrafo` |
| Aviso | `h3` sobre el color del nodo `ambar` |
| Analogía | `h2` + `entradilla` |
| Animática | cabecera `eyebrow`, frase en `h2`, acciones en `codigo` |
| Subtítulos | `h3` |

El texto sobre un color (pastilla, cabecera de tabla, aviso) se elige solo entre claro y oscuro, el que más contraste dé.

## 5. Uso

```bash
cd montador && npm install

# Maqueta: ver el vídeo antes de grabarlo (solo hace falta la hoja)
node bin/claqueta-montar.mjs 01-demo --proyecto ejemplo --maqueta

# Vídeo final
node bin/claqueta-montar.mjs 15-1.3.70 \
  --proyecto ~/curso --tomas ~/claqueta-tomas --tiempos ~/compartida/hecho \
  --salida out/15-1.3.70.mp4

# Solo unas tomas, o solo el plan, o abrirlo en Remotion Studio
node bin/claqueta-montar.mjs 15-1.3.70 --proyecto ~/curso --maqueta --desde-toma 4 --hasta-toma 6
node bin/claqueta-montar.mjs 15-1.3.70 --proyecto ~/curso --maqueta --solo-plan
node bin/claqueta-montar.mjs 15-1.3.70 --proyecto ~/curso --maqueta --estudio
```

- Sin `--maqueta`, que falten los tiempos o un clip de una toma es un error. Con `--maqueta`, lo que falte se pinta como animática y lo que haya se usa.
- De cada toma se coge el último intento con `"estado": "buena"` en su `toma.json`; si no hay fichas, el último que tenga `tiempos.json`.
- Al acabar, el audio se normaliza a −16 LUFS (`--sin-normalizar` para saltarlo). A mano: `node bin/claqueta-normalizar.mjs video.mp4`.
- `--tema otro.json` usa otro tema; `--tema no`, el de Claqueta.
- `--concurrencia` es 4 como mucho. `--escala 0.5` renderiza a 960×540 para una prueba rápida.
- `node bin/claqueta-montar.mjs --ayuda` lista todas las opciones.
- Tests del cálculo: `npm test`.

El render necesita Node 20 o más y pesa (Chrome sin ventana + ffmpeg, los dos los baja Remotion): mejor en un ordenador que no sea el de grabar. Remotion es gratis para uso individual y equipos pequeños; mira su licencia si lo usa una empresa.
