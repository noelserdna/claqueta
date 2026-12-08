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


def _colab(args, cfg: dict, motores) -> int:
    """claqueta-procesador colab estado|parar|probar <carpeta>."""
    from .colab import AsrColab, limpiar_huerfanas
    from .procesar import leer_toma

    remoto = AsrColab(cfg, nombre=f"{cfg['colab'].get('sesion', 'claqueta-asr')}-prueba")
    cli = remoto.cliente
    if args.accion == "estado":
        print(f"modo en config.toml: {cfg['colab']['transcribir']} · CLI: {cli.cli} ({'está' if os.path.exists(cli.cli) else 'NO está'})")
        print(cli.activas().strip())
        print(cli.uso())
        return 0
    if args.accion == "parar":
        limpiar_huerfanas(cli, "claqueta-")  # las de transcribir y las del render repartido
        print(cli.activas().strip())
        return 0
    if not args.carpeta:
        print("Falta la carpeta", file=sys.stderr)
        return 2
    audio, ficha = leer_toma(os.path.expanduser(args.carpeta))
    dur = len(audio) / 16000
    medidas: dict = {"audio_s": round(dur, 1)}
    try:
        t0 = time.perf_counter()
        cli.nueva(remoto.nombre, gpu=remoto.gpu)
        medidas["vm_s"] = round(time.perf_counter() - t0, 1)
        t0 = time.perf_counter()
        info = remoto.preparar()
        medidas["preparar_s"] = round(time.perf_counter() - t0, 1)
        medidas["gpu"] = info.get("gpu")
        medidas["cu_h"] = cli.uso().get("ritmo")
        for vez in (1, 2):
            r = remoto.procesar_audio(audio, ficha)
            medidas[f"toma_{vez}_s"] = r["proceso"]["segundos"]
            medidas[f"toma_{vez}_remoto_s"] = r["proceso"].get("remoto_s")
            medidas[f"toma_{vez}_asr_s"] = r["proceso"]["asr_s"]
            medidas[f"toma_{vez}_alinear_s"] = r["proceso"]["alinear_s"]
        medidas["veredicto_colab"] = r["veredicto"]
        medidas["wer_colab"] = r["wer"]
    finally:
        cli.parar(remoto.nombre)
    if args.local:
        from .procesar import procesar_audio

        motores.cargar()
        t0 = time.perf_counter()
        l = procesar_audio(audio, ficha, motores)
        medidas["local_s"] = round(time.perf_counter() - t0, 2)
        medidas["local_asr_s"] = l["proceso"]["asr_s"]
        medidas["local_alinear_s"] = l["proceso"]["alinear_s"]
        medidas["veredicto_local"] = l["veredicto"]
        medidas["wer_local"] = l["wer"]
        ini = [(a["inicio"], b["inicio"]) for a, b in zip(l["frases"], r["frases"]) if a["inicio"] is not None and b["inicio"] is not None]
        if ini:
            medidas["dif_max_inicio_frase_s"] = round(max(abs(a - b) for a, b in ini), 3)
    json.dump(medidas, sys.stdout, ensure_ascii=False, indent=1)
    print()
    return 0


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

    px = sub.add_parser("proxies", help="hace ya los proxies de cámara pendientes (sin esperar al servicio) y sale")
    px.add_argument("--cola", required=True, help="carpeta de la cola (contiene clips/)")
    px.add_argument("videos", nargs="*", help="solo estos vídeos (carpetas de clips/); por defecto, todos")

    sub.add_parser("descargar-modelos", help="descarga y carga los modelos (para dejarlo listo sin red)")

    sv = sub.add_parser("servir", help="trabajador remoto: modelos cargados y una toma por línea JSON en la entrada (lo lanza otro PC por SSH)")
    sv.add_argument("--dispositivo", help="cpu o cuda (ASR)")
    sv.add_argument("--tipo", help="compute_type del ASR: int8, float16, int8_float16…")
    sv.add_argument("--alineador", help="cpu o cuda (alineador)")
    sv.add_argument("--hilos", type=int)

    c = sub.add_parser("colab", help="transcripción en Google Colab: estado, parar o probar con una carpeta")
    c.add_argument("accion", choices=["estado", "parar", "probar"])
    c.add_argument("carpeta", nargs="?", help="con «probar»: carpeta con voz-16k.wav y toma.json")
    c.add_argument("--local", action="store_true", help="con «probar»: procesa también en local para comparar")

    args = ap.parse_args(argv)

    from . import config as config_mod

    cfg = config_mod.cargar(args.config)
    if args.orden == "servir":
        if args.dispositivo:
            cfg["asr"]["dispositivo"] = args.dispositivo
        if args.tipo:
            cfg["asr"]["compute_type"] = args.tipo
        if args.alineador:
            cfg["alineador"]["dispositivo"] = args.alineador
        if args.hilos:
            cfg["general"]["hilos"] = args.hilos
    _preparar_hilos(int(cfg["general"]["hilos"]))
    if cfg["general"].get("modelos"):
        # Antes de importar nada de Hugging Face: ahí se descargan y se buscan los modelos.
        os.environ.setdefault("HF_HOME", os.path.expanduser(cfg["general"]["modelos"]))
    _preparar_log(args.log, args.detalle)
    log = logging.getLogger("claqueta")
    log.info("Configuración: %s · hilos: %s", cfg["_fichero"] or "(valores por defecto)", cfg["general"]["hilos"])

    if args.orden == "proxies":
        from .proxies import Proxies

        t0 = time.perf_counter()
        p = Proxies(Path(os.path.expanduser(args.cola)) / "clips", cfg, solo=args.videos, una_pasada=True)
        p.run()
        log.info("Proxies hechos en %.0f s", time.perf_counter() - t0)
        return 0

    from .procesar import Motores, escribir_json, procesar_carpeta

    motores = Motores(cfg)

    if args.orden == "vigilar":
        from .cola import Cola

        from .trabajadores import Reparto

        cola = Cola(args.cola, cfg)
        t0 = time.perf_counter()
        motores.cargar()
        log.info("Modelos cargados en %.1f s · vocabulario: %d términos", time.perf_counter() - t0, len(motores.voc.terminos))
        reparto = Reparto(cfg)
        log.info("Trabajadores remotos posibles: %s", reparto.describir())
        if cfg.get("proxy", {}).get("activo", True) and not args.una_pasada:
            from .proxies import Proxies

            Proxies(cola.dir("clips"), cfg).start()
        cola.vigilar(motores, una_pasada=args.una_pasada, remoto=reparto)
        return 0

    if args.orden == "servir":
        from .trabajadores import servir

        return servir(motores)

    if args.orden == "colab":
        return _colab(args, cfg, motores)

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
