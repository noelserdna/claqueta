# Claqueta · prompter

Teleprompter que graba **una toma cada vez**. Es un servidor local en Node (≥ 22) sin dependencias y una página web sin build. El formato de los guiones, de las carpetas y del diálogo con el grabador está en [`docs/CONTRATO.md`](../docs/CONTRATO.md).

## Arrancar

Lo normal es el lanzador de la raíz, que lo hace todo (configuración, compilar el grabador, servidor y navegador):

```sh
./claqueta            # o doble clic en Claqueta.command
```

La primera vez pregunta la carpeta del proyecto, la de las tomas y el PC que procesa, y lo guarda en `~/.claqueta.toml` (si existe `claqueta.config.json` en la raíz del repo, manda ese). Claves: `proyecto`, `tomas`, `pc`, `compartida`, `puerto`, `grabador`. Si Claqueta ya está en marcha, solo abre el navegador.

A mano:

```sh
node prompter/servidor.mjs --proyecto <carpeta> --tomas <carpeta> \
     [--pc <destino rsync>] [--compartida <carpeta>] [--grabador <ejecutable>] \
     [--puerto 4700] [--simulado] [--red]
```

| Opción | Para qué |
|---|---|
| `--proyecto` | Carpeta con `prompter/*.txt` (un fichero por vídeo). Solo se lee. Si hay `montaje/<vídeo>.json` con `titulo`, se muestra en la lista. |
| `--tomas` | Donde se dejan las grabaciones: `<vídeo>/toma-NN/intento-K/` y `claqueta.config.json`. |
| `--pc` | PC que procesa, como destino de rsync sobre SSH: `usuario@host:~/claqueta/cola` (o un alias de `~/.ssh/config`). Usa `~/…` o una ruta absoluta: una ruta relativa depende de dónde aterrice la sesión SSH. La conexión debe funcionar sin contraseña (clave SSH). |
| `--compartida` | Carpeta local de la cola. Por defecto, con `--pc`, `<tomas>/_compartida`. Sin `--pc` se puede compartir con otro sistema (Syncthing, disco de red). |
| `--grabador` | Ruta al ejecutable del grabador. Por defecto, `../grabador/.build/release/claqueta-grabador`. |
| `--simulado` | Sin grabador real: se simulan los sucesos y los `.mov` son relleno. Si no hay grabador, se arranca así y se avisa en pantalla. |
| `--red` | Escucha también en la red local (por defecto solo en `127.0.0.1`). |

Para probar sin contenido propio: `./claqueta --simulado` con el proyecto `ejemplo`.

## Grabar sin tocar ajustes

- **Cámara y micrófono**: los que el sistema marca por defecto, salvo que se elijan otros en Ajustes (A).
- **Ventana**: en la primera toma de plano `pantalla` o `demo` sale una lista (aplicación + título); se elige con ↑ ↓ e Intro y se recuerda por aplicación y título. Si esa ventana ya no existe, vuelve a preguntar. W la cambia cuando se quiera.
- **Qué se graba**: plano `cámara` → cámara y voz; `pantalla` → ventana y voz (y la cámara, si hay: decide el montador); `demo` → cámara, ventana y voz.
- **Voz existente** (`"voz_existente"` en la hoja de montaje, ver [`docs/CONTRATO.md`](../docs/CONTRATO.md) §2): no se pide micro ni cámara; se graba la pantalla (y la cámara, si hay y el vídeo tiene presentador). Al empezar a grabar, la página reproduce el audio de la toma (por los cascos) y manda al servidor el instante real en que empezó a sonar; Esc o parar lo cortan. Al parar, el audio se convierte en `voz.wav` con su desfase y sigue el camino de siempre (`voz-16k.wav` a la cola). En un vídeo con `"presentador": false` también se graba la pantalla en las tomas de plano `cámara`.

### Sin interfaz: `claqueta-grabar-voz`

Con el prompter en marcha (`./claqueta` o `node prompter/servidor.mjs …`), un agente o un script graba una toma con voz existente sin tocar la página:

```sh
node prompter/claqueta-grabar-voz.mjs <vídeo> <toma> [--puerto 4700] [--reproduccion servidor|ninguna] \
     [--ventana <app>] [--buena] [--margen 0.5] [--duracion <s>]
```

