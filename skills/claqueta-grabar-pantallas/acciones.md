# Acciones de pantalla: formato estructurado (opcional)

Las acciones de una toma (`tomas[i].acciones` de la hoja de montaje) dicen qué se hace en pantalla y **tras qué frase**.
Hay dos formatos y se pueden mezclar en la misma toma:

- **Texto libre** (siempre vale): `{ "tras_frase": "…", "accion": "teclear" | "hacer", "detalle": "…" }`.
  `teclear` lleva en `detalle` lo que se escribe, literal; `hacer`, lo que hay que hacer, dicho para una persona
  («Abrir src/tools.ts y plegar los tres registerTool»). Quien graba lo traduce a los pasos de abajo.
- **Estructurado**: `{ "tras_frase": "…", "tipo": "<tipo>", …campos }`. Menos ambiguo; lo comprueba el validador
  (`node bin/claqueta-encargo.mjs comprobar`).

`tras_frase` es una frase literal de `texto` de la toma, o `null` (al empezar la toma, antes de la primera frase).
Todas las acciones pueden llevar `"donde"` (el panel: `"editor"`, `"terminal"`, `"terminal:A"`, `"claude"`,
`"navegador"`…; por defecto, el último usado) y `"nota"` (texto libre).

| `tipo` | Campos (★ = hace falta uno de ellos) | Qué hace quien graba |
|---|---|---|
| `abrir` | ★`que` (fichero, URL o app); `linea` | Abre el fichero en el editor (Ctrl/Cmd+P o `code -r <fichero>:<línea>`), la URL en la ventana del navegador que se graba (por AppleScript, nunca tecleada en la barra) o la app. |
| `ir_a` | ★`linea` · ★`texto`; `fichero` | Lleva el cursor a esa línea (Ctrl+G) o a la primera aparición del texto, y la deja a un tercio de la altura. |
| `senalar` | ★`linea` · ★`texto` · ★`lineas` (`[desde, hasta]`); `fichero`; `segundos` (2); `en_frase` (la frase en que entra la marca; la pone `importar` desde `resaltar` del paquete) | Señala **sin ratón**: selecciona la línea o el texto (o las líneas) y lo deja quieto `segundos`. En la terminal, deja quieto el texto a la vista y anota su región en el LEEME para que el montaje ponga el recuadro. |
| `plegar` | ★`lineas` (lista de líneas donde empiezan los bloques, o `"todo"`); `fichero` | Pliega esos bloques (Cmd+K Cmd+0 / Cmd+Opt+[) para que quepa lo que importa. |
| `enfocar` | ★`panel` | Pasa el foco a ese panel (editor, terminal A/B, Claude Code) sin que se vea nada raro. |
| `teclear` | ★`texto`; `enter` (`true`); `ritmo` (car/s, 12-18) | Escribe el texto a ritmo humano y, si `enter`, pulsa Intro. Los textos largos se pegan del búfer de tmux. |
| `permiso` | ★`respuesta` (`"1"`, `"2"`, `"si"`, `"no"`, `"esc"`); `aviso` (texto que debe verse antes) | Espera a que salga el aviso de permiso (si se da `aviso`, que contenga ese texto) y contesta. Nunca acepta publicar, enviar, subir ni nada fuera de la carpeta de trabajo, aunque lo diga aquí. |
| `esperar` | ★`hasta` (texto que tiene que aparecer) · ★`segundos`; `max_s` (120) | Espera a que aparezca el texto en la pantalla (capture-pane o captura) o deja pasar los segundos. Lo que pase de unos segundos se marca para acelerar. |
| `comprobar` | ★`texto` | Comprueba en un fotograma que se ve ese texto. Si no se ve, la toma no vale: se repite o se anota «pendiente: …». |

Ejemplo (la misma toma en los dos formatos):

```json
"acciones": [
  { "tras_frase": null, "accion": "hacer", "detalle": "Terminal limpia en la carpeta del proyecto." },
  { "tras_frase": null, "accion": "teclear", "detalle": "npm test" },
  { "tras_frase": "Y aquí veis los dos tickets.", "accion": "hacer", "detalle": "Señalar la línea «post_incidencia x2»." }
]
```

```json
"acciones": [
  { "tras_frase": null, "tipo": "enfocar", "panel": "terminal" },
  { "tras_frase": null, "tipo": "teclear", "texto": "npm test" },
  { "tras_frase": null, "tipo": "esperar", "hasta": "post_incidencia x2" },
  { "tras_frase": "Y aquí veis los dos tickets.", "tipo": "senalar", "texto": "post_incidencia x2" }
]
```
