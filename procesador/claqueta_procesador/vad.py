"""Voz y silencios con Silero VAD (el modelo ONNX que trae faster-whisper)."""

from __future__ import annotations

import numpy as np

HZ = 16000


def tramos_de_voz(audio: np.ndarray, cfg: dict | None = None) -> list[tuple[float, float]]:
    """Tramos [inicio, fin] en segundos donde hay voz."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    c = {"umbral": 0.5, "min_silencio_s": 0.25, "min_voz_s": 0.10, "margen_s": 0.03}
    c.update(cfg or {})
    opciones = VadOptions(
        threshold=c["umbral"],
        min_silence_duration_ms=int(c["min_silencio_s"] * 1000),
        min_speech_duration_ms=int(c["min_voz_s"] * 1000),
        speech_pad_ms=int(c["margen_s"] * 1000),
    )
    tramos = get_speech_timestamps(audio, opciones)
    return [(t["start"] / HZ, t["end"] / HZ) for t in tramos]


def silencios_y_voz(tramos: list[tuple[float, float]], min_silencio_s: float = 0.25):
    """→ (voz {"inicio","fin"}, silencios [{"inicio","fin"}]) — silencios entre el primer y el último tramo."""
    if not tramos:
        return {"inicio": None, "fin": None}, []
    voz = {"inicio": round(tramos[0][0], 3), "fin": round(tramos[-1][1], 3)}
    silencios = []
    for (_, fin_a), (ini_b, _) in zip(tramos, tramos[1:]):
        if ini_b - fin_a >= min_silencio_s:
            silencios.append({"inicio": round(fin_a, 3), "fin": round(ini_b, 3)})
    return voz, silencios
