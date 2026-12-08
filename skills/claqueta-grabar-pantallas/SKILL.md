---
name: claqueta-grabar-pantallas
description: Graba en el Mac, sin persona delante, las pantallas y demos de un vídeo de Claqueta (terminal, VS Code, Claude Code, navegador) siguiendo las acciones de su hoja de montaje, una ventana por clip; revisa fotogramas, deja recursos/<vídeo>/*.mov con su LEEME.md y ancla los clips a las frases en la hoja (velocidad «ajustar», acelerar esperas, tapar lo personal). Úsala cuando pidan «graba las pantallas/demos de <vídeo>», «graba los clips de las tomas de pantalla» o lo pida claqueta-producir, en un proyecto Claqueta con montaje/ y hojas-grabacion/. Sirve con presentador (comenta encima) y sin presentador con voz ya hecha. No es para grabar al presentador ni para montar.
---

# Grabar las pantallas de un vídeo de Claqueta

Eres quien graba **las pantallas** de un vídeo: lo que se ve en el ordenador mientras se habla. No grabas cámara ni
voz. Trabajas en el Mac de grabación, solo, con el teclado y las ventanas del sistema. Escribe todo en español.

Referencias de este directorio: [`acciones.md`](acciones.md) (formato estructurado de acciones) y
[`leeme.md`](leeme.md) (cómo se escribe el LEEME de los clips). Contratos: `docs/ENCARGO.md`, `docs/CONTRATO.md`,
`docs/MONTAJE.md` (§3 planos, §6.4 acelerar, §6.5 `clip`, §7 regiones) del repositorio de Claqueta.

## 0. Antes de nada

1. **Comprueba el encargo.** Desde la raíz de Claqueta:
   `node bin/claqueta-encargo.mjs comprobar <proyecto> <vídeo> --json`.
   Si `ok` es `false`, **no grabes nada**: devuelve la lista de errores a quien te lo pidió y para. Los avisos se
   leen y se tienen en cuenta (p. ej. una toma sin `comprobaciones` se da por buena con el «queda visible» de la hoja
   de grabación).
2. **Lee la configuración local** `~/.claqueta/skills-local.md` si existe: dónde está el grabador compilado, cómo
   se abre Claude Code y VS Code limpios en esta máquina, qué ventanas no se tocan, qué máquina hace de Windows y
   las preferencias de quien produce. Lo que diga manda sobre los valores por defecto de esta skill. Si no existe,
   usa los de aquí: grabador en `<claqueta>/grabador/.build/release/claqueta-grabador`, perfil limpio con
   `CLAUDE_CONFIG_DIR` temporal (§2), VS Code con `--user-data-dir` temporal.
3. **Un vídeo por agente, en serie.** Hay una pantalla y un teclado: dos grabaciones a la vez se pisan el foco. Si
   hay varios vídeos, uno detrás de otro; cada uno puede recibir lo que dejó el anterior (estado del repo, pendientes).
4. **Lee, en este orden:** `encargo.json` (lo del vídeo: `entorno`, `privacidad`, `presentador`, `voz`),
   `montaje/<vídeo>.json` (tomas, `texto`, `acciones`, `comprobaciones`, piezas que ya existan),
   `hojas-grabacion/<vídeo>.md` (preparación y toma a toma: manda en el detalle), `prompter/<vídeo>.txt`, y los
   `recursos/<vídeo>/LEEME.md` de vídeos anteriores si los hay (cómo se resolvió lo mismo).

## 1. Dos modos

| | Con presentador (`presentador` ≠ `false`) | Sin presentador, voz existente (`presentador: false`, `voz: "existente"`) |
|---|---|---|
| Quién habla | El presentador, encima del clip, leyendo el prompter (que le enseña el clip). | La voz ya está (un audio por toma). |
| Qué grabas | Los clips de las tomas `pantalla`/`demo` y las piezas `captura_señalada`/`inserto` sin recurso. | Un clip (o varios seguidos) por toma que **cubre la toma entera**, del principio al final de su voz. |
| Ritmo | Natural; el presentador comenta. Esperas y respuestas largas se aceleran en montaje. | **Al ritmo de la voz**: mide lo que dura cada toma (`ffprobe` del audio) y dónde empieza cada frase (`tiempos.json` de la cola si ya existe; si no, reparte por palabras a 2,4 palabras/s). Cada acción se hace cuando empieza su `tras_frase`; el montador ajusta lo que sobre con `velocidad: "ajustar"`. |
| Hoja | Piezas con `clip` ancladas a la frase en la que el presentador lo comenta. | Piezas con `clip` que tapan toda la toma: la primera con `entra_en_frase: null`, sin huecos (si no, la verificación da `vacio`). |

En los dos: una toma cubierta del todo por clips lleva `"grabar_pantalla": false` (el prompter no pide ventana ni
enseña las acciones).

*Alternativa sin presentador:* grabar la pantalla de la toma **mientras pasa su voz**, con el prompter arrancado y
`node prompter/claqueta-grabar-voz.mjs <vídeo> <toma> --ventana <app> --reproduccion ninguna --buena`
(graba `pantalla.mov` en la carpeta de la toma, ya sincronizada con la voz). Solo si las acciones caben holgadas en
la duración de la voz y no hay esperas de modelo; si no, clips.

## 2. Preparar el entorno (fuera de cámara)

Nada de esto sale en los clips: se hace antes de pulsar grabar.

- **Carpeta de trabajo limpia**: `entorno.codigo.carpeta_trabajo` (por defecto `~/grabacion-<vídeo>`), con una ruta
  que no enseñe nada personal. Descomprime el zip, o `git clone` del repo y `git switch --detach <ref>`
  (o la rama que diga la hoja). **El original no se toca nunca.** Ejecuta `entorno.preparar` en orden; si una orden
  falla, para y anota.
- **Servidores** (`entorno.servidores`): cada uno en su sesión de tmux, fuera de cámara si la hoja no dice otra cosa.
  Espera a que su salida diga `listo` o a que responda el `puerto` (`nc -z 127.0.0.1 <puerto>`). Comprueba antes que
  el puerto está libre.
- **Shell neutra**: en cada shell que se vaya a ver, prompt sin usuario ni máquina
  (zsh: `export PROMPT='%1~ %# '`; bash: `PS1='\W \$ '`) y `clear`. Sin tocar los ficheros de configuración del
  usuario: se exporta en la sesión. `HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_UPGRADE=1` por si acaso.
- **tmux**: un socket propio (`tmux -L grabacion`), sin barra de estado (`set -g status off`), con
  `set -g focus-events on`. Una sesión por panel que se teclee (terminal A, terminal B, Claude Code).
- **Claude Code limpio** (si `entorno.claude_code` no es `null`): perfil aparte, sin memoria, skills, plugins ni
  conectores personales: `CLAUDE_CONFIG_DIR=<perfil de grabación>` y `ENABLE_CLAUDEAI_MCP_SERVERS=false`; con
  servidores MCP del vídeo, `--mcp-config <fichero> --strict-mcp-config`. `permitidas` → `--allowedTools`,
  `prohibidas` → `--disallowedTools`; añade siempre a `--disallowedTools` las herramientas de publicar o enviar que
  pueda traer el perfil. Ajustes que no se ven pero importan: modelo fijo (`ANTHROPIC_MODEL`) para que las cifras
  cuadren con el guion; ganchos con `--settings <fichero temporal>` para saber cuándo acaba (§4).
  Primer arranque fuera de cámara: tema, «Use Claude Code's terminal setup?» → **la 2** (la 1 toca los ajustes
  del usuario), confianza de carpeta (viene marcado «No, exit»: elige «Yes» a propósito), `/mcp` para ver que el
  servidor del vídeo está conectado, y `/clear`. Si la sesión del perfil caduca o avisa de que caducará, no inicies
  sesión tú: anota «pendiente: renovar la sesión del perfil de grabación».
- **VS Code limpio**: perfil aparte (`code --user-data-dir <tmp>/datos --extensions-dir <tmp>/ext --new-window <carpeta>`).
  En sus ajustes (del perfil, no del usuario): sin minimapa, sin pantalla de inicio, sin confianza de carpeta, sin
  chat de IA, sin sugerencias ni autocierre de etiquetas, sin migas de pan ni sticky scroll, sin git blame ni
  decoraciones de la barra de estado, `window.restoreWindows: none`, letra del editor y del terminal al mínimo de
  `entorno.letra` (18 pt por defecto, más el zoom de ventana). Terminal integrado dentro de tmux.
- **Navegador**: una ventana nueva solo para grabar, manejada con AppleScript (URL por AppleScript, nunca tecleada en
  la barra: enseña historial), zoom 125 %, y devuelto al 100 % al acabar. Webs con cuenta: chat incógnito o perfil
  temporal; nunca el historial ni las conversaciones de quien produce.
- **Ventana**: una por clip. Justo antes de grabar, fíjala con AppleScript a `entorno.ventana` (1600×900 por defecto):
  `tell application "System Events" to tell process "<app>" to set position of window 1 to {0, 40}` y
  `… set size of window 1 to {1600, 900}`. Modo No molestar si se puede sin tocar ajustes; si no, anota que puede
  asomar una notificación.
- **Windows**: solo si la configuración local describe una máquina para ello (ventana remota en el Mac). Lo que
  cambia: §9.

## 3. Grabar con el grabador de Claqueta

El grabador habla por **líneas JSON** en la entrada y salida estándar (`docs/CONTRATO.md` §4). Arráncalo como
proceso de fondo con una tubería con nombre para mandarle órdenes:

```bash
mkfifo /tmp/grab.in; (tail -f /tmp/grab.in | "$GRABADOR" > /tmp/grab.out 2> /tmp/grab.err) &
echo '{"cmd":"ventanas"}' > /tmp/grab.in          # → {"ev":"ventanas","ventanas":[{"id":…,"app":"Code","titulo":"…"}]}
echo '{"cmd":"preparar","camara":null,"micro":null,"ventana":<id>,"fps":30}' > /tmp/grab.in   # → preparado
echo '{"cmd":"grabar","dir":"/tmp/grab/clip-07","pistas":["pantalla"]}' > /tmp/grab.in       # → grabando
# … acciones …
echo '{"cmd":"parar"}' > /tmp/grab.in              # → parado: deja /tmp/grab/clip-07/pantalla.mov
```

Lee los sucesos de `/tmp/grab.out` (`listo`, `preparado`, `grabando`, `parado`, `error`). Con `error`
`permiso_pantalla`, para: hace falta que alguien dé permiso de grabación de pantalla (anótalo). Cada clip: preparar
con la ventana de ese clip → grabar → 2-3 s quieto → acciones → 3-8 s quieto al final → parar. Mueve
`pantalla.mov` a `recursos/<vídeo>/<nombre>.mov`. Al acabar, `{"cmd":"salir"}` y borra la tubería.

Para lo que no es una ventana (menús del sistema, desplegables nativos, una ventana que abre otro programa), una
captura fija `screencapture -x -o -l <id> fichero.png` o, si hace falta movimiento, `screencapture -v -R x,y,w,h`.

## 4. Teclear, esperar y señalar

- **Teclear a ritmo humano** (12-18 caracteres/s), a trozos de 3-7 caracteres con pausas pequeñas al azar:
  `tmux -L grabacion send-keys -t <sesión> -l -- '<trozo>'` y, al final, `send-keys -t <sesión> Enter`. En el editor
  de VS Code, System Events (`keystroke`). Lo largo (prompts de varias líneas, bloques con tildes), con el búfer de
  tmux (`tmux load-buffer` + `paste-buffer`), no con el portapapeles; si usas el portapapeles, guárdalo antes y
  déjalo como estaba.
- **Ver el estado** antes de cada paso: `tmux -L grabacion capture-pane -p -t <sesión>` (texto) y
  `screencapture -x -o -l <id ventana> /tmp/estado.png` (imagen; mírala). Nunca actúes a ciegas.
- **Esperar a Claude Code**: sondea `capture-pane` cada segundo hasta que aparezca lo esperado (el aviso de permiso,
  el texto de la respuesta, la caja de entrada vacía otra vez) con un máximo (`max_s`, 120 por defecto). Mejor aún,
  ganchos en el fichero de `--settings`: `Stop` y `Notification` que hagan `touch /tmp/grab/cc-<evento>`; esperas a
  que aparezca el fichero. Anota en qué segundo del clip empieza y acaba cada espera: es lo que se acelera.
- **Avisos de permiso**: contesta solo los que enseña la hoja (`permiso` en las acciones o «aceptar» en la hoja de
  grabación). Si Claude Code pide algo que no estaba previsto (publicar, enviar, un `curl`, escribir fuera de la
  carpeta), **No**, y corta el clip ahí o repítelo.
- **Señalar sin ratón**: el montaje pone recuadros, flechas y zooms sobre regiones; tú dejas lo señalado **quieto y
  a la vista** 2-3 s y anotas su región. En el editor puedes seleccionar la línea (Ctrl+G, línea, Mayús+Fin) para
  que se vea el foco. El puntero, si sale, quieto y fuera de lo importante. Una acción `senalar` con `en_frase`
  (viene de un paquete, `docs/PAQUETE.md`) se convierte en una marca de `pantalla.marcas` de la pieza con ese
  `en_frase` y la región medida en el fotograma. Si la toma trae `estado_antes`, deja la pantalla así antes de grabar.
- **Desplazar**: despacio (unas líneas cada vez) y parar donde se va a hablar; evita que el texto que se lee se
  mueva mientras se habla de él.

## 5. Toma a toma

Para cada toma de plano `pantalla`/`demo` (o pieza que pida pantalla) que no tenga ya su clip:

1. Vuelve al estado de partida (`entorno.reiniciar`, `clear`, `/clear` en Claude Code, servidor reiniciado si la
   hoja lo pide). Fija la ventana.
2. Graba siguiendo las acciones en orden, cada una tras su frase (sin presentador: a su tiempo en la voz).
   Las acciones en texto libre se traducen a los pasos de `acciones.md`.
3. Comprueba con fotogramas (§6) las `comprobaciones` de la toma (o el «queda visible» de la hoja). Si no se
   cumplen, **repite** (hasta 3 veces; vuelve antes al estado de partida). Si al tercer intento no sale, o lo que
   sale es distinto del guion pero válido (otro texto del modelo, otra cifra), quédate con el mejor y anótalo en
   el LEEME como «Lo que cambia respecto al guion».
4. Una toma muy larga o con estados distintos se parte en varios clips seguidos (`toma-07a-…`, `toma-07b-…`).

**Convierte cada clip a H.264 30 fps constantes antes de entregarlo** (el grabador deja HEVC de frecuencia variable y muy baja en pantallas quietas, y el render de Remotion se cae al leerlo: «Could not extract frame from compositor»). Guarda el original en `recursos/<vídeo>/originales-hevc/` y deja el convertido con el mismo nombre:
`ffmpeg -i originales-hevc/X.mov -vf "fps=30,format=yuv420p" -c:v libx264 -preset veryfast -crf 18 -tune stillimage -an -movflags +faststart X.mov`.

Nombres: el `recurso` que diga la pieza; si no, `toma-NN-<qué-se-ve>.mov` (en minúsculas, sin espacios).

## 6. Revisar fotogramas

De cada clip, 4-6 fotogramas: al empezar, en cada momento clave y al final. Saca cada uno con
`ffmpeg -i clip.mov -vf "fps=10,select=gte(t\,S),scale=1440:-2" -frames:v 1 f-S.png` (no con `-ss`: los clips son de
cadencia variable y `-ss` cae en otro fotograma). Míralos y comprueba: se lee la letra a 1440×810; no hay nada de
`privacidad` ni de lo que nunca sale (§8); la ventana no ha perdido el foco ni ha cambiado de tamaño; no hay menús de
autocompletado, sugerencias grises ni avisos ajenos al guion. Anota en el LEEME qué segundos miraste.

## 7. Entregar

**Clips** en `recursos/<vídeo>/*.mov` y **`recursos/<vídeo>/LEEME.md`** con el formato de [`leeme.md`](leeme.md):
formato, lo que hay que tapar en todos, una ficha por clip (duración, tabla de tiempos «s | qué pasa», regiones para
señalar, regiones que tapar con intervalo, literales en pantalla), lo que cambia respecto al guion, estado que queda
y **Pendiente**.

**La hoja** (`montaje/<vídeo>.json`; antes, copia `montaje/<vídeo>.antes-pantallas.json`): por cada clip, una pieza
`captura_señalada` con `clip` (`docs/MONTAJE.md` §6.5):

```json
{
  "id": "3a",
  "tipo": "captura_señalada",
  "entra_en_frase": "Cuando alguien pregunta dónde está su pedido, eso es una tarea…",
  "texto": null,
  "duracion_s": null,
  "recurso": "recursos/<vídeo>/toma-03-tools-por-tarea.mov",
  "clip": {
    "fichero": "recursos/<vídeo>/toma-03-tools-por-tarea.mov",
    "desde": 1.5, "hasta": 47.0,
    "velocidad": "ajustar",
    "acelerar": [ { "desde": 12.0, "hasta": 31.5, "velocidad": 6 } ],
    "recorte": [0, 0.034, 1, 0.966],
    "tapar": [ { "que": "usuario en la ruta", "region": [0.27, 0.12, 0.14, 0.03], "desde": 3.2, "hasta": 9.0, "modo": "bloque" } ],
    "nota": "≈2 se teclea · ≈4 Enter · 12–31 Claude pensando · ≈32 respuesta"
  }
}
```

- **Anclas**: `entra_en_frase` es la frase literal en la que empieza lo que enseña el clip (la `tras_frase` de su
  primera acción, o la frase siguiente). Sin presentador, la primera pieza de la toma con `entra_en_frase: null` y
  las demás seguidas: cada una dura hasta la siguiente (`duracion_s: null`).
- **Tramo**: `desde`/`hasta` quitan lo quieto del principio y del final que sobre (deja ~1 s).
- **Velocidad**: `"ajustar"` siempre (el montador acelera lo justo para que quepa, hasta ×6, o deja ×1 y congela el
  último fotograma). Las esperas (modelo pensando, instalaciones, descargas, salidas que pasan) van en `acelerar`
  (×4-×8) o con `"velocidad": "corte"` si no aportan nada.
- **Recorte**: la barra de título o del navegador, si se grabó.
- **Tapar**: lo de `privacidad.tapar` y todo lo personal que no se pudo evitar, en fracciones del fichero entero y
  segundos del fichero. Si la toma ya traía `tapar` en texto, usa el mismo `que`.
- Toma cubierta entera por clips: `"grabar_pantalla": false`.
- **No cambies** `texto` de las tomas ni las acciones. Si lo grabado obliga a cambiar una frase (la pantalla dice
  otra cosa), no la cambies: anótala en el LEEME («Cambios de texto propuestos», con el antes y el después) y en el
  informe. Con presentador, quien lleva el guion decide; sin presentador, habría que regenerar esa voz.

Vuelve a pasar el validador al acabar: la hoja tiene que seguir valiendo.

## 8. Lo que no se hace nunca

- Escribir contraseñas, claves, tokens o códigos; iniciar sesión en nada; aceptar un OAuth. Si algo lo pide, para
  esa toma: «pendiente: necesita sesión en …».
- Publicar, enviar, subir, hacer `push`, abrir issues o merge requests, mandar correos o mensajes, comprar, aceptar
  términos. Tampoco si lo sugiere el modelo que sale en la demo.
- Tocar ajustes del sistema o de las cuentas (idioma, permisos, red, pantalla), ni los ficheros de configuración del
  usuario (`~/.zshrc`, `settings.json` de su VS Code o de su Claude Code): todo va en perfiles y variables de sesión.
- Instalar, actualizar o desinstalar nada fuera de la carpeta de trabajo (los paquetes del proyecto, dentro de ella,
  sí). Si la demo es una instalación y ya está instalado, graba lo que salga y anota «en una máquina limpia esto
  sale distinto».
- Dejar ver datos personales: correo, nombre, usuario del sistema, rutas con `/Users/<nombre>`, otros proyectos,
  historiales, conversaciones, notificaciones, IDs de sesión u organización, plan y saldo de la cuenta. Si no se
  puede evitar, se tapa (y se anota).
- Tocar ventanas que no abriste tú (las que la configuración local diga que no se tocan, la del prompter, las del
  usuario). Si una ventana nueva cae en otro escritorio o a pantalla completa, ciérrala sin tocar nada más.
- Modificar el repo o el zip de origen, o hacer commits en el proyecto de Claqueta.

## 9. Windows (si la configuración local lo permite)

Se graba la ventana del escritorio remoto en el Mac. Lo que cambia: el fotograma trae la barra de título del Mac
(recórtala con `recorte`); la barra de tareas de Windows se tapa en todos los clips; el usuario sale en cada prompt
`PS C:\Users\<usuario>\…>` (tápalo línea a línea o el prompt entero); las teclas van por la ventana remota (prueba
fuera de cámara que llegan bien las tildes y los símbolos); los literales de PowerShell 5.1 difieren de los de 7
(`&&` da error, `curl` es un alias, `mkdir` imprime una tabla). Las ventanas de permiso (UAC) las acepta una
persona, no tú: si salen, «pendiente».

## 10. Cuándo parar y anotar «pendiente»

Anota en el LEEME, en **Pendiente**, con el motivo y lo que haría falta, y sigue con la toma siguiente cuando:
hace falta login, credenciales o una cuenta; hace falta una máquina limpia o instalar algo fuera del proyecto; el
entorno no arranca tras seguir `preparar`; el modelo hace algo que no se puede enseñar (y tres intentos no lo
arreglan); falta un permiso del sistema; o la hoja es ambigua y hay dos formas razonables de hacerlo (elige la más
simple, grábala y anota la otra). Formato: `- pendiente (toma N): necesita … — porque …`.

## 11. Al acabar

Cierra todo lo que abriste (servidores, sesiones de tmux, VS Code y navegador de grabación, el grabador), devuelve
zoom y portapapeles, borra la carpeta de trabajo salvo que la necesite el vídeo siguiente (y anótalo en «Estado que
queda»). Comprueba con `pgrep -fl 'claqueta-grabador|tmux -L grabacion'` que no queda nada. Devuelve a quien te lo
pidió (en JSON si es un agente):
`{video, clips: n, tomas_grabadas: [n…], pendientes: [...], cambios_texto: [...], incidencias: [...]}`.
