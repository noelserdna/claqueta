"""ASR de control con faster-whisper (CPU)."""

from __future__ import annotations

import logging

import numpy as np

log = logging.getLogger("claqueta.asr")
HZ = 16000


def cargar_audio(ruta: str) -> np.ndarray:
    """Cualquier audio → float32 mono 16 kHz (usa PyAV: no hace falta ffmpeg instalado)."""
    import av

    trozos = []
    with av.open(str(ruta)) as contenedor:
        remuestreo = av.AudioResampler(format="s16", layout="mono", rate=HZ)
        for cuadro in contenedor.decode(audio=0):
            trozos.extend(r.to_ndarray().reshape(-1) for r in remuestreo.resample(cuadro))
        trozos.extend(r.to_ndarray().reshape(-1) for r in remuestreo.resample(None))
    if not trozos:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(trozos).astype(np.float32) / 32768.0


class Asr:
    def __init__(self, cfg: dict, hilos: int = 6, idioma: str = "es", pista: str = ""):
        from faster_whisper import WhisperModel

        self.cfg = cfg
        self.idioma = idioma
        self.pista = pista
        self.nombre = f"faster-whisper {cfg['modelo']} ({cfg['compute_type']})"
        log.info("Cargando ASR %s…", self.nombre)
        args = dict(device="cpu", compute_type=cfg["compute_type"], cpu_threads=hilos, num_workers=1)
        try:  # si ya está descargado, no se toca la red
            self.modelo = WhisperModel(cfg["modelo"], local_files_only=True, **args)
        except Exception:  # noqa: BLE001
            log.info("Descargando el modelo de ASR (solo la primera vez)…")
            self.modelo = WhisperModel(cfg["modelo"], **args)

    def transcribir(self, audio: np.ndarray) -> list[dict]:
        """→ [{"w", "inicio", "fin", "p"}] palabra a palabra."""
        extra = {}
        if self.pista:
            if self.cfg.get("vocabulario_como", "hotwords") == "initial_prompt":
                extra["initial_prompt"] = f"Glosario: {self.pista}."
            else:
                extra["hotwords"] = self.pista
        segmentos, _ = self.modelo.transcribe(
            audio,
            language=self.idioma,
            beam_size=int(self.cfg.get("beam_size", 5)),
            word_timestamps=True,
            condition_on_previous_text=False,
            vad_filter=bool(self.cfg.get("filtro_vad", True)),
            vad_parameters={"min_silence_duration_ms": 500},
            **extra,
        )
        palabras = []
        for seg in segmentos:
            for w in seg.words or []:
                texto = w.word.strip()
                if texto:
                    palabras.append({"w": texto, "inicio": round(float(w.start), 3), "fin": round(float(w.end), 3), "p": round(float(w.probability), 3)})
        return palabras
