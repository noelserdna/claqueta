# Contrato entre las piezas

Claqueta no sabe nada del contenido. Trabaja sobre una **carpeta de proyecto** y deja las grabaciones en una **carpeta de tomas**.

## 1. Carpeta de proyecto (entrada, solo lectura)

```
proyecto/
  prompter/NN-código.txt     # un fichero por vídeo; obligatorio
  montaje/NN-código.json     # opcional; lo usa el montador
  hojas-grabacion/NN-código.md  # opcional; el prompter la enlaza
```

### prompter/*.txt
Texto plano UTF-8.
- `=== TOMA 7 · Bloque 3 (2/4) · demo ===` abre una toma. Campos separados por ` · `: número, etiqueta libre (puede contener ` · `), y el último es el **plano**: `cámara` (también vale `camara`, sin tilde), `pantalla` o `demo`.
- Cada línea es una frase que se lee. Línea en blanco = pausa.
- `>> texto` = acción que hace el presentador (no se lee). Si es `>> teclear: …`, lo que sigue a `teclear:` se puede copiar. Una línea que empiece por `▸` (como se pintan las acciones) también es una acción.
- `(( texto ))` = nota de lo que se dice según salga en directo.
- `--- TEXTO ---` = cabecera de variante; el texto es libre (`--- SI sale A ---`, `--- SI sale B (da error) ---`, `--- COMÚN ---`, `--- SIGUE ---`…). Lo que va debajo, hasta la cabecera siguiente, es esa variante.
- MAYÚSCULAS = palabra acentuada.

El prompter lee también, si existe, `montaje/NN-código.json` para dos cosas:
- una toma con `"grabar_pantalla": false` se graba solo con cámara y voz aunque su plano sea `pantalla` o `demo` (la pantalla sale de clips ya grabados; no se pide ventana);
- en una toma cuya demo ya está grabada (alguna pieza con `clip`, o «solo cámara» por lo anterior) el prompter **no enseña las acciones** (`>>`, `▸`, «teclear» y su «copiar»), ni en la toma ni en el aviso de la siguiente.

El **texto hablado** de una toma = sus líneas, sin las `>> `, sin las `(( ))` y sin las cabeceras de variante.

## 1b. Trozos: lo que cabe en una pantalla

Una toma que no cabe entera en una pantalla del cristal se graba **por trozos**; cada trozo es una unidad de grabación (sus intentos, su «buena», su veredicto). La toma es buena cuando lo son todos sus trozos. Una toma que cabe es un solo trozo y se graba como siempre (sin carpeta `trozo-T`).

- **Dónde se corta**: entre párrafos (línea en blanco o cabecera de variante) y, si no queda otra, entre frases (la línea anterior acaba en `.` `?` `!` `…`, con comillas o paréntesis de cierre). Nunca a mitad de frase. Entre los repartos posibles: el que deja menos trozos (cada pantalla se llena antes de pasar a otra) y, con esos, el más parejo y con más cortes entre párrafos.
- **Con qué se mide**: la página mide cada toma, en una caja oculta con el mismo estilo que el texto del modo F (letra semi-condensada, interlineado 1,08), en la columna del cristal: 1000 px de ancho y todo el alto bajo la franja (600 − 60 − 8 = 532 px), con la letra elegida (nunca por debajo de 40 px; no se encoge para meter más). La medida no depende de la ventana de cada momento.
- **Estable**: el mismo texto con la misma letra da los mismos trozos. Al grabar el primer trozo, el reparto se guarda con la toma (`toma-NN/trozos.json`) y desde entonces manda ese, aunque cambie la letra. Si cambia el guion de la toma, vale uno nuevo (el viejo queda como `trozos-<id>.json`, y sus intentos, en disco, sin contar).
- **Rango de cada trozo** (todos `[desde, hasta)`, contados en la toma): `lineas` (índices de las líneas del guion de la toma), `frases` (índices de su texto hablado) y `palabras` (índices de las palabras de ese texto, separadas por espacios). Un reparto se identifica con `reparto` (12 cifras hexadecimales).

## 2. Carpeta de tomas (salida del grabador)

```
tomas/<vídeo>/toma-07/intento-2/
  camara.mov      # si el plano lleva cámara
  pantalla.mov    # si el plano es pantalla o demo
  voz.wav         # micrófono, PCM 48 kHz mono, 24 bit
  toma.json       # ficha
tomas/<vídeo>/toma-08/trozos.json            # toma grabada por trozos: el reparto (§1b)
tomas/<vídeo>/toma-08/trozo-2/intento-1/…    # lo mismo que arriba, por trozo
```
`<vídeo>` = nombre del .txt sin extensión (p. ej. `15-1.3.70`). Números con dos cifras.

