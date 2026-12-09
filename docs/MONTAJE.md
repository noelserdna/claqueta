# Montaje

El montador (`montador/`) convierte un vídeo grabado por tomas en un MP4 de 1920×1080 a 30 fps sin colocar nada a mano. Lee tres cosas:

| Qué | Dónde | Quién lo escribe |
|---|---|---|
| Hoja de montaje | `<proyecto>/montaje/<vídeo>.json` | quien prepara el contenido |
| Clips de cada toma | `<tomas>/<vídeo>/toma-NN/intento-K/` (contrato §2) | el grabador |
| Tomas grabadas por trozos | `<tomas>/<vídeo>/toma-NN/trozo-T/intento-K/` y `hecho/<vídeo>/toma-NN-trozo-T-intento-K/`: se componen en una toma uniendo los trozos buenos (contrato §8) | el grabador y el procesador |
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
| `etiqueta` | no | Texto de la pastilla de las slides, si no es el `codigo`. `""` = sin pastilla (útil si el código interno no es el que ve el público). |
| `titulo` | no | Título, para los listados. |
| `variante` | no | Variante que se monta por defecto (la que se grabó): las piezas con otro `solo_variante` se omiten. `--variante` manda. |
| `presentador` | no | `false`: el vídeo entero va **sin presentador**, todo en el plano `sin_presentador` (§3). Manda sobre el `presentador` del tema; `true` lo pone aunque el tema diga `false`. Por defecto, con presentador. |

Cualquier otro campo se conserva y se ignora.

### Toma

| Campo | Obligatorio | Qué es |
|---|---|---|
| `n` | sí | Número de toma. Casa con `toma-NN` de la carpeta de tomas. |
| `plano` | sí | `camara`, `pantalla` o `demo` (ver §3). También `sin_presentador`: la toma entera con la pantalla a todo el cuadro, sin presentador (`completa`, el nombre antiguo, se acepta con un aviso en las notas). |
| `texto` | sí | Las frases que se dicen, una por elemento, en orden. Las mismas del prompter. |
| `duracion_estimada_s` | no | Lo que durará la toma. Solo se usa en maqueta. Si falta: palabras ÷ 2,4. |
| `bloque` | no | Etiqueta libre de la toma. |
| `piezas` | no | Lo que entra en pantalla encima del plano (abajo). |
| `acciones` | no | Lo que hace el presentador con las manos. Solo se enseñan en la animática. |
| `cambios_plano` | no | Cambia el fondo al **acabar** `tras_frase` (`null` = no hace nada), o al acabar de decir `tras_dicho` (un trozo de lo que se dijo de verdad, manda sobre `tras_frase`). `"plano": "sin_presentador"` pone desde ahí la pantalla de la toma a todo el cuadro, sin presentador (§3), hasta el siguiente cambio. |
| `margen_final_s` | no | Segundos que la imagen sigue tras la última palabra de la toma, en silencio (máx. 10): para dejar ver algo que acaba de salir en pantalla. |
| `pausa_max_s` | no | Pausa más larga que se deja dentro de la toma (0,4 s por defecto; también en el vídeo o con `--pausa-max`). Lo que pase se corta por el medio y el corte se disimula como el de los trozos (zoom de cámara y fundido corto del audio). `null` = no se corta. |
| `quitar` | no | Salidas en falso que se quitan: `[{"dicho": "va a vivir todo nuestro,", "motivo": "…"}]`. `dicho` es el trozo tal cual se dijo (de `tiempos.json`); se corta desde su primera palabra hasta la palabra que lo sigue, disimulado como una pausa. Solo cuando lo repite justo después; si no lo encuentra, avisa y no corta. |
| `tapar` | no | Lo que hay que tapar en pantalla (texto libre: «correo de la cuenta»). Se aplica cuando `regiones/<vídeo>.json` le da región (§7); si no, queda en `notas` y, con la toma grabada, en `avisos`. |
| `acelerar` | no | Tramos que van rápidos o se quitan (§6.4). Con tiempos reales se aplican solos; en maqueta quedan en `notas`. |
| `variantes`, `pendientes` | no | No se aplican: se copian al plan como `notas`. |
| `grabar_pantalla` | no | `false`: la toma se graba solo con cámara y voz aunque su plano sea `pantalla` o `demo`, porque lo de pantalla sale de clips ya grabados (`clip` de las piezas). El prompter no pide ventana y el montador pone de fondo la cámara; las piezas con clip pasan al plano `pantalla` mientras están. Lo mismo pasa, sin decirlo, con una toma grabada cuya ficha trae cámara y no pantalla. |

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
| `recurso` | Lo que se enseña: ruta de una imagen o vídeo del proyecto, nombre de un fichero de `recursos/<vídeo>/`, o cita de código (`repo@ref:ruta.ext`). Cómo se resuelve: §6.1. Si la pieza trae `clip`, manda `clip`. |
| `clip` | Clip o imagen del proyecto con su tramo, velocidad, recorte y lo que se tapa (§6.5). Es la forma estructurada de `recurso`. |
| `respaldo` | Lo que se monta mientras el fichero de `clip` no exista: campos de pieza (`tipo`, `texto`, `plano`, `duracion_s`…) que sustituyen a los de la pieza. Cuando aparece el fichero, se usa el clip sin tocar la hoja. |
| `sale_en_frase` | La pieza sale cuando **acaba** esa frase de la toma (manda sobre `duracion_s`). |
| `entra_en_dicho` | Lo que el presentador dice de verdad cuando entra la pieza (un trozo de lo dicho, tal cual o casi): manda sobre `entra_en_frase`. Lo escribe la pasada editorial o `claqueta-ajustar-montaje` cuando dijo otra cosa que el guion. |
| `sale_en_dicho` | La pieza sale cuando acaba de decir esto (manda sobre `sale_en_frase`). |
| `pantalla` | Opcional: fuente, zoom, marcas, tapar y código de una pieza de pantalla (§6). Normalmente va en `regiones/<vídeo>.json`, no en la hoja. |
| `sin_logo` | Opcional: `true` oculta el logotipo del tema mientras está la pieza (portadas, pantallas de cierre), con un fundido corto. |
| `plano` | Opcional: fuerza el plano de composición (`camara`, `dividido`, `pantalla`, `dato`, §3). |
| `solo_variante` | Si está, la pieza solo se monta con `--variante <valor>`. |

