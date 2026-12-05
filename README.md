# Claqueta

Estudio de grabación y montaje para vídeos con guion, toma a toma.

Lees cada toma en un teleprompter, se graba con su nombre, otro ordenador saca el texto con sus segundos y con eso se monta el vídeo con rótulos, slides y escenas animadas.

> Estado: en construcción. Lo primero que funciona es el prompter y el grabador.

## Piezas

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| `prompter/` | Página web local con la toma actual, el tablero del vídeo y las teclas o el pedal. Node, sin dependencias. | Mac de grabación |
| `grabador/` | Programa sin ventana que graba cámara, micrófono y una ventana en ficheros separados y sincronizados. Swift. | Mac de grabación |
| `procesador/` | Comprueba que se dijo el guion y saca los tiempos por palabra y frase. | Otro ordenador |
| `montador/` | Monta el vídeo a partir de los clips, los tiempos y la hoja de montaje. | Otro ordenador |
| `docs/CONTRATO.md` | Formatos de ficheros y protocolo entre las piezas. | |
| `ejemplo/` | Proyecto mínimo para probar sin contenido propio. | |

## Empezar (Mac)

```bash
cd grabador && swift build -c release && cd ..
node prompter/servidor.mjs --proyecto ejemplo --tomas ~/claqueta-tomas
# abre http://localhost:4700
```

La primera vez, macOS pide permiso de cámara, micrófono y grabación de pantalla para la aplicación de terminal desde la que se lanza.

## Licencia

MIT.
