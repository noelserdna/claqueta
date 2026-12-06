# Procesador de Claqueta

Servicio que vigila una cola de tomas y, por cada una, escribe su `tiempos.json`
(ver [`docs/CONTRATO.md`](../docs/CONTRATO.md), secciones 3 y 6):

1. **Transcribe** la voz con un ASR (faster-whisper, `large-v3-turbo`, int8, en CPU).
2. **Compara** lo dicho con el guion (`toma.json.texto`) **por contenido**: qué parte de lo dicho corresponde a cada frase, qué frases no se dijeron, improvisaciones y posibles tropiezos (notas) y un veredicto informativo `ok` / `revisar` / `falsa`. Además, WER y diff palabra a palabra (dato).
3. **Alinea lo dicho** (la transcripción, no el guion) con el audio (wav2vec2 + CTC) → inicio y fin de cada palabra dicha y de cada frase.
4. Detecta **silencios** e inicio/fin de la voz (Silero VAD).

Todo en CPU, sin GPU y sin compilar nada. Idioma: español.

```
cola/
  entrada/<vídeo>/toma-07-intento-2/{voz-16k.wav, toma.json}   ← la deja el prompter
  hecho/<vídeo>/toma-07-intento-2/tiempos.json                 ← la deja el procesador
```

## Instalar (Linux / WSL2)

