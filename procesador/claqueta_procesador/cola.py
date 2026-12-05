"""Cola de carpetas: entrada/ → procesando/ → hecho/ (+ archivo/ o fallidas/).

    cola/
      entrada/<vídeo>/toma-NN-intento-K/{voz-16k.wav, toma.json}   ← la deja el prompter
      procesando/<vídeo>/toma-NN-intento-K/                        ← reclamada (renombrado atómico)
      hecho/<vídeo>/toma-NN-intento-K/tiempos.json                 ← resultado (o error.json)
      archivo/<vídeo>/toma-NN-intento-K/                           ← entrada ya procesada
      fallidas/<vídeo>/toma-NN-intento-K/                          ← entrada que dio error
      .huellas/                                                    ← sha256 de lo ya procesado (para no repetir)
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import logging
import os
import shutil
import signal
import time
from datetime import datetime, timezone
from pathlib import Path

from .procesar import NOMBRES_AUDIO, Motores, escribir_json, procesar_carpeta

log = logging.getLogger("claqueta.cola")


def huella(carpeta: Path) -> str | None:
    """sha256 del audio + la ficha: identifica una entrega."""
    h = hashlib.sha256()
    try:
        for nombre in (*NOMBRES_AUDIO, "toma.json"):
            f = carpeta / nombre
            if f.is_file():
                h.update(nombre.encode())
                h.update(f.read_bytes())
    except OSError:
        return None
    return h.hexdigest()


class Cola:
    def __init__(self, raiz: str | Path, cfg: dict):
        self.raiz = Path(os.path.expanduser(str(raiz))).resolve()
        self.cfg = cfg["cola"]
        for d in ("entrada", "procesando", "hecho", "archivo", "fallidas"):
            (self.raiz / d).mkdir(parents=True, exist_ok=True)
        self._cerrojo = None

    def dir(self, nombre: str) -> Path:
        return self.raiz / nombre

    # --- una sola instancia ------------------------------------------------------
    def bloquear(self) -> None:
        self._cerrojo = open(self.raiz / ".procesador.lock", "w")
        try:
            fcntl.flock(self._cerrojo, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as e:
            raise SystemExit(f"Ya hay otro procesador vigilando {self.raiz}") from e
        self._cerrojo.write(str(os.getpid()))
        self._cerrojo.flush()

    def recuperar(self) -> None:
        """Lo que quedó en procesando/ de un arranque anterior vuelve a entrada/."""
        for carpeta in sorted(self.dir("procesando").glob("*/*")):
            if carpeta.is_dir():
                destino = self.dir("entrada") / carpeta.relative_to(self.dir("procesando"))
                if destino.exists():
                    shutil.rmtree(carpeta, ignore_errors=True)
                else:
                    destino.parent.mkdir(parents=True, exist_ok=True)
                    os.rename(carpeta, destino)
                    log.info("Recuperada %s (quedó a medias)", destino.relative_to(self.raiz))

    # --- detección ---------------------------------------------------------------
    def lista(self, carpeta: Path) -> bool:
        """Lista = están el audio y la ficha, no hay temporales y lleva un rato sin cambiar."""
        try:
            ficheros = list(carpeta.iterdir())
        except OSError:
            return False
        nombres = {f.name for f in ficheros}
        if "toma.json" not in nombres or not nombres & set(NOMBRES_AUDIO):
            return False
        # temporales: «x.tmp» (contrato) y «.x.AbC123» (rsync)
        esperados = (*NOMBRES_AUDIO, "toma.json")
        if any(n.endswith(".tmp") or any(n.startswith("." + e) for e in esperados) for n in nombres):
            return False
        try:
            ultima = max([f.stat().st_mtime for f in ficheros] + [carpeta.stat().st_mtime])
        except OSError:
            return False
        if time.time() - ultima < float(self.cfg["estabilidad_s"]):
            return False
        try:
            with open(carpeta / "toma.json", encoding="utf-8") as f:
                json.load(f)
        except (OSError, ValueError):
            # ficha a medias o rota: si lleva mucho así, se procesará y dará error legible
            return time.time() - ultima > 30
        return True

    def pendientes(self) -> list[Path]:
        return sorted(
            (c for c in self.dir("entrada").glob("*/*") if c.is_dir() and self.lista(c)),
            key=lambda c: c.stat().st_mtime,
        )

    # --- proceso -------------------------------------------------------------------
    def reclamar(self, carpeta: Path) -> Path | None:
        rel = carpeta.relative_to(self.dir("entrada"))
        destino = self.dir("procesando") / rel
        destino.parent.mkdir(parents=True, exist_ok=True)
        if destino.exists():
            shutil.rmtree(destino)
        try:
            os.rename(carpeta, destino)  # atómico: o es nuestra o no lo es
        except OSError:
            return None
        return destino

    def _retirar(self, carpeta: Path, a: str) -> None:
        rel = carpeta.relative_to(self.dir("procesando"))
        if a == "archivo" and not self.cfg.get("conservar_entrada", True):
            shutil.rmtree(carpeta, ignore_errors=True)
        else:
            destino = self.dir(a) / rel
            destino.parent.mkdir(parents=True, exist_ok=True)
            if destino.exists():
                shutil.rmtree(destino)
            os.rename(carpeta, destino)
        try:
            carpeta.parent.rmdir()  # la carpeta del vídeo, si quedó vacía
        except OSError:
            pass

    def _marca(self, rel: Path) -> Path:
        return self.raiz / ".huellas" / rel.parent / (rel.name + ".sha256")

    def ya_hecha(self, carpeta: Path) -> bool:
        """¿Es la misma entrega que ya se procesó? (el prompter puede volver a subirla)."""
        rel = carpeta.relative_to(self.dir("entrada"))
        if not (self.dir("hecho") / rel / "tiempos.json").is_file():
            return False
        marca = self._marca(rel)
        try:
            return marca.read_text().strip() == huella(carpeta)
        except OSError:
            return False

    def procesar(self, carpeta: Path, motores: Motores) -> str:
        """Procesa una carpeta de entrada/. → veredicto, «repetida» o «error»."""
        rel = carpeta.relative_to(self.dir("entrada"))
        if self.ya_hecha(carpeta):
            shutil.rmtree(carpeta, ignore_errors=True)
            log.info("%s: ya estaba procesada (misma entrega); se ignora", rel)
            return "repetida"
        trabajo = self.reclamar(carpeta)
        if trabajo is None:
            return "error"
        try:
            carpeta.parent.rmdir()
        except OSError:
            pass
        salida = self.dir("hecho") / rel
        marca = huella(trabajo)
        try:
            tiempos = procesar_carpeta(trabajo, motores)
            escribir_json(salida / "tiempos.json", tiempos)
            (salida / "error.json").unlink(missing_ok=True)
            if marca:
                self._marca(rel).parent.mkdir(parents=True, exist_ok=True)
                self._marca(rel).write_text(marca)
            self._retirar(trabajo, "archivo")
            p = tiempos["proceso"]
            log.info("%s: %s · WER %.3f · %.1f s de audio en %.1f s (×%.2f)", rel, tiempos["veredicto"], tiempos["wer"],
                     tiempos["duracion_s"], p["segundos"], p["por_segundo_de_audio"] or 0)
            return tiempos["veredicto"]
        except Exception as e:  # noqa: BLE001
            log.exception("%s: error al procesar", rel)
            escribir_json(salida / "error.json", {
                "version": 1, "error": type(e).__name__, "mensaje": str(e),
                "cuando": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
            })
            self._retirar(trabajo, "fallidas")
            return "error"

    def vigilar(self, motores: Motores, una_pasada: bool = False) -> None:
        self.bloquear()
        self.recuperar()
        parar = {"ya": False}

        def _senal(num, _marco):
            log.info("Señal %s: termino la toma en curso y salgo", signal.Signals(num).name)
            parar["ya"] = True

        signal.signal(signal.SIGTERM, _senal)
        signal.signal(signal.SIGINT, _senal)
        log.info("Vigilando %s", self.dir("entrada"))
        while not parar["ya"]:
            pendientes = self.pendientes()
            for carpeta in pendientes:
                if parar["ya"]:
                    break
                self.procesar(carpeta, motores)
            if una_pasada:
                break
            if not pendientes:
                time.sleep(float(self.cfg["sondeo_s"]))
        log.info("Procesador parado")
