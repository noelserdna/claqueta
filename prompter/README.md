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

## Teclas

| Tecla | Acción |
|---|---|
| Espacio | grabar / parar (durante la cuenta atrás, la cancela) |
| → o B | buena y toma siguiente (si se está grabando, para antes) |
| ← o R | repetir: descarta el intento y prepara el siguiente |
| ↑ / ↓ | toma anterior / siguiente sin grabar; si la toma ocupa varias páginas, pasa de página |
| F | modo prompter a pantalla completa (para el cristal) |
| E | espejo (solo el texto) |
| + / − | tamaño de letra |
| C | copiar el siguiente `>> teclear:` de la pantalla |
| V | volver a la toma que el PC pide revisar |
| W | elegir la ventana que se graba |
| T | tablero del vídeo (↑ ↓ e Intro para saltar a una toma; S enviar clips; L liberar espacio; N reenviar al PC) |
| A | ajustes |
| Esc | cerrar el panel abierto / volver a la lista de vídeos |
| Intro | abrir el vídeo elegido; con un error en pantalla, reintentar |

El tamaño de letra, el espejo y el modo se recuerdan en el navegador. Los ajustes de grabación, en `<tomas>/claqueta.config.json`.

La toma se ve siempre entera: si no cabe, la letra baja sola hasta un mínimo y, si aun así no cabe, se reparte en páginas (↓).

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
- **Veredictos**: mientras haya tomas subidas sin respuesta se baja `hecho/` cada 4 s. «ok» no molesta (✓ en el tablero); «revisar» o «falsa» de una toma ya pasada sale en una franja abajo («toma 4: falta “y nadie le miraba”») y **V** lleva a ella. Si el PC deja `error.json`, la toma sale como «el PC no pudo procesar la toma» y **N** en el tablero la reenvía.
- **Clips** (los vídeos): se suben las tomas buenas a `<pc>/clips/<vídeo>/toma-NN/intento-K/` al salir del vídeo (Esc), al cerrar (Ctrl-C) o con **S** en el tablero. Con `--partial` y límite de ancho de banda (Ajustes, 20 000 KB/s por defecto), y solo cuando no se graba: si empieza una toma, la subida se corta y sigue después. Cada intento se da por subido cuando los tamaños coinciden en el PC.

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
| `GET /api/sucesos` | SSE: `estado`, `nivel`, `video`, `veredicto`, `cola`, `aviso` |
| `POST /api/entrar` `{video, toma}` | entra en una toma, busca la ventana y manda `preparar` |
| `POST /api/grabar` · `/api/parar` | graba en `intento-K` · para y escribe `toma.json` |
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

`guion.mjs` convierte un `.txt` en `[{n, etiqueta, plano, lineas:[{tipo, texto}], texto:[…]}]` (`parsearGuion`) y da avisos de formato (`analizarGuion`).

```sh
node --test prompter/tests/*.test.mjs
CLAQUETA_GUIONES=/ruta/a/proyecto/prompter node --test prompter/tests/*.test.mjs   # además, contra guiones reales
```
