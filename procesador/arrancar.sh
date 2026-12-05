#!/usr/bin/env bash
# Arranca el procesador en segundo plano con nohup (para sistemas sin systemd de usuario).
#   ./arrancar.sh [carpeta-de-la-cola]      (por defecto ~/claqueta/cola)
# Log: ~/claqueta/procesador.log · PID: ~/claqueta/procesador.pid · Parar: ./parar.sh
set -euo pipefail
cd "$(dirname "$0")"
COLA="${1:-$HOME/claqueta/cola}"
BASE="${CLAQUETA_BASE:-$HOME/claqueta}"
LOG="$BASE/procesador.log"
PID="$BASE/procesador.pid"
mkdir -p "$BASE" "$COLA"
if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then
  echo "Ya está arrancado (PID $(cat "$PID")). Log: $LOG"; exit 0
fi
[ -x .venv/bin/claqueta-procesador ] || "${UV:-$HOME/.local/bin/uv}" sync
nohup nice -n 10 .venv/bin/claqueta-procesador --log "$LOG" vigilar --cola "$COLA" >/dev/null 2>&1 &
echo $! > "$PID"
echo "Procesador arrancado (PID $!). Cola: $COLA · Log: $LOG"
