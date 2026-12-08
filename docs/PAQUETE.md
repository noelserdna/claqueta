# El paquete: lo que llega para producir un vídeo y lo que se devuelve

Un **paquete** es la forma en que otra herramienta (un generador de guiones y voces, otra sesión de Claude) le pasa a
Claqueta un vídeo **sin presentador y con la voz ya hecha**: el guion, un audio por toma y lo poco que el guion no dice.
Claqueta lo convierte en lo suyo (prompter, voces, hoja de montaje y entrada del encargo, `docs/ENCARGO.md`), lo
produce y deja el resultado en una carpeta fija con un `entrega.json` que se puede leer sin preguntar.

Es un contrato estable: los nombres de ficheros y campos de este documento no cambian sin subir de versión.

```bash
node bin/claqueta-encargo.mjs importar <carpeta-paquete> <proyecto> [--json]
node bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida-del-montador> [--notas <md>] [--json]
```

Ejemplo completo y pequeño (dos tomas): [`encargo/ejemplo-paquete/ej-hola/`](../encargo/ejemplo-paquete/ej-hola/).

## 1. La carpeta del paquete

Una carpeta por vídeo:

```
<vídeo>/
  video.json        obligatorio
  guion.txt         obligatorio: única fuente de frases y acciones
  voz/toma-NN.mp3   obligatorio, uno por toma del guion
  voz/toma-NN.txt   obligatorio: el texto exacto que se envió a la voz
  tomas.json        recomendado: lo que el guion no dice, por toma
  entorno.json      obligatorio si hay tomas de pantalla
  paquete.md        opcional, no se lee (notas para personas)
```

### `video.json`

| Campo | ¿Obligatorio? | Qué es |
|---|---|---|
| `video` | **sí** | Nombre del vídeo: letras, números, `-`, `_` o `.`. Es el nombre de la hoja (`montaje/<vídeo>.json`) y de la entrega. |
| `titulo` | **sí** | Título del vídeo. |
| `nivel` | no | Nivel del curso («Avanzado»). Va en el rótulo de portada. |
| `leccion` | no | Número (o texto) de la lección. Va en el rótulo de portada como «Lección N». |
| `idioma` | no | `es`, `en`… Se guarda en la hoja. |
| `presentador` | no (`false`) | Con paquete, siempre `false`. |
| `marca` | no | Nombre de la marca, solo informativo: el aspecto (colores, logo, letra) vive en `tema.json` del proyecto Claqueta, no en el paquete. |
| `web` | no (`true`) | `true`: se entrega MP4, subtítulos `.vtt` y capítulos. `false`: solo MP4 e informe. |

### `guion.txt`

El formato del prompter (`docs/CONTRATO.md` §1, `prompter/guion.mjs`):

```
=== TOMA 1 · Presentación · demo ===
Hola, y bienvenidos a esta lección de prueba.
>> Terminal limpia en la carpeta del proyecto.
>> teclear: npm test
Vamos a ejecutar las pruebas del proyecto.

Y aquí veis que las TRES pasan.
```

- Cabecera `=== TOMA n · etiqueta · plano ===` (plano: `cámara`, `pantalla` o `demo`). La etiqueta es el capítulo si
  `tomas.json` no dice otro `bloque`.
- Una frase por línea. Es lo que se dice, literal (las MAYÚSCULAS de énfasis se permiten).
- `>> acción`: lo que pasa en pantalla **a partir de ahí**; `>> teclear: …`, lo que se escribe, literal. Se anclan a la
  frase anterior (`tras_frase`; antes de la primera frase, `null`).
- `(( nota ))`: para quien graba; no se dice. Línea en blanco: pausa.

### `voz/toma-NN.mp3` y `voz/toma-NN.txt`

Un audio por toma (`NN` con dos cifras) y el texto exacto que se envió a la voz. El `.txt` tiene que decir **lo mismo
que las frases del guion, en el mismo orden**; se compara sin notas `(( ))`, sin distinguir mayúsculas y sin contar
espacios ni saltos de línea. Cualquier otra diferencia (una palabra, un signo, una frase de más o de menos) es un error.

### `tomas.json`

Una lista con lo que el guion no dice, por toma (las que no tengan nada que añadir pueden faltar):

