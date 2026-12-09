# Más máquinas: Google Colab y otros PC

Claqueta puede usar, además del PC de la cola, **otros PC de casa** (por SSH) y **máquinas de Google Colab**
para ir más rápido en dos sitios:

- **Transcribir** (procesador): las tomas se reparten en paralelo entre el PC, un PC con GPU y una VM de Colab
  con GPU T4. Misma cadena, mismo código y mismos modelos; en GPU, el ASR va en float16 (T4) o int8 (GTX 1060).
- **Renderizar** (montador): `claqueta-render-repartido` parte el vídeo en tramos de fotogramas y los renderiza a
  la vez en el PC, en los otros PC y en varias VM de Colab; luego los une sin recodificar.

Si algo de fuera falla, lo hace el PC solo: nunca se pierde una toma ni un render por Colab.

## Piezas

| Dónde | Qué |
|---|---|
| PC de la cola (`pc1`) | orquesta: procesador (servicio) y render. El CLI de Colab está en `~/claqueta/herramientas/bin/colab` |
| `~/claqueta/.colab/` (en ese PC) | `credenciales.json` (OAuth de la cuenta de Colab, modo 600), `id_ed25519` (clave para `colab ssh`), `sesiones.json` |
| `~/claqueta/trabajadores.json` | los otros PC (SSH) y ajustes de Colab para el render. Ejemplo: [`trabajadores.ejemplo.json`](../trabajadores.ejemplo.json). Ninguna dirección va en el código |
| `~/claqueta/.trabajadores/id_ed25519` | clave con la que el PC de la cola entra en los otros PC |
| otro PC (`~/claqueta` en su WSL) | `procesador/` (con `.venv` y `modelos/`) para transcribir; `render-trabajador/` (Remotion y Chrome, se instala solo) para renderizar |

## Transcribir fuera

### Activar y desactivar

Desde el Mac:

```bash
./claqueta transcribir todo     # PC + PC con GPU + Colab T4, en paralelo
./claqueta transcribir ssh      # PC + PC con GPU (no gasta unidades)
./claqueta transcribir colab    # PC + Colab T4
./claqueta transcribir local    # solo el PC (como antes)
./claqueta transcribir          # ¿cómo está?
```

Escribe `~/claqueta/cola/.transcribir` en el PC; el procesador lo mira en cada vuelta (no hace falta
reiniciarlo). Si no existe, manda `[colab] transcribir` de `procesador/config.toml` (por defecto `local`).
`transcribir = "todo"` en `~/.claqueta.toml` lo aplica cada vez que arranca Claqueta.

### Cómo va

- Al llegar tomas se piden los trabajadores **en segundo plano**; mientras arrancan, el PC sigue a lo suyo.
  El PC con GPU está listo en ~10 s; la VM de Colab, en ~1,5 min (VM, `pip install faster-whisper`, modelos
  bajados de Hugging Face y una pasada en vacío para calentar la GPU).
- Cada trabajador hace **una toma a la vez**; con varias tomas en la cola van en paralelo. Con trabajadores
  listos, la CPU del PC solo coge tomas si hay cola de sobra (si no, sería la última en acabar).
- Colab: cada toma va en **un** `colab exec`: el audio en FLAC 16 kHz (sin pérdida) y la ficha dentro del
  código; vuelve el `tiempos.json`. El PC con GPU: un proceso `claqueta-procesador servir` por SSH que se queda
  con los modelos cargados y atiende una toma por línea.
- Se **sueltan** tras `ocioso_s` (300 s) sin tomas, al parar el servicio (siempre, en `finally`) y, al
  arrancar, se sueltan las VM `claqueta-*` que hubieran quedado de un corte.
- Si un trabajador falla, su toma se hace en el PC y ese trabajador descansa `espera_tras_fallo_s` (600 s).
- En `tiempos.json`, `proceso.donde` dice dónde se hizo (`local`, `colab T4`, `pc2 (cuda, int8)`).

### Ajustes (`procesador/config.toml`, sección `[colab]`)

| Clave | Por defecto | |
|---|---|---|
| `transcribir` | `local` | `local` · `colab` · `ssh` · `todo` |
| `maquinas` | `1` | VM de Colab a la vez (la cuenta solo da **una T4 a la vez**) |
| `gpu`, `compute_type` | `T4`, `float16` | |
| `ocioso_s` | `300` | tiempo sin tomas antes de soltar |
| `espera_tras_fallo_s` | `600` | |
| `cli`, `credenciales`, `sesiones` | `~/claqueta/herramientas/bin/colab`, `~/claqueta/.colab/…` | |