### toma.json
```json
{
  "version": 1,
  "video": "15-1.3.70", "toma": 7, "intento": 2,
  "plano": "demo", "etiqueta": "Bloque 3 (2/4)",
  "texto": ["frase 1", "frase 2"],
  "texto_sha256": "…",
  "estado": "grabada | buena | descartada",
  "inicio_reloj": "2026-12-05T17:03:21.512+01:00",
  "duracion_s": 41.2,
  "pistas": {
    "camara":   { "fichero": "camara.mov",   "inicio_s": 0.000, "fps": 30, "ancho": 3840, "alto": 2160, "fotogramas": 1236, "perdidos": 0 },
    "pantalla": { "fichero": "pantalla.mov", "inicio_s": 0.012, "fps": 30, "ancho": 3840, "alto": 2160, "fotogramas": 1235, "perdidos": 0, "ventana": "Code — demo-incidencias" },
    "voz":      { "fichero": "voz.wav",      "inicio_s": 0.004, "hz": 48000 }
  },
  "veredicto": null
}
```
`inicio_s` de cada pista es su desfase respecto al instante cero común de la toma (reloj del sistema). Con eso el montador las alinea.

**Voz existente.** Si la hoja de montaje trae `"voz_existente": "voz/a01/toma-{nn}.mp3"` (nivel vídeo; también por toma, `tomas[i].voz_existente`, y `null` en una toma la graba con micro), la toma se graba **sin micro**: el grabador recibe solo `["pantalla"]` (o `["camara","pantalla"]` si hay cámara y el vídeo no es `"presentador": false`), el audio suena mientras se graba y, al parar, el prompter lo convierte en `voz.wav` (48 kHz, mono, 24 bit) en la carpeta del intento. La ficha lleva `"voz_existente": "voz/a01/toma-03.mp3"` y
```json
"voz": { "fichero": "voz.wav", "inicio_s": 0.183, "hz": 48000, "origen": "existente" }
```
donde `inicio_s` es el desfase entre el instante en que el audio empezó a sonar y el cero de la toma (`inicio_reloj` de `grabando`). Si no se pudo medir, `inicio_s` es 0 y la pista lleva `nota`. La ruta es relativa al proyecto (`{nn}` = número de toma con dos cifras, `{n}` sin ceros); con voz existente la toma va siempre entera (sin trozos). Una toma ya preparada a mano con solo la pista `voz` (sin pantalla ni cámara) también vale: el montador la trata como grabada solo con voz.

En un **trozo**, `texto` es solo el de ese trozo (lo que dice ese intento y lo que se alinea) y la ficha lleva además:
```json
"trozo": { "k": 2, "de": 3, "reparto": "1128a01b8ea1", "lineas": [3, 5], "frases": [2, 4], "palabras": [20, 41] },
"toma_texto_sha256": "…"
```
`toma-NN/trozos.json`: `{ "version": 1, "id", "huella_lineas", "texto_sha256", "tam", "fijado", "trozos": [{ "k", "lineas", "frases", "palabras" }] }`.

## 3. Carpeta compartida (cola hacia el procesador)

```
compartida/
  entrada/<vídeo>/toma-07-intento-2/{voz-16k.wav, toma.json}   # la deja el prompter al marcar «buena»
  hecho/<vídeo>/toma-07-intento-2/tiempos.json                 # la deja el procesador
  clips/<vídeo>/toma-07/intento-2/…                            # copia de los clips buenos, al cerrar sesión
```
Un trozo va igual, con `-trozo-T` en el nombre de la cola (`toma-08-trozo-2-intento-1`) y `trozo-T/` en la ruta de los clips (`clips/<vídeo>/toma-08/trozo-2/intento-1/`).
Siempre se escribe con nombre `.tmp` y se renombra al acabar.

## 4. Prompter ↔ grabador

El prompter (Node) arranca el grabador como proceso hijo y habla con él por **líneas JSON**: órdenes por la entrada estándar, sucesos por la salida estándar. Los mensajes para humanos van por la salida de error.

