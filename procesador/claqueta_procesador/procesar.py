"""Procesa una toma: voz-16k.wav + toma.json → tiempos.json (contrato §6)."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from pathlib import Path

from . import vad as vad_mod
from .asr import HZ, Asr, cargar_audio
from .comparar import Comparacion, comparar, veredicto
from .normalizar import clave, limpiar_token, normalizar_token, palabras_de_frase, tokens_originales
from .vocabulario import Vocabulario, sustituir

log = logging.getLogger("claqueta.procesar")
NOMBRES_AUDIO = ("voz-16k.wav", "voz.wav")


class Motores:
    """Los modelos cargados una sola vez (el vigilante los reutiliza entre tomas)."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.hilos = int(cfg["general"]["hilos"])
        self.voc = Vocabulario.de_fichero(cfg["general"]["vocabulario"])
        self._asr = None
        self._alineador = None
        self.cerrojo = threading.Lock()  # los modelos locales, de una toma en una

    @property
    def asr(self) -> Asr:
        if self._asr is None:
            self._asr = Asr(self.cfg["asr"], self.hilos, self.cfg["general"]["idioma"], self.voc.pista())
        return self._asr

    @property
    def alineador(self):
        if self._alineador is None:
            from .alinear import Alineador

            self._alineador = Alineador(self.cfg["alineador"], self.hilos)
        return self._alineador

    def cargar(self) -> None:
        _ = self.asr, self.alineador