### Tipos de pieza

| `tipo` | Carril | Cómo se pinta |
|---|---|---|
| `slide` | slide | Pantalla completa: pastilla, título (primera línea) y hasta 4 líneas cómodas (con más, la letra encoge). Si la primera línea es `1.2 · Título`, lo de antes del punto medio va a la pastilla. |
| `tabla` | slide | Pantalla completa. Tabla Markdown: `a \| b \| c` por fila, con o sin barras en los extremos y con o sin la fila `---`. La primera fila es la cabecera. Las líneas sin barra de antes son título; las de después, pie. |
| `analogia` | slide | Tarjeta centrada con el texto sobre el fondo oscurecido (título + líneas). |
| `rotulo_inferior` | rótulo | Placa abajo a la izquierda. La primera línea, fuerte; las demás, más pequeñas. |
| `glosario` | glosario | Término grande en el hueco del plano dividido, o ficha arriba a la derecha sobre la captura (§3), con «Glosario · n.º N». El texto es `TÉRMINO: definición`, `TÉRMINO = definición` (una línea), el término en la primera línea y la definición en la segunda, o `Glosario · n.º N — Término` y la definición en la línea siguiente (lo de delante queda de entradilla). La marca `Glosario · n.º N` se quita; si es la última línea, lo que traiga detrás es definición. Sin definición, la verificación avisa. |
| `aviso` | aviso | Banda con un signo de admiración, arriba a la izquierda. |
| `captura_señalada` | slide | Escena de pantalla (§6): la grabación de la toma o el recurso, con zoom, marcas y tapar, en el plano `pantalla`. Sin fuente: marcador solo en maqueta. |
| `inserto` | slide | Igual, pero si `recurso` cita un fichero de código se prefiere la escena de código (§6.3). |

Una pieza de cualquier tipo sin `texto` queda también como marcador. Los **marcadores** recuerdan que ahí va algo que el montador no sabe hacer solo (un recuadro sobre la captura, un clip aparte). Salen en la maqueta y no en el vídeo final; se fuerza con `--marcadores` o `--sin-marcadores`.

## 2. Cómo se calcula la línea de tiempo

Lo hace `construirPlan(montaje, tomas, opciones)` (`montador/src/plan/`), una función pura: mismas entradas, mismo plan.

1. **Un segmento por toma**, uno detrás de otro, en el orden de la hoja (o solo de `--desde-toma` a `--hasta-toma`).
2. **Recorte.** De cada toma se usa de `voz.inicio − margen` a `voz.fin + margen` de `tiempos.json` (margen: 0,25 s, `--margen`), sin salirse de la toma.
3. **Frases.** `frases[i]` de `tiempos.json` es `texto[i]` de la hoja. Si no cuadran en número (se dijo una variante), se casan por texto y las que no casen se estiman.
4. **Pistas.** Cada clip arranca donde le toca según su desfase de `toma.json`: el segundo de la pista que corresponde al segundo `t` de la voz es `t + voz.inicio_s − pista.inicio_s`. Si sale negativo, el clip entra unos fotogramas tarde.
5. **Entrada de cada pieza: donde se dice.** Con tiempos reales manda lo dicho (`dicho` de `tiempos.json`), no el guion: primero `entra_en_dicho`; si no, la frase `entra_en_frase` buscada en lo que se dijo (con tolerancia: otras palabras, otro orden), y si no, en el guion con tolerancia. Una frase que no se dijo coloca la pieza **por proximidad** (donde habría ido, entre las frases vecinas) y la verificación da un **aviso** (`ancla`), no un error, para revisarlo. Lo mismo vale para `sale_en_*`, `cambios_plano` y las marcas `en_frase`. Si la frase no está en la hoja, entra al inicio y el plan avisa.
6. **Salida de cada pieza** = `duracion_s`; si no trae, hasta la siguiente pieza de su carril o el final de la toma. Ninguna pieza pasa del final de su toma.
7. **Carriles y solapes.** Hay cinco carriles encima del fondo: `slide` (pantalla completa), `rotulo`, `glosario`, `aviso` y `marcador`. Carriles distintos conviven. Dentro de un carril **la pieza nueva sustituye** a la que estaba. Dos piezas del mismo carril que entran en la misma frase se ponen en fila. Lo que quede con menos de 0,4 s se descarta, con aviso.
8. **Portadas («antes de la voz»).** Una `slide` con `entra_en_frase: null` cuya nota `montaje` contenga «portada» o «antes» abre la toma (`duracion_s`, o 3 s; varias, en fila) **encima de la voz**, en plano dividido con el presentador hablando. No alarga la línea de tiempo: el vídeo nunca se queda sin presentador (antes se añadían segundos sin cámara y la tarjeta salía vacía).
9. **Maqueta.** Una toma sin `tiempos.json` dura `duracion_estimada_s`; las frases se reparten en proporción a su número de palabras, y las palabras dentro de la frase, a sus letras.

