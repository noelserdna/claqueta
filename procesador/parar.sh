#!/usr/bin/env bash
# Para el procesador arrancado con arrancar.sh (termina antes la toma en curso).
set -euo pipefail
PID="${CLAQUETA_BASE:-$HOME/claqueta}/procesador.pid"
if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then
  kill -TERM "$(cat "$PID")" && echo "Parando (PID $(cat "$PID"))…"
  rm -f "$PID"
else
  echo "No estaba arrancado."; rm -f "$PID"
fi
