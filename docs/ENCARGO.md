# El encargo: qué se pide y qué se devuelve

Un **encargo** es lo que alguien (una persona, otra sesión de Claude, un agente que coordina) entrega para que Claqueta
produzca uno o varios vídeos sin preguntar nada: el contenido, lo que hay que hacer en pantalla, de dónde sale la voz,
cómo se prepara el entorno, qué no puede verse y qué hay que devolver.

Hay **una sola forma** de hacerlo:

> Un encargo es una **carpeta de proyecto de Claqueta** (`docs/CONTRATO.md` §1) con un fichero **`encargo.json`** en su raíz.
> Lo de cada vídeo y de cada toma (frases, plano, acciones, comprobaciones) va en su **hoja de montaje**
> `montaje/<vídeo>.json`; `encargo.json` lleva lo que vale para el vídeo entero o para todos.

Antes de hacer nada, se comprueba:

```bash
node bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] [--json]
```

Sale con 0 si el encargo vale (puede traer avisos), 1 si hay errores y 2 si la orden está mal escrita. Con `--json`
devuelve `{ok, errores, avisos, videos, problemas: [{nivel, video, toma, campo, mensaje}]}`. Las skills
`claqueta-grabar-pantallas` y `claqueta-producir` empiezan siempre por aquí y no hacen nada si hay errores: devuelven
la lista a quien encarga. `node bin/claqueta-encargo.mjs plantilla` escribe la plantilla
([`skills/claqueta-producir/plantilla-encargo.json`](../skills/claqueta-producir/plantilla-encargo.json)).

Si lo que llega es un **paquete** (guion, voces y poco más, de un vídeo sin presentador: `docs/PAQUETE.md`), no hace
falta escribir nada de esto a mano: `node bin/claqueta-encargo.mjs importar <paquete> <proyecto>` crea el guion, las
voces, la hoja y la entrada del encargo, y `node bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida>`
deja el resultado con su `entrega.json`. Ver [`docs/PAQUETE.md`](PAQUETE.md).

## 1. La carpeta

```
mi-curso/
  encargo.json                 obligatorio: este documento
  montaje/<vídeo>.json         obligatorio: hoja de montaje, una por vídeo del encargo
  prompter/<vídeo>.txt         obligatorio si la voz la graba el presentador; si no, recomendado
  hojas-grabacion/<vídeo>.md   opcional: preparación y toma a toma en texto libre (la lee quien graba)
  voz/…                        con voz existente: los audios que cita la hoja
  tomas/<vídeo>/…              con voz existente, otra opción: tomas ya preparadas solo con voz
  tema.json, regiones/, recursos/   opcionales (docs/MONTAJE.md)
```

## 2. `encargo.json`

Las claves que empiezan por `_` se ignoran (notas para quien lo rellena). Todo lo que no es `videos`, `version` ni
`titulo` vale para todos los vídeos; `videos.<vídeo>` lo cambia para uno. `entorno`, `privacidad` y `entrega` se mezclan
clave a clave (y, dentro del entorno, `ventana`, `letra`, `codigo` y `claude_code`, también); lo demás se sustituye.
En textos, `{video}` se cambia por el nombre del vídeo.

| Campo | ¿Obligatorio? | Por defecto | Qué es |
|---|---|---|---|
| `version` | no | `1` | Versión de este formato. |
| `titulo` | no | — | Para los informes. |
| `videos` | **sí** | — | Objeto: una clave por vídeo (el nombre de su hoja sin `.json`), con `{}` o lo que cambia para ese vídeo. |
| `presentador` | no | `true` | `false`: vídeo sin presentador (todo en el plano `sin_presentador`). Tiene que coincidir con `presentador` de la hoja; con `false`, la hoja debe decirlo (el montador lo lee de ahí). |
| `voz` | no | `"presentador"` | De dónde sale la voz. `"presentador"`: la graba él con el prompter. `"existente"`: ya está; cada toma la trae por `voz_existente` de la hoja (patrón con `{nn}`/`{n}`, `docs/CONTRATO.md` §2) o como toma preparada a mano solo con voz en `<tomas>/<vídeo>/toma-NN/intento-K/{voz.wav,toma.json}`. |
| `tomas` | no | `"tomas"` | Carpeta (relativa al proyecto o absoluta) de las tomas preparadas a mano. |
| `entorno` | **sí si hay tomas de pantalla que grabar** | ver abajo | Cómo se deja el ordenador para grabar. |
| `privacidad` | no | listas vacías | Lo que no puede salir en pantalla, además de lo que nunca sale (abajo). |
| `entrega` | no | ver abajo | Qué se devuelve y dónde. |

