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