El plan se guarda en JSON al lado del MP4 (`<salida>.plan.json`). Cada segmento trae su recorte, sus clips, sus frases y sus piezas con `desde` y `duracion` en fotogramas del segmento, y `t_s` (segundo del vídeo final) para leerlo de un vistazo. `avisos` recoge lo que no cuadra; `notas`, lo que queda por hacer a mano.

## 3. Planos

Hay dos cosas que se llaman plano:

**El plano de la toma** (`plano` en la hoja) dice qué se grabó:

| `plano` | Qué hay |
|---|---|
| `camara` | `camara.mov`: el presentador. |
| `pantalla` / `demo` | `pantalla.mov` (la pantalla) y, normalmente, `camara.mov`. |

La voz es siempre `voz.wav`; el sonido de los `.mov` no se usa. Si falta el clip, ese tramo es **animática**: fondo neutro, la frase en curso en grande (se ilumina palabra a palabra), las acciones debajo y una banda con el número de toma y de frase. Una toma **grabada solo con voz** (pista `voz` sin `camara` ni `pantalla`) monta sin `--maqueta`, con la animática y la banda «SOLO VOZ».

**El plano de composición** dice cómo se reparte el cuadro en cada momento. El presentador sale siempre; lo que cambia es su tamaño:

| Composición | Cuadro |
|---|---|
| `camara` | El presentador a pantalla completa. Una pieza forzada a `camara` va como elemento gráfico grande en el hueco libre junto a él (`planos.camara.hueco`). |
| `dividido` | Contenido a la izquierda (~60 %: titular grande y gráfico) y el presentador en una tarjeta vertical redondeada a la derecha. |
| `pantalla` | La captura o grabación grande y el presentador en una tarjeta pequeña en una esquina libre. Si la tarjeta taparía una marca o el zoom, cambia de esquina. |
| `dato` | Cifra enorme e infografía (rejilla de 10×10 para porcentajes, barras para lo demás) con la tarjeta a la derecha. |
| `sin_presentador` | **Sin presentador.** La captura (la pantalla de la toma o el recurso de la pieza) ocupa todo el cuadro, con el margen `planos.sin_presentador.margen` (0 por defecto: a sangre, sin esquinas redondeadas). Una slide, tabla, código o glosario grande en `sin_presentador` va solo sobre el fondo del tema, a todo el ancho (con los márgenes del tema; una slide con líneas de dato se pinta como dato). Es el único plano en que el presentador no sale. |

Se elige solo, por pieza, mientras la pieza está en pantalla:

- toma de cámara sin piezas → `camara`; toma de pantalla/demo sin piezas → `pantalla`;
- `captura_señalada`, `inserto` y cualquier recurso → `pantalla`;
- `slide`, `tabla`, `analogia`, código → `dividido`; una `slide` con alguna línea (después del título) de la forma `49 % · etiqueta` → `dato`;
- `glosario` → si cuando entra se ve la captura (plano `pantalla`), **ficha** arriba a la derecha sobre ella, solo mientras se vea la captura; si no, **grande** en el hueco del plano dividido, solo hasta que vuelva la captura. Si de eso queda menos de 1,5 s pasa al tramo siguiente, y si no hay ninguno no se monta (nota en el plan). Nunca queda a caballo entre los dos;
- el **hueco del contenido es de una sola pieza**: un glosario que coincide con una slide, tabla, analogía, dato o código va de **ficha abajo**, en la columna del contenido y solo mientras se ve la slide; la slide pierde esa franja de su hueco (no se parte nada). Un glosario grande que ya estaba acaba cuando entra la slide (si le queda poco, pasa a ficha abajo);
- rótulo, aviso y marcador no cambian el plano.

`plano` en la pieza (en la hoja o en `regiones/`) lo fuerza. Entre planos **no hay cortes**: la tarjeta crece o encoge desde donde estaba (`planos.transicion` fotogramas, curva suave).

### Plano `sin_presentador`: pantalla completa sin presentador

Dos usos:

1. **Vídeo entero sin presentador.** En la hoja, `"presentador": false` (nivel vídeo) o, para todo el proyecto, `"presentador": false` en `tema.json` (la hoja manda sobre el tema). Todo va en `sin_presentador`, también las tomas de `camara`; las piezas que pedían `camara`, `dividido`, `dato` o `pantalla` (también forzadas con `plano`) van en `sin_presentador`; rótulos, avisos y fichas de glosario van encima como siempre. No se pinta la tarjeta del presentador (ni vacía), la cámara no se pide (las tomas grabadas con **voz + pantalla**, sin cámara, montan sin `--maqueta`; una toma solo con voz enseña la animática donde no hay pieza), y la verificación no anota la falta de cámara ni el presentador tapado. La esquina de la tarjeta no influye en nada. El plan lleva `"presentador": false` y cada segmento `sin_presentador: true`; el resumen del CLI dice «SIN PRESENTADOR».
2. **Tramos en `sin_presentador` dentro de un vídeo con presentador.** En `cambios_plano` (`{"tras_frase": "…", "plano": "sin_presentador"}`; se vuelve con otro cambio a `camara` o `pantalla`) o en una pieza (`"plano": "sin_presentador"`: su captura a todo el cuadro mientras se ve). Es la alternativa a encadenar zooms cuando los cambios van muy rápidos.

**Transición.** A `sin_presentador` la tarjeta no va a ningún sitio: se **desvanece donde está, encogiendo solo un 6 %** (`ENCOGE_FUNDIDO`), en `planos.transicion` fotogramas; al volver aparece en su sitio con el mismo fundido. Nada de zoom. La captura, a la vez: desde `pantalla` crece de su margen al cuadro entero (y encoge al volver); desde la cámara, entra con un **fundido encadenado** (la pantalla aparece mientras la tarjeta se va: nunca queda el fondo vacío). Como en los demás planos, la transición se adelanta para que el contenido de la pieza esté entero con su palabra.