def secuencia_para_alinear(frases: list[str], comp: Comparacion, voc: Vocabulario) -> list[dict]:
    """Palabras que se le dan al alineador: las frases que sí se dijeron, con su pronunciación
    del vocabulario, y una estrella (w=None) donde el ASR oyó algo que no está en el guion."""
    omitidas = set(comp.omitidas)
    estrellas: set[tuple[int, int]] = set()
    estrella_final = False
    # lo dicho de más: inserciones, y lo que se dijo «en lugar de» una frase omitida
    de_mas = [ins.antes_de for ins in comp.inserciones]
    de_mas += [k for k, p in enumerate(comp.guion) if p.frase in omitidas and p.dicha is not None]
    for k in de_mas:
        while k < len(comp.guion) and comp.guion[k].frase in omitidas:
            k += 1
        if k < len(comp.guion):
            estrellas.add((comp.guion[k].frase, comp.guion[k].token))
        else:
            estrella_final = True

    def repartir(tramo, nuevas):
        n, m = len(tramo), len(nuevas)
        return [(nuevas[k], tramo[min(k * n // m, n - 1)][1]) for k in range(m)]

    sec: list[dict] = []
    for f, frase in enumerate(frases):
        if f in omitidas:
            continue
        pals = sustituir(palabras_de_frase(frase), lambda x: clave(x[0]), voc.pronunciacion, repartir)
        for w, j in pals:
            if (f, j) in estrellas:
                estrellas.discard((f, j))
                sec.append({"w": None, "frase": None, "token": None})
            sec.append({"w": w, "frase": f, "token": j})
    if estrella_final and sec:
        sec.append({"w": None, "frase": None, "token": None})
    return sec


def _ajustar_a_voz(frases_t: list[dict], tramos: list[tuple[float, float]], maximo: float) -> None:
    """Lleva inicio/fin de frase al borde del tramo de voz si está cerca y no pisa a la vecina."""
    dichas = [f for f in frases_t if f["inicio"] is not None]
    for n, f in enumerate(dichas):
        tope_izq = dichas[n - 1]["fin"] if n else 0.0
        tope_der = dichas[n + 1]["inicio"] if n + 1 < len(dichas) else float("inf")
        bordes_ini = [a for a, _ in tramos if abs(a - f["inicio"]) <= maximo and a >= tope_izq]
        if bordes_ini:
            f["inicio"] = round(min(bordes_ini, key=lambda a: abs(a - f["inicio"])), 3)
        bordes_fin = [b for _, b in tramos if abs(b - f["fin"]) <= maximo and b <= tope_der and b > f["inicio"]]
        if bordes_fin:
            f["fin"] = round(min(bordes_fin, key=lambda b: abs(b - f["fin"])), 3)
        # la frase siempre contiene a sus palabras
        con_t = [p for p in f["palabras"] if p["inicio"] is not None]
        if con_t:
            f["inicio"] = min(f["inicio"], con_t[0]["inicio"])
            f["fin"] = max(f["fin"], con_t[-1]["fin"])


def _frases_desde_asr(frases: list[str], comp: Comparacion) -> list[dict]:
    """Respaldo si el alineador falla: tiempos de las palabras que el ASR reconoció."""
    por_token: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for p in comp.guion:
        if p.estado == "ok" and p.dicha is not None and comp.dichas[p.dicha].inicio is not None:
            d = comp.dichas[p.dicha]
            por_token.setdefault((p.frase, p.token), []).append((d.inicio, d.fin))
    return _montar_frases(frases, comp, por_token)


def _montar_frases(frases: list[str], comp: Comparacion, por_token: dict, rellenar: bool = False) -> list[dict]:
    """Arma `frases` del contrato. `por_token[(frase, token)]` = [(inicio, fin), …].

    Con `rellenar`, un token sin tiempo propio dentro de una frase dicha (p. ej. «Claude Code»
    alineado como una sola pronunciación) toma el del token vecino.
    """
    omitidas = set(comp.omitidas)
    salida = []
    for f, frase in enumerate(frases):
        palabras = []
        for j, tok in enumerate(tokens_originales(frase)):
            if not normalizar_token(tok):
                continue  # signos sueltos: no se dicen
            ts = por_token.get((f, j)) if f not in omitidas else None
            palabras.append({
                "w": limpiar_token(tok),
                "inicio": round(min(t[0] for t in ts), 3) if ts else None,
                "fin": round(max(t[1] for t in ts), 3) if ts else None,
            })
        con_t = [p for p in palabras if p["inicio"] is not None]
        if rellenar and con_t:
            vecino = con_t[0]
            for p in palabras:
                if p["inicio"] is None:
                    p["inicio"], p["fin"] = vecino["inicio"], vecino["fin"]
                else:
                    vecino = p
        salida.append({
            "i": f,
            "texto": frase,
            "inicio": min(p["inicio"] for p in con_t) if con_t else None,
            "fin": max(p["fin"] for p in con_t) if con_t else None,
            "palabras": palabras,
        })
    return salida


def procesar_audio(audio, ficha: dict, motores: Motores) -> dict:
    """El trabajo de verdad. `audio` = float32 mono 16 kHz; `ficha` = toma.json."""
    cfg = motores.cfg
    t0 = time.perf_counter()
    frases = [str(x) for x in ficha.get("texto", [])]
    duracion = len(audio) / HZ
    tiempos_etapa = {}
    avisos: list[str] = []

    # 1) voz y silencios
    t = time.perf_counter()
    tramos = vad_mod.tramos_de_voz(audio, cfg["vad"]) if len(audio) else []
    voz, silencios = vad_mod.silencios_y_voz(tramos, cfg["vad"]["min_silencio_s"])
    tiempos_etapa["vad_s"] = round(time.perf_counter() - t, 2)

    # 2) ASR de control
    t = time.perf_counter()
    dicho = motores.asr.transcribir(audio) if tramos else []
    tiempos_etapa["asr_s"] = round(time.perf_counter() - t, 2)

    # 3) comparación con el guion
    u = cfg["veredicto"]
    comp = comparar(frases, dicho, motores.voc, u["frase_omitida_cobertura"])
    con_palabras = sum(1 for c in comp.cobertura if c is not None)
    ver = veredicto(comp.wer, len(comp.omitidas), comp.falta, u)

    # 4) alineación forzada del guion
    t = time.perf_counter()
    nombre_alineador = "ninguno (no hay nada que alinear)"
    frases_t = _montar_frases(frases, comp, {})
    sec = secuencia_para_alinear(frases, comp, motores.voc)
    if sec and tramos:
        try:
            alineador = motores.alineador
            logp = alineador.emisiones(audio)
            marcas = alineador.alinear(logp, [s["w"] for s in sec], duracion)
            por_token: dict = {}
            for s, m in zip(sec, marcas):
                if s["frase"] is not None:
                    por_token.setdefault((s["frase"], s["token"]), []).append(m)
            frases_t = _montar_frases(frases, comp, por_token, rellenar=True)
            nombre_alineador = alineador.nombre
        except Exception as e:  # noqa: BLE001
            log.exception("El alineador falló; se usan los tiempos del ASR")
            avisos.append(f"alineador: {e}; tiempos tomados del ASR")
            frases_t = _frases_desde_asr(frases, comp)
            nombre_alineador = "respaldo: tiempos del ASR"
    tiempos_etapa["alinear_s"] = round(time.perf_counter() - t, 2)

    if cfg["alineador"].get("ajustar_a_vad", True) and tramos:
        _ajustar_a_voz(frases_t, tramos, float(cfg["alineador"].get("ajuste_max_s", 0.35)))

    # avisos de coherencia: alineador frente a ASR
    for f in frases_t:
        ancla = comp.anclas[f["i"]] if f["i"] < len(comp.anclas) else None
        # El ASR suele adelantar el inicio de palabra hasta el silencio anterior: se da por bueno
        # cualquier inicio entre el principio y el final de la primera palabra que reconoció.
        tol = u["aviso_desfase_s"]
        if f["inicio"] is not None and ancla and not (ancla[0] - tol <= f["inicio"] <= ancla[2] + tol):
            avisos.append(f"frase {f['i']}: el alineador la sitúa en {f['inicio']:.2f} s y el ASR en {ancla[0]:.2f} s")
    for i in comp.omitidas:
        avisos.append(f"frase {i}: no se dijo (o no se reconoce)")

    total = time.perf_counter() - t0
    return {
        "version": 1,
        "video": ficha.get("video"),
        "toma": ficha.get("toma"),
        "intento": ficha.get("intento"),
        **({"trozo": ficha["trozo"]} if isinstance(ficha.get("trozo"), dict) else {}),
        "duracion_s": round(duracion, 3),
        "veredicto": ver,
        "wer": comp.wer,
        "diff": comp.diff,
        "voz": voz,
        "frases": frases_t,
        "silencios": silencios,
        "herramientas": {"asr": motores.asr.nombre if tramos else "ninguno (sin voz)", "alineador": nombre_alineador},
        # --- campos añadidos (fuera del contrato; se pueden ignorar) ---
        "transcripcion": " ".join(p["w"] for p in dicho),
        "frases_omitidas": comp.omitidas,
        "frases_asr": [None if a is None else {"inicio": round(a[0], 3), "fin": round(a[1], 3)} for a in comp.anclas],
        "avisos": avisos,
        "proceso": {"segundos": round(total, 2), "por_segundo_de_audio": round(total / duracion, 3) if duracion else None, **tiempos_etapa,
                    "frases_con_texto": con_palabras, "palabras_guion": len(comp.guion)},
    }


def buscar_audio(carpeta: Path) -> Path:
    for n in NOMBRES_AUDIO:
        if (carpeta / n).is_file():
            return carpeta / n
    raise FileNotFoundError(f"No hay {' ni '.join(NOMBRES_AUDIO)} en {carpeta}")


def leer_toma(carpeta: str | Path):
    """→ (audio float32 16 kHz, ficha) de una carpeta con voz-16k.wav (o voz.wav) y toma.json."""
    carpeta = Path(carpeta)
    with open(carpeta / "toma.json", encoding="utf-8") as f:
        ficha = json.load(f)
    if not isinstance(ficha.get("texto"), list):
        raise ValueError("toma.json no tiene «texto» (lista de frases)")
    return cargar_audio(buscar_audio(carpeta)), ficha


def con_trozo(tiempos: dict, ficha: dict) -> dict:
    """Una toma grabada por trozos llega trozo a trozo: su `texto` es solo el de ese trozo (lo que se alinea) y
    `trozo` dice dónde cae en la toma (frases, palabras y líneas). Se copia tal cual a tiempos.json."""
    if isinstance(ficha.get("trozo"), dict):
        tiempos["trozo"] = ficha["trozo"]
    return tiempos


def procesar_carpeta(carpeta: str | Path, motores: Motores, remoto=None) -> dict:
    """La toma (o un trozo de ella). Con `remoto` (AsrColab) lista, se intenta allí; si falla, aquí."""
    audio, ficha = leer_toma(carpeta)
    if remoto is not None:
        tiempos = remoto.intentar(audio, ficha)
        if tiempos is not None:
            return con_trozo(tiempos, ficha)
    with motores.cerrojo:
        tiempos = procesar_audio(audio, ficha, motores)
    tiempos["proceso"]["donde"] = "local"
    return con_trozo(tiempos, ficha)


def escribir_json(destino: str | Path, datos: dict) -> None:
    """Escritura atómica: .tmp y renombrar (contrato §3)."""
    destino = Path(destino)
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_name(destino.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=2)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, destino)
