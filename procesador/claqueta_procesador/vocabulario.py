"""Vocabulario del curso: pistas para el ASR, equivalencias y pronunciaciones."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .normalizar import clave, normalizar

Claves = tuple[str, ...]


@dataclass
class Vocabulario:
    terminos: list[str] = field(default_factory=list)
    # variante (claves) → término canónico (claves)
    equivalencias: dict[Claves, Claves] = field(default_factory=dict)
    # término canónico (claves) → cómo suena (palabras habladas)
    pronunciacion: dict[Claves, Claves] = field(default_factory=dict)

    @classmethod
    def de_texto(cls, texto: str) -> "Vocabulario":
        v = cls()
        for linea in texto.splitlines():
            linea = linea.split("#", 1)[0].strip()
            if not linea:
                continue
            suena = None
            if "@" in linea:
                linea, suena = (p.strip() for p in linea.split("@", 1))
            termino, _, variantes = (p.strip() for p in linea.partition("="))
            if not termino:
                continue
            canon = tuple(clave(w) for w in normalizar(termino))
            if not canon:
                continue
            v.terminos.append(termino)
            for var in variantes.split(","):
                cv = tuple(clave(w) for w in normalizar(var))
                if cv and cv != canon:
                    v.equivalencias.setdefault(cv, canon)
            if suena:
                pron = tuple(normalizar(suena))
                if pron:
                    v.pronunciacion[canon] = pron
        return v

    @classmethod
    def de_fichero(cls, ruta: str | Path | None) -> "Vocabulario":
        if not ruta or not Path(ruta).is_file():
            return cls()
        return cls.de_texto(Path(ruta).read_text(encoding="utf-8"))

    def pista(self, max_terminos: int = 80) -> str:
        """Texto que se pasa al ASR como hotwords / initial_prompt."""
        return ", ".join(self.terminos[:max_terminos])


def sustituir(items: list, claves_de, tabla: dict[Claves, Claves], fusionar) -> list:
    """Sustituye en `items` cada tramo cuyas claves estén en `tabla` (gana el más largo).

    `claves_de(item)` da la clave de un elemento; `fusionar(tramo, nuevas)` devuelve
    los elementos nuevos a partir del tramo original y las palabras de sustitución.
    """
    if not tabla:
        return list(items)
    max_len = max(len(k) for k in tabla)
    claves = [claves_de(x) for x in items]
    out = []
    i = 0
    while i < len(items):
        for n in range(min(max_len, len(items) - i), 0, -1):
            nuevas = tabla.get(tuple(claves[i : i + n]))
            if nuevas is not None:
                out.extend(fusionar(items[i : i + n], nuevas))
                i += n
                break
        else:
            out.append(items[i])
            i += 1
    return out