### `entorno`

| Campo | ¿Obligatorio? | Por defecto | Qué es |
|---|---|---|---|
| `sistema` | no | `"macos"` | `"macos"` o `"windows"`. Windows necesita la máquina que describa la configuración local (§5). |
| `codigo.origen` | **sí** | — | De dónde sale lo que se enseña: un `.zip`, un repositorio (URL o ruta) o una carpeta. Ruta relativa al proyecto, absoluta o con `~`. |
| `codigo.tipo` | no | se deduce | `zip`, `repo` o `carpeta`. |
| `codigo.ref` | no | rama por defecto | Etiqueta, rama o commit del repo. Recomendado: si el repo cambia después de grabar, hay que regrabar. |
| `codigo.carpeta_trabajo` | no | `~/grabacion-{video}` | Dónde se descomprime o clona. Que la ruta no enseñe nada personal. El original no se toca nunca. |
| `preparar` | **sí** | — | Órdenes, en orden, que dejan el proyecto listo dentro de la carpeta de trabajo (`npm ci`, `cp .env.example .env`…). Al menos una. |
| `reiniciar` | no | `[]` | Órdenes para volver al estado de partida entre tomas o al repetir una. |
| `servidores` | no | `[]` | `[{nombre, orden, puerto?, listo?}]`: lo que tiene que estar en marcha. `listo` es el texto de su salida que dice que ya escucha (si no, se espera al `puerto`). |
| `claude_code` | no | `null` (no se usa) | `{argumentos[], permitidas[], prohibidas[], mcp_config?}`: cómo se arranca Claude Code para la demo (siempre con un perfil limpio; ver la skill). `permitidas` van a `--allowedTools`, `prohibidas` a `--disallowedTools`. |
| `ventana` | no | `{app:"Code", ancho:1600, alto:900}` | La ventana que se graba (una por clip), en puntos. 16:9. |
| `letra` | no | `{editor_pt:18, terminal_pt:18}` | Tamaño mínimo de letra. Por debajo de 16 no se lee en el vídeo. |
| `navegador` | no | — | `{zoom: 125}` si hay web. |
| `notas` | no | — | Lo que no cabe en los campos (paneles, pestañas abiertas al empezar). |

### `privacidad`

| Campo | Por defecto | Qué es |
|---|---|---|
| `tapar` | `[]` | Lo que puede salir pero se tapa en el montaje (el LEEME de los clips da su región). |
| `no_mostrar` | `[]` | Lo que no puede salir nunca (se evita al grabar). |

**Siempre**, aunque no se diga: contraseñas, claves y tokens; correos y nombres personales; el usuario del sistema en
rutas y prompts; otros proyectos, historiales y conversaciones; datos de la cuenta (plan, organización, IDs de sesión);
notificaciones.

### `entrega`

| Campo | Por defecto | Qué es |
|---|---|---|
| `destino` | `entregas/{video}` | Carpeta (relativa al proyecto o absoluta) donde se deja lo producido. |
| `formatos` | `["mp4_web","vtt","capitulos","informe"]` | De `mp4_web` (MP4 1080p30, H.264, AAC, faststart), `vtt` (subtítulos), `capitulos` (`.capitulos.json` y `.capitulos.vtt`), `informe` (`<vídeo>.informe.md`: lo que no cuadró), `clips` (los `.mov` de pantalla) y `leeme` (el LEEME de los clips). |

## 3. Lo de cada toma, en la hoja

La hoja de montaje es la de siempre (`docs/MONTAJE.md` §1). El encargo usa estos campos de cada toma:

