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
./claqueta        # o doble clic en Claqueta.command
```

La primera vez pregunta dónde está el proyecto (la carpeta con `prompter/*.txt`), dónde guardar las tomas y, si lo hay, el PC que procesa (`usuario@host:~/claqueta/cola`, por rsync sobre SSH). Lo guarda en `~/.claqueta.toml`. Después compila el grabador si hace falta, arranca el prompter y abre el navegador. Si ya está en marcha, solo abre el navegador.

Para probar sin cámara ni contenido propio: `./claqueta --simulado` con el proyecto `ejemplo`.

macOS pide permiso de cámara, micrófono y grabación de pantalla para la aplicación de terminal desde la que se lanza.

Teclas, pedal, teleprompter de cristal y transporte al PC: [`prompter/README.md`](prompter/README.md).

## Licencia

MIT.