**Regla automática de los zooms juntos (encendida por defecto, a 2,5 s).** Viene activada en el tema por defecto del montador (`sin_presentador_si_zooms_juntos_s: 2.5`); un `tema.json` sin `transiciones` la tiene encendida. Para cambiar el umbral o **apagarla**, en `tema.json`:

```json
"transiciones": { "sin_presentador_si_zooms_juntos_s": null }
```

(`null` o `0` la apagan; otro número, otro umbral en segundos. Desde código, la opción `sin_presentador_si_zooms_juntos_s` de `construirPlan`: sin ella, 2,5; `null`, apagada.)

Con un número N: cada cambio de la tarjeta (crece, encoge o cambia de esquina) cuenta como un «zoom»; si dos o más caen a menos de N s uno de otro, lo que va entre el primero y el último (salvo la cámara a pantalla completa) se monta en `sin_presentador`: la tarjeta sale una vez con su fundido, el contenido se sucede a pantalla completa y la tarjeta vuelve al final. Deja una nota por pieza en el plan. **Por qué 2,5 s** (con la transición de 18 fotogramas, dos cambios a menos de 2,5 s dejan menos de ~1,9 s de plano quieto entre zoom y zoom, que es lo que se ve como «demasiado zoom muy rápido»; a partir de ahí, un cambio por plano se lee bien). Con `null` o `0`, el plan es exactamente el de antes de existir la regla (lo comprueba la regresión, `src/plan/regresion.test.ts`). En el ejemplo del repo, con 2,5 s el plan no cambia: el único par de cambios a menos de 2,5 s (toma 1, a 3,0 y 4,9 s) encierra la cámara a pantalla completa, que la regla deja como está.

**La tarjeta se mueve primero; el contenido entra después, con su palabra.** Cuando un plano trae contenido (dividido, dato o pantalla) y la tarjeta cambia de sitio, la transición empieza `planos.transicion` fotogramas *antes* de la entrada de la pieza: lo que salía (slide, glosario, ficha) se va antes de que la tarjeta se mueva, la tarjeta se coloca y, ya quieta, el contenido entra con la frase que lo ancla (las slides, con su fundido y desplazamiento; la captura, con un fundido y una escala suave de `tiempo.entrada` fotogramas). Así la sincronía con la voz no se mueve. Si el plano de antes es demasiado corto para adelantar la transición entera, la pieza del hueco espera lo que falte (nota en el plan) y la captura no se ve hasta que la tarjeta para. Al volver a la cámara no se adelanta nada: la tarjeta crece sobre lo que sale, que se desvanece.

En una slide, lo que vaya entre asteriscos (`Validar *mensajes*`) sale en el color de énfasis.

Zonas del cuadro (`src/escenas/cajas.ts`, lo mismo para pintar y para verificar): logo (si el tema lo trae) arriba a la derecha, ficha de glosario debajo, avisos y marcadores arriba a la izquierda, indicador de acelerado arriba en el centro, rótulo abajo a la izquierda, subtítulos (`--subtitulos`) abajo en el centro. Ninguna de ellas pisa al presentador: el rótulo, el aviso y la ficha se apartan de la tarjeta en todas las posiciones por las que pasa mientras se ven (con la tarjeta abajo a la izquierda, el rótulo va a su derecha; en el plano dividido, el rótulo se acorta hasta la tarjeta) y, con la cámara a pantalla completa, de la cara (zona central `[0.36, 0.04, 0.28, 0.62]`). Si a la vez que una pieza del hueco sale un rótulo o un aviso, el hueco pierde esa franja; lo que no quepa en su hueco se pinta más pequeño (mismo ancho, misma partición en líneas). El texto se mide con los anchos de letra de la tipografía del tema (Poppins, sacados de sus ficheros; otra tipografía, con un ancho medio holgado).

Al salir del plano pantalla, la captura se desvanece **quieta en el último fotograma** de su pieza, con lo tapado: no asoma el hueco vacío de la toma («Pantalla · sin grabar» solo sale en maqueta).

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
| `logo` | Ruta, relativa al proyecto, de un logotipo: va en todo el vídeo, salvo mientras haya una pieza con `sin_logo`. |
| `ken_burns` | Zoom lento de las capturas que no traen zoom propio: cuánto crecen a lo largo de la pieza (`0.05` por defecto; `0` = quietas, a tamaño real). |
| `logo_posicion` | Esquina del logotipo: `arriba-derecha` (por defecto), `abajo-derecha`, `abajo-izquierda` o `arriba-izquierda`. |
| `planos` | Proporciones de los planos de composición (abajo). |
| `shiki` | Tema de Shiki para el código (`github-dark`, `vitesse-dark`…). Si falta: `github-dark` o `github-light` según lo oscuro de `gris_codigo`. |
| `montador` | Ajuste fino: cualquier trozo del tema ya resuelto (`radio`, `margen`, `camara`, `tiempo`, `color`…), ver `montador/src/escenas/tema.ts`. |

`planos` (todo opcional; fracciones del cuadro salvo donde dice px; los valores son los de por defecto):

