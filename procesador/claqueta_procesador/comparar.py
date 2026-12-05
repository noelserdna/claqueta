"""Compara lo que se dijo (ASR) con el guion: WER, diff con tiempos y veredicto."""

from __future__ import annotations

from dataclasses import dataclass, field

from .normalizar import clave, normalizar, palabras_de_frase
from .vocabulario import Vocabulario, sustituir


@dataclass
class PalabraGuion:
    clave: str
    texto: str
    frase: int      # índice en toma.json.texto
    token: int      # índice del token original dentro de la frase
    estado: str = "omi"       # ok | sub | omi
    dicha: int | None = None  # índice de la palabra dicha con la que casa


@dataclass
class PalabraDicha:
    clave: str
    texto: str
    inicio: float | None
    fin: float | None


@dataclass
class Insercion:
    """Algo que se dijo y no está en el guion, antes de la palabra `antes_de` del guion."""
    antes_de: int  # índice en Comparacion.guion (== len(guion) si va al final)
    dicha: int


@dataclass
class Comparacion:
    guion: list[PalabraGuion]
    dichas: list[PalabraDicha]
    inserciones: list[Insercion]
    diff: list[dict]
    wer: float
    n_frases: int
    cobertura: list[float | None] = field(default_factory=list)   # por frase (None = frase sin palabras)
    omitidas: list[int] = field(default_factory=list)             # índices de frases que no se dijeron
    # dónde sitúa el ASR cada frase: (inicio, fin, fin de su primera palabra reconocida)
    anclas: list[tuple[float, float, float] | None] = field(default_factory=list)
    falta: float = 0.0                                            # fracción del guion que no se oyó


def palabras_guion(frases: list[str], voc: Vocabulario | None = None) -> list[PalabraGuion]:
    out: list[PalabraGuion] = []
    for i, frase in enumerate(frases):
        out.extend(PalabraGuion(clave(w), w, i, j) for w, j in palabras_de_frase(frase))
    if voc:
        out = sustituir(
            out,
            lambda p: p.clave,
            voc.equivalencias,
            lambda tramo, nuevas: [PalabraGuion(c, c, tramo[0].frase, tramo[min(k, len(tramo) - 1)].token) for k, c in enumerate(nuevas)],
        )
    return out


def palabras_dichas(asr: list[dict], voc: Vocabulario | None = None) -> list[PalabraDicha]:
    """`asr` = [{"w": "Hola,", "inicio": 0.8, "fin": 1.1}, …] tal cual sale del ASR."""
    out: list[PalabraDicha] = []
    for p in asr:
        for w in normalizar(p["w"]):
            out.append(PalabraDicha(clave(w), w, p.get("inicio"), p.get("fin")))
    if voc:
        out = sustituir(
            out,
            lambda p: p.clave,
            voc.equivalencias,
            lambda tramo, nuevas: [PalabraDicha(c, " ".join(t.texto for t in tramo), tramo[0].inicio, tramo[-1].fin) for c in nuevas],
        )
    return out


