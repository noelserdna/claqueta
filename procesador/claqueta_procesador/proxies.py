"""Proxies de cámara: al llegar un clip de cámara a clips/, se hace una copia ligera para montar.

La cámara se graba en 4K HEVC (≈25 Mbit/s); el vídeo sale a 1080p. Decodificar 4K HEVC con búsquedas (Remotion,
Chrome) es lo que frena el render, y subirlo a Colab es lo que tarda. El proxy es la misma imagen a `alto` (1440 por
defecto: margen para el zoom ×1,12 de los cortes y para recortes), en H.264 con GOP corto (`gop`, sin B), con los
mismos instantes de cada fotograma (`-fps_mode passthrough`): la sincronía con la voz no cambia.

Se deja al lado del original, `camara.proxy.mp4`; el montador lo usa si existe y el original si no. Primero se
intenta en un PC de `trabajadores.json` con `"proxy"` (p. ej. la GTX 1060 de pc2 con NVENC/NVDEC); si no hay o
falla, en este PC con libx264 (con `nice`, sin quitarle todo el procesador a la transcripción).

Van **en paralelo**: un obrero por cada hueco de cada PC remoto (`"proxy": {"paralelo": 2}` en trabajadores.json; por
defecto 1) y `[proxy] paralelo_local` en este PC (por defecto 1). Cada obrero coge el siguiente clip pendiente que no
esté cogiendo otro. Orden: primero los vídeos de `clips/.prioridad` (uno por línea, en ese orden), luego el resto.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path

from .trabajadores import leer_trabajadores

log = logging.getLogger("claqueta.proxies")

NOMBRE = "camara.proxy.mp4"
# La cámara graba en BT.709 rango limitado; se etiqueta igual para que nadie lo reinterprete.
COLOR = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]
COMPOSITOR = "node_modules/@remotion/compositor-linux-x64-gnu"

# Guion que corre en el PC remoto (se le copia junto al clip): hace el proxy con la GPU si puede.
GUION_REMOTO = r"""#!/bin/bash
# proxy.sh <ffmpeg> <entrada> <salida> <alto> <gop>
F="$1"; IN="$2"; OUT="$3"; ALTO="$4"; GOP="$5"
COLOR="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
export LD_LIBRARY_PATH="$(dirname "$F"):/usr/lib/wsl/lib:$LD_LIBRARY_PATH"
"$F" -nostdin -loglevel error -y -hwaccel cuda -i "$IN" -map 0:v:0 -an -vf "scale=-2:'min($ALTO,ih)':flags=lanczos" \
  -c:v h264_nvenc -preset p5 -rc vbr -cq 19 -b:v 12M -maxrate 16M -bufsize 16M -g "$GOP" -bf 0 -pix_fmt yuv420p $COLOR \
  -fps_mode passthrough -movflags +faststart "$OUT" && exit 0
echo "sin NVENC; libx264" >&2
"$F" -nostdin -loglevel error -y -i "$IN" -map 0:v:0 -an -vf "scale=-2:'min($ALTO,ih)':flags=lanczos" \
  -c:v libx264 -preset veryfast -crf 20 -g "$GOP" -bf 0 -pix_fmt yuv420p $COLOR -fps_mode passthrough -movflags +faststart "$OUT"
