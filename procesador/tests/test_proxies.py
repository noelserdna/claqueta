import os
import time
from pathlib import Path

from claqueta_procesador import proxies


def _clip(raiz: Path, rel: str, edad: float) -> Path:
    f = raiz / rel / "camara.mov"
    f.parent.mkdir(parents=True)
    f.write_bytes(b"x")
    t = time.time() - edad
    os.utime(f, (t, t))
    return f


def test_pendientes_solo_clips_quietos_y_sin_proxy(tmp_path):
    viejo = _clip(tmp_path, "01-1.1.20/toma-01/trozo-1/intento-1", 120)
    _clip(tmp_path, "01-1.1.20/toma-01/trozo-2/intento-1", 2)  # aún llegando
    con = _clip(tmp_path, "01-1.1.20/toma-02/intento-1", 120)
    con.with_name(proxies.NOMBRE).write_bytes(b"p")
    assert proxies.pendientes(tmp_path) == [viejo]


def test_proxy_mas_viejo_que_el_clip_se_rehace_y_un_fallo_espera(tmp_path):
    f = _clip(tmp_path, "v/toma-03/intento-2", 120)
    p = f.with_name(proxies.NOMBRE)
    p.write_bytes(b"p")
    t = time.time() - 600
    os.utime(p, (t, t))
    assert proxies.pendientes(tmp_path) == [f]
    p.unlink()
    f.with_name(".camara.proxy.fallo").touch()
    assert proxies.pendientes(tmp_path) == []


def test_orden_local_mantiene_los_instantes_y_baja_a_1440():
    o = proxies.orden_local("ffmpeg", Path("a.mov"), Path("b.mp4"), 1440, 15, 3)
    assert "passthrough" in o and "-an" in o and "libx264" in o
    assert "scale=-2:'min(1440,ih)':flags=lanczos" in o
    assert o[o.index("-g") + 1] == "15" and o[o.index("-bf") + 1] == "0"


def test_prioridad_primero_los_videos_marcados(tmp_path):
    a = _clip(tmp_path, "04-1.1.50/toma-01/intento-1", 120)
    b = _clip(tmp_path, "05-1.1.60/toma-01/intento-1", 120)
    c = _clip(tmp_path, "08-1.1.90/toma-01/intento-1", 120)
    assert proxies.pendientes(tmp_path) == [a, b, c]
    (tmp_path / ".prioridad").write_text("08-1.1.90\n04-1.1.50\n")
    assert proxies.pendientes(tmp_path) == [c, a, b]


def test_obreros_en_paralelo_no_repiten_clip(tmp_path, monkeypatch):
    fs = [_clip(tmp_path, f"v/toma-{i:02d}/intento-1", 120) for i in range(6)]
    cfg = {"general": {}, "proxy": {"paralelo_local": 2, "sondeo_s": 0.05}}
    monkeypatch.setattr(proxies, "leer_trabajadores", lambda _: [{"nombre": "pc2", "ssh": ["x"], "proxy": {"paralelo": 2}}])
    p = proxies.Proxies(tmp_path, cfg)
    p.local = ("ffmpeg", {})
    assert [x if x == "local" else x["nombre"] for x in p.obreros()] == ["pc2", "pc2", "local", "local"]
    hechos = []
    import threading

    cerrojo = threading.Lock()

    def hacer(f, con):
        time.sleep(0.05)
        with cerrojo:
            hechos.append(f)
        f.with_name(proxies.NOMBRE).write_bytes(b"p")
        return True

    p.hacer = hacer
    p.start()
    fin = time.time() + 5
    while len(hechos) < 6 and time.time() < fin:
        time.sleep(0.05)
    p.parar.set()
    assert sorted(hechos) == sorted(fs)


def test_una_pasada_solo_los_videos_pedidos_y_acaba(tmp_path, monkeypatch):
    a = _clip(tmp_path, "01-a/toma-01/intento-1", 120)
    _clip(tmp_path, "02-b/toma-01/intento-1", 120)
    monkeypatch.setattr(proxies, "leer_trabajadores", lambda _: [])
    p = proxies.Proxies(tmp_path, {"general": {}, "proxy": {"sondeo_s": 0.05}}, solo=["01-a"], una_pasada=True)
    p.local = ("ffmpeg", {})
    hechos = []

    def hacer(f, con):
        hechos.append(f)
        f.with_name(proxies.NOMBRE).write_bytes(b"p")
        return True

    p.hacer = hacer
    p.run()  # vuelve solo cuando no queda nada pendiente
    assert hechos == [a]