```json
[
  {
    "n": 1,
    "bloque": "Presentación",
    "comprobaciones": ["la terminal enseña «pass 3» y «fail 0»"],
    "estado_antes": "terminal limpia en la carpeta hola, sin nada abierto en el editor",
    "resaltar": [{ "que": "pass 3", "en_frase": "Y aquí veis que las TRES pasan." }],
    "rotulos": [
      { "tipo": "titulo", "texto": null, "en_frase": null },
      { "tipo": "lista", "texto": "Qué vamos a ver\nLas pruebas\nEl reto", "en_frase": "Vamos a ejecutar las pruebas del proyecto." }
    ],
    "margen_final_s": 2
  }
]
```

| Campo | Qué es | En la hoja |
|---|---|---|
| `n` | La toma del guion. | — |
| `bloque` | Capítulo (si falta, la etiqueta de la cabecera). | `bloque` |
| `comprobaciones` | Lo que tiene que verse para dar la toma por buena, comprobable en un fotograma. | `comprobaciones` |
| `estado_antes` | Cómo tiene que estar la pantalla al empezar la toma. | `estado_antes` (lo lee quien graba) |
| `resaltar` | `[{que, en_frase}]`: texto que se señala cuando empieza `en_frase`. | acción `{tipo: "senalar", texto: que, en_frase, tras_frase: <frase anterior>}`; la skill de grabar mide su región y la convierte en marca con ese `en_frase`. |
| `rotulos` | `[{tipo, texto, en_frase}]`, `tipo` `titulo`, `lista` o `cierre`; `en_frase: null` = al empezar la toma. | piezas (abajo) |
| `margen_final_s` | Segundos de imagen tras la última palabra (0 a 10). | `margen_final_s` |

Rótulos → piezas de la hoja (todas con `"origen": "paquete"`):

- `titulo` → `slide` `<n>t` con `sin_logo`. Texto: el de `texto` o, si es `null`, «`<nivel>` · Lección `<leccion>` ·
  `<titulo>`» (lo que falte, fuera).
- `lista` → `slide` `<n>r` (`<n>r2`, `<n>r3`… si hay más) con `texto` (primera línea, título; las demás, elementos).
- `cierre` → `slide` `<n>z` con `sin_logo` y `"cierre": true`. Texto: el de `texto`, o la `marca`, o el título. Si
  después se le pone una imagen o un clip (la pantalla de cierre con el logo), reimportar lo conserva.

Todas las `en_frase` tienen que ser frases de esa toma del guion (se comparan sin notas ni espacios de más).

### `entorno.json`

Los bloques `entorno` y `privacidad` de `docs/ENCARGO.md` §2, con los mismos nombres:

```json
{
  "entorno": {
    "sistema": "macos",
    "codigo": { "tipo": "zip", "origen": "descargas/proyecto.zip" },
    "preparar": ["npm ci"],
    "servidores": [],
    "ventana": { "app": "Code", "ancho": 1920, "alto": 1080 }
  },
  "privacidad": { "tapar": [], "no_mostrar": [] }
}
```

`codigo.origen` relativo se busca en el proyecto; si existe dentro del paquete (con esa ruta) y no en el proyecto, se
copia al importar.

## 2. Importar

`node bin/claqueta-encargo.mjs importar <carpeta-paquete> <proyecto> [--json]`

1. **Valida el paquete entero antes de escribir nada.** Errores (sale con 1 y no toca el proyecto): falta
   `video.json` o `guion.txt`; `video` o `titulo` que faltan; guion mal formado; toma sin `voz/toma-NN.mp3` o sin
   `.txt`; frases del guion que no coinciden con el `.txt` (dice la toma, el número de frase y las dos versiones);
   tomas de `tomas.json` que no están en el guion; `en_frase` que no es una frase de la toma; rótulos de tipo
   desconocido o listas sin texto; falta `entorno.json` con tomas de pantalla, o le falta `codigo.origen` o
   `preparar`. Avisos: audios vacíos, audios de tomas que no existen, falta `tomas.json`, el proyecto sin `tema.json`.
2. **Escribe en el proyecto** (lo crea si no existe):
   - `prompter/<vídeo>.txt`: copia del guion.
   - `voz/<vídeo>/toma-NN.mp3` y `.txt`: copias de las voces.
   - `montaje/<vídeo>.json`: la hoja. Vídeo: `codigo` (lo de antes del primer `-`, en mayúsculas, si no había),
     `titulo`, `presentador`, `voz_existente: "voz/<vídeo>/toma-{nn}.mp3"`, `pausa_max_s: null`, `idioma`. Cada toma:
     `n`, `bloque`, `plano` (`cámara` → `camara`), `palabras`, `duracion_estimada_s` (la del audio, con ffprobe),
     `texto` (las frases del guion), `acciones` (las `>>` del guion, en texto libre, más los `senalar` de `resaltar`),
     `comprobaciones`, `estado_antes`, `margen_final_s` y las piezas de los rótulos.
   - `encargo.json`: la entrada `videos.<vídeo>` con `presentador`, `voz: "existente"`, `entorno` y `privacidad`, solo
     lo que no coincida ya con lo general del encargo. La entrega va a `entregas/{video}`.
