"""Cola de carpetas: entrada/ → procesando/ → hecho/ (+ archivo/ o fallidas/).

    cola/
      entrada/<vídeo>/toma-NN-intento-K/{voz-16k.wav, toma.json}   ← la deja el prompter
      procesando/<vídeo>/toma-NN-intento-K/                        ← reclamada (renombrado atómico)
      hecho/<vídeo>/toma-NN-intento-K/tiempos.json                 ← resultado (o error.json)
      archivo/<vídeo>/toma-NN-intento-K/                           ← entrada ya procesada
      fallidas/<vídeo>/toma-NN-intento-K/                          ← entrada que dio error
      .huellas/                                                    ← sha256 de lo ya procesado (para no repetir)
      .transcribir                                                 ← local · colab · ssh · todo: manda sobre config.toml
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
        """Carpetas listas, por orden de llegada. (Con trabajadores en paralelo, una carpeta puede
        desaparecer mientras se mira: se reclama en otro hilo.)"""
        listas = []
        for c in self.dir("entrada").glob("*/*"):
            try:
                if c.is_dir() and self.lista(c):
                    listas.append((c.stat().st_mtime, c))
            except OSError:
                continue
        return [c for _, c in sorted(listas)]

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

    def modo(self, por_defecto: str) -> str:
        """Dónde se transcribe: «local», «colab», «ssh» (los PC del fichero de trabajadores) o «todo».
        El fichero `.transcribir` de la cola (lo escribe `./claqueta transcribir …` desde el Mac) manda
        sobre `[colab] transcribir` de config.toml."""
        try:
            v = (self.raiz / ".transcribir").read_text(encoding="utf-8").strip().lower()
        except OSError:
            v = ""
        from .trabajadores import MODOS

        return v if v in MODOS else por_defecto

    def procesar(self, carpeta: Path, motores: Motores, remoto=None) -> str:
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
            tiempos = procesar_carpeta(trabajo, motores, remoto)
            escribir_json(salida / "tiempos.json", tiempos)
            (salida / "error.json").unlink(missing_ok=True)
            if marca:
                self._marca(rel).parent.mkdir(parents=True, exist_ok=True)
                self._marca(rel).write_text(marca)
            self._retirar(trabajo, "archivo")
            p = tiempos["proceso"]
            log.info("%s: %s · WER %.3f · %.1f s de audio en %.1f s (×%.2f, %s)", rel, tiempos["veredicto"], tiempos["wer"],
                     tiempos["duracion_s"], p["segundos"], p["por_segundo_de_audio"] or 0, p.get("donde", "local"))
            return tiempos["veredicto"]
        except Exception as e:  # noqa: BLE001
            log.exception("%s: error al procesar", rel)
            escribir_json(salida / "error.json", {
                "version": 1, "error": type(e).__name__, "mensaje": str(e),
                "cuando": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
            })
            self._retirar(trabajo, "fallidas")
            return "error"

    def vigilar(self, motores: Motores, una_pasada: bool = False, remoto=None) -> None:
        """Procesa lo que llega a entrada/. Con `remoto` (trabajadores.Reparto) y un modo distinto de
        «local», las tomas se reparten entre los trabajadores listos y este PC, en paralelo."""
        from concurrent.futures import ThreadPoolExecutor

        self.bloquear()
        self.recuperar()
        parar = {"ya": False}

        def _senal(num, _marco):
            log.info("Señal %s: termino las tomas en curso y salgo", signal.Signals(num).name)
            parar["ya"] = True

        signal.signal(signal.SIGTERM, _senal)
        signal.signal(signal.SIGINT, _senal)
        por_defecto = str(motores.cfg.get("colab", {}).get("transcribir", "local")).lower()
        if remoto is not None:
            remoto.limpiar()
        log.info("Vigilando %s · transcribir: %s", self.dir("entrada"), self.modo(por_defecto))
        LOCAL = "local"
        en_curso: dict = {}  # carpeta relativa → (futuro, trabajador o LOCAL)
        hilos = ThreadPoolExecutor(max_workers=1 + (len(remoto.todos) if remoto is not None else 0), thread_name_prefix="toma")
        try:
            while not parar["ya"]:
                for rel, (fut, quien) in list(en_curso.items()):
                    if fut.done():
                        del en_curso[rel]
                        if quien is not LOCAL:
                            quien.ocupado = False
                pendientes = [c for c in self.pendientes() if c.relative_to(self.dir("entrada")) not in en_curso]
                modo = self.modo(por_defecto)
                if remoto is not None:
                    remoto.atender(len(pendientes) + len(en_curso), modo)
                lanzadas = 0
                for n, carpeta in enumerate(pendientes):
                    if parar["ya"]:
                        break
                    quien = remoto.libre(modo) if remoto is not None else None
                    if quien is None:
                        if any(q is LOCAL for _, q in en_curso.values()):
                            break  # todos ocupados: la siguiente vuelta
                        # Este PC (CPU) es el más lento: con trabajadores listos, solo coge tomas si hay cola de sobra;
                        # si no, acabaría el último y retrasaría el lote.
                        listos = remoto.listos(modo) if remoto is not None else 0
                        if listos and len(pendientes) - n <= 2 * listos:
                            break
                        quien = LOCAL
                    else:
                        quien.ocupado = True
                    rel = carpeta.relative_to(self.dir("entrada"))
                    en_curso[rel] = (hilos.submit(self.procesar, carpeta, motores, None if quien is LOCAL else quien), quien)
                    lanzadas += 1
                if una_pasada and not pendientes and not en_curso:
                    break
                if not lanzadas:
                    time.sleep(float(self.cfg["sondeo_s"]) if not en_curso else 0.2)
        finally:
            hilos.shutdown(wait=True)
            if remoto is not None:
                remoto.cerrar()
        log.info("Procesador parado")
