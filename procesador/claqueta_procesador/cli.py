"""claqueta-procesador: vigilar una cola, procesar una carpeta, transcribir un audio."""

from __future__ import annotations

import argparse
import json
import logging
import logging.handlers
import os
import sys
import time
from pathlib import Path


def _preparar_hilos(hilos: int) -> None:
    # Antes de importar torch / ctranslate2 / onnxruntime.
    for var in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
        os.environ[var] = str(hilos)
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")


def _preparar_log(fichero: str | None, detalle: bool) -> None:
    manejadores: list[logging.Handler] = [logging.StreamHandler(sys.stderr)]
    if fichero:
        ruta = Path(os.path.expanduser(fichero))
        ruta.parent.mkdir(parents=True, exist_ok=True)
        manejadores.append(logging.handlers.RotatingFileHandler(ruta, maxBytes=5_000_000, backupCount=3, encoding="utf-8"))
    logging.basicConfig(level=logging.DEBUG if detalle else logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s",
                        datefmt="%Y-%m-%d %H:%M:%S", handlers=manejadores, force=True)
    for ruidoso in ("faster_whisper", "httpx", "httpx2", "httpcore", "urllib3", "transformers", "huggingface_hub", "filelock"):
        logging.getLogger(ruidoso).setLevel(logging.WARNING)


def _resumen(t: dict) -> str:
    lineas = [f"veredicto: {t['veredicto']}   WER: {t['wer']:.3f}   duración: {t['duracion_s']} s   voz: {t['voz']['inicio']} – {t['voz']['fin']}"]
    p = t["proceso"]
    lineas.append(f"proceso: {p['segundos']} s (×{p['por_segundo_de_audio']} por segundo de audio; ASR {p['asr_s']} s, alinear {p['alinear_s']} s, VAD {p['vad_s']} s)")
    for f in t["frases"]:
        ini = "  —  " if f["inicio"] is None else f"{f['inicio']:6.2f}"
        fin = "  —  " if f["fin"] is None else f"{f['fin']:6.2f}"
        lineas.append(f"  [{ini} → {fin}] {f['texto']}")
    for d in t["diff"][:40]:
        lineas.append(f"  {d['op']}: guion={d['guion']!r} dicho={d['dicho']!r} t={d['t']}")
    if len(t["diff"]) > 40:
        lineas.append(f"  … y {len(t['diff']) - 40} diferencias más")
    for a in t["avisos"]:
        lineas.append(f"  aviso: {a}")
    return "\n".join(lineas)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="claqueta-procesador", description="Procesador de Claqueta: de voz + guion a tiempos.json")
    ap.add_argument("--config", help="ruta de config.toml (por defecto: $CLAQUETA_CONFIG, ./config.toml o el del proyecto)")
    ap.add_argument("--log", help="fichero de log (además de la salida de error)")
    ap.add_argument("-v", "--detalle", action="store_true", help="log detallado")
    sub = ap.add_subparsers(dest="orden", required=True)

    v = sub.add_parser("vigilar", help="vigila la cola y procesa lo que llegue a entrada/")
    v.add_argument("--cola", required=True, help="carpeta de la cola (contiene entrada/ y hecho/)")
    v.add_argument("--una-pasada", action="store_true", help="procesa lo pendiente y sale")

    u = sub.add_parser("procesar-una", help="procesa una carpeta con voz-16k.wav y toma.json")
    u.add_argument("carpeta")
    u.add_argument("--salida", help="dónde escribir tiempos.json (por defecto, en la misma carpeta)")

    t = sub.add_parser("transcribir", help="solo ASR: imprime las palabras con sus tiempos (JSON)")
    t.add_argument("audio")

    sub.add_parser("descargar-modelos", help="descarga y carga los modelos (para dejarlo listo sin red)")

    args = ap.parse_args(argv)

    from . import config as config_mod

    cfg = config_mod.cargar(args.config)
    _preparar_hilos(int(cfg["general"]["hilos"]))
    if cfg["general"].get("modelos"):
        # Antes de importar nada de Hugging Face: ahí se descargan y se buscan los modelos.
        os.environ.setdefault("HF_HOME", os.path.expanduser(cfg["general"]["modelos"]))
    _preparar_log(args.log, args.detalle)
    log = logging.getLogger("claqueta")
    log.info("Configuración: %s · hilos: %s", cfg["_fichero"] or "(valores por defecto)", cfg["general"]["hilos"])

    from .procesar import Motores, escribir_json, procesar_carpeta

    motores = Motores(cfg)

    if args.orden == "vigilar":
        from .cola import Cola

        cola = Cola(args.cola, cfg)
        t0 = time.perf_counter()
        motores.cargar()
        log.info("Modelos cargados en %.1f s · vocabulario: %d términos", time.perf_counter() - t0, len(motores.voc.terminos))
        cola.vigilar(motores, una_pasada=args.una_pasada)
        return 0

    if args.orden == "procesar-una":
        carpeta = Path(os.path.expanduser(args.carpeta))
        tiempos = procesar_carpeta(carpeta, motores)
        destino = Path(os.path.expanduser(args.salida)) if args.salida else carpeta
        if destino.suffix != ".json":
            destino = destino / "tiempos.json"
        escribir_json(destino, tiempos)
        print(_resumen(tiempos))
        print(f"→ {destino}")
        return 0

    if args.orden == "transcribir":
        from .asr import cargar_audio

        audio = cargar_audio(os.path.expanduser(args.audio))
        t0 = time.perf_counter()
        palabras = motores.asr.transcribir(audio)
        seg = time.perf_counter() - t0
        json.dump({"duracion_s": round(len(audio) / 16000, 3), "proceso_s": round(seg, 2), "palabras": palabras}, sys.stdout, ensure_ascii=False, indent=1)
        print()
        return 0

    if args.orden == "descargar-modelos":
        motores.cargar()
        log.info("Modelos listos: %s · %s", motores.asr.nombre, motores.alineador.nombre)
        return 0

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