3. **Reimportar conserva lo grabado.** Si la hoja ya existe, lo que sale del paquete (frases, acciones, bloque,
   comprobaciones, rótulos) se actualiza y lo demás se queda: piezas con `clip` o `recurso`, sus `pantalla.marcas` y
   `clip.tapar`, `grabar_pantalla`, `tapar`, `acelerar`, `cambios_plano`, `quitar`… Un rótulo al que ya se le puso
   imagen o clip conserva su tipo y su fuente. Si una frase ancla de lo conservado (entrada o salida de una pieza,
   `en_frase`/`nombra` de una marca, `cambios_plano`, `acelerar`) ya no está en el guion, **no se borra**: se avisa
   (y `comprobar` lo marca) para que se cambie a mano. Una toma que desaparece del guion se quita con aviso. La hoja
   anterior queda en `montaje/.anteriores/<vídeo>.<fecha>.json`. Si nada cambia, no se escribe nada.
4. **Comprueba** el encargo del vídeo (`comprobar`) y lo devuelve.

Con `--json`:

```json
{
  "ok": true, "video": "ej-hola", "proyecto": "/ruta/proyecto",
  "errores": [], "avisos": [{ "nivel": "aviso", "toma": null, "campo": "tema.json", "mensaje": "…" }],
  "escritos": ["montaje/ej-hola.json", "prompter/ej-hola.txt", "voz/ej-hola/toma-01.mp3", "encargo.json"],
  "conservado": { "piezas_con_clip": 0, "marcas": 0, "tapar": 0 },
  "comprobar": { "ok": true, "errores": 0, "avisos": 0, "videos": ["ej-hola"], "problemas": [] }
}
```

`ok` es `true` si el paquete no tiene errores y `comprobar` vale. Sale con 0 si `ok`, 1 si no y 2 si la orden está
mal escrita.

## 3. La entrega

Siempre en `<proyecto>/entregas/<vídeo>/` (el `entrega.destino` del encargo):

```
entregas/<vídeo>/
  entrega.json
  <vídeo>.mp4               MP4 1080p30 H.264 + AAC, faststart
  <vídeo>.vtt               subtítulos
  <vídeo>.capitulos.json    capítulos (uno por bloque)
  <vídeo>.capitulos.vtt
  <vídeo>.informe.md        lo que no cuadró
  <vídeo>.plan.json         el plan del montador (con su verificación)
  v1/, v2/…                 entregas anteriores, enteras
```

`entrega.json`:

```json
{
  "video": "ej-hola",
  "estado": "ok",
  "ficheros": {
    "mp4": "ej-hola.mp4", "vtt": "ej-hola.vtt",
    "capitulos_json": "ej-hola.capitulos.json", "capitulos_vtt": "ej-hola.capitulos.vtt",
    "informe_md": "ej-hola.informe.md", "plan": "ej-hola.plan.json"
  },
  "duracion_s": 42.0,
  "avisos": [],
  "anterior": "v1",
  "fecha": "2026-12-09T10:00:00.000Z"
}
```

- Las rutas de `ficheros` son relativas a la carpeta de la entrega; `null` si ese fichero no se pudo entregar.
- `estado`: **`ok`** si la verificación del plan da 0 errores y 0 avisos, el plan no trae avisos, no hay tramos de
  clip a más de ×2 fuera de las esperas (`clip.acelerar` de la pieza), el MP4 dura lo que dice el plan (±1 s) y no hay
  pendientes en el LEEME de los clips; **`revisar`** si hay cualquiera de esas cosas (están en `avisos` y en el
  informe); **`fallo`** si falta el MP4.
- `anterior`: dónde ha quedado la entrega que había (solo si había). `fecha`: cuándo se entregó.

La escribe `node bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida-del-montador>`: mueve la
entrega anterior a `vN/`, copia de la salida del montador el MP4 (`<vídeo>.web.mp4` si existe, si no `<vídeo>.mp4`),
`.vtt`, capítulos y plan, escribe el informe (verificación del plan, avisos, tramos rápidos, pendientes de
`recursos/<vídeo>/LEEME.md` y, con `--notas`, lo que añada quien produce) y `entrega.json`. Sale con 0 si hay entrega
(`ok` o `revisar`) y con 1 si es un `fallo`.