Hace falta [uv](https://docs.astral.sh/uv/) (instala él solo el Python 3.12 que usa el proyecto). No hace falta `sudo`, ni ffmpeg, ni compilador.

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh      # si no tienes uv
cd ~/claqueta/procesador
uv sync                                              # ~1,3 GB (PyTorch solo-CPU)
uv run claqueta-procesador descargar-modelos         # ~3,9 GB, a ~/claqueta/modelos
uv run pytest                                        # opcional: pruebas de normalización, diff y veredicto
```

## Arrancar

```bash
uv run claqueta-procesador vigilar --cola ~/claqueta/cola
```

Carga los modelos (unos 7 s) y se queda mirando `cola/entrada/`. Con `--log fichero` escribe además un log rotativo. `Ctrl-C` o `SIGTERM`: termina la toma en curso y sale.

### Como servicio (systemd de usuario)

Si `systemctl --user status` funciona (en WSL2: `systemd=true` en `/etc/wsl.conf`):

```bash
systemctl --user enable --now ~/claqueta/procesador/servicio/claqueta-procesador.service
loginctl enable-linger "$USER"      # para que siga arrancado sin sesión abierta (si no lo está ya)
```

| | |
|---|---|
| Estado | `systemctl --user status claqueta-procesador` |
| Log | `tail -f ~/claqueta/procesador.log` |
| Parar | `systemctl --user stop claqueta-procesador` |
| Arrancar / reiniciar | `systemctl --user start claqueta-procesador` · `… restart …` |
| Quitar del arranque | `systemctl --user disable --now claqueta-procesador` |

El servicio va con prioridad baja (`Nice=10`) y un tope de 6 núcleos (`CPUQuota=600%`). Las rutas del `.service` suponen `~/claqueta/procesador` y `~/claqueta/cola`.

### Sin systemd

```bash
./arrancar.sh [carpeta-de-la-cola]   # nohup; log en ~/claqueta/procesador.log, PID en ~/claqueta/procesador.pid
./parar.sh
```

## Transcribir en otras máquinas (Colab, otro PC con GPU)

Con `[colab] transcribir = "colab" | "ssh" | "todo"` en `config.toml` (o el fichero `cola/.transcribir`, que
escribe `./claqueta transcribir …` desde el Mac) las tomas se reparten, **en paralelo**, entre este PC y
trabajadores remotos que hacen la misma cadena con el mismo código: VM de Google Colab con GPU T4 (ASR en
float16) y los PC con `asr` del fichero `~/claqueta/trabajadores.json` (por SSH, `claqueta-procesador servir`).
Se piden solos al llegar tomas, se sueltan solos tras `ocioso_s` sin trabajo y, si fallan, la toma se hace aquí.
Todo en [`docs/COLAB.md`](../docs/COLAB.md).

```bash
uv run claqueta-procesador colab estado          # sesiones vivas y saldo
uv run claqueta-procesador colab parar           # suelta todas las VM de Claqueta
uv run claqueta-procesador colab probar carpeta/ [--local]   # mide una toma en una T4 (y en local)
```

## Probar una toma a mano

```bash
uv run claqueta-procesador procesar-una carpeta/con/voz-16k.wav+toma.json [--salida otra/carpeta]
uv run claqueta-procesador transcribir audio.wav      # solo ASR: palabras con sus tiempos, en JSON
```

`procesar-una` escribe `tiempos.json` e imprime un resumen (veredicto, WER, tiempos de frase, diff).

## Cómo funciona la cola

- Una carpeta de `entrada/` está **lista** cuando tiene `voz-16k.wav` (o `voz.wav`) y `toma.json`, no quedan temporales (`*.tmp` o los `.fichero.XXXXXX` de rsync) y lleva 2 s sin cambiar.
- Se **reclama** moviéndola a `procesando/` con un renombrado atómico. `tiempos.json` se escribe como `.tmp` y se renombra.
- Al acabar, la entrada pasa a `archivo/` (o se borra con `conservar_entrada = false`). Si hay un error, a `fallidas/`, y en `hecho/…/` queda un `error.json` con el motivo en vez de `tiempos.json`.
- Si el prompter vuelve a subir **la misma entrega** (mismo audio y misma ficha) se ignora: su sha256 está en `.huellas/`. Para **reprocesar** una toma, borra su `hecho/<vídeo>/<toma>/tiempos.json` y vuelve a dejarla en `entrada/`.
- Solo puede haber un procesador por cola (`.procesador.lock`). Lo que quedase en `procesando/` tras un corte vuelve a `entrada/` al arrancar.
- Las tomas se procesan por orden de llegada: de una en una en local; en paralelo si hay trabajadores remotos (ver arriba).

## Comparación y veredicto

Antes de comparar se normalizan guion y transcripción: minúsculas, sin puntuación, sin tildes, números y porcentajes con letras (`3` → `tres`, `50%` → `cincuenta por ciento`, `1ª` → `primera`), `node.js` → `node punto js`. Las MAYÚSCULAS de énfasis del guion desaparecen aquí. También cuentan como iguales `un`/`una`/`uno` y las palabras pegadas o separadas (`GitLab` ≈ `git lab`).

- **WER** = (sustituciones + omisiones + inserciones) / palabras del guion.
- **diff**: una entrada por palabra distinta: `sub` (se dijo otra), `omi` (no se dijo), `ins` (se dijo de más), con el segundo `t` en que ocurre.
- Esto es solo un dato: el presentador improvisa a propósito y el WER lo castiga (pasa de 1 si añade frases).

### Por contenido (`contenido.py`), lo que manda

Lo que el presentador marca como bueno (→) **es bueno**: el veredicto **nunca descarta un trozo ni frena el montaje**;
solo informa. Decir el guion con otras palabras o añadir frases es lo normal y da `ok`.

- Se casan guion y dicho por las **palabras de contenido** (sin artículos, preposiciones ni muletillas), con
  tolerancia: misma raíz o errata del ASR (`fijaos` ≈ `fijaros`, `cambian` ≈ `cambia`). Cambiar una palabra por
  otra que no se parece cuesta más que dos huecos: lo improvisado queda como «de más», no como «cambiado».
- Cada palabra dicha se **asigna a una frase del guion**: lo que va entre dos frases se parte tras el último punto
  (lo de antes, añadido de la primera; lo de después, entrada de la segunda) o, sin punto, en la pausa más larga.
- Una frase **se dijo** si se oye al menos un tercio de su contenido o dos de sus palabras de contenido.
- **Posible tropiezo**: un trozo de 2-4 palabras (con alguna de contenido) que se repite a menos de 4 palabras,
  sin punto entre medias («va a vivir todo nuestro, vamos a vivir…»). Solo nota.
- **Veredicto** (umbrales en `config.toml`, `[veredicto]`):
  - `falsa`: sin voz (fallo técnico) o no se dijo más del 60 % del contenido (`falta_falsa`);
  - `revisar`: no se dijo más de un tercio del contenido (`falta_revisar`);
  - `ok`: lo demás, con otras palabras, añadidos o posibles tropiezos (van en `notas`).
- En `tiempos.json` (además del contrato): `notas` (para personas: «frase 3 con otras palabras en 0:12,3: «…»»,
  «posible tropiezo en 0:12,8: «…»»), `falta`, `improvisaciones`, `tropiezos` y `dicho` (cada palabra dicha con sus
  tiempos y la frase del guion a la que va). Cada frase lleva su `dicho`; una frase no dicha lleva `omitida: true`
  y un instante (`inicio == fin`) en el sitio equivalente (donde empieza la siguiente dicha).

## Vocabulario del curso

`vocabulario.txt`, una entrada por línea:

```
Claude Code = cloud code, clod code @ clod coud
MCP = eme ce pe, emecepé @ eme ce pe
harness = harnes, jarnes
```

- El **término** se pasa al ASR como pista (`hotwords`), para que escriba «Claude» y no «Cloud».
- Las **variantes** (tras `=`) cuentan como el término al comparar: «cloud code» ≈ «claude code».
- La **pronunciación** (tras `@`, opcional) es cómo suena escrito «a la española»; la usa el alineador para situar mejor siglas y palabras inglesas.

Whisper admite unas 200 «tokens» de pista: mejor no pasar de 60-80 términos. Tras cambiar el fichero, reinicia el servicio.

## Alineación

Se alinea **lo dicho** (la transcripción del ASR, normalizada y con la pronunciación del vocabulario) con el audio con `jonatasgrosman/wav2vec2-large-xlsr-53-spanish` (Apache-2.0, el mismo modelo que usa WhisperX para español) y un Viterbi CTC escrito con numpy (`alinear.py`). Resolución: 20 ms. Como se alinea lo que se dijo y no el guion, improvisar no descoloca los tiempos. Las palabras del guion toman el tiempo de la palabra dicha con la que casan (las demás se reparten dentro de su frase).

## `tiempos.json`

Sigue el contrato §6. Además lleva campos de diagnóstico que el resto de piezas puede ignorar: `transcripcion` (lo que oyó el ASR), `frases_omitidas`, `frases_asr` (dónde sitúa el ASR cada frase), `avisos` y `proceso` (segundos por etapa).

`duracion_s` es la duración real del audio recibido.

## Configuración

`config.toml` (se busca en `--config`, `$CLAQUETA_CONFIG`, la carpeta actual y la del proyecto): modelo de ASR, modelo del alineador, hilos, umbrales del veredicto y del VAD, tiempos de la cola y carpeta de modelos (`modelos`, por defecto `~/claqueta/modelos`; vacío = caché de Hugging Face).

## Velocidad y memoria (medido)

PC de pruebas: Intel i7-7700T (4 núcleos / 8 hilos, 35 W), WSL2 con 15 GB, sin GPU. Tomas de 22-28 s en español:

| Etapa | Segundos de proceso por segundo de audio |
|---|---|
| ASR (`large-v3-turbo`, int8, beam 5) | 0,45 – 0,60 |
| Alineación (wav2vec2 large) | 0,25 – 0,30 |
| VAD | < 0,01 |
| **Total** | **0,7 – 0,9** (una toma de 30 s tarda unos 20-25 s) |

- **Hilos**: en esa CPU 4 hilos (los núcleos físicos) van más rápido que 6 u 8 (ASR: ×0,45 frente a ×0,56 y ×0,60). Por eso `hilos = 4`.
- `beam_size = 1` ahorra un ~12 % del ASR.
- **RAM**: unos 2,1 GB con los dos modelos cargados (pico 2,3 GB). Arranque: ~7 s.
- Disco: 1,3 GB de entorno + 3,9 GB de modelos.

## Estructura

```
claqueta_procesador/
  cli.py          órdenes: vigilar, procesar-una, transcribir, descargar-modelos, servir, colab
  cola.py         entrada/ → procesando/ → hecho/ (renombrado atómico, duplicados, errores)
  procesar.py     la cadena completa de una toma → tiempos.json
  asr.py          faster-whisper
  comparar.py     distancia de edición, diff y WER (dato)
  contenido.py    casado por contenido, frases dichas, improvisaciones, tropiezos y veredicto
  normalizar.py   texto en español → palabras habladas
  vocabulario.py  vocabulario.txt: pistas, equivalencias y pronunciaciones
  alinear.py      wav2vec2 + Viterbi CTC
  vad.py          Silero VAD (el modelo ONNX que trae faster-whisper)
  trabajadores.py trabajadores remotos (SSH y base común), «servir» y el reparto de tomas en paralelo
  colab.py        VM de Google Colab con GPU: el CLI `colab`, preparar la VM y una toma por `colab exec`
tests/            pytest: normalización, diff, veredicto, Viterbi
servicio/         unidad de systemd de usuario
```

## Licencias de lo que usa

faster-whisper (MIT), Whisper large-v3-turbo (MIT), wav2vec2-large-xlsr-53-spanish (Apache-2.0), Silero VAD (MIT), PyTorch (BSD), transformers (Apache-2.0).