"""


def ffmpeg_local(cfg: dict) -> tuple[str, dict] | None:
    """(ruta de ffmpeg, entorno). Manda `[proxy] ffmpeg`; si no, el del sistema; si no, el de Remotion del montador."""
    p = cfg.get("proxy", {})
    candidatos = [p.get("ffmpeg"), shutil.which("ffmpeg"), f"~/claqueta/montador/{COMPOSITOR}/ffmpeg"]
    for c in candidatos:
        if not c:
            continue
        r = os.path.expanduser(c)
        if os.path.isfile(r) and os.access(r, os.X_OK):
            env = dict(os.environ)
            if COMPOSITOR in r:
                env["LD_LIBRARY_PATH"] = f"{os.path.dirname(r)}:{env.get('LD_LIBRARY_PATH', '')}"
            return r, env
    return None


def duracion(ffmpeg: str, env: dict, fichero: Path) -> float | None:
    ffprobe = os.path.join(os.path.dirname(ffmpeg), "ffprobe")
    if not os.path.isfile(ffprobe):
        ffprobe = shutil.which("ffprobe") or ""
    if not ffprobe:
        return None
    r = subprocess.run([ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(fichero)], capture_output=True, text=True, env=env)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return None


def orden_local(ffmpeg: str, entrada: Path, salida: Path, alto: int, gop: int, hilos: int) -> list[str]:
    return [
        "nice", "-n", "10", ffmpeg, "-nostdin", "-loglevel", "error", "-y", "-i", str(entrada), "-map", "0:v:0", "-an",
        "-vf", f"scale=-2:'min({alto},ih)':flags=lanczos", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-g", str(gop), "-bf", "0", "-pix_fmt", "yuv420p", *COLOR, "-fps_mode", "passthrough", "-movflags", "+faststart",
        "-threads", str(hilos), str(salida),
    ]


def prioridad(clips: Path) -> list[str]:
    try:
        return [x.strip() for x in (Path(clips) / ".prioridad").read_text().splitlines() if x.strip() and not x.startswith("#")]
    except OSError:
        return []


def pendientes(clips: Path, estabilidad_s: float = 20.0, ahora: float | None = None) -> list[Path]:
    """Clips de cámara sin proxy (o con uno más viejo que el clip), quietos desde hace `estabilidad_s`.
    Primero los vídeos de `clips/.prioridad`, en su orden."""
    ahora = time.time() if ahora is None else ahora
    salida = []
    for f in sorted(clips.glob("*/toma-*/**/camara.mov")):
        try:
            st = f.stat()
        except OSError:
            continue
        if ahora - st.st_mtime < estabilidad_s or f.name.startswith("."):
            continue
        prox = f.with_name(NOMBRE)
        fallo = f.with_name(".camara.proxy.fallo")
        if prox.exists() and prox.stat().st_mtime >= st.st_mtime:
            continue
        if fallo.exists() and ahora - fallo.stat().st_mtime < 3600:
            continue
        salida.append(f)
    orden = prioridad(clips)
    rango = {v: i for i, v in enumerate(orden)}
    return sorted(salida, key=lambda f: (rango.get(f.relative_to(clips).parts[0], len(orden)), str(f)))


class Proxies(threading.Thread):
    """Hilo que vigila clips/ y hace los proxies que falten, de uno en uno."""

    def __init__(self, clips: Path, cfg: dict, solo: list[str] | None = None, una_pasada: bool = False):
        super().__init__(name="proxies", daemon=True)
        self.clips = Path(clips)
        self.cfg = cfg
        self.solo = set(solo or [])          # solo estos vídeos (vacío = todos)
        self.una_pasada = una_pasada         # al no quedar nada pendiente, los obreros acaban
        p = cfg.get("proxy", {})
        self.alto = int(p.get("alto", 1440))
        self.gop = int(p.get("gop", 15))
        self.hilos = int(p.get("hilos", 3))
        self.sondeo = float(p.get("sondeo_s", 15))
        self.parar = threading.Event()
        self.local = ffmpeg_local(cfg)
        self.remotos = [m for m in leer_trabajadores(cfg["general"].get("trabajadores")) if m.get("proxy")]
        self.fuera_hasta: dict[str, float] = {}

    def obreros(self) -> list:
        """Un obrero por hueco: cada PC remoto con proxy (`paralelo`, 1 por defecto) y este PC (`paralelo_local`)."""
        o = []
        for m in self.remotos:
            n = int(m["proxy"].get("paralelo", 1)) if isinstance(m["proxy"], dict) else 1
            o += [m] * max(1, n)
        if self.local is not None:
            o += ["local"] * int(self.cfg.get("proxy", {}).get("paralelo_local", 1))
        return o

    def run(self) -> None:
        if self.local is None and not self.remotos:
            log.warning("Proxies: no hay ffmpeg ni PC con proxy; el montador usará los originales")
            return
        obreros = self.obreros()
        log.info("Proxies de cámara a %dp en %s · %d a la vez: %s", self.alto, self.clips, len(obreros), ", ".join(m if m == "local" else m["nombre"] for m in obreros))
        self.en_curso: set[Path] = set()
        self.cerrojo = threading.Lock()
        hilos = [threading.Thread(target=self._obrero, args=(m,), name=f"proxies-{i}", daemon=True) for i, m in enumerate(obreros)]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join()

    def _siguiente(self) -> Path | None:
        with self.cerrojo:
            for f in pendientes(self.clips):
                if self.solo and f.relative_to(self.clips).parts[0] not in self.solo:
                    continue
                if f not in self.en_curso:
                    self.en_curso.add(f)
                    return f
        return None

    def _obrero(self, con) -> None:
        while not self.parar.is_set():
            f = None
            try:
                if con != "local" and time.time() < self.fuera_hasta.get(con["nombre"], 0):
                    if self.una_pasada:
                        return  # ese PC ha fallado: lo que quede lo hacen los demás obreros
                    self.parar.wait(self.sondeo)
                    continue
                f = self._siguiente()
                if f is None:
                    if self.una_pasada:
                        return
                    self.parar.wait(self.sondeo)
                    continue
                self.hacer(f, con)
            except Exception:  # noqa: BLE001 — el hilo no debe morir
                log.exception("Proxies: error inesperado")
                self.parar.wait(self.sondeo)
            finally:
                if f is not None:
                    with self.cerrojo:
                        self.en_curso.discard(f)

    def hacer(self, f: Path, con=None) -> bool:
        """Hace el proxy de `f`. `con`: un PC remoto (solo ese; si falla, el clip vuelve a quedar pendiente para otro
        obrero), "local" (solo este PC) o None (los remotos y, si fallan, este PC)."""
        destino = f.with_name(NOMBRE)
        tmp = f.with_name(f".{NOMBRE}.{uuid.uuid4().hex[:6]}.tmp.mp4")
        t0 = time.perf_counter()
        quien = None
        try:
            for m in self.remotos if con is None else [] if con == "local" else [con]:
                if time.time() < self.fuera_hasta.get(m["nombre"], 0):
                    continue
                if self._remoto(m, f, tmp):
                    quien = m["nombre"]
                    break
                self.fuera_hasta[m["nombre"]] = time.time() + 600
            if quien is None and con not in (None, "local"):
                return False  # el PC remoto falló: lo hará otro obrero
            if quien is None and self.local:
                ffmpeg, env = self.local
                r = subprocess.run(orden_local(ffmpeg, f, tmp, self.alto, self.gop, self.hilos), capture_output=True, text=True, env=env)
                if r.returncode == 0:
                    quien = "este PC"
                else:
                    log.warning("Proxy de %s: ffmpeg falló: %s", f, r.stderr.strip()[-300:])
            if quien is None or not self._valido(f, tmp):
                tmp.unlink(missing_ok=True)
                f.with_name(".camara.proxy.fallo").touch()
                return False
            os.replace(tmp, destino)
            f.with_name(".camara.proxy.fallo").unlink(missing_ok=True)
            log.info("Proxy %s (%s, %.0f s, %.0f → %.0f MB)", destino.relative_to(self.clips), quien, time.perf_counter() - t0, f.stat().st_size / 1e6, destino.stat().st_size / 1e6)
            return True
        finally:
            tmp.unlink(missing_ok=True)

    def _valido(self, f: Path, tmp: Path) -> bool:
        if not tmp.exists() or tmp.stat().st_size < 1000:
            return False
        if self.local is None:
            return True
        ffmpeg, env = self.local
        a, b = duracion(ffmpeg, env, f), duracion(ffmpeg, env, tmp)
        if a is not None and b is not None and abs(a - b) > 0.25:
            log.warning("Proxy de %s: dura %.2f s y el original %.2f s; no se usa", f, b, a)
            return False
        return True

    def _remoto(self, m: dict, f: Path, tmp: Path) -> bool:
        """Copia el clip al PC remoto, hace allí el proxy (GPU) y lo trae."""
        d = m.get("dir", "~/claqueta")
        p = m["proxy"] if isinstance(m["proxy"], dict) else {}
        ffmpeg = p.get("ffmpeg", f"{d}/render-trabajador/{COMPOSITOR}/ffmpeg")
        ssh = [os.path.expanduser(x) for x in m["ssh"]]
        destino = ssh[-1]
        opciones = " ".join(["ssh", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR", "-o", "ConnectTimeout=10", *ssh[:-1]])
        rsync_path = " ".join([*m.get("prefijo", []), "rsync"])
        trabajo = f"{d}/proxy/{uuid.uuid4().hex[:10]}"
        with tempfile.TemporaryDirectory() as t:
            guion = Path(t) / "proxy.sh"
            guion.write_text(GUION_REMOTO)
            r = subprocess.run(["rsync", "-a", "--mkpath", "-e", opciones, f"--rsync-path={rsync_path}", str(guion), str(f), f"{destino}:{trabajo}/"], capture_output=True, text=True)
            if r.returncode != 0:
                log.warning("Proxy en %s: no se pudo copiar el clip: %s", m["nombre"], r.stderr.strip()[-300:])
                return False
            try:
                r = subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR", *ssh, *m.get("prefijo", []), "bash", f"{trabajo}/proxy.sh", ffmpeg, f"{trabajo}/camara.mov", f"{trabajo}/proxy.mp4", str(self.alto), str(self.gop)], capture_output=True, text=True, timeout=1800)
                if r.returncode != 0:
                    log.warning("Proxy en %s falló: %s", m["nombre"], r.stderr.strip()[-300:])
                    return False
                r = subprocess.run(["rsync", "-a", "-e", opciones, f"--rsync-path={rsync_path}", f"{destino}:{trabajo}/proxy.mp4", str(tmp)], capture_output=True, text=True)
                if r.returncode != 0:
                    log.warning("Proxy en %s: no se pudo traer: %s", m["nombre"], r.stderr.strip()[-300:])
                    return False
                return True
            except subprocess.TimeoutExpired:
                log.warning("Proxy en %s: tardó demasiado", m["nombre"])
                return False
            finally:
                subprocess.run(["ssh", "-T", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR", *ssh, *m.get("prefijo", []), "rm", "-rf", trabajo], capture_output=True)


def resumen(clips: Path) -> dict:
    """Cuántos clips de cámara tienen proxy (para diagnóstico)."""
    todos = sorted(clips.glob("*/toma-*/**/camara.mov"))
    con = [f for f in todos if f.with_name(NOMBRE).exists()]
    return {"clips": len(todos), "con_proxy": len(con)}


if __name__ == "__main__":  # pragma: no cover
    print(json.dumps(resumen(Path(os.path.expanduser("~/claqueta/cola/clips")))))
