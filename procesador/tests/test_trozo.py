"""Tomas grabadas por trozos: cada trozo se alinea con su parte del texto y lleva a tiempos.json dónde cae."""

import json
import wave

import numpy as np

from claqueta_procesador.procesar import con_trozo, procesar_carpeta


class RemotoFalso:
    def __init__(self):
        self.fichas = []

    def intentar(self, audio, ficha):
        self.fichas.append(ficha)
        return {"veredicto": "ok", "frases": [{"i": i, "texto": t} for i, t in enumerate(ficha["texto"])], "proceso": {}}


def test_trozo_pasa_a_tiempos(tmp_path):
    trozo = {"k": 2, "de": 3, "reparto": "abc", "lineas": [4, 9], "frases": [3, 5], "palabras": [20, 31]}
    ficha = {"video": "v", "toma": 7, "intento": 1, "texto": ["Cuarta frase.", "Quinta frase."], "trozo": trozo}
    (tmp_path / "toma.json").write_text(json.dumps(ficha), encoding="utf-8")
    with wave.open(str(tmp_path / "voz-16k.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(np.zeros(16000, dtype=np.int16).tobytes())
    remoto = RemotoFalso()
    t = procesar_carpeta(tmp_path, motores=None, remoto=remoto)
    # Se alinea solo el texto del trozo (frases numeradas desde 0, como su toma.json) …
    assert remoto.fichas[0]["texto"] == ["Cuarta frase.", "Quinta frase."]
    assert [f["i"] for f in t["frases"]] == [0, 1]
    # … y tiempos.json dice dónde cae en la toma.
    assert t["trozo"] == trozo


def test_sin_trozo_no_cambia_nada():
    assert "trozo" not in con_trozo({"veredicto": "ok"}, {"texto": ["a"]})
