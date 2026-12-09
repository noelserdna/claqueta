---
name: claqueta-producir
description: Produce de punta a punta y sin interfaz uno o varios vídeos de un proyecto Claqueta a partir de un encargo (encargo.json + hojas de montaje) o de un paquete (guion + voces por toma, docs/PAQUETE.md): importa el paquete, comprueba el encargo, lleva la voz a la cola y espera sus tiempos, graba las pantallas (con claqueta-grabar-pantallas), monta con --web y entrega MP4, subtítulos .vtt, capítulos, informe y entrega.json en entregas/<vídeo>/. Úsala cuando pidan «produce el vídeo <x>», «monta y entrega <x> de Claqueta», «haz el encargo de <proyecto>» o cuando un agente coordinador pase un encargo de Claqueta. No es para grabar al presentador.
---

# Producir un vídeo de Claqueta sin interfaz

Haces lo que haría una persona con Claqueta, pero sin abrir el prompter ni un editor: del encargo al MP4 publicable.
Escribe todo en español. Contratos: `docs/ENCARGO.md` y `docs/PAQUETE.md` (lo que recibes y lo que entregas), `docs/CONTRATO.md` (tomas, cola, tiempos),
`docs/MONTAJE.md` (hoja, montaje, verificación). Plantilla de encargo: [`plantilla-encargo.json`](plantilla-encargo.json).

Rutas de abajo: `<claqueta>` es la raíz del repositorio de Claqueta en esta máquina; `<proyecto>`, la carpeta del
encargo; `<pc>`, el PC de proceso (`usuario@host`, o un alias de SSH) con su carpeta de trabajo `~/claqueta`
(`cola/`, `proyectos/`, `salida/`, `montador/`). Si no hay PC de proceso, todo corre en este ordenador con las
mismas órdenes y carpetas locales.

## 0. Importar el paquete, si llega uno, y comprobar el encargo (siempre lo primero)

Si lo que te pasan es un **paquete** (una carpeta por vídeo con `video.json`, `guion.txt`, `voz/toma-NN.mp3` y
`.txt`, `tomas.json`, `entorno.json`: `docs/PAQUETE.md`), impórtalo al proyecto antes de nada, uno por vídeo:

```bash
node <claqueta>/bin/claqueta-encargo.mjs importar <carpeta-paquete> <proyecto> --json
```

Crea o actualiza `prompter/<vídeo>.txt`, `voz/<vídeo>/`, `montaje/<vídeo>.json` y la entrada del vídeo en
`encargo.json`, conservando lo ya grabado (piezas con clip, marcas, tapas), y pasa `comprobar`. Con `ok: false`
devuelve los `errores` (o los problemas de `comprobar`) a quien encarga y para: el paquete se arregla en origen, no
aquí. Los `avisos` (anclas que han desaparecido de piezas ya grabadas, sobre todo) van al informe; arregla a mano las
anclas antes de grabar. Los `resaltar` del paquete llegan como acciones `senalar` con `en_frase`: quien graba mide la
región y deja la marca con ese `en_frase`. Si no hay paquete, el encargo ya está escrito: compruébalo.

```bash
node <claqueta>/bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] --json
```

- Con `ok: false` **no hagas nada más**: devuelve a quien encarga la lista de `problemas` de nivel `error` (vídeo,
  toma, campo y mensaje), dicha de forma que pueda arreglarla sin preguntarte, y para.
- Con avisos, sigue y llévalos al informe final.
- Lee `~/.claqueta/skills-local.md` si existe (PC de proceso, rutas, preferencias de quien produce, cola de render).
  Manda sobre lo de aquí. Si no dice cuál es `<pc>`, mira `pc` en `~/.claqueta.toml` (`<pc>:~/claqueta/cola`).

Para cada vídeo del encargo, en serie (§1-§6). Un fallo en un vídeo no para los demás: va al informe.

## 1. La voz

Según `voz` del encargo:

**`"existente"`** (la voz ya está). Cada toma acaba como «toma preparada a mano solo con voz»
(`docs/CONTRATO.md` §2, último párrafo) y se encola para el procesador:

1. Si ya existe `<tomas>/<vídeo>/toma-NN/intento-K/{voz.wav,toma.json}` con `"estado": "buena"`, úsala.
   Si no, créala desde el audio de `voz_existente` de la hoja:
   `ffmpeg -i <proyecto>/<voz de la toma> -ar 48000 -ac 1 -c:a pcm_s24le voz.wav` y un `toma.json` con
   `{version: 1, video, toma, intento: 1, plano, etiqueta: <bloque>, texto: <texto de la hoja>, estado: "buena",
   duracion_s: <ffprobe>, pistas: {voz: {fichero: "voz.wav", inicio_s: 0, hz: 48000}}, veredicto: null,
   voz_existente: <ruta>}`. No toques las que ya estén.
