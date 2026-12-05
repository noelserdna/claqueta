import numpy as np

from claqueta_procesador.alinear import viterbi_ctc
from claqueta_procesador.comparar import comparar
from claqueta_procesador.procesar import _ajustar_a_voz, _montar_frases, secuencia_para_alinear
from claqueta_procesador.vocabulario import Vocabulario


def _emisiones(camino: list[int], n_vocab: int) -> np.ndarray:
    logp = np.full((len(camino), n_vocab), np.log(0.01), dtype=np.float32)
    for t, k in enumerate(camino):
        logp[t, k] = np.log(0.9)
    return logp


def test_viterbi_recupera_las_fronteras():
    # 0 = blanco; se «dice» 1 1 _ 2 _ _ 3 3 3 _
    logp = _emisiones([0, 1, 1, 0, 2, 0, 0, 3, 3, 3, 0], 4)
    assert viterbi_ctc(logp, [1, 2, 3], blanco=0) == [(1, 2), (4, 4), (7, 9)]


def test_viterbi_letra_repetida_necesita_blanco():
    logp = _emisiones([1, 1, 0, 1, 0], 2)
    assert viterbi_ctc(logp, [1, 1], blanco=0) == [(0, 1), (3, 3)]


def test_secuencia_salta_frases_omitidas_y_usa_pronunciacion():
    voc = Vocabulario.de_texto("MCP = eme ce pe @ eme ce pe")
    frases = ["Hola a todos.", "Frase que nadie dice hoy aquí.", "Esto es MCP."]
    asr = [{"w": w, "inicio": i, "fin": i + 0.5} for i, w in enumerate("hola a todos eh esto es eme ce pe".split())]
    comp = comparar(frases, asr, voc)
    assert comp.omitidas == [1]
    sec = secuencia_para_alinear(frases, comp, voc)
    assert [s["w"] for s in sec] == ["hola", "a", "todos", None, "esto", "es", "eme", "ce", "pe"]
    assert [s["token"] for s in sec if s["frase"] == 2] == [0, 1, 2, 2, 2]


def test_montar_frases_y_ajuste_a_voz():
    frases = ["Hola a todos.", "No dicha.", "Adiós."]
    comp = comparar(frases, [{"w": w, "inicio": i, "fin": i + 0.5} for i, w in enumerate("hola a todos adiós".split())])
    por_token = {(0, 0): [(1.00, 1.30)], (0, 1): [(1.34, 1.40)], (0, 2): [(1.42, 1.90)], (2, 0): [(3.10, 3.50)]}
    fr = _montar_frases(frases, comp, por_token, rellenar=True)
    assert [f["texto"] for f in fr] == frases
    assert (fr[0]["inicio"], fr[0]["fin"]) == (1.0, 1.9)
    assert fr[1]["inicio"] is None and fr[1]["palabras"][0]["inicio"] is None
    assert fr[2]["palabras"] == [{"w": "Adiós", "inicio": 3.1, "fin": 3.5}]
    _ajustar_a_voz(fr, [(0.92, 2.05), (3.0, 3.62)], 0.35)
    assert (fr[0]["inicio"], fr[0]["fin"]) == (0.92, 2.05)
    assert (fr[2]["inicio"], fr[2]["fin"]) == (3.0, 3.62)