Entra en la toma, elige la ventana de esa app si no hay una recordada, graba, deja sonar la voz entera (lo que dura según `ffprobe`, más `--margen`), para y, con `--buena`, la marca buena (y la encola). Escribe la ficha (`toma.json`) en la salida; sale con código 1 y un mensaje si algo falla. Es lo mismo que hace la página, por la API de abajo.

## Teclas

| Tecla | Acción |
|---|---|
| Espacio | grabar / parar (durante la cuenta atrás, la cancela) |
| → o B | buena y siguiente: el trozo siguiente o, si era el último, la toma siguiente (si se está grabando, para antes) |
| ← o R | repetir ese trozo: descarta el intento y prepara el siguiente |
| ↑ / ↓ | trozo o toma anterior / siguiente sin grabar (si no cabe en la ventana, antes pasa de página) |
| F | modo prompter a pantalla completa (para el cristal) |
| E | espejo (solo el texto) |
| M | ocultar o mostrar el medidor del micro (el aviso de «sin señal» sale igual) |
| K | ocultar o mostrar la miniatura de la cámara |
| + / − | tamaño de letra |
| C | copiar el siguiente `>> teclear:` de la pantalla |
| V | volver a una toma con nota del PC (sugerencia: lo marcado como bueno ya vale) |
| W | elegir la ventana que se graba |
| T | tablero del vídeo (↑ ↓ e Intro para saltar a una toma; S enviar clips; L liberar espacio; N reenviar al PC) |
| A | ajustes |
| Esc | cerrar el panel abierto / volver a la lista de vídeos |
| Intro | abrir el vídeo elegido; con un error en pantalla, reintentar |

El tamaño de letra, el espejo, el modo y si se ven el medidor y la miniatura se recuerdan en el navegador. Los ajustes de grabación, en `<tomas>/claqueta.config.json`.

## Trozos: una pantalla cada vez

Una toma que no cabe entera en una pantalla del cristal se graba **por trozos** que sí caben ([contrato §1b](../docs/CONTRATO.md)). Cada trozo se graba como una unidad: Espacio graba o para, → lo da por bueno y pasa al siguiente trozo, ← repite ese trozo. La franja dice «toma N/M · trozo k/K · intento i»; la toma es «buena» cuando lo son todos sus trozos (mientras, en el tablero, «a medias · 2/3 trozos»). Las tomas que caben son un solo trozo y van como siempre.

- Se corta entre párrafos y, si no queda otra, entre frases; nunca a mitad de frase. Los trozos salen parejos.
- Se mide con la columna del modo F en el cristal de 1024×600 (1000 px de ancho, todo el alto bajo la franja; letra semi-condensada e interlineado justo) y la letra elegida (+ −), nunca por debajo de 40 px: no se encoge la letra para meter más. Cada pantalla se llena antes de pasar a la siguiente: sale el mínimo de trozos y, con ese número, repartidos parejos. Cambiar la letra rehace el reparto de las tomas que aún no tienen ningún trozo grabado; las que sí, conservan el suyo (`toma-NN/trozos.json`).
- El veredicto del PC es por trozo y **solo informa**: lo que marcas como bueno es bueno y se monta igual. Si el PC deja una nota, dice qué trozo (`toma 4 · trozo 2/3: …`) y **V** lleva a ese trozo, por si quieres repetirlo; no hace falta.
- Si en otra ventana más pequeña un trozo no cabe, la letra baja sola hasta un mínimo y, si aun así no cabe, se reparte en páginas (↓).
- En las tomas cuya demo ya está grabada (piezas con `clip` en el montaje, o «solo cámara») no se enseñan las acciones (`▸ abrir:`, `teclear:`, «copiar»), tampoco en el aviso de la siguiente.

## Medidor del micro y miniatura de la cámara

En la franja de arriba, siempre (también entre tomas y desde que arranca el grabador, para probar la voz antes de grabar), un medidor del micrófono:

- **Barra**: nivel medio (RMS). **Raya**: el pico, que se queda marcado un segundo. Escala de −60 a 0 dBFS; fuera del modo F, al lado sale el RMS en número.
- **Colores** (de la barra y de la raya; el fondo marca las tres zonas):
  - **verde**, hasta −18 dBFS: bien. La voz normal debería moverse aquí arriba, entre −30 y −18 de RMS.
  - **ámbar**, de −18 a −6 dBFS: fuerte, aún sin problema.
  - **rojo**, por encima de −6 dBFS: cerca de saturar. Si la raya se queda en rojo a menudo, baja la ganancia del micro.