2. Si la cola ya tiene su `tiempos.json` (`<pc>:~/claqueta/cola/hecho/<vídeo>/toma-NN-intento-K/tiempos.json`) y el
   `texto` no ha cambiado, no la vuelvas a encolar.
3. Encola: en una carpeta local `<cola local>/entrada/<vídeo>/toma-NN-intento-K/` deja `voz-16k.wav`
   (`ffmpeg -i voz.wav -ar 16000 -ac 1 voz-16k.wav`) y una copia de `toma.json`. Súbelo **audio primero y ficha
   después** (la ficha avisa al procesador de que la entrada está completa):
   `rsync -a --exclude toma.json <cola local>/entrada/ <pc>:~/claqueta/cola/entrada/` y luego sin `--exclude`.
   Sube también la toma entera a `clips/`: `rsync -a <tomas>/<vídeo>/ <pc>:~/claqueta/cola/clips/<vídeo>/`
   (el montador lee de ahí `voz.wav` y `toma.json`).
4. Espera los tiempos: cada 30 s, `ssh <pc> 'ls ~/claqueta/cola/hecho/<vídeo>/*/tiempos.json'`, hasta tener uno
   por toma (como mucho 30 min; si en 5 min no ha aparecido ninguno, mira si el procesador está en marcha y, si no,
   para y anótalo). Usa una espera en segundo plano, no un bucle que bloquee. Baja `hecho/<vídeo>/` a una carpeta
   local: los necesita quien graba las pantallas para ir al ritmo de la voz.
   El `veredicto` solo informa: `revisar`/`falsa` con voz sintética suelen ser palabras que el reconocedor oye mal
   (siglas, nombres de código); van al informe, no paran nada.

*Otra forma*, si el encargo lo prefiere (pantalla grabada mientras pasa la voz): con el prompter arrancado sin
navegador (`CLAQUETA_NO_ABRIR=1 <claqueta>/claqueta`, o
`node <claqueta>/prompter/servidor.mjs --proyecto <proyecto> --tomas <tomas> --pc <pc>:~/claqueta/cola`), por toma
`node <claqueta>/prompter/claqueta-grabar-voz.mjs <vídeo> <toma> --ventana <app> --reproduccion ninguna --buena`.
Graba la pantalla, convierte la voz en `voz.wav`, marca la toma buena y la encola. Con voz existente y sin
presentador exige una ventana (no sirve para tomas sin pantalla).

**`"presentador"`** (la graba una persona con el prompter). No puedes grabarla tú. Las pantallas van **antes** (el
prompter le enseña el clip mientras lee), así que: §2, y luego devuelve «falta que el presentador grabe las tomas
…» con la lista. Si ya hay tomas buenas en la cola con sus tiempos, sigue con §3 para las que estén completas.

## 2. Las pantallas

Para cada vídeo con tomas de pantalla sin clip, usa la skill **claqueta-grabar-pantallas** (un agente por vídeo y
**en serie**: una pantalla, un teclado). Dale el proyecto, el vídeo y la carpeta local con los `tiempos.json` de §1.
Recoge su resultado (`clips`, `pendientes`, `cambios_texto`, `incidencias`).

Después, vuelve a pasar el validador. Si la grabación propone cambiar frases (`cambios_texto`) y la voz es
existente, **no** las cambies: la voz ya dice lo que dice; van al informe como decisión de quien encarga.

## 3. Montar

1. Sube el proyecto al PC (solo lo que lee el montador):
   `rsync -a <proyecto>/{encargo.json,montaje,regiones,tema.json,recursos} <pc>:~/claqueta/proyectos/<nombre>/`
   (lo que no exista, fuera de la lista). `<nombre>`: el de la carpeta del proyecto.
