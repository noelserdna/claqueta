#!/bin/bash
# claqueta-render-fondo.sh <vídeo> [opciones de claqueta-render-repartido]
#
# Lanza el render repartido de un vídeo en segundo plano (sigue aunque se cierre la sesión SSH) y deja
# el MP4 y su log en la carpeta de salida:
#   <salida>/<vídeo>.mp4          el vídeo
#   <salida>/<vídeo>.render.log   la salida del render; acaba en «FIN <código>»
# Las opciones van tal cual a claqueta-render-repartido (p. ej. --hoja <f.json> --web: también .vtt y capítulos).
#
# Con systemd de usuario va como unidad transitoria «render-<vídeo>» (systemctl --user status render-<vídeo>);
# si no, con nohup.
#
# Variables (todas opcionales):
#   CLAQUETA_DIR        carpeta de trabajo del PC (por defecto ~/claqueta)
#   CLAQUETA_PROYECTO   proyecto con montaje/, regiones/, tema.json (por defecto, el único de $CLAQUETA_DIR/proyectos)
#   CLAQUETA_COLA       cola del procesador (por defecto $CLAQUETA_DIR/cola)
#   CLAQUETA_SALIDA     dónde dejar el vídeo (por defecto $CLAQUETA_DIR/salida)
set -u
[ $# -ge 1 ] && [ "${1#-}" = "$1" ] || { sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
V=$1; shift
D=${CLAQUETA_DIR:-$HOME/claqueta}
COLA=${CLAQUETA_COLA:-$D/cola}
SAL=${CLAQUETA_SALIDA:-$D/salida}
P=${CLAQUETA_PROYECTO:-}
if [ -z "$P" ]; then
  N=0
  for d in "$D"/proyectos/*/; do [ -d "$d" ] && { N=$((N + 1)); P=${d%/}; }; done
  [ $N -eq 1 ] || { echo "Indica el proyecto con CLAQUETA_PROYECTO=<carpeta> (en $D/proyectos hay $N)." >&2; exit 2; }
fi
MONTADOR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$SAL"
LOG="$SAL/$V.render.log"

# Lo que corre de verdad (en la unidad o con nohup).
ORDEN=(bash -c 'cd "$1" && export PATH="$HOME/.local/bin:$2/herramientas/bin:$PATH" && shift 2 && log=$1 && shift &&
  node bin/claqueta-render-repartido.mjs "$@" > "$log" 2>&1; echo "FIN $?" >> "$log"'
  _ "$MONTADOR" "$D" "$LOG" "$V" --proyecto "$P" --tomas "$COLA/clips" --tiempos "$COLA/hecho" --salida "$SAL/$V.mp4" "$@")

if command -v systemd-run >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  systemctl --user reset-failed "render-$V" 2>/dev/null
  systemd-run --user --unit="render-$V" --collect "${ORDEN[@]}" && echo "Render de $V en marcha: tail -f $LOG"
else
  nohup "${ORDEN[@]}" >/dev/null 2>&1 &
  echo "Render de $V en marcha (pid $!): tail -f $LOG"
fi
