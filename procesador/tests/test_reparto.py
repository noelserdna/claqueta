"""Reparto de tomas entre trabajadores remotos y este PC, sin modelos ni red."""

import json
import threading
import time
import wave

import numpy as np

from claqueta_procesador import procesar as procesar_mod
from claqueta_procesador.cola import Cola
from claqueta_procesador.config import cargar
from claqueta_procesador.trabajadores import AsrSsh, Reparto, Trabajador, leer_trabajadores


class Lento(Trabajador):
    tipo = "colab"
    donde = "falso"

    def __init__(self, nombre, segundos=0.3, falla=False):
        super().__init__(nombre)
        self.segundos = segundos
        self.falla = falla
        self.hechas = []
        self.apagado = 0

    def _encender(self):
        return "ok"

    def _procesar(self, audio, ficha):
        if self.falla:
            raise RuntimeError("roto")
        time.sleep(self.segundos)
        self.hechas.append(ficha["toma"])
        return {"proceso": {"segundos": 0}, "veredicto": "ok", "wer": 0.0, "duracion_s": 1.0}

    def _apagar(self):
        self.apagado += 1


def _toma(entrada, n):
    d = entrada / "01-x" / f"toma-{n:02d}-intento-1"
    d.mkdir(parents=True)
    with wave.open(str(d / "voz-16k.wav"), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(16000)
        w.writeframes(np.zeros(16000, dtype=np.int16).tobytes())
    (d / "toma.json").write_text(json.dumps({"video": "01-x", "toma": n, "intento": 1, "texto": ["hola"]}))
    old = time.time() - 10
    import os

    for f in (d, d / "voz-16k.wav", d / "toma.json"):
        os.utime(f, (old, old))


class MotoresFalsos:
    def __init__(self, cfg):
        self.cfg = cfg
        self.cerrojo = threading.Lock()
        self.locales = []


def _vigilar(tmp_path, trabajadores, modo, n=6, monkeypatch=None):
    cfg = cargar()
    cfg["cola"]["estabilidad_s"] = 0
    cfg["cola"]["sondeo_s"] = 0.05
    motores = MotoresFalsos(cfg)

    def local(audio, ficha, m):
        time.sleep(0.2)
        m.locales.append(ficha["toma"])
        return {"proceso": {"segundos": 0, "por_segundo_de_audio": 0}, "veredicto": "ok", "wer": 0.0, "duracion_s": 1.0}

    monkeypatch.setattr(procesar_mod, "procesar_audio", local)
    cola = Cola(tmp_path, cfg)
    (tmp_path / ".transcribir").write_text(modo)
    for k in range(1, n + 1):
        _toma(tmp_path / "entrada", k)
    reparto = Reparto(cfg, trabajadores)
    for t in trabajadores:  # que estén listos desde el principio
        t.pedir()
        t._hilo.join(2)
    t0 = time.time()
    cola.vigilar(motores, una_pasada=True, remoto=reparto)
    hechas = sorted(p.parent.name for p in (tmp_path / "hecho").glob("*/*/tiempos.json"))
    return motores, hechas, time.time() - t0


def test_en_paralelo_entre_todos(tmp_path, monkeypatch):
    a, b = Lento("a"), Lento("b")
    motores, hechas, _ = _vigilar(tmp_path, [a, b], "colab", 6, monkeypatch)
    assert len(hechas) == 6
    assert a.hechas and b.hechas  # los dos trabajaron
    assert len(a.hechas) + len(b.hechas) + len(motores.locales) == 6
    assert a.apagado == 1 and b.apagado == 1  # al salir se sueltan siempre


def test_modo_local_no_usa_remotos(tmp_path, monkeypatch):
    a = Lento("a")
    motores, hechas, _ = _vigilar(tmp_path, [a], "local", 3, monkeypatch)
    assert len(hechas) == 3 and not a.hechas and len(motores.locales) == 3


def test_si_falla_se_hace_en_local(tmp_path, monkeypatch):
    a = Lento("a", falla=True)
    motores, hechas, _ = _vigilar(tmp_path, [a], "colab", 3, monkeypatch)
    assert len(hechas) == 3 and len(motores.locales) == 3 and not a.lista


def test_tantas_vm_como_tomas():
    cfg = cargar()
    ts = [Lento(f"c{i}") for i in range(4)]
    r = Reparto(cfg, ts)
    r.atender(2, "colab")
    for t in ts:
        if t._hilo:
            t._hilo.join(2)
    assert [t.lista for t in ts] == [True, True, False, False]
    r.atender(0, "ssh")  # otro modo: se sueltan
    assert not any(t.lista for t in ts)
    r.cerrar()


def test_fichero_de_trabajadores(tmp_path):
    f = tmp_path / "t.json"
    f.write_text(json.dumps({"maquinas": [{"nombre": "pc2", "ssh": ["pc2"], "asr": {"dispositivo": "cuda"}}, {"nombre": "roto"}]}))
    ms = leer_trabajadores(str(f))
    assert [m["nombre"] for m in ms] == ["pc2"]
    t = AsrSsh(ms[0] | {"prefijo": ["wsl", "--"], "dir": "/home/x/claqueta"}, cargar())
    o = t.orden()
    assert o[0] == "ssh" and "pc2" in o and o[o.index("wsl"):][:2] == ["wsl", "--"]
    assert "/home/x/claqueta/procesador/.venv/bin/claqueta-procesador" in o and o[-2:] == ["--dispositivo", "cuda"]
    assert leer_trabajadores(str(tmp_path / "no-existe.json")) == []


def test_ssh_habla_con_servir(tmp_path, monkeypatch):
    """AsrSsh contra un «servir» de mentira lanzado en local (en vez de por SSH)."""
    import sys
    from pathlib import Path

    monkeypatch.setenv("PYTHONPATH", str(Path(procesar_mod.__file__).resolve().parents[1]))

    falso = tmp_path / "servir.py"
    falso.write_text(
        "import json,sys\n"
        "from claqueta_procesador.trabajadores import MARCA, huella_codigo\n"
        "print(MARCA+json.dumps({'listo':True,'codigo':huella_codigo(),'asr':'x','alineador':'y'}),flush=True)\n"
        "for l in sys.stdin:\n"
        "  p=json.loads(l)\n"
        "  print(MARCA+json.dumps({'id':p['id'],'tiempos':{'proceso':{},'veredicto':'ok','eco':p['ficha']}}),flush=True)\n"
    )
    t = AsrSsh({"nombre": "falso", "ssh": ["x"]}, cargar())
    t.orden = lambda: [sys.executable, str(falso)]
    t.pedir()
    t._hilo.join(10)
    assert t.lista
    r = t.intentar(np.zeros(16000, dtype=np.float32), {"toma": 7})
    assert r["eco"] == {"toma": 7} and r["proceso"]["trabajador"] == "falso"
    t.cerrar()
    assert t.proc is None
