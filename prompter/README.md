# Claqueta · prompter

Teleprompter que graba **una toma cada vez**. Es un servidor local en Node (≥ 22) sin dependencias y una página web sin build. El formato de los guiones, de las carpetas y del diálogo con el grabador está en [`docs/CONTRATO.md`](../docs/CONTRATO.md).

## Arrancar

```sh
node prompter/servidor.mjs --proyecto <carpeta> --tomas <carpeta> \
     [--compartida <carpeta>] [--grabador <ejecutable>] [--puerto 4700] [--simulado] [--red]
```

y abre <http://localhost:4700>.

| Opción | Para qué |
|---|---|
| `--proyecto` | Carpeta con `prompter/*.txt` (un fichero por vídeo). Solo se lee. |
| `--tomas` | Donde se dejan las grabaciones: `<vídeo>/toma-NN/intento-K/` y `claqueta.config.json`. |
| `--compartida` | Cola hacia el procesador. Al marcar «buena» se deja `toma.json` + `voz-16k.wav` en `entrada/…` y se vigilan los veredictos en `hecho/…`. |
| `--grabador` | Ruta al ejecutable del grabador. Por defecto, `../grabador/.build/release/claqueta-grabador`. |
| `--simulado` | Sin grabador real: se simulan los sucesos y los `.mov` quedan vacíos. Si no hay grabador, se arranca así y se avisa en pantalla. |
| `--red` | Escucha también en la red local (por defecto solo en `127.0.0.1`). |

Para probar sin contenido propio:

```sh
node prompter/servidor.mjs --proyecto ejemplo --tomas /tmp/claqueta-tomas --simulado
```

`voz-16k.wav` (mono, 16 kHz) se genera con `ffmpeg` si está en el PATH; si no, es una copia de `voz.wav` y queda anotado en `toma.json` (`voz_16k.origen: "copia"`).

## Teclas

| Tecla | Acción |
|---|---|
| Espacio | grabar / parar (durante la cuenta atrás, la cancela) |
| B o → | buena y toma siguiente (si se está grabando, para antes) |
| R o ← | repetir: descarta el intento y prepara el siguiente |
| ↑ / ↓ | toma anterior / siguiente sin grabar; si la toma ocupa varias páginas, pasa de página |
| E | espejo (solo el texto) |
| + / − | tamaño de letra |
| C | copiar el siguiente `>> teclear:` de la pantalla |
| T | tablero del vídeo (↑ ↓ e Intro para saltar a una toma) |
| A | ajustes: cámara, micrófono, ventana, fps y cuenta atrás |
| Esc | cerrar el panel abierto / volver a la lista de vídeos |
| Intro | abrir el vídeo elegido; con un error en pantalla, reintentar |

El tamaño de letra y el espejo se recuerdan en el navegador. Los ajustes de grabación se guardan en `<tomas>/claqueta.config.json`.

La toma se ve siempre entera: si no cabe, la letra baja sola hasta un mínimo y, si aun así no cabe, se reparte en páginas (↓).

## Pedal o mando

Cualquier pedal, mando de presentaciones o teclado programable que **envíe teclas** sirve: el prompter no distingue un pedal de un teclado.

1. Con el programa del fabricante (o con Karabiner-Elements en macOS), asigna a cada botón una de las teclas de arriba. Reparto habitual con tres pedales: **Espacio** (grabar/parar), **B** (buena) y **R** (repetir). Con uno solo: **Espacio**, y B/R desde el teclado.
2. Los mandos de presentaciones suelen mandar ya → y ←, que aquí son «buena» y «repetir».
3. La ventana del navegador con el prompter tiene que tener el foco: las teclas llegan a la página, no al sistema.
4. Mantener pulsado no repite la orden.

## Rutas HTTP

Navegador → servidor con `fetch` (POST con cuerpo JSON); servidor → navegador con Server-Sent Events.

| Ruta | Qué hace |
|---|---|
| `GET /` · `/estilo.css` · `/app.js` | la página |
| `GET /api/estado` | estado global: grabador, sesión, error, ajustes, modo simulado |
| `GET /api/videos` | vídeos del proyecto con progreso (buenas / total) |
| `GET /api/videos/<vídeo>` | tomas del guion con su estado, intentos, duración y veredicto |
| `GET /api/videos/<vídeo>/hoja` | hoja de grabación, si existe |
| `GET /api/dispositivos` | cámaras, micrófonos y ventanas (se piden al grabador) |
| `GET /api/sucesos` | SSE: `estado`, `nivel`, `video`, `veredicto`, `cola`, `aviso` |
| `POST /api/entrar` `{video, toma}` | entra en una toma y manda `preparar` |
| `POST /api/grabar` | crea `intento-K` y manda `grabar` |
| `POST /api/parar` | manda `parar` y escribe `toma.json` (estado «grabada») |
| `POST /api/buena` | estado «buena», cola hacia el procesador y toma siguiente |
| `POST /api/repetir` | estado «descartada» y prepara el intento siguiente |
| `POST /api/ajustes` `{camara, micro, ventana, fps, cuenta_atras_s}` | guarda los ajustes |
| `POST /api/reintentar` | borra el error y vuelve a arrancar o preparar el grabador |

## Si algo falla

- **Error de permiso** (`permiso_camara`, `permiso_micro`, `permiso_pantalla`): la pantalla dice qué panel de Ajustes del Sistema › Privacidad y seguridad hay que abrir. Concede el permiso y pulsa Intro para reintentar.
- **El grabador se cierra**: se avisa y se vuelve a arrancar solo. Si se estaba grabando, el intento queda en disco con `toma.json` marcado `"incompleta": true`; nada de lo grabado se borra.
- `toma.json` se escribe ya al empezar a grabar (como incompleta) y se completa al parar, así que un corte a mitad no deja intentos sin ficha.

## Parser y tests

`guion.mjs` convierte un `.txt` en `[{n, etiqueta, plano, lineas:[{tipo, texto}], texto:[…]}]` (`parsearGuion`) y da avisos de formato (`analizarGuion`).

```sh
node --test prompter/tests/*.test.mjs
CLAQUETA_GUIONES=/ruta/a/proyecto/prompter node --test prompter/tests/*.test.mjs   # además, contra guiones reales
```