```json
"planos": {
  "transicion": 18,
  "tarjeta":  { "radio": 28, "borde": 3 },
  "dividido": { "contenido": 0.6, "tarjeta": [0.625, 0.1, 0.335, 0.8] },
  "pantalla": { "margen": 40, "tarjeta": { "ancho": 0.2, "aspecto": 0.8, "margen": 40 },
                "esquinas": ["abajo-derecha", "abajo-izquierda", "arriba-derecha", "arriba-izquierda"] },
  "camara":   { "hueco": [0.05, 0.12, 0.3, 0.6] },
  "sin_presentador": { "margen": 0 },
  "fondo":    { "brillo": true, "reticula": true }
}
```

`pantalla.reservar_tarjeta` (`true`/`false`, por defecto `false`): la captura deja a la derecha una columna para la tarjeta y se encoge a la izquierda; la tarjeta solo va a las esquinas de la derecha y nunca tapa la pantalla (con `false`, la captura ocupa todo y la tarjeta va encima en una esquina).

`sin_presentador.margen` (px) es el margen de la captura en el plano `sin_presentador` (0 = a todo el cuadro). Fuera de `planos`, el tema también puede llevar `"presentador": false` (todos los vídeos del proyecto sin presentador, salvo que la hoja diga otra cosa) y `"transiciones": {"sin_presentador_si_zooms_juntos_s": null}` (la regla automática de §3, que viene encendida a 2,5 s, apagada).

**Nombres antiguos.** El plano se llamaba `completa`. Se siguen aceptando, con un aviso, `"plano": "completa"` en la hoja (toma, `cambios_plano` y pieza; el aviso va en las notas de la toma) y, en `tema.json`, `planos.completa`, `montador.planos.completa` y `transiciones.completa_si_zooms_juntos_s` (el aviso, en los avisos del plan). Si vienen el nombre antiguo y el nuevo, manda el nuevo.

`transicion` en fotogramas; `tarjeta.borde` en px (con el degradado del tema); `dividido.tarjeta` y `camara.hueco` son `[x, y, ancho, alto]`; `pantalla.tarjeta.ancho` es fracción del ancho del cuadro y `aspecto` ancho÷alto; `esquinas`, el orden de preferencia; `fondo`, el brillo con los colores del degradado y la retícula tenue detrás de todo.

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
| Dato | `h1` grande para el titular; cifras en `h1` ×1,8 |
| Código | monoespaciada (JetBrains Mono, que se baja como las demás), sobre `gris_codigo` |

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
- `--regiones fichero.json` usa otras regiones (por defecto `<proyecto>/regiones/<vídeo>.json`; `--regiones no` no usa ninguna).
- `--repos <carpeta>`: dónde están clonados los repositorios que citan las piezas de código (`repo@ref:ruta`); se lee con `git show`, sin tocar la copia de trabajo.
- `--tema otro.json` usa otro tema; `--tema no`, el de Claqueta.
- `--concurrencia` es 4 como mucho. `--escala 0.5` renderiza a 960×540 para una prueba rápida.
- Antes de renderizar se **verifica el plan** (§9); con errores no renderiza (`--sin-verificar` para hacerlo igual). Con `--solo-plan` también verifica y sale con error si los hay.
- `--web`: salida para publicar. Al acabar, el MP4 queda en **H.264 1920×1080 a 30 fps, audio AAC mono 48 kHz y `faststart`** (si el render ya es 1080p30 el vídeo se copia sin recodificar; si no, con `--escala` o `--fps`, se recodifica a 1080p30). Junto a él (también con `--solo-plan`, que no renderiza):
  - `<vídeo>.vtt`: subtítulos WebVTT de 1-2 líneas de ≤ 42 caracteres con el **texto del guion** (las frases de la hoja, con su puntuación y sus mayúsculas; las de énfasis, en minúscula) y los tiempos por palabra de lo que se dijo (`tiempos.json`), ya en la línea de tiempo final (recortes, portadas, acelerar, pausas y salidas en falso quitadas). Cada palabra del guion se casa con la dicha comparándolas sin tildes, signos ni mayúsculas; la que el ASR oyó distinta toma el hueco entre sus vecinas casadas y, si en una frase no casa ninguna, su texto se reparte por los tiempos de la frase en proporción a las letras. Un subtítulo se corta al acabar la frase, en una pausa de más de 0,8 s o a los 7 s, y si no cabe, mejor tras un signo de puntuación (las dos líneas, también);
  - `<vídeo>.capitulos.json` (`{video, titulo, duracion_s, capitulos: [{inicio_s, fin_s, titulo, tomas}]}`) y `<vídeo>.capitulos.vtt` (WebVTT `kind="chapters"`): un capítulo por toma con el `bloque` de la hoja (o su `etiqueta`); las tomas seguidas con el mismo título van en uno.
- `node bin/claqueta-montar.mjs --ayuda` lista todas las opciones.
- Tests del cálculo: `npm test`.

El render necesita Node 20 o más y pesa (Chrome sin ventana + ffmpeg, los dos los baja Remotion): mejor en un ordenador que no sea el de grabar. Remotion es gratis para uso individual y equipos pequeños; mira su licencia si lo usa una empresa.

## 6. Piezas de pantalla

Una pieza de pantalla enseña una captura o grabación y la señala. Todo es **declarativo**: regiones en fracciones del cuadro de la fuente, `[x, y, ancho, alto]` de 0 a 1 (también `{x, y, w, h}` o porcentajes). Lo que no se declara tiene un valor por defecto digno: sin región, la fuente entera con un ken burns suave (+5 %), sin marcadores.

```json
"pantalla": {
  "fuente": "toma",
  "zoom": [0.0, 0.05, 0.65, 0.14],
  "marcas": [
    { "tipo": "recuadro", "region": [0.355, 0.072, 0.25, 0.042], "etiqueta": "la orden", "desde_s": 0.6 },
    { "tipo": "flecha", "region": [0.018, 0.857, 0.022, 0.034], "lado": "derecha", "etiqueta": "código de salida" }
  ],
  "subrayado": [0.02, 0.228, 0.445, 0.033],
  "tapar": [ { "region": [0.09, 0.188, 0.29, 0.036], "modo": "bloque" } ]
}
```

