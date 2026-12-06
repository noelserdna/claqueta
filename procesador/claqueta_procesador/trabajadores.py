"""Trabajadores de ASR fuera de este PC y el reparto de tomas entre ellos.

Un trabajador hace la cadena entera de una toma (`procesar_audio`) en otra máquina con el mismo
código: una VM de Google Colab con GPU (`colab.AsrColab`) u otro ordenador por SSH
(`AsrSsh`, p. ej. un PC con GPU NVIDIA). Cada uno:

- se **pide** en segundo plano cuando hay tomas (mientras arranca, las tomas se hacen en local);
- hace **una toma a la vez**; con varios trabajadores listos, las tomas van en paralelo;
- se **suelta** tras `ocioso_s` sin trabajo, al salir (siempre) o si falla (y entonces descansa
  `espera_tras_fallo_s` antes de volver a pedirse); la toma que falló se hace en local.

Qué trabajadores hay: las VM de Colab salen de `[colab]` de config.toml (`maquinas` = cuántas a la
vez como mucho); los ordenadores por SSH, del fichero de trabajadores (`[general] trabajadores`,
por defecto `~/claqueta/trabajadores.json`, el mismo que usa el render repartido). Ninguna dirección
va en el código.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import queue
import subprocess
import threading
import time
from pathlib import Path

import numpy as np

log = logging.getLogger("claqueta.trabajadores")
MARCA = "@@CLAQUETA@@"
RAIZ = Path(__file__).resolve().parent


def huella_codigo() -> str:
    """sha256 corto de claqueta_procesador/*.py: para avisar si un trabajador tiene otra versión."""
    h = hashlib.sha256()
    for f in sorted(RAIZ.glob("*.py")):
        h.update(f.name.encode())
        h.update(f.read_bytes())
    return h.hexdigest()[:12]


class Trabajador:
    """Ciclo de vida común: apagado → arrancando → listo → (ocioso o fallo) → apagado."""

    tipo = "?"
    donde = "?"

    def __init__(self, nombre: str, ocioso_s: float = 300, espera_fallo_s: float = 600):
        self.nombre = nombre
        self.ocioso_s = ocioso_s
        self.espera_fallo_s = espera_fallo_s
        self.estado = "apagada"  # apagada · arrancando · lista
        self.ocupado = False
        self.ritmo_cu_h: float | None = None
        self._hilo: threading.Thread | None = None
        self._cerrojo = threading.Lock()
        self._cancelar = False
        self._tocado = False
        self._ultimo_uso = 0.0
        self._encendida_en = 0.0
        self._no_antes_de = 0.0

    # --- lo que pone cada tipo ---
    def _encender(self) -> str:  # bloqueante; devuelve una descripción para el log
        raise NotImplementedError

    def _procesar(self, audio: np.ndarray, ficha: dict) -> dict:
        raise NotImplementedError

    def _apagar(self) -> None:
        raise NotImplementedError

    # --- común ---
    @property
    def lista(self) -> bool:
        return self.estado == "lista"

    def pedir(self) -> None:
        with self._cerrojo:
            if self.estado != "apagada" or time.time() < self._no_antes_de:
                return
            self.estado = "arrancando"
            self._cancelar = False
            self._tocado = True
            self._hilo = threading.Thread(target=self._arrancar, name=f"asr-{self.nombre}", daemon=True)
            self._hilo.start()

    def _arrancar(self) -> None:
        t0 = time.time()
        try:
            log.info("%s: arrancando…", self.nombre)
            info = self._encender()
            if not self._encendida_en:
                self._encendida_en = time.time()
            with self._cerrojo:
                if self._cancelar:
                    raise RuntimeError("cancelado")
                self.estado = "lista"
                self._ultimo_uso = time.time()
            log.info("%s: listo en %.0f s (%s)", self.nombre, time.time() - t0, info)
        except Exception as e:  # noqa: BLE001
            if not self._cancelar:
                log.warning("%s: no se pudo preparar (%s); sigo sin él", self.nombre, e)
            self._soltar(fallo=not self._cancelar)

    def _medir(self, audio: np.ndarray, ficha: dict) -> dict:
        t0 = time.time()
        try:
            r = self._procesar(audio, ficha)
        finally:
            self._ultimo_uso = time.time()
        dur = len(audio) / 16000
        p = r["proceso"]
        p["donde"] = self.donde
        p["trabajador"] = self.nombre
        p["ida_y_vuelta_s"] = round(time.time() - t0, 2)
        p["segundos"] = p["ida_y_vuelta_s"]
        p["por_segundo_de_audio"] = round(p["segundos"] / dur, 3) if dur else None
        return r

    def intentar(self, audio: np.ndarray, ficha: dict) -> dict | None:
        """La toma en este trabajador, o None si no está listo o falla (y entonces se suelta)."""
        if not self.lista:
            return None
        try:
            return self._medir(audio, ficha)
        except Exception as e:  # noqa: BLE001
            log.warning("%s: falló una toma (%s); se hace en local y lo suelto", self.nombre, e)
            self._soltar(fallo=True)
            return None

    def atender(self, hay_trabajo: bool, activo: bool = True) -> None:
        """En cada vuelta del vigilante: se pide si hay trabajo; se suelta si sobra o no toca."""
        if not activo:
            if self.estado != "apagada":
                log.info("%s: no toca en este modo; lo suelto", self.nombre)
                self._cancelar = True
                self._soltar()
            return
        if hay_trabajo:
            self.pedir()
            if self.lista:
                self._ultimo_uso = time.time()
        elif self.lista and not self.ocupado and time.time() - self._ultimo_uso > self.ocioso_s:
            log.info("%s: %.0f s sin tomas; lo suelto", self.nombre, time.time() - self._ultimo_uso)
            self._soltar()

    def _soltar(self, fallo: bool = False) -> None:
        with self._cerrojo:
            encendida = self._encendida_en
            tocado = self._tocado
            self.estado = "apagada"
            self._encendida_en = 0.0
            self._tocado = False
            if fallo:
                self._no_antes_de = time.time() + self.espera_fallo_s
        if tocado:
            self._apagar()
        if encendida:
            minutos = (time.time() - encendida) / 60
            coste = f" ≈ {minutos / 60 * self.ritmo_cu_h:.2f} CU" if self.ritmo_cu_h else ""
            log.info("%s: soltado tras %.1f min%s", self.nombre, minutos, coste)

    def cerrar(self) -> None:
        """Siempre al salir: cancela un arranque en curso y lo suelta."""
        self._cancelar = True
        vivo = self._hilo is not None and self._hilo.is_alive()
        self._soltar()
        if vivo:
            # Si estaba arrancando (p. ej. `colab new` en curso), puede quedar encendido justo después.
            self._hilo.join(timeout=60)
            self._apagar()


class AsrSsh(Trabajador):
    """Otro ordenador por SSH con `claqueta-procesador servir` (un proceso que se queda con los modelos
    cargados y atiende tomas por la entrada estándar, una línea JSON por toma)."""

    tipo = "ssh"

    def __init__(self, m: dict, cfg: dict):
        super().__init__(m["nombre"], float(m.get("ocioso_s", cfg["colab"].get("ocioso_s", 300))), float(m.get("espera_tras_fallo_s", 600)))
        self.m = m
        a = m.get("asr") if isinstance(m.get("asr"), dict) else {}
        self.donde = f"{m['nombre']} ({a.get('dispositivo', 'cpu')}, {a.get('compute_type', 'int8')})"
        self.proc: subprocess.Popen | None = None
        self._lineas: queue.Queue = queue.Queue()
        self._n = 0

    def orden(self) -> list[str]:
        m = self.m
        a = m.get("asr") if isinstance(m.get("asr"), dict) else {}
        d = m.get("dir", "~/claqueta")
        args = [f"{d}/procesador/.venv/bin/claqueta-procesador", "--config", f"{d}/procesador/config.toml", "servir"]
        for clave, opcion in (("dispositivo", "--dispositivo"), ("compute_type", "--tipo"), ("alineador", "--alineador"), ("hilos", "--hilos")):
            if a.get(clave) is not None:
                args += [opcion, str(a[clave])]
        ssh = [os.path.expanduser(x) for x in m["ssh"]]
        return ["ssh", "-T", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=15", "-o", "ConnectTimeout=10", *ssh, *m.get("prefijo", []), *args]

    def _leer(self, proc: subprocess.Popen) -> None:
        for linea in proc.stdout:
            if linea.startswith(MARCA):
                self._lineas.put(json.loads(linea[len(MARCA):]))
        self._lineas.put(None)  # se cerró

    def _esperar(self, tiempo: float) -> dict:
        try:
            r = self._lineas.get(timeout=tiempo)
        except queue.Empty as e:
            raise TimeoutError(f"sin respuesta en {tiempo:.0f} s") from e
        if r is None:
            raise RuntimeError("se cerró la conexión")
        return r

    def _encender(self) -> str:
        self._lineas = queue.Queue()
        self.proc = subprocess.Popen(self.orden(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, bufsize=1)
        threading.Thread(target=self._leer, args=(self.proc,), daemon=True).start()
        listo = self._esperar(float(self.m.get("arranque_max_s", 300)))
        if listo.get("codigo") != huella_codigo():
            log.warning("%s: tiene otra versión del procesador (%s, aquí %s); cópiala con rsync", self.nombre, listo.get("codigo"), huella_codigo())
        return f"{listo.get('asr')} · {listo.get('alineador')}"

    def _procesar(self, audio: np.ndarray, ficha: dict) -> dict:
        from .colab import flac_16k

        self._n += 1
        pedido = {"id": self._n, "audio": base64.b64encode(flac_16k(audio)).decode(), "ficha": ficha}
        self.proc.stdin.write(json.dumps(pedido, ensure_ascii=False) + "\n")
        self.proc.stdin.flush()
        r = self._esperar(max(120.0, 4 * len(audio) / 16000))
        if r.get("id") != self._n or "error" in r:
            raise RuntimeError(r.get("error") or f"respuesta cambiada ({r.get('id')} ≠ {self._n})")
        return r["tiempos"]

    def _apagar(self) -> None:
        p, self.proc = self.proc, None
        if p is None:
            return
        try:
            p.stdin.close()  # «servir» sale al cerrarse su entrada: libera la GPU
            p.wait(timeout=20)
        except Exception:  # noqa: BLE001
            p.kill()


def servir(motores) -> int:
    """`claqueta-procesador servir`: modelos cargados; una línea JSON por toma en la entrada estándar,
    una línea (con MARCA delante) por respuesta en la salida estándar. Sale al cerrarse la entrada."""
    import sys

    from .asr import cargar_audio
    from .procesar import procesar_audio

    motores.cargar()
    rng = np.random.default_rng(0)
    procesar_audio((rng.standard_normal(16000 * 8) * 0.1).astype(np.float32), {"texto": ["hola a todos"]}, motores)
    salida = sys.stdout

    def decir(d: dict) -> None:
        salida.write(MARCA + json.dumps(d, ensure_ascii=False) + "\n")
        salida.flush()

    decir({"listo": True, "codigo": huella_codigo(), "asr": motores.asr.nombre, "alineador": motores.alineador.nombre})
    import tempfile

    for linea in sys.stdin:
        if not linea.strip():
            continue
        pedido = {}
        try:
            pedido = json.loads(linea)
            with tempfile.NamedTemporaryFile(suffix=".flac") as f:
                f.write(base64.b64decode(pedido["audio"]))
                f.flush()
                audio = cargar_audio(f.name)
            t0 = time.time()
            r = procesar_audio(audio, pedido["ficha"], motores)
            r["proceso"]["remoto_s"] = round(time.time() - t0, 2)
            decir({"id": pedido.get("id"), "tiempos": r})
        except Exception as e:  # noqa: BLE001
            log.exception("servir: error")
            decir({"id": pedido.get("id"), "error": f"{type(e).__name__}: {e}"})
    return 0


# --- el reparto ------------------------------------------------------------------------------------------
MODOS = {"local": set(), "colab": {"colab"}, "ssh": {"ssh"}, "todo": {"colab", "ssh"}}


def leer_trabajadores(ruta: str | None) -> list[dict]:
    """Lista de máquinas del fichero de trabajadores (JSON), o [] si no hay."""
    if not ruta:
        return []
    p = Path(os.path.expanduser(ruta))
    if not p.is_file():
        return []
    try:
        datos = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        log.warning("No se pudo leer %s: %s", p, e)
        return []
    return [m for m in datos.get("maquinas", []) if isinstance(m, dict) and m.get("nombre") and m.get("ssh")]


class Reparto:
    """Todos los trabajadores remotos de ASR. Orden de preferencia: los de SSH (no gastan unidades) y
    luego las VM de Colab; este PC es el último recurso, y siempre está."""

    def __init__(self, cfg: dict, trabajadores: list[Trabajador] | None = None):
        if trabajadores is None:
            from .colab import AsrColab, ClienteColab

            c = cfg["colab"]
            trabajadores = [AsrSsh(m, cfg) for m in leer_trabajadores(cfg["general"].get("trabajadores")) if m.get("asr")]
            self.cliente = ClienteColab(c)
            n = max(0, int(c.get("maquinas", 2)))
            base = c.get("sesion", "claqueta-asr")
            trabajadores += [AsrColab(cfg, self.cliente, f"{base}-{i + 1}") for i in range(n)]
            self.prefijo_colab = base
        else:
            self.cliente = None
        self.todos = trabajadores

    def describir(self) -> str:
        return ", ".join(f"{t.nombre} ({t.tipo})" for t in self.todos) or "ninguno"

    def limpiar(self) -> None:
        if self.cliente is not None and any(t.tipo == "colab" for t in self.todos):
            from .colab import limpiar_huerfanas

            limpiar_huerfanas(self.cliente, self.prefijo_colab)

    def atender(self, trabajo: int, modo: str) -> None:
        """`trabajo` = tomas pendientes + en curso. Se piden tantas VM de Colab como tomas (hasta el tope)."""
        tipos = MODOS.get(modo, set())
        n_colab = 0
        for t in self.todos:
            activo = t.tipo in tipos
            if t.tipo == "colab":
                t.atender(activo and n_colab < trabajo, activo)
                n_colab += 1
            else:
                t.atender(activo and trabajo > 0, activo)

    def libre(self, modo: str) -> Trabajador | None:
        tipos = MODOS.get(modo, set())
        for t in self.todos:
            if t.tipo in tipos and t.lista and not t.ocupado:
                return t
        return None

    def listos(self, modo: str) -> int:
        tipos = MODOS.get(modo, set())
        return sum(1 for t in self.todos if t.tipo in tipos and t.lista)

    def cerrar(self) -> None:
        hilos = [threading.Thread(target=t.cerrar, daemon=True) for t in self.todos]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join(timeout=120)