Los PC por SSH salen de `[general] trabajadores` (`~/claqueta/trabajadores.json`), los que tengan `"asr"`:
`dispositivo` (`cuda`/`cpu`), `compute_type`, `alineador` (`cpu`/`cuda`), `hilos`.

## Render repartido

```bash
cd ~/claqueta/montador
node bin/claqueta-render-repartido.mjs 04-1.1.50 --proyecto ~/claqueta/proyectos/mi-proyecto \
     --tomas ~/claqueta/cola/clips --tiempos ~/claqueta/cola/hecho --salida ~/claqueta/salida/04-1.1.50.mp4
node bin/claqueta-render-repartido.mjs --ayuda
```

Admite todas las opciones de `claqueta-montar` (se le pasan tal cual a su `--solo-plan`, también `--hoja` y `--web`;
una opción que no es de ninguno de los dos es un error). Con `--web` deja lo mismo que `claqueta-montar --web`: el
`.vtt` y los capítulos junto al MP4 y, al acabar, el MP4 en H.264 1080p30, AAC mono y faststart (con el mismo código;
no con `--frames`, `--rangos` ni `--muestras`). Además:
`--usar local,ssh,colab` (o nombres), `--colab N` (VM a la vez; por defecto 3, lo que admite la cuenta),
`--sin-colab`, `--tramo N` (fotogramas por tramo), `--frames a-b` (solo un trozo, para medir),
`--trabajadores fichero.json`. El montaje automático lo usa con `claqueta-montar-listos.mjs --repartido`.

Cómo va:

1. `claqueta-montar --solo-plan` calcula el plan; se empaqueta el bundle de Remotion **una vez**.
2. Se prepara el envío: el bundle y **solo los medios que cita el plan** (no la carpeta de tomas entera).
3. **Todos los trabajadores arrancan a la vez**: el PC al instante; los otros PC reciben el envío por rsync
   (red de casa); las VM de Colab se crean, instalan Remotion y Chrome y reciben el envío por `colab ssh`.
   Las subidas a Colab van **de una en una** (comparten la subida de casa: así la primera empieza antes) y, si
   cuando le toca a una ya no quedan tramos sin repartir, no se sube.
4. Hay una **cola de tramos**: cada trabajador, en cuanto está listo, coge el siguiente. El rápido hace más
   (reparto proporcional a la velocidad real). Al final, un trabajador libre repite el tramo más atrasado de
   otro más lento si lo acabaría antes (gana el primero). Velocidades medidas en `~/claqueta/.render-velocidades.json`.
5. Cada tramo sale en **MKV**: H.264 con las mismas opciones en todas las máquinas (empieza en fotograma clave)
   y audio **PCM**. Se unen con `ffmpeg -f concat`: el vídeo **sin recodificar**; el audio, pegado muestra a
   muestra, se codifica a AAC una sola vez. Luego −16 LUFS como siempre y se comprueba el fichero con ffmpeg.
6. Al acabar (o con error o Ctrl-C), las VM de Colab **se quedan calientes** (ver abajo) y la carpeta de este
   vídeo en los otros PC se queda para el siguiente render (rsync manda solo lo cambiado; a los 3 días se borra).
   Con `--vm-fria`, como antes: VM nuevas y soltadas al acabar.

Si un trabajador falla, su tramo vuelve a la cola y él se retira; si no queda ninguno de fuera, el PC acaba
solo. Lo que no se toca: los componentes de `montador/src` (el render repartido solo usa sus funciones de
CLI: plan, carpeta pública, fuentes, normalizar).

### VM calientes (desde el 7-12-2026)

- **Se reutilizan**: si `claqueta-render-N` ya existe y responde (`colab ssh --force -- echo`), no se crea ni se
  instala nada (el guion de instalación solo comprueba). Si Colab la ha reciclado (el CLI la olvida) o no responde,
  se suelta y se crea otra; si una VM caliente falla después, se crea otra una vez; y si una VM se cae **a mitad de
  render** y quedan tramos, se monta otra y vuelve a la cola (una vez por render).
- **Caché de medios en la VM** (`/content/claqueta/cache`, con `indice.json`): cada fichero del envío lleva una
  clave (tamaño + sha1; de los grandes, del primer y último MB). Solo se sube lo que la VM no tiene. Si la caché pasa
  de 40 GB, se borra lo que el render actual no usa.
- **Quién la usa**: `~/claqueta/.colab/<vm>.ocupada` (pid). Dos renders a la vez no comparten VM: el segundo sigue
  sin ella.
- **Apagado**: `~/claqueta/.colab/calientes.json` guarda el último uso de cada una. El temporizador
  `claqueta-colab-apagar` (cada 5 min) apaga las que llevan **45 min sin trabajo** y nadie usa. Una VM de render
  que el CLI tiene y nadie anotó (un render cortado a lo bruto) empieza a contar al verla.
