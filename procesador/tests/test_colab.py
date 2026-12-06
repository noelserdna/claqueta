"""Transcripción en Colab sin Colab: el cliente es de mentira."""

import json
from pathlib import Path

import numpy as np
import pytest

from claqueta_procesador import colab
from claqueta_procesador.asr import cargar_audio
from claqueta_procesador.config import cargar


def test_flac_sin_perdida(tmp_path):
    t = np.arange(16000 * 3) / 16000
    audio = (np.round(0.3 * np.sin(2 * np.pi * 220 * t) * 32768) / 32768).astype(np.float32)
    f = tmp_path / "a.flac"
    f.write_bytes(colab.flac_16k(audio))
    vuelta = cargar_audio(f)
    assert len(vuelta) == len(audio)
    assert np.array_equal(vuelta, audio)
    assert f.stat().st_size < len(audio) * 2  # comprime respecto a WAV s16


def test_extraer():
    assert colab.extraer(f"ruido\n{colab.MARCA}{{\"a\": 1}}{colab.FIN}\n") == {"a": 1}
    with pytest.raises(RuntimeError):
        colab.extraer("Traceback … sin marca")


def test_cfg_remota_usa_la_gpu():
    cfg = cargar()
    r = colab.cfg_remota(cfg)
    assert r["asr"]["dispositivo"] == "cuda" and r["asr"]["compute_type"] == "float16"
    assert r["alineador"]["dispositivo"] == "cuda"
    assert r["asr"]["modelo"] == cfg["asr"]["modelo"] and r["alineador"]["modelo"] == cfg["alineador"]["modelo"]
    assert "_fichero" not in r
    assert cfg["asr"].get("dispositivo", "cpu") == "cpu"  # la local no cambia


def test_paquete_lleva_el_codigo():
    import base64, io, tarfile

    tar = tarfile.open(fileobj=io.BytesIO(base64.b64decode(colab.paquete_b64())))
    nombres = tar.getnames()
    assert "claqueta_procesador/procesar.py" in nombres and "claqueta_procesador/colab.py" in nombres


def test_plantillas_son_python():
    import ast

    for p in (colab.PREPARAR, colab.UNA_TOMA):
        ast.parse(colab._plantilla(p, PAQUETES='"x"', REMOTO="/r", PAQUETE="", VOCAB='""', CFG='"{}"', MARCA="m", FIN="f",
                                   AUDIO="", FICHA='"{}"'))


class Falso:
    """Cliente de Colab de mentira: apunta las órdenes y responde lo que se le diga."""

    cli = "/no/existe"

    def __init__(self, falla_exec=False):
        self.ordenes = []
        self.falla_exec = falla_exec

    def nueva(self, nombre, gpu=None, alta_memoria=False, tiempo=0):
        self.ordenes.append(("new", nombre, gpu))

    def parar(self, nombre):
        self.ordenes.append(("stop", nombre))
        return True

    def activas(self):
        return ""

    def uso(self):
        return {"ritmo": 1.32}

    def exec(self, nombre, codigo, tiempo):
        self.ordenes.append(("exec", nombre))
        if self.falla_exec and "procesar_audio(" in codigo:
            raise RuntimeError("se cayó la VM")
        if "Motores(" in codigo:
            return f"{colab.MARCA}{json.dumps({'preparado_s': 1, 'gpu': 'Tesla T4'})}{colab.FIN}"
        return f"{colab.MARCA}{json.dumps({'proceso': {'asr_s': 1}, 'veredicto': 'ok'})}{colab.FIN}"


def _lista(remoto):
    remoto.pedir()
    remoto._hilo.join(5)
    return remoto


def test_ciclo_pide_procesa_y_suelta():
    cfg = cargar()
    falso = Falso()
    r = _lista(colab.AsrColab(cfg, falso))
    assert r.lista and falso.ordenes[0] == ("new", "claqueta-asr", "T4")
    t = r.intentar(np.zeros(16000, dtype=np.float32), {"texto": []})
    assert t["proceso"]["donde"] == "colab T4"
    r.ocioso_s = 0
    r._ultimo_uso -= 1
    r.atender(False)
    assert not r.lista and falso.ordenes[-1] == ("stop", "claqueta-asr")


def test_respaldo_si_falla():
    cfg = cargar()
    falso = Falso(falla_exec=True)
    r = _lista(colab.AsrColab(cfg, falso))
    assert r.intentar(np.zeros(16000, dtype=np.float32), {"texto": []}) is None
    assert not r.lista and ("stop", "claqueta-asr") in falso.ordenes
    r.pedir()  # en espera tras el fallo: no vuelve a pedir VM
    assert r.estado == "apagada"


def test_modo_local_suelta_y_cerrar_siempre_para():
    cfg = cargar()
    falso = Falso()
    r = _lista(colab.AsrColab(cfg, falso))
    r.atender(True, activo=False)
    assert not r.lista and falso.ordenes[-1] == ("stop", "claqueta-asr")
    r.cerrar()
    assert falso.ordenes[-1] == ("stop", "claqueta-asr")


def test_modo_de_la_cola(tmp_path):
    from claqueta_procesador.cola import Cola

    c = Cola(tmp_path, cargar())
    assert c.modo("local") == "local"
    (tmp_path / ".transcribir").write_text("colab\n")
    assert c.modo("local") == "colab"
    (tmp_path / ".transcribir").write_text("todo")
    assert c.modo("local") == "todo"
    (tmp_path / ".transcribir").write_text("lo que sea")
    assert c.modo("colab") == "colab"
