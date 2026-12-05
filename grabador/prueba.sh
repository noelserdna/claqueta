#!/bin/bash
# Prueba de humo del grabador: compila, lista dispositivos y ventanas y graba unos
# segundos de cámara + voz (y de una ventana si se pasa su id).
#
#   ./prueba.sh                 # cámara y micro por defecto
#   ./prueba.sh 45992           # además, la ventana con ese id (ver «ventanas»)
#
# Variables opcionales: CAMARA=<id>  MICRO=<id>  SEGUNDOS=3  FPS=30  DIR=<carpeta de salida>
set -u
cd "$(dirname "$0")"
VENTANA="${1:-null}"
SEGUNDOS="${SEGUNDOS:-3}"
FPS="${FPS:-30}"
BIN=".build/release/claqueta-grabador"

echo "== Compilando =="
swift build -c release 2>&1 | tail -n 3
[ -x "$BIN" ] || { echo "No se pudo compilar"; exit 1; }

echo; echo "== Dispositivos =="
DISPOSITIVOS="$(echo '{"cmd":"dispositivos"}' | "$BIN" 2>/dev/null | grep '"ev":"dispositivos"')"
echo "$DISPOSITIVOS"
echo; echo "== Ventanas =="
echo '{"cmd":"ventanas"}' | "$BIN" 2>/dev/null | grep -v '"ev":"listo"'

# Elige el dispositivo marcado por defecto (o el primero) de una lista del suceso.
elegir() {
  local lista
  lista="$(echo "$DISPOSITIVOS" | sed -n "s/.*\"$1\":\[\([^]]*\)\].*/\1/p")"
  local id
  id="$(echo "$lista" | sed -n 's/.*{"defecto":true,"id":"\([^"]*\)".*/\1/p')"
  [ -n "$id" ] || id="$(echo "$lista" | sed -n 's/^{"defecto":[a-z]*,"id":"\([^"]*\)".*/\1/p')"
  echo "$id"
}
CAMARA="${CAMARA:-$(elegir camaras)}"
MICRO="${MICRO:-$(elegir micros)}"
json() { [ -n "$1" ] && echo "\"$1\"" || echo null; }

DIR="${DIR:-$(mktemp -d "${TMPDIR:-/tmp}/claqueta-prueba.XXXXXX")}"
mkdir -p "$DIR"
TRABAJO="$(mktemp -d "${TMPDIR:-/tmp}/claqueta-tubo.XXXXXX")"
SUCESOS="$DIR/sucesos.jsonl"
mkfifo "$TRABAJO/ordenes"
"$BIN" < "$TRABAJO/ordenes" > "$SUCESOS" 2> "$DIR/grabador.log" &
PID=$!
exec 3> "$TRABAJO/ordenes"
trap 'exec 3>&-; rm -rf "$TRABAJO"' EXIT

# esperar <suceso> <segundos>: espera a que aparezca el suceso en la salida.
esperar() {
  local i=0
  while [ $i -lt $(( $2 * 10 )) ]; do
    grep -q "\"ev\":\"$1\"" "$SUCESOS" 2>/dev/null && return 0
    kill -0 $PID 2>/dev/null || return 1
    sleep 0.1; i=$((i + 1))
  done
  return 1
}
sucesos() { grep -v '"ev":"nivel"' "$SUCESOS"; }

PISTAS=""
[ -n "$CAMARA" ] && PISTAS="$PISTAS\"camara\","
[ "$VENTANA" != "null" ] && PISTAS="$PISTAS\"pantalla\","
[ -n "$MICRO" ] && PISTAS="$PISTAS\"voz\","
PISTAS="[${PISTAS%,}]"

echo; echo "== Grabación de $SEGUNDOS s en $DIR =="
echo "cámara: ${CAMARA:-ninguna} · micro: ${MICRO:-ninguno} · ventana: $VENTANA"
echo "{\"cmd\":\"preparar\",\"camara\":$(json "$CAMARA"),\"micro\":$(json "$MICRO"),\"ventana\":$VENTANA,\"fps\":$FPS}" >&3
# Hasta 70 s: cada permiso sin conceder espera 20 s a que alguien conteste al diálogo.
if ! esperar preparado 70; then
  echo "El grabador no llegó a «preparado»:"; sucesos; cat "$DIR/grabador.log"; kill $PID 2>/dev/null; exit 1
fi
if grep -q '"ev":"error"' "$SUCESOS"; then
  echo "Hubo errores al preparar (no se insiste):"; sucesos
  echo '{"cmd":"salir"}' >&3; wait $PID; cat "$DIR/grabador.log"; exit 1
fi
echo "{\"cmd\":\"grabar\",\"dir\":\"$DIR\",\"pistas\":$PISTAS}" >&3
if esperar grabando 5; then
  sleep "$SEGUNDOS"
  echo '{"cmd":"parar"}' >&3
  esperar parado 20 || echo "No llegó «parado»"
fi
echo '{"cmd":"salir"}' >&3
wait $PID

echo; echo "== Sucesos (sin «nivel»: $(grep -c '"ev":"nivel"' "$SUCESOS") líneas) =="
sucesos
echo; echo "== Mensajes del grabador =="
cat "$DIR/grabador.log"

echo; echo "== Ficheros =="
ls -l "$DIR"
if command -v ffprobe >/dev/null 2>&1; then
  for f in camara.mov pantalla.mov; do
    [ -f "$DIR/$f" ] || continue
    echo "-- $f"
    ffprobe -v error -select_streams v:0 -count_frames \
      -show_entries stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,duration,bit_rate,color_range,color_space,color_transfer,color_primaries \
      -of default=noprint_wrappers=1 "$DIR/$f"
  done
  if [ -f "$DIR/voz.wav" ]; then
    echo "-- voz.wav"
    ffprobe -v error -show_entries stream=codec_name,sample_rate,channels,bits_per_sample,duration \
      -of default=noprint_wrappers=1 "$DIR/voz.wav"
  fi
else
  echo "(ffprobe no está instalado: no se analizan los ficheros)"
fi