| Campo | Qué hace |
|---|---|
| `fuente` | `toma` (el `pantalla.mov` de la toma), `codigo`, o un recurso. Si falta, se elige solo (§6.1). |
| `inicio_s` | Segundo del recurso de vídeo en que empieza (0). |
| `zoom` | Zoom suave a la región (hasta ×3, con aire alrededor y sin enseñar fuera de la fuente). Entra y sale con curva. |
| `marcas` | Lista de marcas: `tipo` (`recuadro`, `subrayado`, `flecha`, `foco`), `region`, y opcionales `en_frase` (entra al empezar esa frase), `desde_s` (segundos desde que entra la pieza), `duracion_s`, `color` (`acento` por defecto, un nodo del tema o `#RRGGBB`), `etiqueta` (pastilla de texto) y `lado` (de dónde llega la flecha). |
| `recuadro`, `subrayado`, `flecha`, `foco` | Atajos: una región o lista de regiones de ese tipo, con todo por defecto. |
| `tapar` | Regiones que tapar solo mientras dura la pieza (`modo`: `desenfoque` por defecto o `bloque` del color de código del tema). |
| `codigo` | La escena de código (§6.3). |

Las marcas: **recuadro** (borde redondeado que se dibuja), **subrayado** (raya bajo la región), **flecha** (llega desde el lado libre hasta la región; la etiqueta va en su cola), **foco** (oscurece todo lo demás). Las marcas siguen al zoom: se pintan en coordenadas del cuadro final, así que no engordan con él.

### 6.1 De dónde sale lo que se enseña

0. Si la pieza trae `clip`, su `fichero` (ruta del proyecto) y nada más: si no existe, va el `respaldo` (o, sin respaldo, un aviso).
1. Un fichero en `<proyecto>/recursos/<vídeo>/` con el nombre de `recurso` (cualquier extensión de imagen o vídeo; vale también si el nombre del fichero empieza por el identificador de la cita), o la ruta del proyecto que diga `recurso`.
2. Si no, el `pantalla.mov` de la toma (con su desfase y su ritmo).
3. Si `recurso` cita código (`ruta.ext`, `repo@ref:ruta.ext`) y el fichero se encuentra (en `recursos/<vídeo>/` o con `--repos`), la escena de código. En un `inserto` el código va antes que la toma; en una `captura_señalada`, después.
4. Si no hay nada: un marcador discreto **solo en la maqueta**, nada en el vídeo final, y un aviso en el plan.

### 6.2 Tapar

`tapar` de la hoja es texto. Su región va en `regiones/<vídeo>.json` (`tomas.<n>.tapar`), con `que` igual al texto de la hoja (así se quita el aviso), `region`, `modo` y cuándo: `desde_frase`/`hasta_frase` o `desde_s`/`hasta_s` (reloj de `tiempos.json`); sin nada, toda la toma. Lo tapado se tapa en la fuente, así que sigue al zoom. Un `tapar` sin región queda en `notas` y, si la toma está grabada, en `avisos`.

### 6.3 Código

```json
"codigo": {
  "fichero": "demo-incidencias@v1.3.30:scripts/validar.mjs",
  "lineas": [1, 30],
  "resaltar": [3, [8, 11]],
  "despues": { "fichero": "scripts/validar-v2.mjs", "resaltar": [3, 4] },
  "cambia_en_frase": "Con un cambio en la línea tres, queda así."
}
```

Ventana de editor sobre `gris_codigo` con el nombre del fichero, números de línea, las líneas resaltadas con banda de acento (las demás, atenuadas) y, si hay `despues`, una transformación token a token (magic move) en `cambia_en_frase` o `cambia_s`. Colorea Shiki con el tema `shiki` del proyecto, al preparar el render: el render no tokeniza. Sin `codigo` en la pieza, se deduce de la hoja: la cita de `recurso`, las líneas de la nota `montaje` («resaltar líneas 8-11 y 13-18») y el bloque de código cercado (tres acentos graves) del texto de la pieza. Se enseñan como mucho 24 líneas alrededor de lo resaltado.

### 6.4 Acelerar

Cada entrada de `acelerar` de la toma es un tramo: de `desde_frase` a `hasta_frase` (o `desde_s`/`hasta_s`). Sin `hasta_frase`, el tramo es el silencio que sigue a la frase: desde su final + 0,5 s hasta el comienzo de la siguiente − 0,5 s (con `desde_frase: null`, el silencio más largo de la toma). Tramos de menos de 1,5 s se ignoran.

- `factor`: veces más rápido. Si falta, el «×N» del `motivo`; si el motivo solo habla de quitar o cortar, se corta; si no, ×4.
- Acelerado, la imagen va a ×N y la voz se calla; arriba en el centro sale una pastilla «▶▶ ×N». Cortado, el tramo desaparece.
- Las piezas y las marcas siguen a sus frases: el ritmo se aplica al reloj, no a las piezas.

Solo se aplica con tiempos reales; en maqueta queda en `notas`.

### 6.5 Clips: `clip`

La forma estructurada de decir qué se enseña. El texto libre (de dónde sale, qué pasa en cada segundo) va en `nota`.