- **Precarga mientras se graba**: `claqueta-montar-listos --repartido`, si un vídeo tiene tomas buenas de hace menos
  de 30 min y le faltan otras, lanza `claqueta-colab-calientes encender --precargar` (cada 5 min como mucho): VM
  encendidas y con los proxies y la voz ya subidos. Cuando llega el último trozo, el render no espera subidas.
- A mano: `node bin/claqueta-colab-calientes.mjs estado | encender [--precargar <clips del vídeo>] | apagar [--todas]`.
- Coste: 3 VM high-mem calientes ≈ **0,78 CU/h** (medido). La cuenta admite **3 sesiones a la vez**: si la T4 de
  transcribir está encendida, una VM de render no arranca (el render sigue con las demás).

### Borrador de muestras (`--muestras <s>`)

Para revisar un montaje no hace falta el vídeo entero: hojas de contacto (una imagen cada 2 s), transcripción y
silencios. `--muestras 2` reparte entre todos los trabajadores **una foto cada 2 s** (`renderFrames` con
`everyNthFrame`) y **el audio entero** en tramos largos (códec WAV: recorre los fotogramas sin capturarlos), y sale
un MP4 con una imagen cada 2 s y el audio final (−16 LUFS). Medido con 1.1.50 (12:29): ver abajo. A 540p
(`--escala 0.5`) no se gana nada: lo que cuesta es leer los clips, no el tamaño de salida.

`claqueta-montar-listos` hace siempre **borrador → revisión → final**: el borrador en `salida/borradores/`, su
revisión con `claqueta-revisar.sh` (hojas, silencios y transcripción; la transcripción en la GPU de pc2) y el final
a 1080p cuando el borrador está bien: con `salida/<vídeo>.revisando`, al aparecer `salida/<vídeo>.aprobado`; sin
él, si la revisión automática sale limpia (sin avisos de verificación ni silencios de más de 1 s). Los tiempos
(último trozo bueno → borrador → revisión → final) quedan en `salida/<vídeo>.tiempos.json`.

## Costes (medidos el 6-12-2026)

Máquinas: **pc1** (i7-7700T, 8 hilos, sin GPU; WSL con 25 GB), **pc2** (i7-7700HQ, 8 hilos, 24 GB en
WSL, GTX 1060 de 3 GB), **Colab T4** (2 CPU, 13 GB, T4 de 15 GB) y **Colab high-mem** (8 CPU, 51 GB, sin GPU).
Material: las tomas de la prueba de punta a punta (vídeo 04-1.1.50: 19 tomas, 9:10, 1080p a 30 fps).

### Límites y precio de la cuenta

| | |
|---|---|
| Sesiones a la vez | **3** (la 4.ª: «Allocation refused») |
| T4 a la vez | **1** (la 2.ª se rechaza aunque haya hueco) · L4/A100/G4: sin capacidad ese día · H100: no permitida |
| T4 | **1,32 CU/h** |
| CPU high-mem | **0,26 CU/h** cada una (3 a la vez = 0,78 CU/h) |
| Saldo | 244 CU |

### Transcripción (toma de 38 s; segundos de reloj)

| Dónde | Toma entera | ASR | Alinear | Arranque |
|---|---|---|---|---|
| pc1, CPU int8 | 37,6 | 25,9 | 11,6 | 12 s (modelos) |
| pc2, GTX 1060 **int8** (float16 e int8_float16: no los admite esa GPU; alineador en CPU) | 13,7 | 3,9 | 9,7 | 9 s |
| pc2, CPU int8 | 33,8 | 23,2 | 10,6 | |
| Colab T4 float16 (ida y vuelta, con ~3 s del CLI) | **6,0** (2,9 en la VM) | 1,6 | 0,8 | ~80 s (VM + pip + modelos + calentar) |

Mismo veredicto y WER, y los mismos inicios de frase (diferencia máxima 0,00 s) en T4 y en local.
Lote de 19 tomas (553 s de audio) con `todo` (pc1 + pc2 + 1 T4; las otras dos T4, rechazadas):
**161 s**, frente a ~470 s solo con pc1. pc2 hizo 13, la T4 4 (desde que estuvo lista, a los 92 s), el PC 3.

### Render (1920×1080, CRF 18)

Un tramo de 900 fotogramas (30 s de vídeo) en cada máquina sola:

| Dónde | fps | Listo en |
|---|---|---|
| pc1 (4 pestañas) | 18,1 | 1 s |
| pc2 (6 pestañas) | 19,2 | 11 s (rsync de 168 MB por la red de casa) |
| Colab high-mem (8 pestañas) | 12,3 | 43 s (VM + Remotion + Chrome + subir 168 MB en 16 s) |

