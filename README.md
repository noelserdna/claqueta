# Claqueta

**Estudio de grabación y montaje para vídeos con presentador y guion, toma a toma.**

Claqueta cubre el camino entero de un vídeo didáctico grabado con guion: lees cada toma en un teleprompter, se graba
cámara, voz y pantalla en ficheros sincronizados, otro ordenador comprueba que se dijo el guion y saca los tiempos de
cada palabra, y con eso se monta el vídeo final (presentador siempre en imagen —o, si se pide, vídeo o tramos a
pantalla completa sin presentador—, rótulos, slides, código, piezas de pantalla y subtítulos) sin abrir un editor de vídeo.

El montaje se describe en una **hoja de montaje** (JSON) por vídeo; Claqueta coloca cada pieza donde el presentador
dice de verdad la frase que la ancla, aunque haya improvisado, y avisa de lo que no encaja.

## Piezas

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| [`prompter/`](prompter/README.md) | Teleprompter web local: la toma actual, el tablero del vídeo, teclas o pedal, modo cristal. Node, sin dependencias. | Mac de grabación |
| [`grabador/`](grabador/README.md) | Programa sin ventana que graba cámara, micrófono y una ventana en ficheros separados y sincronizados. Swift (AVFoundation + ScreenCaptureKit). | Mac de grabación |
| [`procesador/`](procesador/README.md) | Cola de tomas: transcribe (faster-whisper), alinea palabra a palabra (wav2vec2), compara con el guion y da un veredicto; hace proxies ligeros de la cámara. Python. | PC de proceso (Linux/WSL2) |
| `montador/` | Monta el vídeo con Remotion a partir de la hoja de montaje, los clips y los tiempos. Render local o repartido entre varios PC y VM de Google Colab. TypeScript. | PC de proceso |
| `claqueta`, `Claqueta.command` | Lanzador de un paso en el Mac: configura, compila el grabador si hace falta, arranca el prompter y abre el navegador. | Mac de grabación |
| `ejemplo/` | Proyecto mínimo para probar sin contenido propio. | |
| `skills/`, `bin/claqueta-encargo.mjs` | Skills de Claude Code para producir sin interfaz (`claqueta-producir`, `claqueta-grabar-pantallas`: grabar las demos, montar y entregar a partir de un encargo) y el validador del encargo. | Mac de grabación |
| `encargo/`, [`docs/PAQUETE.md`](docs/PAQUETE.md) | Importar un paquete (guion + voces por toma de un vídeo sin presentador) a un proyecto y entregar lo montado con un `entrega.json` fijo: `claqueta-encargo importar` y `entregar`. | Mac de grabación |

## Requisitos

- **Mac de grabación**: macOS 14 o posterior (probado en macOS 26, Apple Silicon), Command Line Tools con Swift 6
  (`xcode-select --install`), Node 22 o posterior. Sin Swift, el prompter funciona en modo simulado.