```json
"clip": {
  "fichero": "recursos/04-1.1.50/toma-15-prompt-4-y-esc.mov",
  "desde": 2.5, "hasta": 44,
  "velocidad": "ajustar",
  "acelerar": [ { "desde": 6, "hasta": 33, "velocidad": 8 } ],
  "recorte": [0, 0.0343, 1, 0.9657],
  "tapar": [ { "que": "cabecera de Claude Code", "region": [0.27, 0.08, 0.25, 0.08], "desde": 0, "hasta": 28.3, "modo": "bloque" } ],
  "nota": "toma-15-prompt-4-y-esc (≈3 se pega · ≈5,6 Enter · ≈6–33 pensando)"
}
```

| Campo | Qué hace |
|---|---|
| `fichero` | Ruta relativa al proyecto de un vídeo (`.mov`, `.mp4`…) o una imagen (`.png`, `.jpg`). Obligatorio. |
| `desde`, `hasta` | Tramo del vídeo en segundos del fichero (por defecto, entero). |
| `velocidad` | `ajustar` (por defecto): si el tramo dura más que la pieza, todo va más rápido lo justo para que quepa, hasta `velocidad_max` (6); si dura menos, va a ×1. Un número: esa velocidad fija. |
| `acelerar` | Tramos de espera del fichero (`desde`, `hasta`) que van a `velocidad` (4 por defecto) o se quitan (`"corte"`). Se suman a lo anterior. |
| `recorte` | La parte del fichero que se enseña (`[x, y, ancho, alto]`): quita la barra de la ventana o del navegador. Las regiones (zoom, marcas, tapar) **se siguen escribiendo sobre el fichero entero**; el montador las pasa al recorte y descarta las que quedan fuera. |
| `tapar` | Regiones que se tapan, con `desde`/`hasta` en **segundos del fichero** (en una imagen, desde que entra la pieza). Sin `hasta`, o si pasa del final del tramo, hasta que sale la pieza. `que` resuelve el `tapar` de texto de la toma. |
| `nota` | Texto libre; no se usa. |

Cuando el tramo se acaba antes que la pieza, el último fotograma se queda quieto hasta que la pieza sale (no se vuelve al fondo). Mientras el clip va a ×1,5 o más, sale la pastilla «▶▶ ×N» arriba en el centro. La pieza dura lo que diga la hoja (`duracion_s`, `sale_en_frase` o hasta la siguiente de su carril), no lo que dure el clip. Si entre dos piezas a pantalla completa queda un hueco de un segundo o menos, la primera aguanta hasta la segunda (no asoma el fondo un instante). Un glosario que entra sobre una pieza a pantalla va como ficha sobre ella (§3), y si hay un aviso arriba la pastilla de ritmo baja para no pisarlo.

El `clip` se puede completar desde `regiones/<vídeo>.json` (`piezas.<id>.clip`: recorte, tapar…), que se mezcla sobre el de la hoja.

## 7. Regiones: `<proyecto>/regiones/<vídeo>.json`

La hoja la genera el guion; las regiones se fijan después de grabar, mirando la grabación. Por eso van aparte y el montador junta las dos cosas (`combinarRegiones`). Lo que diga `regiones/` manda sobre la hoja.

```json
{
  "video": "15-1.3.70",
  "tomas": {
    "4": {
      "piezas": { "21": { "zoom": [0.0, 0.05, 0.65, 0.14], "recuadro": [0.355, 0.072, 0.25, 0.042] },
                  "23": { "foco": [0.015, 0.776, 0.42, 0.12], "plano": "pantalla" } },
      "tapar":  [ { "que": "correo de la cuenta", "region": [0.09, 0.188, 0.29, 0.036] } ],
      "acelerar": [ { "desde_s": 41.2, "hasta_s": 63.0, "factor": 8 } ]
    }
  }
}
```

- `piezas.<id>`: lo mismo que `pantalla` (§6) más `plano` y `clip` (§6.5: se mezcla sobre el `clip` de la hoja). Se suma a lo que traiga la hoja.
- `tapar`: se suma al de la hoja.
- `acelerar`: si está, sustituye al de la hoja para esa toma.
- Las claves que empiezan por `_` (`_nota`, `_imagen`) se ignoran: son para quien lo rellena.

Para escribirlas a ojo:

```bash
node bin/claqueta-regiones.mjs 15-1.3.70 --proyecto ~/curso --tomas ~/claqueta-tomas --tiempos ~/compartida/hecho --toma 4 [--crear]
```

Saca un PNG por pieza de pantalla de la toma: el fotograma en que entra (0,5 s después, `--retraso`) con una rejilla numerada cada 0,05 (líneas gruesas y números cada 0,1), y en discontinuo lo que ya tenga (zoom, marcas, tapar). Deja también `piezas.json` con la nota de cada pieza. `--crear` crea el fichero de regiones con una entrada vacía por pieza si no existe. `--pieza <id>` saca solo una.

Las regiones son fracciones de la fuente: si se cambia la resolución de grabación pero no el encuadre, siguen valiendo; si cambia lo que sale en pantalla (otra ventana, otro tamaño de letra), hay que rehacerlas.

## 8. Montar en el PC de render

El render va en el PC (pc1), no en el Mac de grabar. Allí:

| Qué | Dónde |
|---|---|
| Montador | `~/claqueta/montador` |
| Proyecto (copia: `montaje/`, `regiones/`, `tema.json`, `recursos/<vídeo>/`) | `~/claqueta/proyectos/<proyecto>` (p. ej. `~/claqueta/proyectos/mi-proyecto`), con `rsync -a <proyecto>/{montaje,regiones,tema.json,recursos} pc1:~/claqueta/proyectos/<proyecto>/` |
| Clips de las tomas buenas (los sube el prompter) | `~/claqueta/cola/clips/<vídeo>/toma-NN/intento-K/` |
| Tiempos (los deja el procesador) | `~/claqueta/cola/hecho/<vídeo>/toma-NN-intento-K/` |
| Vídeos montados | `~/claqueta/salida/<vídeo>.mp4` |

