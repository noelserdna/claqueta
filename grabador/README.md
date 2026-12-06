# Grabador de Claqueta

Ejecutable de línea de comandos para macOS que graba **cámara**, **una ventana** y **voz** en ficheros separados y sincronizados. No tiene interfaz: lo arranca el prompter (Node) y se le habla por líneas JSON, órdenes por la entrada estándar y sucesos por la salida estándar. El protocolo está en [`docs/CONTRATO.md`](../docs/CONTRATO.md), sección 4.

Probado en macOS 26.5 (Apple Silicon) con Swift 6.3 de las Command Line Tools. No necesita Xcode ni dependencias externas.

## Compilar

```sh
cd grabador
swift build -c release
```

El binario queda en `.build/release/claqueta-grabador`. Hay que compilar desde `grabador/`: el `Info.plist` (textos de permiso) se incrusta en el binario con una ruta relativa.

## Probar a mano

```sh
echo '{"cmd":"dispositivos"}' | .build/release/claqueta-grabador
echo '{"cmd":"ventanas"}'     | .build/release/claqueta-grabador
```

Al cerrarse la entrada el grabador termina solo (cerrando antes la toma en curso, si la hay). Lo mismo con `SIGINT`/`SIGTERM`.

Prueba completa (compila, lista, graba 3 s de cámara + voz y analiza con `ffprobe` si está instalado):

```sh
./prueba.sh            # cámara y micro por defecto
./prueba.sh 45992      # además, la ventana con ese id
CAMARA=<id> MICRO=<id> SEGUNDOS=5 DIR=/ruta/salida ./prueba.sh
```

Una sesión a mano, escribiendo las órdenes una a una:

```
{"cmd":"preparar","camara":"<id>","micro":"<id>","ventana":null,"fps":30}
{"cmd":"grabar","dir":"/ruta/absoluta/intento-1","pistas":["camara","voz"]}
{"cmd":"parar"}
{"cmd":"salir"}
```

## Permisos de macOS

macOS los pide **a la app desde la que se lanza el grabador** (Terminal, iTerm, Warp, VS Code… o la app que arranque Node), no al grabador:

| Permiso | Cuándo se pide | Código de error si falta |
|---|---|---|
| Cámara | primer `preparar` con cámara | `permiso_camara` |
| Micrófono | primer `preparar` con micro | `permiso_micro` |
| Grabación de pantalla y audio del sistema | primer `ventanas` o `preparar` con ventana | `permiso_pantalla` |

Se conceden en *Ajustes del Sistema › Privacidad y seguridad*. El de grabación de pantalla suele exigir reiniciar la app de terminal. macOS puede volver a preguntar por él cada cierto tiempo.

Si sale el diálogo y nadie contesta en 20 s, el grabador emite el `error` y sigue; no reintenta. Basta con aceptar y repetir `preparar`. `dispositivos` no necesita ningún permiso.

## Qué hace cada orden (lo que el contrato no detalla)

- `preparar` abre las sesiones y las deja corriendo. Reutiliza la cámara y el micro si no cambian; la ventana se reabre siempre (puede haber cambiado de tamaño). Si una parte falla emite su `error` y **después** `preparado` con esa parte a `null`. También crea y descarta un codificador para que el primer `grabar` no pague el arranque en frío (más de 1 s; ya caliente, unos 20-40 ms).
- `grabar` sin `pistas` graba todo lo preparado. Si se pide una pista sin preparar responde `sin_dispositivo` y no graba nada. Sobrescribe los ficheros que hubiera en `dir`.
- `parar` emite `parado` con los datos medidos. Además de los campos del contrato, cada pista de vídeo lleva `duracion_s` y `fps_medido`, y la de voz `bits`, `canales`, `muestras`, `duracion_s` y `huecos`.
- `nivel` lleva `db` (RMS, dBFS) y `pico` (dBFS), unas 16 veces por segundo (cada ~55 ms de audio, redondeado al bloque que entrega el micro).
- `miniatura` (`{"cmd":"miniatura","fps":8}`; 0 la apaga) emite `{"ev":"miniatura","jpeg":"<base64>"}`: el fotograma de la cámara reducido con `VTPixelTransferSession` a 144 px de alto y comprimido a JPEG, en una cola aparte de baja prioridad, después de entregar el fotograma al codificador. Si la anterior no ha terminado se salta el fotograma. Medido con la Facecam 4K a 30 fps grabando HEVC: unos 7 JPEG/s de ~7,5 KB, +0,5 % de CPU (5,9 % → 6,4 %) y 0 fotogramas perdidos. Cada 60 s escribe en la salida de error cuánto tarda de media.
- `dispositivos` añade `defecto` a cada dispositivo; `ventanas` añade `escala`. `ancho`/`alto` de las ventanas van en píxeles reales.