Los tres MP4 salen **idénticos byte a byte** (mismo md5): las uniones entre tramos de máquinas distintas no se notan.

Vídeo entero (16 505 fotogramas), **todos a la vez** (pc1 + pc2 + 3 VM high-mem), tramos de 826:
vídeo en **341 s**, total con plan, bundle, unión y −16 LUFS **408 s**. Solo pc1: ~910 s (estimado
con su velocidad). Reparto: pc2 6 tramos, pc1 5, cada VM 3. Comprobado: 16 505 fotogramas, duración de
vídeo y audio iguales (550,16 s), marcas de tiempo regulares en las uniones.

### Coste por vídeo (≈ 9 min)

- Render: 3 VM × ~5,5 min = 16,8 min de VM high-mem ≈ **0,07 CU**.
- Transcripción: la T4 está encendida mientras llegan tomas más 5 min; para un vídeo grabado de un tirón
  (≈ 30-40 min) ≈ **0,8 CU**; con `transcribir ssh` (pc2), 0 CU.
- Con 244 CU dan para cientos de vídeos. `./claqueta colab` enseña el saldo.

Notas: la subida de casa da ~10 MB/s con `colab ssh` (tar); los medios de un vídeo real (cámara 4K, pantalla)
pueden ser varios GB y entonces el render en Colab compensa menos: las subidas van de una en una y, si los PC
de casa acaban antes, la VM no sube nada y se suelta.

## Privacidad: qué sale de casa

- **Transcribir en Colab**: el audio de cada toma (FLAC 16 kHz mono), su ficha (`toma.json`: guion, nombre
  del vídeo) y el vocabulario. Se escriben en `/content/claqueta` de la VM.
- **Render en Colab**: el bundle de Remotion, las props del plan (textos, tiempos) y los medios que cita el
  plan: `camara.mov` (cara), `voz.wav` (voz), `pantalla.mov` y los recursos del proyecto. Andrés lo ha
  autorizado. Van por el túnel cifrado de `colab ssh` a `/content/claqueta` de la VM.
- Todo va a **la cuenta de Colab de Andrés** (la de `~/claqueta/.colab/credenciales.json`); nada a Drive ni
  a otros servicios. Los modelos los baja la VM de Hugging Face.
- **Al soltar la VM (`colab stop`) Google la destruye con su disco**: no queda nada. Con las VM calientes, los medios
  se quedan en su caché hasta que se apaga (45 min sin trabajo como mucho). Por si acaso, una VM que
  quedase viva por un corte se suelta al volver a arrancar el procesador, con `./claqueta colab parar` o sola
  por inactividad de Colab.
- Los otros PC de casa reciben lo mismo por SSH; la carpeta de cada vídeo se queda 3 días (para el siguiente render). El procesador remoto
  no guarda nada (el audio va a un temporal que se borra).
- Credenciales: el token OAuth de la cuenta está en el PC de la cola en `~/claqueta/.colab/credenciales.json`
  (modo 600). Para revocarlo: borrar ese fichero y quitar el acceso en <https://myaccount.google.com/permissions>.
  La clave `~/claqueta/.trabajadores/id_ed25519` del PC de la cola está autorizada en el otro PC solo desde la
  IP de ese PC (`from="…"` en `administrators_authorized_keys` de Windows); para quitarla, borrar esa línea.

## Preparar una máquina nueva

**Colab en el PC de la cola** (una vez):

```bash
UV_TOOL_DIR=~/claqueta/herramientas/uv-tools UV_TOOL_BIN_DIR=~/claqueta/herramientas/bin uv tool install google-colab-cli
# credenciales: el token OAuth del CLI de un equipo donde ya funcione, como «authorized_user», en
# ~/claqueta/.colab/credenciales.json (chmod 600); o `gcloud auth application-default login` con los scopes que dice `colab skill`
ssh-keygen -t ed25519 -N "" -f ~/claqueta/.colab/id_ed25519
~/claqueta/procesador/.venv/bin/claqueta-procesador colab estado
```

**Otro PC** (Linux o Windows con WSL), para transcribir:

```bash
# en su WSL: el procesador en ~/claqueta/procesador (rsync desde aquí), y
uv sync && uv pip install nvidia-cublas-cu12 'nvidia-cudnn-cu12>=9,<10'   # para la GPU NVIDIA
# los modelos: rsync de ~/claqueta/modelos desde el PC de la cola
```

Para renderizar no hace falta nada: la primera vez se instala solo en `~/claqueta/render-trabajador`
(Remotion, Chrome y, si faltan, las bibliotecas de Chrome desempaquetadas ahí mismo, sin `sudo`).
Después, añadirlo a `~/claqueta/trabajadores.json`.