- **MICRO SIN SEÑAL** (rojo, parpadea): no llegan niveles del grabador, o se está grabando y el micro lleva 3 s por debajo de −60 dBFS, o lleva 3 s en silencio digital (por debajo de −90: transmisor apagado o sin enlace) aunque no se grabe. **SIN MICRO**: el grabador no tiene micrófono preparado.

En la franja, junto al medidor, una **imagen pequeña de la cámara** (16:9) para comprobar el encuadre; así el texto tiene todo el ancho de la pantalla. Se ve **como un espejo**; la grabación no se invierte. Si está activado el espejo del texto (E), la miniatura no se invierte, porque ya lo hace el cristal.

Los dos datos salen del grabador, que ya tiene abiertos la cámara y el micro: el navegador no pide permiso de cámara ni compite por los dispositivos. La miniatura es un JPEG de 256×144 a unos 7 fotogramas por segundo, y el grabador solo la hace mientras hay una página mirándola (con K oculta, se apaga). Medido en el M2 con la Facecam a 4K: +0,5 % de CPU del grabador, 0 fotogramas perdidos.

## Teleprompter de cristal y pedal

Con el prompter en la pantalla del cristal (p. ej. Elgato Prompter, 1024×600), pulsa **F**: pantalla completa, texto centrado en una columna estrecha arriba (donde está el objetivo), una franja con la luz de REC grande y «toma N/M · intento K». Al grabar, toda la pantalla lleva un borde rojo; durante la cuenta atrás, ámbar y el número en grande. Si el cristal invierte la imagen, **E**.

Pedal de tres botones (cualquiera que envíe teclas; se programa con la aplicación del fabricante o con Karabiner-Elements):

| Pedal | Tecla | Acción |
|---|---|---|
| izquierdo | ← | repetir la toma |
| centro | Espacio | grabar / parar |
| derecho | → | buena y siguiente |

- El pedal derecho mientras se graba para y da la toma por buena: una sola pisada por toma que sale bien.
- En la lista de ventanas, el pedal derecho elige la ventana marcada.
- La ventana del navegador con el prompter tiene que tener el foco. Mantener pisado no repite la orden.
- En Ajustes se puede activar «al parar, dar la toma por buena y pasar a la siguiente».

## Transporte al PC (`--pc`)

Todo va en segundo plano y nunca frena la grabación. Si no hay conexión se sigue grabando y se pone al día después. El estado sale discreto en la cabecera: `✓ al día`, `↑ 3 pendientes`, `sin conexión con el PC`.

- **Al marcar «buena»** se sube solo la carpeta de esa toma a `<pc>/entrada/<vídeo>/toma-NN-intento-K/` (`voz-16k.wav` y, lo último, `toma.json`). Las ya subidas se anotan en `<compartida>/.sincro.json` y no se vuelven a mandar.
- **Veredictos**: mientras haya tomas subidas sin respuesta se baja `hecho/` cada 4 s. «ok» no molesta (✓ en el tablero). «revisar» o «falsa» son solo una nota discreta (en el tablero, «✓ · nota» en gris; abajo, una franja gris con lo que vio el PC) y **V** lleva a esa toma si quieres mirarla. Improvisar no es un fallo: el PC compara por contenido; «falsa» queda para fallos técnicos (sin voz). Si el PC deja `error.json`, la toma sale como «el PC no pudo procesar la toma» y **N** en el tablero la reenvía.
- **Clips** (los vídeos): se suben **solos, en segundo plano**, en cuanto una toma o un trozo queda «buena» y no se está grabando, a `<pc>/clips/<vídeo>/toma-NN/[trozo-T/]intento-K/`; así el montaje automático no espera a que cierres el vídeo. También al salir del vídeo (Esc), al cerrar (Ctrl-C) o con **S** en el tablero. `clips_auto: false` (Ajustes) vuelve a lo de antes: solo Esc, Ctrl-C o S. Con `--partial` y límite de ancho de banda (Ajustes, 20 000 KB/s por defecto), y solo cuando no se graba: si empieza una toma, la subida se corta y sigue después. Cada intento se da por subido cuando los tamaños coinciden en el PC.

`voz-16k.wav` (mono, 16 kHz) se genera con `ffmpeg` si está en el PATH; si no, es una copia de `voz.wav` y queda anotado en `toma.json`.

## Espacio en disco