- **PC de proceso**: Linux o Windows con WSL2, Python 3.12 con [uv](https://docs.astral.sh/uv/), Node 22, `rsync`
  y acceso SSH sin contraseña desde el Mac. Unos 6 GB de disco para dependencias y modelos.
- **GPU (opcional)**: una NVIDIA con CUDA acelera la transcripción y hace los proxies con NVENC.
- **Google Colab (opcional)**: para transcribir en una T4 y renderizar en varias VM a la vez. Gasta unidades de
  cómputo de tu cuenta; ver [`docs/COLAB.md`](docs/COLAB.md).

El Mac y el PC pueden ser la misma máquina para probar, pero el diseño es grabar en uno y procesar en otro.

## Instalación

En el **Mac**:

```bash
git clone https://github.com/noelserdna/claqueta.git
cd claqueta
./claqueta --simulado        # prueba sin cámara con el proyecto de ejemplo
```

En el **PC de proceso** (la carpeta de trabajo por convención es `~/claqueta`):

```bash
git clone https://github.com/noelserdna/claqueta.git ~/claqueta
cd ~/claqueta/procesador && uv sync && uv run claqueta-procesador descargar-modelos
cd ~/claqueta/montador && npm ci
```

Para dejar el procesador y el montaje automático como servicios de systemd de usuario, ver
[`procesador/README.md`](procesador/README.md) y [`docs/MONTAJE.md`](docs/MONTAJE.md) §8.

## Configuración

Ningún dato personal va en el código: todo se lee de ficheros fuera del repositorio (ignorados por git).

| Fichero | Dónde | Para qué | Muestra |
|---|---|---|---|
| `~/.claqueta.toml` | Mac | proyecto, carpeta de tomas, PC de proceso, puerto. `./claqueta` lo crea preguntando la primera vez. | [`.claqueta.toml.ejemplo`](.claqueta.toml.ejemplo) |
| `procesador/config.toml` | PC | modelos, umbrales del veredicto, Colab, proxies. También `$CLAQUETA_CONFIG`. | el propio fichero, comentado |
| `~/claqueta/trabajadores.json` | PC | otros PC por SSH (transcribir, renderizar, proxies) y ajustes de Colab. | [`trabajadores.ejemplo.json`](trabajadores.ejemplo.json) |
| `~/claqueta/claqueta.env` | PC | opcional: `CLAQUETA_PROYECTO=…` para el servicio de montaje automático. | |
| `~/claqueta/.colab/`, `~/claqueta/.trabajadores/` | PC | credenciales de Colab y llave SSH hacia los otros PC. **Nunca** en el repo. | |

Variables de entorno útiles: `CLAQUETA_CONFIG`, `CLAQUETA_NO_ABRIR` (Mac); `CLAQUETA_DIR`, `CLAQUETA_PROYECTO`,
`CLAQUETA_COLA`, `CLAQUETA_SALIDA`, `CLAQUETA_PROCESADOR`, `CLAQUETA_TRABAJADORES` (PC).

## Un proyecto

Un proyecto es una carpeta tuya, fuera de este repositorio:

```
mi-curso/
  prompter/01-intro.txt      guion que se lee, por tomas (=== TOMA 1 · … ===)
  montaje/01-intro.json      hoja de montaje: planos, piezas, rótulos, slides, código…
  regiones/01-intro.json     zonas de la pantalla grabada (para recortar, tapar, señalar)
  tema.json                  colores, letras y estilo de las piezas
  recursos/01-intro/         imágenes y clips que usa la hoja
```

El formato exacto está en [`docs/CONTRATO.md`](docs/CONTRATO.md) (guion, carpetas, protocolo) y
[`docs/MONTAJE.md`](docs/MONTAJE.md) (hoja de montaje, tema, regiones).

## Flujo de trabajo

1. **Grabar** (Mac). `./claqueta` abre el prompter. Cada toma se graba con su nombre; si no cabe en una pantalla del
   cristal se graba por trozos. Al marcar una toma como buena, su voz y su guion viajan por rsync a la cola del PC, y
   los clips después, en segundo plano.
2. **Transcribir y comprobar** (PC). El procesador vigila la cola, transcribe, alinea y deja `tiempos.json` con lo
   que se dijo y cuándo, y un veredicto (`ok`, `revisar`, `falsa`) que solo informa. Puede repartir las tomas con
   otros PC y Colab: `./claqueta transcribir todo`.
3. **Proxies** (PC). Cada clip de cámara recibe un `camara.proxy.mp4` (1440p, H.264, GOP corto) que el montador usa
   en lugar del 4K. Se hacen solos; para no esperar: `claqueta-procesador proxies --cola ~/claqueta/cola [vídeo…]`.
4. **Borrador** (PC). Con todas las tomas listas, `claqueta-montar-listos` (servicio con temporizador) ajusta la hoja a
   lo dicho (`claqueta-ajustar-montaje`) y renderiza un borrador de muestras: una imagen cada 2 s con el audio final.
5. **Revisión**. `claqueta-revisar.sh` saca hojas de contacto, silencios y una transcripción del vídeo montado. El
   informe `<vídeo>.ajuste.md` señala piezas que no encajan, frases no dichas y tropiezos candidatos a quitar.
6. **Render final** (PC). Con el borrador aprobado (o una revisión limpia) sale el vídeo a 1080p, a −16 LUFS (con
   `--web`, además, AAC mono con `faststart`, subtítulos `.vtt` y capítulos). A
   mano: `node bin/claqueta-montar.mjs` (un PC), `node bin/claqueta-render-repartido.mjs` (varios PC y Colab) o
   `bin/claqueta-render-fondo.sh <vídeo>` (repartido, en segundo plano).
7. **Parches**. Si hay que corregir un tramo, se renderizan solo esos rangos (`claqueta-render-repartido --rangos`)
   y `claqueta-parchear.py` los pega en el vídeo en un fotograma clave, sin recodificar el resto.

**Sin interfaz, por encargo.** Quien encarga (una persona, otra sesión, un agente) deja en la carpeta del proyecto un
`encargo.json` ([`docs/ENCARGO.md`](docs/ENCARGO.md)) y `node bin/claqueta-encargo.mjs comprobar <proyecto>` dice qué
falta. Las skills de [`skills/`](skills/) hacen el resto con Claude Code: `claqueta-grabar-pantallas` graba en el Mac
las demos de cada toma y las ancla a sus frases, y `claqueta-producir` lleva el vídeo de la voz al MP4 web con
subtítulos y capítulos. Para instalarlas: `ln -s "$PWD/skills/claqueta-"* ~/.claude/skills/`. Lo propio de cada
máquina va en `~/.claqueta/skills-local.md`, fuera del repositorio.

**Sin presentador.** Un vídeo puede ir entero sin presentador (`"presentador": false` en la hoja o en `tema.json`) o
tener tramos a pantalla completa (`"plano": "sin_presentador"`). Si la voz ya existe (generada o grabada aparte), la hoja
lo dice con `"voz_existente": "voz/a01/toma-{nn}.mp3"`: el prompter graba solo la pantalla mientras suena ese audio
(también sin interfaz, con `prompter/claqueta-grabar-voz.mjs`). Ver `docs/MONTAJE.md` §3 y `docs/CONTRATO.md` §2.

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/ENCARGO.md`](docs/ENCARGO.md) | El encargo: qué se entrega para producir sin preguntar (vídeos, voz, acciones, comprobaciones, entorno, privacidad, entrega) y cómo se comprueba. |
| [`docs/CONTRATO.md`](docs/CONTRATO.md) | Formato del guion, carpetas de tomas y trozos, ficha de cada intento, protocolo prompter ↔ grabador, cola. |
| [`docs/MONTAJE.md`](docs/MONTAJE.md) | Hoja de montaje, cálculo de la línea de tiempo, planos, tema, piezas de pantalla, regiones, montaje automático y verificación. |
| [`docs/COLAB.md`](docs/COLAB.md) | Transcribir y renderizar en otros PC y en Google Colab: activar, costes, privacidad, VM calientes y medidas. |
| [`docs/MONTAJE-origen-miseia.md`](docs/MONTAJE-origen-miseia.md) | Especificación original de los ficheros de grabación del primer proyecto que usó Claqueta. |
| [`prompter/README.md`](prompter/README.md) | Teclas, pedal, teleprompter de cristal y envío al PC. |
| [`grabador/README.md`](grabador/README.md) | Compilar, permisos de macOS, sincronía y formatos. |
| [`procesador/README.md`](procesador/README.md) | Instalar, servicio, cola, comparación con el guion, vocabulario y velocidad medida. |

## Pruebas

```bash
node --test prompter/tests/*.mjs         # prompter
node --test encargo/tests/*.mjs          # validador del encargo
cd montador && npm test                  # montador (vitest)
cd procesador && uv run pytest           # procesador
```

## Privacidad

Las tomas, los guiones y los proyectos viven en tus carpetas, fuera del repositorio. Con Colab activado, lo que sube
es el audio de cada toma y su guion (para transcribir) o los clips del vídeo (para renderizar); ver
[`docs/COLAB.md`](docs/COLAB.md).

## Licencia

[MIT](LICENSE) © 2026 Andres Leon.
