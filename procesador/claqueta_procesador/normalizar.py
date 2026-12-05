"""Normalización del texto en español para comparar y alinear.

De cada frase salen «palabras habladas»: minúsculas, sin puntuación, con los
números escritos con letras. Cada una recuerda de qué token original viene
(los tokens originales son los trozos separados por espacios), para poder
devolver los tiempos sobre el texto del guion tal cual.
"""

from __future__ import annotations

import re
import unicodedata

from num2words import num2words

_SIMBOLOS = {"%": " por ciento ", "&": " y ", "€": " euros ", "$": " dólares "}
_ORDINAL = re.compile(r"(\d+)\.?([ºª])")
_MILES = re.compile(r"\d{1,3}(?:\.\d{3})+")
_NUMERO = re.compile(r"\d+(?:[.,]\d+)*")
_PUNTO_ENTRE_LETRAS = re.compile(r"(?<=[^\W\d_])\.(?=[^\W\d_])|^\.(?=[^\W\d_])")
_NO_PALABRA = re.compile(r"[^\w]|_")
_BORDES = re.compile(r"^[^\w]+|[^\w%€ºª]+$")


def quitar_acentos(texto: str) -> str:
    """Quita tildes y diéresis, pero conserva la ñ."""
    out = []
    for ch in texto:
        if ch in "ñÑ":
            out.append(ch)
        else:
            out.append("".join(c for c in unicodedata.normalize("NFD", ch) if unicodedata.category(c) != "Mn"))
    return "".join(out)


def clave(palabra: str) -> str:
    """Forma con la que se comparan dos palabras: sin tildes y con un/una ≡ uno."""
    c = quitar_acentos(palabra.lower())
    if c in ("un", "una"):
        return "uno"
    return c


def _entero(n: int) -> str:
    return num2words(n, lang="es")


def _cifras(s: str) -> str:
    """Decimales: «05» → «cero cinco»; «5» → «cinco»; «25» → «veinticinco»."""
    ceros = len(s) - len(s.lstrip("0"))
    resto = s.lstrip("0")
    partes = ["cero"] * ceros
    if resto:
        partes.append(_entero(int(resto)))
    return " ".join(partes)


def _numero_a_letras(m: re.Match) -> str:
    s = m.group(0)
    if _MILES.fullmatch(s):  # 1.500 → mil quinientos
        return f" {_entero(int(s.replace('.', '')))} "
    if "," in s or "." in s:
        partes = re.split(r"([.,])", s)
        out = []
        for i, p in enumerate(partes):
            if p == ",":
                out.append("coma")
            elif p == ".":
                out.append("punto")
            elif i == 0:
                out.append(_entero(int(p)))
            else:
                out.append(_cifras(p))
        return f" {' '.join(out)} "
    return f" {_entero(int(s))} "


def _ordinal_a_letras(m: re.Match) -> str:
    try:
        palabra = num2words(int(m.group(1)), lang="es", to="ordinal")
    except Exception:  # noqa: BLE001
        return f" {m.group(1)} "
    if m.group(2) == "ª" and palabra.endswith("o"):
        palabra = palabra[:-1] + "a"
    return f" {palabra} "


def normalizar_token(token: str) -> list[str]:
    """Un token original → lista de palabras habladas (puede ser vacía)."""
    t = unicodedata.normalize("NFC", token).lower()
    t = _ORDINAL.sub(_ordinal_a_letras, t)
    for simbolo, palabra in _SIMBOLOS.items():
        t = t.replace(simbolo, palabra)
    t = _PUNTO_ENTRE_LETRAS.sub(" punto ", t)  # node.js, desarrollomcp.com, y el «.com» suelto que escribe el ASR
    t = _NUMERO.sub(_numero_a_letras, t)
    t = _NO_PALABRA.sub(" ", t)
    return t.split()


def tokens_originales(frase: str) -> list[str]:
    return frase.split()


def limpiar_token(token: str) -> str:
    """El token tal cual el guion, sin la puntuación de los bordes (para «w»)."""
    limpio = _BORDES.sub("", token)
    return limpio or token


def palabras_de_frase(frase: str) -> list[tuple[str, int]]:
    """[(palabra hablada, índice del token original)]."""
    out: list[tuple[str, int]] = []
    for j, tok in enumerate(tokens_originales(frase)):
        for w in normalizar_token(tok):
            out.append((w, j))
    return out


def normalizar(texto: str) -> list[str]:
    """Texto → lista de palabras habladas (atajo para pruebas y vocabulario)."""
    return [w for w, _ in palabras_de_frase(texto)]
