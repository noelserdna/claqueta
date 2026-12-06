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
from . import contenido as contenido_mod
from .comparar import comparar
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


def secuencia_dicha(an: "contenido_mod.Analisis", voc: Vocabulario) -> list[tuple[str, int]]:
    """Palabras que se le dan al alineador: lo que dijo el ASR (normalizado y con la pronunciación del vocabulario),
    cada una con el índice de su palabra dicha. Se alinea lo que se dijo, no el guion: improvisar no estorba."""
    pals = [(w, k) for k, t in enumerate(an.tokens) for w in normalizar_token(t.w)]

    def repartir(tramo, nuevas):
        n, m = len(tramo), len(nuevas)
        return [(nuevas[q], tramo[min(q * n // m, n - 1)][1]) for q in range(m)]

    return sustituir(pals, lambda x: clave(x[0]), voc.pronunciacion, repartir) if voc else pals


def _ajustar_a_voz(frases_t: list[dict], tramos: list[tuple[float, float]], maximo: float) -> None:
    """Lleva inicio/fin de frase al borde del tramo de voz si está cerca y no pisa a la vecina."""
    dichas = [f for f in frases_t if f["inicio"] is not None and not f.get("omitida")]
    for n, f in enumerate(dichas):
        tope_izq = dichas[n - 1]["fin"] if n else 0.0
        tope_der = dichas[n + 1]["inicio"] if n + 1 < len(dichas) else float("inf")
        bordes_ini = [a for a, _ in tramos if abs(a - f["inicio"]) <= maximo and a >= tope_izq]
        if bordes_ini:
            f["inicio"] = round(min(bordes_ini, key=lambda a: abs(a - f["inicio"])), 3)
        bordes_fin = [b for _, b in tramos if abs(b - f["fin"]) <= maximo and b <= tope_der and b > f["inicio"]]
        if bordes_fin:
            f["fin"] = round(min(bordes_fin, key=lambda b: abs(b - f["fin"])), 3)
        # la frase siempre contiene a sus palabras (las dichas, si las hay)
        con_t = [p for p in (f.get("dicho") or f["palabras"]) if p["inicio"] is not None]
        if con_t:
            f["inicio"] = min(f["inicio"], con_t[0]["inicio"])
            f["fin"] = max(f["fin"], con_t[-1]["fin"])


def frases_desde_dicho(frases: list[str], an: "contenido_mod.Analisis", voz: dict | None = None) -> list[dict]:
    """Arma `frases` del contrato con lo que se dijo de verdad.

    - `inicio`/`fin`: de la primera a la última palabra dicha que corresponde a esa frase del guion (con lo que
      añadió el presentador; ver contenido._repartir).
    - `palabras`: las del guion, con el tiempo de la palabra dicha con la que casan; las que no casan se reparten
      dentro de la frase (el montador solo las usa si no hay `dicho`).
    - `dicho`: las palabras dichas de esa frase, tal cual (para subtítulos y texto en pantalla).
    - Una frase que no se dijo lleva `omitida: true` y un instante (`inicio == fin`) en el sitio equivalente: donde
      empieza la siguiente frase dicha (o acaba la anterior). Así una pieza anclada en ella cae en su sitio.
    """
    salida = []
    por_frase_tok: dict[tuple[int, int], tuple[float, float]] = {}
    for i, (_, f, j) in enumerate(an.guion):
        if i in an.casadas:
            k = an.normales[an.casadas[i]].token
            tk = an.tokens[k]
            tr = an.tramos[f]
            # Solo cuenta si la palabra dicha cae en el tramo de esa frase (si no, es de la vecina).
            if tk.inicio is not None and tr is not None and tr[0] <= k <= tr[1]:
                a, b = por_frase_tok.get((f, j), (tk.inicio, tk.fin))
                por_frase_tok[(f, j)] = (min(a, tk.inicio), max(b, tk.fin))
    for f, frase in enumerate(frases):
        tr = an.tramos[f]
        toks = an.tokens[tr[0] : tr[1] + 1] if tr else []
        con_t = [t for t in toks if t.inicio is not None]
        ini = con_t[0].inicio if con_t else None
        fin = con_t[-1].fin if con_t else None
        palabras = []
        for j, tok in enumerate(tokens_originales(frase)):
            if not normalizar_token(tok):
                continue
            ts = por_frase_tok.get((f, j))
            palabras.append({"w": limpiar_token(tok), "inicio": ts[0] if ts else None, "fin": ts[1] if ts else None})
        if ini is not None:
            _interpolar(palabras, ini, fin)
        salida.append({
            "i": f, "texto": frase, "inicio": ini, "fin": fin, "palabras": palabras,
            "dicho": [{"w": t.w, "inicio": t.inicio, "fin": t.fin} for t in con_t],
        })
    # frases no dichas: un instante en el sitio equivalente
    for k, fr in enumerate(salida):
        if fr["inicio"] is not None:
            continue
        sig = next((x["inicio"] for x in salida[k + 1 :] if x["inicio"] is not None and not x.get("omitida")), None)
        ant = next((x["fin"] for x in reversed(salida[:k]) if x["fin"] is not None and not x.get("omitida")), None)
        t = sig if sig is not None else ant if ant is not None else (voz or {}).get("inicio") or 0.0
        fr.update(inicio=t, fin=t, omitida=True)
        for p in fr["palabras"]:
            p["inicio"] = p["fin"] = t
    return salida


def _interpolar(palabras: list[dict], ini: float, fin: float) -> None:
    """Las palabras del guion sin tiempo (no casaron con nada dicho) se reparten entre sus vecinas con tiempo."""
    n = len(palabras)
    k = 0
    while k < n:
        if palabras[k]["inicio"] is not None:
            k += 1
            continue
        e = k
        while e < n and palabras[e]["inicio"] is None:
            e += 1
        a = palabras[k - 1]["fin"] if k else ini
        b = palabras[e]["inicio"] if e < n else fin
        a, b = min(a, b), max(a, b)
        paso = (b - a) / (e - k)
        for q in range(k, e):
            palabras[q]["inicio"] = round(a + paso * (q - k), 3)
            palabras[q]["fin"] = round(a + paso * (q - k + 1), 3)
        k = e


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

    # 3) comparación con el guion: WER palabra a palabra (dato) y casado por contenido (lo que manda)
    u = cfg["veredicto"]
    comp = comparar(frases, dicho, motores.voc, u["frase_omitida_cobertura"])
    con_palabras = sum(1 for c in comp.cobertura if c is not None)
    an = contenido_mod.analizar(frases, dicho, motores.voc, float(u.get("cobertura_dicha", 0.34)))
    ver, notas = contenido_mod.veredicto(an, bool(tramos), u)

    # 4) alineación forzada de LO DICHO (la transcripción), no del guion: así los tiempos son los de verdad
    t = time.perf_counter()
    nombre_alineador = "ninguno (no hay nada que alinear)"
    tiempos_tok: list[tuple[float, float] | None] = [
        (tk.inicio, tk.fin) if tk.inicio is not None and tk.fin is not None else None for tk in an.tokens
    ]
    sec = secuencia_dicha(an, motores.voc)
    if sec and tramos:
        try:
            alineador = motores.alineador
            logp = alineador.emisiones(audio)
            marcas = alineador.alinear(logp, [w for w, _ in sec], duracion)
            por_tok: dict[int, list[tuple[float, float]]] = {}
            for (_, k), m in zip(sec, marcas):
                por_tok.setdefault(k, []).append(m)
            tiempos_tok = [(min(x[0] for x in por_tok[k]), max(x[1] for x in por_tok[k])) if k in por_tok else tiempos_tok[k]
                           for k in range(len(an.tokens))]
            nombre_alineador = alineador.nombre + " (sobre lo dicho)"
        except Exception as e:  # noqa: BLE001
            log.exception("El alineador falló; se usan los tiempos del ASR")
            avisos.append(f"alineador: {e}; tiempos tomados del ASR")
            nombre_alineador = "respaldo: tiempos del ASR"
    tiempos_etapa["alinear_s"] = round(time.perf_counter() - t, 2)
    for tk, tt in zip(an.tokens, tiempos_tok):
        if tt is not None:
            tk.inicio, tk.fin = round(float(tt[0]), 3), round(float(tt[1]), 3)
    frases_t = frases_desde_dicho(frases, an, voz)

    if cfg["alineador"].get("ajustar_a_vad", True) and tramos:
        _ajustar_a_voz(frases_t, tramos, float(cfg["alineador"].get("ajuste_max_s", 0.35)))
    for i in an.omitidas:
        if an.cobertura[i] is not None:
            avisos.append(f"frase {i}: no se dijo (o se dijo otra cosa)")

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
        "falta": an.falta,
        "notas": notas,
        "diff": comp.diff,
        "voz": voz,
        "frases": frases_t,
        "silencios": silencios,
        "herramientas": {"asr": motores.asr.nombre if tramos else "ninguno (sin voz)", "alineador": nombre_alineador},
        # --- campos añadidos (fuera del contrato; se pueden ignorar) ---
        "transcripcion": " ".join(p["w"] for p in dicho),
        "frases_omitidas": an.omitidas,
        "dicho": [{"w": tk.w, "inicio": tk.inicio, "fin": tk.fin, "frase": tk.frase} for tk in an.tokens],
        "improvisaciones": an.improvisaciones,
        "tropiezos": an.tropiezos,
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
