"""Lo que se dijo frente al guion, por contenido (no palabra a palabra).

El presentador improvisa a propósito: dice lo mismo con otras palabras, añade frases, cambia el orden de una
enumeración. Eso no es un fallo. Aquí se casa el guion con lo dicho por las palabras que llevan el contenido
(sin artículos, preposiciones ni muletillas) y con tolerancia («fijaos» ≈ «fijaros», «cambian» ≈ «cambia»), y de
ahí sale:

- a qué frase del guion corresponde cada palabra dicha (para montar con lo que dijo, no con el guion);
- qué frases del guion no se dijeron (cobertura de su contenido);
- las improvisaciones (frase dicha con otras palabras, o con añadidos), solo como nota;
- posibles tropiezos: un trozo de dos o más palabras que se repite enseguida («va a vivir todo nuestro, vamos
  a vivir…»), solo como nota;
- el veredicto, que es solo informativo: lo que el presentador marca como bueno es bueno.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher

from .normalizar import clave, normalizar_token, palabras_de_frase
from .vocabulario import Vocabulario, sustituir

# Palabras que no llevan contenido: no cuentan para la cobertura ni anclan una frase por sí solas.
VACIAS = frozenset(
    """
    a al algo algun alguna alguno algunos ante antes aqui asi aun aunque bien bueno cada casi como con contra cual
    cuales cuando de del desde donde dos e eh el ella ellas ello ellos en entonces entre era eres es esa esas ese
    eso esos esta estas este esto estos fue ha han has hay he la las le les lo los mas me mi mis mucho muy nada ni
    no nos nosotros nuestra nuestro nuestras nuestros o os otra otras otro otros para pero poco por porque pues que
    se sea si sin sino sobre son su sus tambien tan te ti todo toda todos todas tres tu tus uno unos unas va vais
    vale vamos voy vosotros vuestra vuestro vuestras vuestros y ya yo ahi alli aca ok cuatro
    """.split()
)
PUNTO_FINAL = re.compile(r"[.?!…]+[»”\")]*$")


@dataclass
class Token:
    """Una palabra tal cual la escribió el ASR («Hola,»), con sus tiempos."""
    w: str
    inicio: float | None
    fin: float | None
    frase: int | None = None   # frase del guion a la que se asigna


@dataclass
class Normal:
    """Una palabra hablada normalizada («20» → «veinte»), de qué token viene."""
    clave: str
    token: int


@dataclass
class Analisis:
    tokens: list[Token]
    normales: list[Normal]
    # por frase del guion
    cobertura: list[float | None]
    omitidas: list[int]
    tramos: list[tuple[int, int] | None]        # [primer token, último token] de cada frase dicha
    falta: float                                 # fracción del contenido del guion que no se dijo
    improvisaciones: list[dict] = field(default_factory=list)
    tropiezos: list[dict] = field(default_factory=list)
    # índice de palabra normalizada del guion → índice de palabra normalizada dicha (las que casan)
    casadas: dict[int, int] = field(default_factory=dict)
    guion: list[tuple[str, int, int]] = field(default_factory=list)   # (clave, frase, token del guion)


def es_vacia(c: str) -> bool:
    return c in VACIAS or len(c) < 3


def parecido(a: str, b: str) -> float:
    """2 si son iguales, 1,5 si son la misma palabra con otra terminación o una errata del ASR, 0 si no."""
    if a == b:
        return 2.0
    if len(a) < 4 or len(b) < 4:
        return 0.0
    p = 0
    for x, y in zip(a, b):
        if x != y:
            break
        p += 1
    if p >= 5 or (p >= 4 and p >= min(len(a), len(b)) - 2):
        return 1.5
    if SequenceMatcher(None, a, b).ratio() >= 0.8:
        return 1.5
    return 0.0


HUECO = -0.4      # palabra de más o de menos
DISTINTA = -1.0   # cambiar una palabra por otra que no se parece: peor que dos huecos


def alinear_contenido(a: list[str], b: list[str]) -> list[tuple[int, int]]:
    """Needleman-Wunsch con parecido: → pares (i, j) de palabras que casan, en orden.

    Una palabra vacía solo casa si es idéntica y vale menos; las de contenido casan también por parecido.
    Como cambiar una palabra por otra distinta cuesta más que dos huecos, lo improvisado queda como hueco.
    """
    n, m = len(a), len(b)
    if not n or not m:
        return []
    va = [es_vacia(x) for x in a]
    vb = [es_vacia(y) for y in b]

    def puntos(i: int, j: int) -> float:
        if va[i] or vb[j]:
            return 1.0 if a[i] == b[j] else 0.0
        return parecido(a[i], b[j])

    prev = [j * HUECO for j in range(m + 1)]
    atras = [[0] * (m + 1) for _ in range(n + 1)]   # 0 diag · 1 arriba (omi) · 2 izquierda (ins)
    for j in range(1, m + 1):
        atras[0][j] = 2
    for i in range(1, n + 1):
        cur = [i * HUECO] + [0.0] * m
        atras[i][0] = 1
        fila = atras[i]
        for j in range(1, m + 1):
            s = puntos(i - 1, j - 1)
            d = prev[j - 1] + (s if s > 0 else DISTINTA)
            u = prev[j] + HUECO
            lft = cur[j - 1] + HUECO
            if d >= u and d >= lft:
                cur[j], fila[j] = d, 0
            elif u >= lft:
                cur[j], fila[j] = u, 1
            else:
                cur[j], fila[j] = lft, 2
        prev = cur
    pares = []
    i, j = n, m
    while i > 0 or j > 0:
        k = atras[i][j]
        if i > 0 and j > 0 and k == 0:
            if puntos(i - 1, j - 1) > 0:
                pares.append((i - 1, j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and (k == 1 or j == 0):
            i -= 1
        else:
            j -= 1
    pares.reverse()
    return pares


def tokens_del_asr(asr: list[dict]) -> list[Token]:
    return [Token(str(p["w"]).strip(), p.get("inicio"), p.get("fin")) for p in asr if str(p.get("w", "")).strip()]


def normales_de(tokens: list[Token], voc: Vocabulario | None = None) -> list[Normal]:
    out = [Normal(clave(w), k) for k, t in enumerate(tokens) for w in normalizar_token(t.w)]
    if voc:
        out = sustituir(out, lambda x: x.clave, voc.equivalencias, lambda tramo, nuevas: [Normal(c, tramo[0].token) for c in nuevas])
    return out


def guion_de(frases: list[str], voc: Vocabulario | None = None) -> list[tuple[str, int, int]]:
    out = [(clave(w), f, j) for f, frase in enumerate(frases) for w, j in palabras_de_frase(frase)]
    if voc:
        out = sustituir(out, lambda x: x[0], voc.equivalencias, lambda tramo, nuevas: [(c, tramo[0][1], tramo[min(k, len(tramo) - 1)][2]) for k, c in enumerate(nuevas)])
    return out


def _tropiezos(normales: list[Normal], tokens: list[Token]) -> list[dict]:
    """Un trozo de 2-4 palabras (con alguna de contenido) que se repite a menos de 4 palabras, sin punto entre medias:
    posible tropiezo (o una repetición buscada: solo es una nota)."""
    c = [x.clave for x in normales]
    vistos: set[int] = set()
    out = []
    for i in range(len(c)):
        if i in vistos:
            continue
        for k in (4, 3, 2):
            trozo = c[i : i + k]
            if len(trozo) < k or all(es_vacia(x) for x in trozo):
                continue
            for j in range(i + k, min(len(c) - k, i + k + 3) + 1):
                if c[j : j + k] == trozo:
                    t0, t1 = normales[i].token, normales[j + k - 1].token
                    # entre las dos veces hay un punto: es otra frase que vuelve a la idea, no un tropiezo
                    if any(PUNTO_FINAL.search(t.w) for t in tokens[t0 : normales[j].token]):
                        continue
                    texto = " ".join(t.w for t in tokens[t0 : t1 + 1])
                    out.append({"inicio": tokens[t0].inicio, "fin": tokens[t1].fin, "dicho": texto, "repite": " ".join(trozo)})
                    vistos.update(range(i, j + k))
                    break
            else:
                continue
            break
    return out


def analizar(frases: list[str], asr: list[dict], voc: Vocabulario | None = None, cobertura_min: float = 0.34) -> Analisis:
    tokens = tokens_del_asr(asr)
    normales = normales_de(tokens, voc)
    guion = guion_de(frases, voc)
    a = [g[0] for g in guion]
    b = [x.clave for x in normales]
    pares = alinear_contenido(a, b)
    casadas = dict(pares)
    contenido_de = [not es_vacia(x) for x in a]
    # Una palabra vacía casada solo ancla si va pegada a otra casada (si no, es un «de» suelto que pilló de lejos).
    pegada = set()
    for k, (i, j) in enumerate(pares):
        vecinas = [pares[x] for x in (k - 1, k + 1) if 0 <= x < len(pares)]
        if contenido_de[i] or any(abs(i2 - i) == 1 and abs(j2 - j) == 1 for i2, j2 in vecinas):
            pegada.add(i)

    nf = len(frases)
    cobertura: list[float | None] = []
    omitidas: list[int] = []
    tramos: list[tuple[int, int] | None] = []
    total = sum(1 for x in contenido_de if x) or len(a)
    dichas = 0
    for f in range(nf):
        idx = [i for i, g in enumerate(guion) if g[1] == f]
        if not idx:
            cobertura.append(None)
            tramos.append(None)
            continue
        cont = [i for i in idx if contenido_de[i]] or idx
        hechas = [i for i in cont if i in casadas]
        cob = len(hechas) / len(cont)
        cobertura.append(round(cob, 3))
        dichas += len(hechas) if any(contenido_de[i] for i in idx) or not any(contenido_de) else 0
        anclan = [normales[casadas[i]].token for i in idx if i in casadas and i in pegada]
        # dicha: si se oye al menos esa fracción de su contenido, o dos palabras de contenido (dicha a su manera)
        if (cob < cobertura_min and sum(1 for i in hechas if contenido_de[i]) < 2) or not anclan:
            omitidas.append(f)
            tramos.append(None)
        else:
            tramos.append((min(anclan), max(anclan)))
    falta = round(1 - dichas / total, 4) if a else 0.0

    _repartir(tokens, tramos)
    an = Analisis(tokens=tokens, normales=normales, cobertura=cobertura, omitidas=omitidas, tramos=tramos, falta=falta,
                  casadas=casadas, guion=guion)
    an.improvisaciones = _improvisaciones(frases, an)
    an.tropiezos = _tropiezos(normales, tokens)
    return an


def _repartir(tokens: list[Token], tramos: list[tuple[int, int] | None]) -> None:
    """Cada palabra dicha va a una frase del guion. Lo que queda entre dos frases dichas se parte tras el último
    punto (lo de antes es un añadido a la primera; lo de después, la entrada de la segunda) o, sin punto, en la
    pausa más larga. Lo de antes de la primera es su entrada; lo de después de la última, su añadido."""
    dichas = [(f, t) for f, t in enumerate(tramos) if t is not None]
    if not dichas:
        return
    nuevos = {f: list(t) for f, t in dichas}
    nuevos[dichas[0][0]][0] = 0
    nuevos[dichas[-1][0]][1] = len(tokens) - 1
    for (f, (_, fin)), (g, (ini, _)) in zip(dichas, dichas[1:]):
        if ini <= fin + 1:
            continue
        corte = None
        for k in range(ini - 1, fin - 1, -1):      # token k cierra frase → la siguiente empieza en k+1
            if PUNTO_FINAL.search(tokens[k].w):
                corte = k + 1
                break
        if corte is None:
            mejor = 0.25
            for k in range(fin + 1, ini + 1):
                a, b = tokens[k - 1].fin, tokens[k].inicio
                if a is not None and b is not None and b - a > mejor:
                    mejor, corte = b - a, k
        if corte is None:
            corte = ini
        nuevos[f][1] = corte - 1
        nuevos[g][0] = corte
    for f, (a, b) in nuevos.items():
        tramos[f] = (a, b)
        for t in tokens[a : b + 1]:
            t.frase = f


def _improvisaciones(frases: list[str], an: Analisis) -> list[dict]:
    """Frases dichas con otras palabras o con añadidos (solo nota) y frases que no se dijeron."""
    out = []
    for f, frase in enumerate(frases):
        tr = an.tramos[f]
        if tr is None:
            if an.cobertura[f] is not None:
                out.append({"frase": f, "tipo": "no dicha", "guion": frase, "dicho": None})
            continue
        toks = an.tokens[tr[0] : tr[1] + 1]
        dicho = " ".join(t.w for t in toks)
        casadas_j = {an.casadas[i] for i, g in enumerate(an.guion) if g[1] == f and i in an.casadas}
        nuestras = [j for j, x in enumerate(an.normales) if tr[0] <= x.token <= tr[1]]
        sobran = [j for j in nuestras if j not in casadas_j and not es_vacia(an.normales[j].clave)]
        cob = an.cobertura[f] or 0
        if cob >= 0.999 and len(sobran) <= 1:
            continue
        tipo = "añadido" if cob >= 0.8 else "otras palabras"
        out.append({"frase": f, "tipo": tipo, "guion": frase, "dicho": dicho, "cobertura": cob,
                    "inicio": toks[0].inicio, "fin": toks[-1].fin, "palabras_de_mas": len(sobran)})
    return out


def veredicto(an: Analisis, hay_voz: bool, umbrales: dict | None = None) -> tuple[str, list[str]]:
    """Solo informa (lo que el presentador marca como bueno es bueno). → (veredicto, notas).

    falsa: sin voz (fallo técnico), o no se dijo buena parte del contenido · revisar: falta un trozo del contenido ·
    ok: lo demás, aunque se diga con otras palabras, con añadidos o con algún posible tropiezo (eso va en las notas).
    """
    u = {"falta_revisar": 0.34, "falta_falsa": 0.6}
    u.update(umbrales or {})
    notas = []
    if not hay_voz or not an.tokens:
        return "falsa", ["sin voz: el audio está vacío o en silencio (fallo técnico)"]
    for t in an.tropiezos:
        notas.append(f"posible tropiezo en {_mmss(t['inicio'])}: «{t['dicho']}»")
    for i in an.improvisaciones:
        if i["tipo"] == "no dicha":
            notas.append(f"frase {i['frase'] + 1} no dicha: «{i['guion']}»")
        else:
            notas.append(f"frase {i['frase'] + 1} {'con añadidos' if i['tipo'] == 'añadido' else 'con otras palabras'} en {_mmss(i['inicio'])}: «{i['dicho']}»")
    if an.falta > u["falta_falsa"]:
        notas.insert(0, f"no se dijo el {round(an.falta * 100)} % del contenido del guion")
        return "falsa", notas
    if an.falta > u["falta_revisar"]:
        return "revisar", notas
    return "ok", notas


def _mmss(t: float | None) -> str:
    if t is None:
        return "?"
    m, s = divmod(float(t), 60)
    return f"{int(m)}:{s:04.1f}"