Órdenes:
```json
{"cmd":"dispositivos"}
{"cmd":"ventanas"}
{"cmd":"preparar","camara":"<id o null>","micro":"<id o null>","ventana":<id numérico o null>,"fps":30}
{"cmd":"grabar","dir":"/ruta/absoluta/intento-2","pistas":["camara","pantalla","voz"]}
{"cmd":"parar"}
{"cmd":"miniatura","fps":8}
{"cmd":"salir"}
```
Sucesos:
```json
{"ev":"listo","version":"0.1.0"}
{"ev":"dispositivos","camaras":[{"id":"…","nombre":"…"}],"micros":[{"id":"…","nombre":"…"}]}
{"ev":"ventanas","ventanas":[{"id":1234,"app":"Code","titulo":"…","ancho":1920,"alto":1080}]}
{"ev":"preparado","camara":{…},"micro":{…},"ventana":{…}}
{"ev":"grabando","inicio_reloj":"…"}
{"ev":"nivel","db":-18.2,"pico":-9.4}
{"ev":"miniatura","jpeg":"<JPEG en base64>"}
{"ev":"parado","duracion_s":41.2,"pistas":{ …como en toma.json… }}
{"ev":"error","codigo":"permiso_camara|permiso_micro|permiso_pantalla|sin_dispositivo|ventana_cerrada|disco|interno","mensaje":"…"}
```
- `preparar` deja las sesiones de captura abiertas y calientes para que `grabar` arranque en menos de 200 ms.
- `nivel` se emite unas 16 veces por segundo mientras hay micro preparado (para el medidor): `db` es el RMS y `pico` el pico de ese bloque, en dBFS.
- `miniatura` (desde la versión 0.2.0): con `fps` > 0 (máx. 15) el grabador emite, mientras haya cámara preparada, el fotograma reducido a JPEG de 144 px de alto, sin invertir; con `fps` 0 deja de hacerlo. Se salta un fotograma si el anterior aún no ha terminado, y nunca retrasa la grabación. El prompter la pide solo mientras alguna página mira `/api/camara.mjpg`.
- El prompter manda `preparar` (sin ventana) en cuanto el grabador está listo, aunque aún no se haya entrado en un vídeo: así el medidor y la miniatura funcionan desde el principio.
- El grabador escribe los ficheros de pista; `toma.json` lo escribe el prompter con lo que devuelve `parado`.
- Si el grabador muere, el prompter lo dice en pantalla y lo vuelve a arrancar; lo grabado hasta ahí debe quedar legible (MOV fragmentado).

## 5. Teclas del prompter

| Tecla | Acción |
|---|---|
| Espacio | grabar / parar |
| B o → | buena y siguiente (el trozo siguiente o, si era el último, la toma siguiente) |
| R o ← | repetir ese trozo (descarta el intento y prepara el siguiente) |
| ↑ / ↓ | trozo o toma anterior / siguiente sin grabar |
| E | espejo |
| M | ocultar / mostrar el medidor del micro |
| K | ocultar / mostrar la miniatura de la cámara |
| + / − | tamaño de letra |

Un pedal o mando que envíe teclas se configura para mandar estas.

## 6. tiempos.json (salida del procesador)

`hecho/<vídeo>/toma-07-intento-2/tiempos.json`:
```json
{
  "version": 1,
  "video": "15-1.3.70", "toma": 7, "intento": 2,
  "duracion_s": 41.2,
  "veredicto": "ok | revisar | falsa",
  "falta": 0.0,
  "notas": [ "frase 3 dicha con otras palabras en 0:12.5: «…»", "posible tropiezo en 0:16.8: «…»" ],
  "wer": 0.03,
  "diff": [ { "op": "sub|omi|ins", "guion": "modelo", "dicho": "modelos", "t": 12.48 } ],
  "voz": { "inicio": 0.84, "fin": 39.90 },
  "frases": [
    { "i": 0, "texto": "frase tal cual el guion", "inicio": 0.84, "fin": 4.31,
      "palabras": [ { "w": "hola", "inicio": 0.84, "fin": 1.10 } ],
      "dicho": [ { "w": "Hola", "inicio": 0.84, "fin": 1.10 } ] },
    { "i": 1, "texto": "frase que no se dijo", "inicio": 5.02, "fin": 5.02, "omitida": true, "palabras": [ … ], "dicho": [] }
  ],
  "dicho": [ { "w": "Hola", "inicio": 0.84, "fin": 1.10, "frase": 0 } ],
  "improvisaciones": [ { "tipo": "añadido | otras palabras | no dicha", "frase": 0, "t": 0.84, "dicho": "…" } ],
  "silencios": [ { "inicio": 4.31, "fin": 5.02 } ],
  "herramientas": { "asr": "…", "alineador": "…" }
}
```
- `frases[i]` corresponde a `toma.json.texto[i]` (mismo orden, mismo texto). En un trozo, las de su `texto` (numeradas desde 0); `trozo` se copia tal cual de `toma.json`, para saber dónde cae en la toma.
- Los tiempos son segundos desde el inicio de `voz.wav`. Para pasar a una pista de vídeo: `t + pistas.voz.inicio_s − pistas.<pista>.inicio_s`.
- `frases[i].inicio`/`fin` van de la primera a la última palabra **dicha** de esa frase (con lo que el presentador añadió); `dicho` son esas palabras tal cual, con su tiempo (subtítulos y texto en pantalla salen de aquí). `palabras` son las del guion, con el tiempo de la dicha con la que casan (las demás, repartidas). Una frase que no se dijo lleva `omitida: true` y un instante (`inicio == fin`) donde empieza la siguiente dicha: lo que se ancle en ella cae en su sitio.
- **El veredicto solo informa.** Lo que el presentador marca como «buena» es bueno: el veredicto nunca descarta una toma ni frena el montaje (tampoco el automático). Se calcula **por contenido** (`procesador/claqueta_procesador/contenido.py`): improvisar, añadir o decir una frase con otras palabras no cuenta como fallo. `ok` casi siempre; `revisar` si falta más de un tercio del contenido del guion (`falta`); `falsa` solo si falta más del 60 % o no hay voz (fallo técnico: sin audio, fichero roto); aun así se monta si se puede, y se avisa. `notas` recoge lo informativo (frases no dichas, dichas con otras palabras, posibles tropiezos). `wer` y `diff` son solo datos. Umbrales en `procesador/config.toml`, `[veredicto]`.

