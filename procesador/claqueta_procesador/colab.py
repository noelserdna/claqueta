"""Transcripción en una GPU de Google Colab, con respaldo local (config: [colab]).

El procesador sigue igual: vigila la cola, compara, escribe tiempos.json. Lo único que cambia es
*dónde* se ejecuta la cadena de una toma (`procesar_audio`): en vez de en la CPU del PC, en una VM
de Colab con GPU (T4), con el mismo código, el mismo modelo y float16.

Cómo:
- Al llegar la primera toma de un lote se pide una VM (`colab new --gpu T4`) **en segundo plano**;
  mientras arranca (≈1 min: VM, pip, modelos) las tomas se siguen procesando en local.
- En la VM se instala faster-whisper, se copia este paquete y se cargan los modelos una vez: el
  núcleo de Jupyter conserva el estado entre `colab exec`.
- Cada toma viaja en un solo `colab exec`: el audio en FLAC 16 kHz (sin pérdida, ≈ la mitad que el
  WAV) y la ficha van dentro del código; vuelve el tiempos.json por la salida estándar.
- Si algo falla (sin GPU, sin red, error remoto, tiempo agotado) esa toma se hace en local, la VM
  se suelta y no se vuelve a intentar hasta pasados `espera_tras_fallo_s`.
- La VM se suelta (`colab stop`) cuando lleva `ocioso_s` sin trabajo, al parar el procesador
  (siempre, en `finally`) y, al arrancar, si quedó alguna de un corte anterior.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import subprocess
import tarfile
import time
from pathlib import Path

import numpy as np

from .trabajadores import Trabajador

log = logging.getLogger("claqueta.colab")
RAIZ = Path(__file__).resolve().parent
MARCA = "@@CLAQUETA@@"
FIN = "@@FIN@@"
REMOTO = "/content/claqueta"


# --- el CLI de Colab -------------------------------------------------------------------------------
class ClienteColab:
    """Envoltorio mínimo del CLI `colab` (google-colab-cli). Cada llamada es un proceso."""

    def __init__(self, cfg: dict):
        x = os.path.expanduser
        self.cli = x(cfg.get("cli") or "colab")
        self.sesiones = x(cfg["sesiones"]) if cfg.get("sesiones") else None
        self.credenciales = x(cfg["credenciales"]) if cfg.get("credenciales") else None
        self.env = dict(os.environ)
        if self.credenciales:
            # Con un fichero de credenciales se usa ADC (sin llavero del sistema: vale en un servicio).
            self.env["GOOGLE_APPLICATION_CREDENTIALS"] = self.credenciales

    def orden(self, *args: str) -> list[str]:
        base = [self.cli]
        if self.credenciales:
            base += ["--auth", "adc"]
        if self.sesiones:
            base += ["--config", self.sesiones]
        return base + list(args)

    def ejecutar(self, *args: str, entrada: str | None = None, tiempo: float = 120) -> subprocess.CompletedProcess:
        return subprocess.run(self.orden(*args), input=entrada, capture_output=True, text=True, timeout=tiempo, env=self.env)

    def nueva(self, nombre: str, gpu: str | None = None, alta_memoria: bool = False, tiempo: float = 300) -> None:
        args = ["new", "-s", nombre]
        if gpu:
            args += ["--gpu", gpu]
        if alta_memoria:
            args.append("--high-mem")
        r = self.ejecutar(*args, tiempo=tiempo)
        if r.returncode != 0 or "READY" not in (r.stdout + r.stderr):
            raise RuntimeError(f"colab new: {_ultimas(r.stderr or r.stdout)}")

    def parar(self, nombre: str) -> bool:
        try:
            r = self.ejecutar("stop", "-s", nombre, tiempo=90)
            return r.returncode == 0
        except Exception as e:  # noqa: BLE001
            log.warning("colab stop -s %s: %s", nombre, e)
            return False

    def activas(self) -> str:
        r = self.ejecutar("sessions", tiempo=60)
        return r.stdout + r.stderr

    def uso(self) -> dict:
        """{'saldo': CU, 'ritmo': CU/h, 'asignaciones': n} (lo que se pueda leer)."""
        r = self.ejecutar("usage", tiempo=60)
        t = r.stdout + r.stderr
        sal = {}
        for clave, patron in (("saldo", r"balance:\s*([\d.]+)"), ("ritmo", r"rate:\s*([\d.]+)"), ("asignaciones", r"assignments:\s*(\d+)")):
            m = re.search(patron, t)
            if m:
                sal[clave] = float(m.group(1))
        return sal

    def exec(self, nombre: str, codigo: str, tiempo: float) -> str:
        # --timeout: lo que el núcleo puede estar sin escribir nada (pip, modelos) antes de darlo por perdido.
        r = self.ejecutar("exec", "-s", nombre, "--timeout", str(int(tiempo)), entrada=codigo, tiempo=tiempo + 30)
        if r.returncode != 0:
            raise RuntimeError(f"colab exec (código {r.returncode}): {_ultimas(r.stderr or r.stdout)}")
        return r.stdout


def _ultimas(texto: str, n: int = 6) -> str:
    texto = re.sub(r"\x1b\[[0-9;]*m", "", texto or "")
    return " | ".join(l.strip() for l in texto.strip().splitlines()[-n:])


def extraer(salida: str) -> dict:
    """El JSON que el código remoto imprime entre MARCA y FIN."""
    a = salida.rfind(MARCA)
    b = salida.find(FIN, a + 1) if a >= 0 else -1
    if a < 0 or b < 0:
        raise RuntimeError(f"la VM no devolvió resultado: {_ultimas(salida, 12)}")
    return json.loads(salida[a + len(MARCA) : b])


# --- audio --------------------------------------------------------------------------------------------
def flac_16k(audio: np.ndarray) -> bytes:
    """float32 mono 16 kHz → FLAC s16. Sin pérdida respecto a `cargar_audio` (que ya pasa por s16)."""
    import av

    s16 = np.clip(np.round(audio * 32768.0), -32768, 32767).astype(np.int16)
    buf = io.BytesIO()
    with av.open(buf, "w", format="flac") as c:
        st = c.add_stream("flac", rate=16000, layout="mono")
        paso = 16000
        for i in range(0, len(s16), paso):
            cuadro = av.AudioFrame.from_ndarray(s16[None, i : i + paso], format="s16", layout="mono")
            cuadro.sample_rate = 16000
            for p in st.encode(cuadro):
                c.mux(p)
        for p in st.encode(None):
            c.mux(p)
    return buf.getvalue()


# --- código que corre en la VM ------------------------------------------------------------------------
def paquete_b64() -> str:
    """claqueta_procesador/*.py en un tar.gz (≈30 KB), en base64."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for f in sorted(RAIZ.glob("*.py")):
            tar.add(f, arcname=f"claqueta_procesador/{f.name}")
    return base64.b64encode(buf.getvalue()).decode()


def cfg_remota(cfg: dict) -> dict:
    """La misma configuración, con la GPU: ASR en float16 y alineador en CUDA."""
    c = json.loads(json.dumps({k: v for k, v in cfg.items() if not k.startswith("_")}))
    col = cfg.get("colab", {})
    c["general"]["hilos"] = 2
    c["general"]["vocabulario"] = f"{REMOTO}/vocabulario.txt"
    c["general"]["modelos"] = ""
    c["asr"]["dispositivo"] = "cuda"
    c["asr"]["compute_type"] = col.get("compute_type", "float16")
    c["alineador"]["dispositivo"] = "cuda"
    return c


PREPARAR = r'''
import base64, ctypes, glob, io, json, os, subprocess, sys, tarfile, time
_t = time.time()
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
subprocess.run([sys.executable, "-m", "pip", "install", "-q"] + [__PAQUETES__], check=True)
os.makedirs("__REMOTO__", exist_ok=True)
tarfile.open(fileobj=io.BytesIO(base64.b64decode("__PAQUETE__"))).extractall("__REMOTO__")
open("__REMOTO__/vocabulario.txt", "w", encoding="utf-8").write(json.loads(__VOCAB__))
sys.path.insert(0, "__REMOTO__")
for _m in [m for m in sys.modules if m.startswith("claqueta_procesador")]:
    del sys.modules[_m]
from claqueta_procesador.procesar import Motores
_claq_motores = Motores(json.loads(__CFG__))
_claq_motores.cargar()
# Primera pasada en vacío: la GPU tarda en «calentar» (núcleos CUDA, memoria); que no lo pague la primera toma.
import numpy as np
from claqueta_procesador.procesar import procesar_audio
procesar_audio((np.random.default_rng(0).standard_normal(16000 * 8) * 0.1).astype(np.float32), {"texto": ["hola a todos"]}, _claq_motores)
import torch
print("__MARCA__" + json.dumps({"preparado_s": round(time.time() - _t, 1), "gpu": torch.cuda.get_device_name(0)}) + "__FIN__")
'''

UNA_TOMA = r'''
import base64, json, time
from claqueta_procesador.asr import cargar_audio
from claqueta_procesador.procesar import procesar_audio
_t = time.time()
open("__REMOTO__/toma.flac", "wb").write(base64.b64decode("__AUDIO__"))
_r = procesar_audio(cargar_audio("__REMOTO__/toma.flac"), json.loads(__FICHA__), _claq_motores)
_r["proceso"]["remoto_s"] = round(time.time() - _t, 2)
print("__MARCA__" + json.dumps(_r) + "__FIN__")
'''


def _plantilla(texto: str, **valores: str) -> str:
    for k, v in valores.items():
        texto = texto.replace(f"__{k}__", v)
    return texto


# --- una VM de Colab con los modelos cargados ------------------------------------------------------------
class AsrColab(Trabajador):
    """Una VM de Colab con GPU y los modelos cargados. Se pide sola (al haber tomas) y se suelta sola."""

    tipo = "colab"

    def __init__(self, cfg: dict, cliente: ClienteColab | None = None, nombre: str | None = None):
        c = cfg.get("colab", {})
        super().__init__(nombre or c.get("sesion", "claqueta-asr"), float(c.get("ocioso_s", 300)), float(c.get("espera_tras_fallo_s", 600)))
        self.cfg = cfg
        self.c = c
        self.cliente = cliente or ClienteColab(c)
        self.gpu = c.get("gpu", "T4")
        self.donde = f"colab {self.gpu}"

    def _encender(self) -> str:
        self.cliente.nueva(self.nombre, gpu=self.gpu)
        self._encendida_en = time.time()
        if self._cancelar:
            raise RuntimeError("cancelada")
        info = self.preparar()
        try:
            self.ritmo_cu_h = self.cliente.uso().get("ritmo")
        except Exception:  # noqa: BLE001
            pass
        return f"{info.get('gpu')}; preparada en {info.get('preparado_s', 0):.0f} s; la cuenta gasta ahora {self.ritmo_cu_h} CU/h"

    def _apagar(self) -> None:
        self.cliente.parar(self.nombre)

    def preparar(self) -> dict:
        voc = Path(self.cfg["general"]["vocabulario"])
        paquetes = self.c.get("paquetes") or ["faster-whisper==1.2.1", "num2words==0.5.14"]
        codigo = _plantilla(
            PREPARAR,
            PAQUETES=", ".join(json.dumps(p) for p in paquetes),
            REMOTO=REMOTO,
            PAQUETE=paquete_b64(),
            VOCAB=json.dumps(json.dumps(voc.read_text(encoding="utf-8") if voc.is_file() else "")),
            CFG=json.dumps(json.dumps(cfg_remota(self.cfg))),
            MARCA=MARCA,
            FIN=FIN,
        )
        return extraer(self.cliente.exec(self.nombre, codigo, tiempo=float(self.c.get("preparar_max_s", 900))))

    def _procesar(self, audio: np.ndarray, ficha: dict) -> dict:
        codigo = _plantilla(
            UNA_TOMA,
            REMOTO=REMOTO,
            AUDIO=base64.b64encode(flac_16k(audio)).decode(),
            FICHA=json.dumps(json.dumps(ficha, ensure_ascii=False)),
            MARCA=MARCA,
            FIN=FIN,
        )
        return extraer(self.cliente.exec(self.nombre, codigo, tiempo=max(120.0, 4 * len(audio) / 16000)))

    def procesar_audio(self, audio: np.ndarray, ficha: dict) -> dict:
        return self._medir(audio, ficha)


def limpiar_huerfanas(cliente: ClienteColab, prefijo: str) -> None:
    """Al arrancar: las VM nuestras (nombre que empieza por `prefijo`) que quedaron de un corte se sueltan."""
    if not Path(cliente.cli).exists():
        return
    try:
        texto = cliente.activas()
    except Exception as e:  # noqa: BLE001
        log.warning("Colab: no se pudo mirar si quedaban sesiones: %s", e)
        return
    for nombre in sorted(set(re.findall(rf"\b({re.escape(prefijo)}[\w-]*)", texto))):
        log.info("Colab: quedaba la sesión %s de antes; la suelto", nombre)
        cliente.parar(nombre)