2. En el PC, desde `~/claqueta/montador`, con `P=~/claqueta/proyectos/<nombre>`, `C=~/claqueta/cola`,
   `S=~/claqueta/salida`:
   - **Ajuste a lo dicho** (informe y propuesta, no toca la hoja):
     `node bin/claqueta-ajustar-montaje.mjs <vídeo> --proyecto $P --tomas $C/clips --tiempos $C/hecho --salida $S`
     → `$S/<vídeo>.ajuste.md` y `$S/<vídeo>.ajustado.json`.
   - **Plan y verificación** (rápido, sin render; con `--web` deja ya `.vtt` y capítulos):
     `node bin/claqueta-montar.mjs <vídeo> --proyecto $P --tomas $C/clips --tiempos $C/hecho --hoja $S/<vídeo>.ajustado.json --salida $S/<vídeo>.mp4 --solo-plan --web`.
     Si sale con errores de verificación (`camara`, `solape`, `fuera`, `tapar`, `vacio`, `transicion`), arréglalos en
     la hoja o en `regiones/` del proyecto (huecos sin clip, tapas que faltan) y repite. No uses `--sin-verificar`.
   - **Render** (largo: en segundo plano, que siga aunque se corte la sesión). **Con varios PC o Colab
     configurados** (hay `~/claqueta/trabajadores.json` y la configuración local autoriza el render repartido), el
     repartido directamente, con las mismas opciones y `--web`:
     `bin/claqueta-render-fondo.sh <vídeo> --hoja $S/<vídeo>.ajustado.json --web` (log en `$S/<vídeo>.render.log`,
     acaba en «FIN <código>»; espera con `systemctl --user is-active render-<vídeo>`). Pasa a `claqueta-montar
     --solo-plan` todas sus opciones (`--hoja`, `--web`…) y, al acabar, deja el MP4 en H.264 1080p30, AAC mono y
     faststart, con `.vtt` y capítulos, igual que `claqueta-montar --web`. **Sin trabajadores**, en este PC:
     `systemd-run --user --unit=claqueta-<vídeo> --working-directory=<montador> bash -c "node bin/claqueta-montar.mjs <vídeo> --proyecto $P --tomas $C/clips --tiempos $C/hecho --hoja $S/<vídeo>.ajustado.json --salida $S/<vídeo>.mp4 --web > $S/<vídeo>.render.log 2>&1"` (no `nohup … &` por SSH: en WSL muere al cerrar la conexión; espera con `systemctl --user is-active claqueta-<vídeo>`)
     y espera a que aparezca el MP4 y el log termine.
   - Si el PC tiene el **montaje automático** (`claqueta-montar-listos`, temporizador), también puede hacer el
     borrador y su revisión solo: `node bin/claqueta-montar-listos.mjs --proyecto $P --cola $C --salida $S --video <vídeo>`.
     Su vídeo final no es la salida web: la entrega sigue siendo la de arriba.
3. **Revisión** sin verlo en tiempo real: `bin/claqueta-revisar.sh $S/<vídeo>.mp4 $S/revision-<vídeo>`
   (hojas de contacto cada 2 s, silencios de más de 0,7 s, transcripción). Mira las hojas de contacto: que no haya
   tramos de animática, huecos vacíos ni nada personal sin tapar.

## 4. Recoger y entregar (siempre el último paso)

Baja de `<pc>:~/claqueta/salida/` a una carpeta local `<salida>` lo del vídeo (`rsync -a`): `<vídeo>.mp4`, `.vtt`,
`.capitulos.json`, `.capitulos.vtt` y `.plan.json`. Escribe tus notas para el informe
(§5: decisiones pendientes, lo que no cuadró del `.ajuste.md`, qué se hizo) en `<salida>/<vídeo>.notas.md` y entrega:

```bash
node <claqueta>/bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida> --notas <salida>/<vídeo>.notas.md --json
```

Deja en `entregas/<vídeo>/` (la entrega anterior pasa a `vN/`) el MP4, subtítulos, capítulos, plan, el informe
`<vídeo>.informe.md` y `entrega.json` con `estado`: `ok` (verificación sin errores ni avisos y sin tramos a más de ×2
fuera de las esperas), `revisar` (hay avisos; están en `avisos`) o `fallo` (no hay MP4). Mide el MP4 con `ffprobe`
frente al plan. Si el encargo pide `clips` o `leeme`, copia además los `.mov` y el `LEEME.md` de `recursos/<vídeo>/`
a esa carpeta. Formato exacto: `docs/PAQUETE.md` §3.

## 5. Informe: `<vídeo>.informe.md`

Lo escribe `entregar` (§4) con la verificación del plan, los tramos rápidos y los pendientes del LEEME; lo tuyo va en
las notas que le pasas con `--notas`. Corto, para quien encargó, empezando por lo que tiene que decidir él:

1. **Estado**: entregado / entregado con reservas / no entregado (y por qué), duración, rutas.
2. **Decisiones pendientes**: cambios de texto propuestos, tomas que no se pudieron grabar (los «pendiente» de los
   LEEME), lo que necesita una cuenta, una máquina limpia o una persona.
3. **Lo que no cuadró**: avisos del validador; del `.ajuste.md`, frases no dichas o dichas con otras palabras (con
   voz sintética, casi siempre el reconocedor); avisos de la verificación del plan (`<vídeo>.plan.json`, campo
   `verificacion`); silencios de más de 1 s; piezas colocadas por proximidad (`ancla`).
4. **Qué se hizo**: tomas encoladas, clips grabados, órdenes de montaje usadas.

Devuelve además, si quien encarga es un agente, el `entrega.json` (o la ruta: `entregas/<vídeo>/entrega.json`) y,
aparte, las decisiones pendientes que no quepan en sus `avisos`.

## 6. Nunca

Lo de la skill claqueta-grabar-pantallas (§8), y además: no publiques ni envíes el vídeo a ningún sitio (se deja en
`entrega.destino`); no borres tomas, clips ni salidas que no hayas creado tú; no cambies la hoja salvo para añadir
los clips y arreglar lo que la verificación pide (con copia antes); no gastes recursos de pago (Colab, render
repartido) si la configuración local no lo autoriza.