def alinear_secuencias(a: list[str], b: list[str]) -> list[tuple[str, int | None, int | None]]:
    """Distancia de edición entre guion `a` y dicho `b`. Devuelve (op, i, j) con op ok|sub|omi|ins."""
    n, m = len(a), len(b)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        d[i][0] = i
    for j in range(1, m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        ai, fila, ant = a[i - 1], d[i], d[i - 1]
        for j in range(1, m + 1):
            fila[j] = min(ant[j - 1] + (ai != b[j - 1]), ant[j] + 1, fila[j - 1] + 1)
    ops: list[tuple[str, int | None, int | None]] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and d[i][j] == d[i - 1][j - 1] + (a[i - 1] != b[j - 1]):
            ops.append(("ok" if a[i - 1] == b[j - 1] else "sub", i - 1, j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and d[i][j] == d[i - 1][j] + 1:
            ops.append(("omi", i - 1, None))
            i -= 1
        else:
            ops.append(("ins", None, j - 1))
            j -= 1
    ops.reverse()
    return ops


def _fusionar_pegadas(ops, a: list[str], b: list[str]):
    """«git lab» ≈ «gitlab»: si un tramo de errores dice lo mismo todo junto, no es error."""
    out = []
    k = 0
    while k < len(ops):
        if ops[k][0] == "ok":
            out.append(ops[k])
            k += 1
            continue
        fin = k
        while fin < len(ops) and ops[fin][0] != "ok":
            fin += 1
        bloque = ops[k:fin]
        ii = [i for _, i, _ in bloque if i is not None]
        jj = [j for _, _, j in bloque if j is not None]
        if ii and jj and "".join(a[i] for i in ii) == "".join(b[j] for j in jj):
            out.extend(("ok", i, jj[min(n, len(jj) - 1)]) for n, i in enumerate(ii))
        else:
            out.extend(bloque)
        k = fin
    return out


def comparar(frases: list[str], asr: list[dict], voc: Vocabulario | None = None, cobertura_min: float = 0.5) -> Comparacion:
    guion = palabras_guion(frases, voc)
    dichas = palabras_dichas(asr, voc)
    a = [p.clave for p in guion]
    b = [p.clave for p in dichas]
    ops = _fusionar_pegadas(alinear_secuencias(a, b), a, b)

    diff: list[dict] = []
    inserciones: list[Insercion] = []
    errores = 0
    t_ultimo = 0.0   # fin de la última palabra dicha ya consumida
    sig_guion = 0
    for op, i, j in ops:
        d = dichas[j] if j is not None else None
        if op == "ok":
            guion[i].estado, guion[i].dicha = "ok", j
        elif op == "sub":
            guion[i].estado, guion[i].dicha = "sub", j
            errores += 1
            diff.append({"op": "sub", "guion": guion[i].texto, "dicho": d.texto, "t": _r(d.inicio)})
        elif op == "omi":
            errores += 1
            diff.append({"op": "omi", "guion": guion[i].texto, "dicho": None, "t": _r(t_ultimo)})
        else:
            errores += 1
            inserciones.append(Insercion(sig_guion, j))
            diff.append({"op": "ins", "guion": None, "dicho": d.texto, "t": _r(d.inicio)})
        if i is not None:
            sig_guion = i + 1
        if d is not None and d.fin is not None:
            t_ultimo = d.fin

    n = len(guion)
    wer = errores / n if n else (1.0 if dichas else 0.0)

    cobertura: list[float | None] = []
    anclas: list[tuple[float, float] | None] = []
    omitidas: list[int] = []
    faltan = 0
    for f in range(len(frases)):
        pals = [p for p in guion if p.frase == f]
        if not pals:
            cobertura.append(None)
            anclas.append(None)
            continue
        oks = [p for p in pals if p.estado == "ok"]
        cob = len(oks) / len(pals)
        cobertura.append(round(cob, 3))
        if cob < cobertura_min or not oks:
            omitidas.append(f)
            anclas.append(None)
            faltan += len(pals)
        else:
            faltan += sum(1 for p in pals if p.estado == "omi")
            ts = [(dichas[p.dicha].inicio, dichas[p.dicha].fin) for p in oks if dichas[p.dicha].inicio is not None]
            anclas.append((ts[0][0], ts[-1][1], ts[0][1]) if ts else None)

    return Comparacion(
        guion=guion, dichas=dichas, inserciones=inserciones, diff=diff, wer=round(wer, 4),
        n_frases=len(frases), cobertura=cobertura, omitidas=omitidas, anclas=anclas,
        falta=round(faltan / n, 4) if n else 0.0,
    )


def veredicto(wer: float, frases_omitidas: int, falta: float, umbrales: dict | None = None) -> str:
    """ok: se dijo el guion · falsa: no tiene que ver o falta más de la mitad · revisar: lo demás."""
    u = {"wer_ok": 0.08, "wer_falsa": 0.40, "falta_falsa": 0.50}
    u.update(umbrales or {})
    if wer > u["wer_falsa"] or falta > u["falta_falsa"]:
        return "falsa"
    if wer <= u["wer_ok"] and frases_omitidas == 0:
        return "ok"
    return "revisar"


def _r(t: float | None) -> float | None:
    return None if t is None else round(float(t), 3)