- Al salir del vídeo se borran los ficheros de los intentos **descartados** (queda su `toma.json`). Se puede desactivar en Ajustes.
- **Liberar espacio** (L en el tablero, pide confirmación): borra del Mac los `.mov` de las tomas buenas que están en el PC con el mismo tamaño; se comprueba otra vez justo antes de borrar. Nunca es automático. Se conservan `voz.wav` y `toma.json`.
- Si quedan menos de 20 GB libres, se ve en la cabecera.

## Rutas HTTP

Navegador → servidor con `fetch` (POST con cuerpo JSON); servidor → navegador con Server-Sent Events.

| Ruta | Qué hace |
|---|---|
| `GET /` · `/estilo.css` · `/app.js` | la página |
| `GET /api/estado` | grabador, sesión, error, ajustes, ventana, sincronización, disco libre |
| `GET /api/videos` | vídeos con título y progreso (buenas / total) |
| `GET /api/videos/<vídeo>` | tomas con estado, intentos, duración, veredicto y clips |
| `GET /api/videos/<vídeo>/hoja` | hoja de grabación, si existe |
| `GET /api/dispositivos` · `/api/ventanas` | lo que dice el grabador |
| `GET /api/sucesos` | SSE: `estado`, `nivel` (`db` y `pico`, dBFS), `video`, `veredicto`, `cola`, `aviso` |
| `GET /api/camara.mjpg` | miniatura de la cámara en MJPEG (`multipart/x-mixed-replace`); mientras haya alguien conectado, el grabador la produce |
| `POST /api/repartos` `{video, tam, repartos: {n: [[a, b], …]}}` | la página manda el reparto en trozos que ha medido (rangos de líneas); devuelve el vídeo |
| `POST /api/entrar` `{video, toma, trozo?}` | entra en una toma (y trozo; si no, el primero pendiente), busca la ventana y manda `preparar` |
| `POST /api/grabar` `{reproduccion?}` · `/api/parar` | graba en `intento-K` · para y escribe `toma.json` (con voz existente, `parar` espera a que esté `voz.wav`). `reproduccion` solo cuenta con voz existente: `web` (por defecto), `servidor` (suena con `afplay` en el Mac, sin página) o `ninguna` (no suena; la voz empieza en el cero de la toma) |
| `GET /api/voz-existente?video=&toma=` | el audio de la voz existente de la toma (lo reproduce la página) |
| `POST /api/voz-arranque` `{t_ms, intento?}` | la página dice cuándo empezó a sonar la voz (ms desde 1970: `performance.timeOrigin + performance.now()` en el evento `playing`); vale el primero |
| `POST /api/buena` · `/api/repetir` | «buena» + cola + toma siguiente · «descartada» + intento siguiente |
| `POST /api/ventana` `{id}` | elige la ventana a grabar |
| `POST /api/ajustes` | `camara`, `micro`, `fps`, `cuenta_atras_s`, `auto_avance`, `borrar_descartadas`, `bwlimit_kbps` |
| `POST /api/salir-video` `{video}` | limpia descartadas y envía clips |
| `POST /api/enviar-clips` · `/api/liberar` `{video?}` · `/api/reenviar` `{video, toma}` | transporte y disco |
| `POST /api/reintentar` | borra el error y vuelve a arrancar o preparar el grabador |

## Si algo falla

- **Error de permiso** (`permiso_camara`, `permiso_micro`, `permiso_pantalla`): la pantalla dice qué panel de Ajustes del Sistema › Privacidad y seguridad hay que abrir. Concede el permiso y pulsa Intro.
- **El grabador se cierra**: se avisa y se vuelve a arrancar solo. Si se estaba grabando, el intento queda en disco con `toma.json` marcado `"incompleta": true`; nada de lo grabado se borra.
- `toma.json` se escribe ya al empezar a grabar (como incompleta) y se completa al parar.

## Parser y tests

`guion.mjs` convierte un `.txt` en `[{n, etiqueta, plano, lineas:[{tipo, texto}], texto:[…]}]` (`parsearGuion`) y da avisos de formato (`analizarGuion`). `trozos.mjs` (lo usan el servidor y la página) decide dónde se puede cortar y reparte una toma en trozos.

```sh
node --test prompter/tests/*.test.mjs
CLAQUETA_GUIONES=/ruta/a/proyecto/prompter node --test prompter/tests/*.test.mjs   # además, contra guiones reales
```