```bash
cd ~/claqueta/montador
node bin/claqueta-montar.mjs 01-1.1.20 --proyecto ~/claqueta/proyectos/mi-proyecto \
  --tomas ~/claqueta/cola/clips --tiempos ~/claqueta/cola/hecho --salida ~/claqueta/salida/01-1.1.20.mp4
```

### Montaje automático

`bin/claqueta-montar-listos.mjs` monta solo los vídeos completos: todas las tomas de la hoja con su intento «buena» en `cola/clips/` y su `tiempos.json` en `cola/hecho/`. Si el MP4 de `~/claqueta/salida/` es más nuevo que la hoja, las regiones, el tema y los tiempos, no hace nada; si algo cambió (una toma repetida, una región nueva), lo vuelve a montar. Deja al lado `<vídeo>.log` con la salida del montador (avisos incluidos).

Lo lanza cada 10 minutos el temporizador de usuario `servicio/claqueta-montaje.timer` (registro en `~/claqueta/montaje.log`):

```bash
systemctl --user link ~/claqueta/montador/servicio/claqueta-montaje.service
systemctl --user enable --now ~/claqueta/montador/servicio/claqueta-montaje.timer
```

`--simular` dice qué montaría sin montar nada; `--video <id>` mira solo ese vídeo.

**El veredicto no frena nada.** Una toma (o trozo) marcada «buena» en el prompter es buena: el montaje automático arranca en cuanto todas las tomas tienen clips y `tiempos.json`, sin esperar a ningún «ok». «revisar» y «falsa» solo salen como nota.

**Ajuste según lo dicho.** Antes de montar, `claqueta-montar-listos` pasa `claqueta-ajustar-montaje`, que compara lo dicho con la hoja y deja en `~/claqueta/salida/`:
- `<vídeo>.ajuste.md`: piezas cuya frase no se dijo (y dónde se dice lo que enseñan), rótulos que repiten el guion cuando él lo dijo de otra manera, frases no dichas o dichas con otras palabras, añadidos largos (¿piden apoyo visual?), posibles tropiezos (candidatos a `quitar`) y pausas largas;
- `<vídeo>.ajustado.json`: la hoja con `entra_en_dicho` propuesto donde lo encontró.

Es una **propuesta**: no toca la hoja. El montaje automático ya ancla las piezas a lo dicho y avisa de lo que coloca por proximidad, así que el primer MP4 sale bien colocado sin intervención; lo que pide criterio (cambiar el texto de un rótulo, quitar una salida en falso, añadir un apoyo visual, sacar una slide para que una digresión vaya en cámara) se revisa en el informe, se pasa a la hoja y el temporizador vuelve a montar solo al ver la hoja cambiada. A mano:

```bash
node bin/claqueta-ajustar-montaje.mjs 01-1.1.20 --proyecto ~/claqueta/proyectos/mi-proyecto --tomas ~/claqueta/cola/clips --tiempos ~/claqueta/cola/hecho --salida /tmp/ajuste [--aplicar]
```

`--aplicar` guarda la propuesta en la hoja (con copia `<vídeo>.antes-ajuste.json`).

## 9. Verificación del plan

`src/escenas/verificar.ts` recorre el vídeo **fotograma a fotograma** con la misma geometría que las escenas (`src/escenas/cajas.ts`: tarjeta del presentador y sus transiciones, hueco del contenido, rótulos, avisos, fichas, pastilla de ritmo, cajas de texto medidas con la tipografía del tema) y comprueba:

| Regla | Error si… |
|---|---|
| `camara` | algún fotograma no tiene clip de cámara (salvo tomas grabadas a propósito sin ella: aviso); la tarjeta queda pequeña; un rótulo, aviso, ficha, pastilla o elemento gráfico tapa la tarjeta, o la cara con la cámara a pantalla completa. No se comprueba en el plano `sin_presentador` (no hay tarjeta) ni en un vídeo con `presentador: false` |
| `solape` | dos cajas de texto se pisan; una pieza del hueco se pinta mientras el plano es otro (p. ej. un glosario grande encima de la captura); una ficha de glosario fuera del plano pantalla |
| `fuera` | algo se sale de la pantalla, o el contenido de su hueco |
| `tapar` | un fotograma enseña un segundo del clip que su `tapar` (hoja + regiones) manda tapar y no está tapado; incluye la captura quieta mientras se desvanece. Las tapas se pintan sin fundido: opacas en todos los fotogramas de su intervalo |
| `vacio` | el plano pantalla o `sin_presentador` no tiene nada que enseñar (sale el hueco vacío; sin presentador, una toma solo con voz enseña la animática y no cuenta). Aviso: un plano dividido sin contenido |
| `transicion` | una pieza del hueco o la captura entra mientras la tarjeta del presentador se mueve de un plano a otro, o la tarjeta en movimiento pasa por encima de una pieza que sigue en el hueco |
| `glosario` | (solo aviso) un glosario sin definición: saldría solo el término |
| `ancla` | (solo aviso) una pieza anclada en una frase que no se dijo: va en el sitio equivalente, por proximidad; revisarlo |

Los fotogramas seguidos con el mismo problema salen en una línea (`m:ss.s (+duración) toma N [regla] …`). El resultado queda en el plan (`verificacion`). Las tomas en maqueta sin cámara dan un aviso por toma, no error. Lo que no puede comprobar: que el clip corresponda a lo que se dice y la calidad de lo grabado; eso, mirando el vídeo.