| Campo | ¿Obligatorio? | Qué es |
|---|---|---|
| `n`, `plano`, `texto` | **sí** | Como en `docs/MONTAJE.md`. Las frases de `texto` tienen que ser las mismas que las del prompter (si lo hay). |
| `acciones` | sí en tomas de pantalla (si falta, aviso) | Lo que se hace en pantalla, anclado a la frase **tras** la que ocurre (`tras_frase`, literal; `null` = al empezar la toma). Dos formatos, mezclables: **texto libre** `{tras_frase, accion: "teclear" \| "hacer", detalle}` o **estructurado** `{tras_frase, tipo, …}` con los tipos de [`skills/claqueta-grabar-pantallas/acciones.md`](../skills/claqueta-grabar-pantallas/acciones.md). |
| `comprobaciones` | no (si falta en una toma de pantalla, aviso) | Lo que tiene que verse para dar la toma por buena, en frases que se puedan comprobar mirando un fotograma: «en pantalla aparece `TCK-88214`», «la terminal acaba sin errores». Si está, no puede estar vacía. |
| `grabar_pantalla` | no | `false`: la toma no necesita grabación de pantalla. |
| `voz_existente` | no | Cambia el patrón de voz de la hoja para esa toma (`null`: esa la graba el presentador). |

## 4. Qué comprueba el validador

Errores (no se produce nada): falta `encargo.json`, `videos` o la hoja de un vídeo; JSON roto; `presentador` que no
cuadra entre encargo y hoja; frases del guion que no están en la hoja o al revés; voces que no existen; acciones o
piezas ancladas a una frase que no es de la toma; acciones sin `accion`/`tipo`, con un tipo desconocido o sin sus
campos; `comprobaciones` vacías; entorno sin `codigo.origen` (o que no existe), sin `preparar`, con un sistema
desconocido o servidores sin orden; formatos de entrega desconocidos.

Avisos (se produce, pero conviene mirarlo): tomas de pantalla sin acciones o sin comprobaciones, repo sin `ref`,
servidores sin forma de saber que están listos, ventana que no es 16:9, letra pequeña, Windows, planos distintos entre
guion y hoja, formato del prompter.

## 5. Lo que no va en el encargo

Lo que depende de la máquina que graba (dónde está el grabador compilado, el perfil limpio de Claude Code, el PC de la
cola, la máquina Windows) no va en el encargo: va en la configuración local de quien produce,
`~/.claqueta/skills-local.md`, que leen las skills.

## 6. Ejemplo mínimo completo

`mi-curso/encargo.json`:

```json
{
  "version": 1,
  "videos": { "01-hola": {} },
  "presentador": false,
  "voz": "existente",
  "entorno": {
    "codigo": { "tipo": "zip", "origen": "descargas/hola.zip" },
    "preparar": ["npm ci"],
    "ventana": { "app": "Code", "ancho": 1600, "alto": 900 }
  },
  "entrega": { "destino": "entregas/{video}" }
}
```

`mi-curso/montaje/01-hola.json`:

```json
{
  "codigo": "01",
  "titulo": "Hola",
  "presentador": false,
  "voz_existente": "voz/01/toma-{nn}.mp3",
  "tomas": [
    {
      "n": 1,
      "bloque": "Primera prueba",
      "plano": "demo",
      "texto": ["Ejecutamos las pruebas del proyecto.", "Y las tres pasan."],
      "acciones": [
        { "tras_frase": null, "tipo": "teclear", "texto": "npm test", "donde": "terminal" },
        { "tras_frase": "Ejecutamos las pruebas del proyecto.", "tipo": "esperar", "hasta": "pass 3" },
        { "tras_frase": "Y las tres pasan.", "tipo": "senalar", "texto": "pass 3" }
      ],
      "comprobaciones": ["la terminal enseña «pass 3» y «fail 0»"]
    }
  ]
}
```

Con `mi-curso/voz/01/toma-01.mp3`, `mi-curso/descargas/hola.zip` y, si se quiere, `mi-curso/prompter/01-hola.txt`:

```
=== TOMA 1 · Primera prueba · demo ===
>> teclear: npm test
Ejecutamos las pruebas del proyecto.
Y las tres pasan.
```
