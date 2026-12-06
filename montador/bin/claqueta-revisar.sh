#!/bin/bash
# claqueta-revisar.sh <vídeo.mp4> <carpeta>: lo que hace falta para revisar un montaje entero sin verlo en tiempo real.
#   hoja-NN.jpg          hojas de contacto: un fotograma cada 2 s con su tiempo (5×6 por hoja)
#   silencios.txt        huecos de más de 0,7 s por debajo de −38 dB (acaba en «FIN <código>»)
#   transcripcion.txt    lo que se oye, con tiempos; transcripcion.json con las palabras
# Sirve igual con el borrador de muestras que con el final. La transcripción va en la GPU del PC de
# ~/claqueta/trabajadores.json que tenga "asr": {"dispositivo": "cuda"} (pc2: ~1 min para 15 min de audio); si no
# hay o falla, aquí en CPU por lotes (BatchedInferencePipeline).
set -u
M=$(readlink -f "$1"); O=$2
export PATH=$HOME/claqueta/herramientas/ffmpeg:$PATH
PROC=${CLAQUETA_PROCESADOR:-$HOME/claqueta/procesador}
TRAB=${CLAQUETA_TRABAJADORES:-$HOME/claqueta/trabajadores.json}
rm -rf "$O"; mkdir -p "$O"
ffmpeg -loglevel error -i "$M" -vf "fps=1/2,scale=384:-1,drawtext=text='%{pts\:hms}':x=4:y=4:fontsize=18:fontcolor=yellow:box=1:boxcolor=black,tile=5x6" -fps_mode passthrough "$O/hoja-%02d.jpg" &
ffmpeg -hide_banner -i "$M" -af silencedetect=noise=-38dB:d=0.7 -f null - 2>&1 | grep silence_end > "$O/silencios.tmp" &
ffmpeg -loglevel error -y -i "$M" -ac 1 -ar 16000 "$O/audio.wav"

cat > "$O/asr.py" <<'PY'
import sys, json, wave, os
import numpy as np
from faster_whisper import WhisperModel, BatchedInferencePipeline
o, disp = sys.argv[1], sys.argv[2]
if disp == "cuda":
    from claqueta_procesador.asr import precargar_cuda  # cuBLAS y cuDNN de las ruedas nvidia-* del venv
    precargar_cuda()
    m = WhisperModel("large-v3-turbo", device="cuda", compute_type="int8")
else:
    m = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4)
w = wave.open(o + "/audio.wav")
a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
if disp == "cuda":
    # La GTX 1060 de pc2 tiene 3 GB y comparte con el ASR del procesador y NVENC: sin lotes.
    segs, _ = m.transcribe(a, language="es", word_timestamps=True, vad_filter=False, condition_on_previous_text=False)
else:
    segs, _ = BatchedInferencePipeline(model=m).transcribe(a, language="es", word_timestamps=True, batch_size=8)
out, lines = [], []
for s in segs:
    out.append({"inicio": s.start, "fin": s.end, "texto": s.text, "palabras": [{"w": x.word, "i": x.start, "f": x.end} for x in (s.words or [])]})
    lines.append(f"{int(s.start // 60)}:{s.start % 60:04.1f}  {s.text.strip()}")
json.dump(out, open(o + "/transcripcion.json", "w"), ensure_ascii=False)
open(o + "/transcripcion.txt", "w").write("\n".join(lines) + "\n")
print("asr en", disp)
PY

# ¿Un PC con GPU para transcribir? (ssh, prefijo y carpeta del de trabajadores.json)
GPU=$(python3 - "$TRAB" <<'PY' 2>/dev/null
import json, os, sys, shlex
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
for m in d.get("maquinas", []):
    if (m.get("asr") or {}).get("dispositivo") == "cuda":
        ssh = " ".join(shlex.quote(os.path.expanduser(x)) for x in m["ssh"])
        print(ssh + "\t" + " ".join(m.get("prefijo", [])) + "\t" + m.get("dir", "~/claqueta"))
        break
PY
)
R=1
if [ -n "$GPU" ]; then
  IFS=$'\t' read -r SSHA PRE DIR <<< "$GPU"
  REM="$DIR/revisar/$(basename "$O")-$$"
  RSH="ssh -o BatchMode=yes -o LogLevel=ERROR ${SSHA% *}"
  DEST="${SSHA##* }"
  if rsync -a --mkpath -e "$RSH" --rsync-path="$PRE rsync" "$O/audio.wav" "$O/asr.py" "$DEST:$REM/" 2>/dev/null; then
    # El guion va por la entrada estándar: ni PowerShell ni WSL tocan las comillas.
    eval ssh -T -o BatchMode=yes -o LogLevel=ERROR $SSHA $PRE bash -l -s > "$O/asr.log" 2>&1 <<< "cd $DIR/procesador && HF_HOME=$DIR/modelos .venv/bin/python $REM/asr.py $REM cuda" \
      && rsync -a -e "$RSH" --rsync-path="$PRE rsync" "$DEST:$REM/transcripcion.json" "$DEST:$REM/transcripcion.txt" "$O/" && R=0
    eval ssh -T -o BatchMode=yes -o LogLevel=ERROR $SSHA $PRE bash -l -s >/dev/null 2>&1 <<< "rm -rf $REM"
  fi
fi
if [ $R -ne 0 ]; then
  (cd "$PROC" && HF_HOME=$HOME/claqueta/modelos .venv/bin/python "$O/asr.py" "$O" cpu >> "$O/asr.log" 2>&1)
  R=$?
fi
wait
rm -f "$O/audio.wav" "$O/asr.py"
mv "$O/silencios.tmp" "$O/silencios.txt"
echo "FIN $R" >> "$O/silencios.txt"
exit $R