## 7. Transporte Mac ↔ PC

La «carpeta compartida» es una carpeta local del Mac (`--compartida`) que el prompter sincroniza con el PC por `rsync` sobre SSH (`--pc usuario@host:ruta`, p. ej. un alias de `~/.ssh/config`):
- al marcar «buena»: sube `entrada/` (audio ligero + ficha);
- mientras haya tomas sin veredicto: baja `hecho/` cada pocos segundos;
- en segundo plano, en cuanto una toma o un trozo es «buena» y no se está grabando: sube sus clips a `clips/` (con límite de ancho de banda `bwlimit_kbps`, reanudable; si empieza una grabación se corta y sigue al parar). `clips_auto: false` en la configuración del prompter lo deja como antes: solo al cerrar sesión o con «enviar clips» (S);
Sin `--pc`, la carpeta se puede compartir con cualquier otro sistema (Syncthing, disco de red).

**Proxy de cámara.** Al llegar cada `camara.mov` a `clips/` (y llevar 20 s quieto), el procesador deja al lado `camara.proxy.mp4`: la misma imagen a 1440 px de alto (margen para el zoom ×1,12 de los cortes y los recortes con salida 1080p), H.264 con GOP de 15 sin fotogramas B, BT.709, sin audio y con los mismos instantes de cada fotograma (`-fps_mode passthrough`), así que la sincronía con la voz no cambia. Se hace en el PC de `trabajadores.json` que tenga `"proxy"` (NVENC/NVDEC) o, si no, en el PC de la cola con libx264 (`[proxy]` de `config.toml`). El montador lo usa si existe y no es más viejo que el clip (si no, el original, con aviso; `--sin-proxy` fuerza los originales); el render repartido solo envía lo que cita el plan, así que a Colab solo suben proxies. El montaje automático espera a los proxies (como mucho 30 min). Ningún original se toca.

## 8. Proyecto de montaje (entrada del montador)

El montador recibe por vídeo: `montaje/NN-código.json` (del proyecto), los `tiempos.json` de las tomas buenas y los clips. Formato de `montaje/*.json`: ver `docs/MONTAJE.md`.

Una toma grabada por trozos se **compone** con los trozos buenos del último reparto completo, en orden (si falta alguno, vale la toma entera de antes, si la hay):
- cada trozo se recorta de su voz: por dentro, de 0,25 s antes de la primera palabra a 0,3 s después de la última; por fuera (principio de la toma y final) entero, que ya lo recorta el montaje normal;
- los tiempos de frases, palabras, lo dicho y los silencios se desplazan a la toma compuesta; el veredicto es el peor de los trozos (y, como en una toma entera, solo informa);
- cada pista (cámara, pantalla, voz) es una sucesión de ficheros (`partes`, sin recodificar), cada uno con su desfase; el audio se funde 2 fotogramas en cada unión;
- el corte de cámara entre trozos se disimula: si la tarjeta del presentador se mueve cerca (cambio de plano, entra una pieza o una captura), el corte cae dentro del movimiento (si el cambio llega hasta 0,7 s después, se adelanta); si no, el corte va con un zoom de la cámara (×1,12, y en el corte siguiente vuelve).
