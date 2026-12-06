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
- `>> texto` = acción que hace el presentador (no se lee). Si es `>> teclear: …`, lo que sigue a `teclear:` se puede copiar.
- `(( texto ))` = nota de lo que se dice según salga en directo.
- `--- TEXTO ---` = cabecera de variante; el texto es libre (`--- SI sale A ---`, `--- SI sale B (da error) ---`, `--- COMÚN ---`, `--- SIGUE ---`…). Lo que va debajo, hasta la cabecera siguiente, es esa variante.
- MAYÚSCULAS = palabra acentuada.

El prompter lee también, si existe, `montaje/NN-código.json` para una cosa: una toma con `"grabar_pantalla": false` se graba solo con cámara y voz aunque su plano sea `pantalla` o `demo` (la pantalla sale de clips ya grabados; no se pide ventana).

El **texto hablado** de una toma = sus líneas, sin las `>> `, sin las `(( ))` y sin las cabeceras de variante.

## 2. Carpeta de tomas (salida del grabador)

```
tomas/<vídeo>/toma-07/intento-2/
  camara.mov      # si el plano lleva cámara
  pantalla.mov    # si el plano es pantalla o demo
  voz.wav         # micrófono, PCM 48 kHz mono, 24 bit
  toma.json       # ficha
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

## 3. Carpeta compartida (cola hacia el procesador)

```
compartida/
  entrada/<vídeo>/toma-07-intento-2/{voz-16k.wav, toma.json}   # la deja el prompter al marcar «buena»
  hecho/<vídeo>/toma-07-intento-2/tiempos.json                 # la deja el procesador
  clips/<vídeo>/toma-07/intento-2/…                            # copia de los clips buenos, al cerrar sesión
```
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
| B o → | buena y siguiente toma |
| R o ← | repetir (descarta el intento y prepara el siguiente) |
| ↑ / ↓ | toma anterior / siguiente sin grabar |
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
  "wer": 0.03,
  "diff": [ { "op": "sub|omi|ins", "guion": "modelo", "dicho": "modelos", "t": 12.48 } ],
  "voz": { "inicio": 0.84, "fin": 39.90 },
  "frases": [
    { "i": 0, "texto": "frase tal cual el guion", "inicio": 0.84, "fin": 4.31,
      "palabras": [ { "w": "hola", "inicio": 0.84, "fin": 1.10 } ] }
  ],
  "silencios": [ { "inicio": 4.31, "fin": 5.02 } ],
  "herramientas": { "asr": "…", "alineador": "…" }
}
```
- `frases[i]` corresponde a `toma.json.texto[i]` (mismo orden, mismo texto).
- Los tiempos son segundos desde el inicio de `voz.wav`. Para pasar a una pista de vídeo: `t + pistas.voz.inicio_s − pistas.<pista>.inicio_s`.
- `veredicto`: `ok` si se dijo el guion (WER ≤ 0,08 y sin frase entera omitida), `falsa` si WER > 0,4 o falta más de la mitad, `revisar` en medio. Umbrales en `procesador/config.toml`.

## 7. Transporte Mac ↔ PC

La «carpeta compartida» es una carpeta local del Mac (`--compartida`) que el prompter sincroniza con el PC por `rsync` sobre SSH (`--pc usuario@host:ruta`, p. ej. un alias de `~/.ssh/config`):
- al marcar «buena»: sube `entrada/` (audio ligero + ficha);
- mientras haya tomas sin veredicto: baja `hecho/` cada pocos segundos;
- al cerrar sesión (o con el botón «enviar clips»): sube `clips/` con los vídeos de las tomas buenas, con límite de ancho de banda y reanudable.
Sin `--pc`, la carpeta se puede compartir con cualquier otro sistema (Syncthing, disco de red).

## 8. Proyecto de montaje (entrada del montador)

El montador recibe por vídeo: `montaje/NN-código.json` (del proyecto), los `tiempos.json` de las tomas buenas y los clips. Formato de `montaje/*.json`: ver `docs/MONTAJE.md`.
