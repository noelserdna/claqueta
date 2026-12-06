"""Carga de config.toml con valores por defecto."""

from __future__ import annotations

import copy
import os
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10
    import tomli as tomllib  # type: ignore[no-redef]

RAIZ = Path(__file__).resolve().parent.parent

POR_DEFECTO: dict = {
    "general": {"hilos": 6, "idioma": "es", "vocabulario": "vocabulario.txt", "modelos": "", "trabajadores": "~/claqueta/trabajadores.json"},
    "asr": {
        "modelo": "large-v3-turbo",
        "compute_type": "int8",
        "beam_size": 5,
        "filtro_vad": True,
        "vocabulario_como": "hotwords",
    },
    "alineador": {
        "modelo": "jonatasgrosman/wav2vec2-large-xlsr-53-spanish",
        "trozo_s": 30,
        "contexto_s": 2,
        "ajustar_a_vad": True,
        "ajuste_max_s": 0.35,
    },
    "vad": {"umbral": 0.5, "min_silencio_s": 0.25, "min_voz_s": 0.10, "margen_s": 0.03},
    "veredicto": {
        "wer_ok": 0.08,
        "wer_falsa": 0.40,
        "falta_falsa": 0.60,
        "falta_revisar": 0.34,
        "cobertura_dicha": 0.34,
        "frase_omitida_cobertura": 0.50,
        "aviso_desfase_s": 1.0,
    },
    "cola": {"sondeo_s": 1.0, "estabilidad_s": 2.0, "conservar_entrada": True},
    "proxy": {"activo": True, "alto": 1440, "gop": 15, "hilos": 3, "sondeo_s": 15, "ffmpeg": ""},
    "colab": {
        "transcribir": "local",
        "maquinas": 1,
        "gpu": "T4",
        "compute_type": "float16",
        "ocioso_s": 300,
        "espera_tras_fallo_s": 600,
        "preparar_max_s": 900,
        "sesion": "claqueta-asr",
        "cli": "~/claqueta/herramientas/bin/colab",
        "credenciales": "~/claqueta/.colab/credenciales.json",
        "sesiones": "~/claqueta/.colab/sesiones.json",
    },
}


def buscar_config(ruta: str | None = None) -> Path | None:
    """Orden: --config, $CLAQUETA_CONFIG, ./config.toml, config.toml junto al paquete."""
    candidatos = [ruta, os.environ.get("CLAQUETA_CONFIG"), "config.toml", RAIZ / "config.toml"]
    for c in candidatos:
        if c and Path(c).is_file():
            return Path(c).resolve()
    if ruta:
        raise FileNotFoundError(f"No existe el fichero de configuración: {ruta}")
    return None


def cargar(ruta: str | None = None) -> dict:
    cfg = copy.deepcopy(POR_DEFECTO)
    fichero = buscar_config(ruta)
    base = RAIZ
    if fichero:
        with open(fichero, "rb") as f:
            datos = tomllib.load(f)
        for seccion, valores in datos.items():
            if isinstance(valores, dict):
                cfg.setdefault(seccion, {}).update(valores)
            else:
                cfg[seccion] = valores
        base = fichero.parent
    voc = Path(os.path.expanduser(cfg["general"]["vocabulario"]))
    cfg["general"]["vocabulario"] = str(voc if voc.is_absolute() else base / voc)
    cfg["_fichero"] = str(fichero) if fichero else None
    return cfg