## Sincronía

Todas las marcas de tiempo se pasan al reloj del host. El instante cero es el momento en que `grabar` ya tiene los ficheros abiertos, y es el `inicio_reloj` de `grabando`.

- Cada fichero empieza en 0 con su primer fotograma o muestra; `inicio_s` es el desfase de ese primer fotograma respecto al cero común.
- La voz se recorta a la muestra para empezar en el cero (`inicio_s` ≈ 0) y acabar en el instante de `parar`.
- La pantalla empieza en 0 con el último fotograma que se tenía de la ventana.
- `perdidos` de la cámara cuenta los huecos entre fotogramas respecto a la cadencia nominal; el de la pantalla, solo los fotogramas que el codificador no pudo aceptar.

## Formatos elegidos

| Pista | Formato |
|---|---|
| `camara.mov` | HEVC Main 4:2:0 de 8 bit, codificador por hardware (VideoToolbox, se exige), ~0,20 bit/píxel/fotograma con un tope por defecto de 25 Mb/s (4K a 30 fps = 25 Mb/s), una clave por segundo, sin fotogramas B, etiquetado BT.709. La cámara se abre en su mayor resolución que dé los fps pedidos, prefiriendo formato sin compresión. |
| `pantalla.mov` | HEVC Main 4:2:0 de 8 bit por hardware, ~0,25 bit/píxel/fotograma, a la resolución real de la ventana en píxeles (puntos × escala, redondeada a par), con cursor. |
| `voz.wav` | PCM entero de 24 bit, 48 kHz, mono. |

- **MOV fragmentado** (un fragmento por segundo): si el proceso muere, queda legible lo escrito hasta el último fragmento. Comprobado con `kill -9`: de 3,6 s grabados se recuperan 3,0 s. La cabecera del WAV se reescribe también cada segundo.
- **Color de la pantalla**: no se fuerza `pixelFormat`, `colorSpaceName` ni `colorMatrix` en ScreenCaptureKit, ni propiedades de color en el codificador. En macOS 26.5 el formato por defecto llega como `420v` (Y'CbCr 4:2:0, 8 bit, rango de vídeo) con etiquetas BT.709, y así se graba. El grabador escribe en la salida de error el formato y las etiquetas del primer fotograma de cada ventana.
- **Sin 4:4:4 ni 10 bit**: VideoToolbox no ofrece perfil HEVC 4:4:4 (solo Main, Main10 y Main 4:2:2 10). Main10 no aportaría nitidez porque la fuente es de 8 bit. La nitidez del texto se confía a la resolución nativa y al bitrate.
- El bitrate se puede cambiar con `CLAQUETA_CAMARA_MBPS` y `CLAQUETA_PANTALLA_MBPS` (en Mb/s). Cuando se calcula solo, el resultado se limita a 8–25 Mb/s en la cámara y a 8–120 Mb/s en la pantalla.

## Limitaciones conocidas

- **Cadencia de la pantalla variable**: ScreenCaptureKit solo entrega fotogramas cuando la ventana cambia. Se repite el último fotograma cuando el sistema avisa de un intervalo sin cambios, pero no lo hace siempre, así que `pantalla.mov` puede tener menos fotogramas que fps × duración. Los tiempos de cada fotograma son correctos.
- **La cámara puede dar menos fps de los pedidos** (con poca luz alarga la exposición). `fps` es el valor nominal y `fps_medido` el real; los tiempos de cada fotograma son los reales.
- Si la ventana cambia de tamaño durante una toma, la imagen no se reescala: se recorta o deja margen. Hay que volver a `preparar`.
- Una ventana minimizada o en otro escritorio (Space) no aparece en `ventanas`.
- Si la ventana se cierra o se desconecta un dispositivo se emite `ventana_cerrada` o `sin_dispositivo`, pero la toma sigue abierta hasta `parar`.
- No se graba el audio del sistema, solo el micrófono. Un micro multicanal se mezcla a mono.
- Solo se ha probado con una cámara USB (Elgato Facecam 4K, 3840×2160), un micro USB y una pantalla de escala 1. Sin probar: pantallas Retina (escala 2), los errores de permiso denegado y el cierre de ventana en mitad de una toma.
- El reloj del micro y el del host pueden derivar unos milisegundos en tomas muy largas; no se corrige.
