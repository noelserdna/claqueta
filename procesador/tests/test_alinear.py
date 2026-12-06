import numpy as np

from claqueta_procesador.alinear import viterbi_ctc
from claqueta_procesador.contenido import analizar
from claqueta_procesador.procesar import _ajustar_a_voz, frases_desde_dicho, secuencia_dicha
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


def test_se_alinea_lo_dicho_con_la_pronunciacion_del_vocabulario():
    voc = Vocabulario.de_texto("MCP = eme ce pe @ eme ce pe")
    frases = ["Hola a todos.", "Frase que nadie dice hoy aquí.", "Esto es MCP."]
    asr = [{"w": w, "inicio": i, "fin": i + 0.5} for i, w in enumerate("hola a todos eh esto es MCP".split())]
    an = analizar(frases, asr, voc)
    assert an.omitidas == [1]
    sec = secuencia_dicha(an, voc)
    # lo que se dijo (con «eh»), no el guion; MCP con su pronunciación; cada palabra con su palabra dicha
    assert [w for w, _ in sec] == ["hola", "a", "todos", "eh", "esto", "es", "eme", "ce", "pe"]
    assert [k for _, k in sec] == [0, 1, 2, 3, 4, 5, 6, 6, 6]


def test_frases_con_lo_dicho_y_la_no_dicha_en_su_sitio():
    frases = ["Hola a todos.", "No dicha nunca jamás.", "Adiós amigos."]
    asr = [{"w": w, "inicio": i, "fin": i + 0.5} for i, w in enumerate("Hola a todos, qué tal. Adiós, amigos".split())]
    an = analizar(frases, asr)
    fr = frases_desde_dicho(frases, an)
    assert [f["texto"] for f in fr] == frases
    # la frase 0 lleva lo que añadió («qué tal.») y sus palabras dichas tal cual
    assert (fr[0]["inicio"], fr[0]["fin"]) == (0, 4.5)
    assert [w["w"] for w in fr[0]["dicho"]] == ["Hola", "a", "todos,", "qué", "tal."]
    # la no dicha: un instante donde empieza la siguiente
    assert fr[1]["omitida"] is True and fr[1]["inicio"] == fr[1]["fin"] == 5
    assert fr[2]["palabras"] == [{"w": "Adiós", "inicio": 5, "fin": 5.5}, {"w": "amigos", "inicio": 6, "fin": 6.5}]


def test_ajuste_a_voz():
    frases = ["Hola a todos.", "Adiós."]
    asr = [{"w": w, "inicio": t, "fin": t + 0.3} for w, t in (("hola", 1.0), ("a", 1.34), ("todos", 1.6), ("adiós", 3.1))]
    fr = frases_desde_dicho(frases, analizar(frases, asr))
    _ajustar_a_voz(fr, [(0.92, 2.05), (3.0, 3.62)], 0.35)
    assert (fr[0]["inicio"], fr[0]["fin"]) == (0.92, 2.05)
    assert (fr[1]["inicio"], fr[1]["fin"]) == (3.0, 3.62)


def test_una_frase_no_se_estira_con_palabras_de_la_vecina():
    # 1.1.20, toma 13 trozo 4: «gastar», «más»… del guion casaban con palabras dichas en la frase siguiente y la
    # frase 1 acababa en 27,8 s, encima de la 2 (que empieza en 20,6 s).
    frases = [
        "Y una segunda comprobación: que NO habéis cargado saldo en ninguna consola de API.",
        "Si ya lo habéis hecho, decidlo en el foro antes de gastar más.",
        "Porque sin la cuenta elegida, en el uno uno cuarenta no vais a poder hacer el login.",
        "Y con esto, vamos a recapitular en tres ideas.",
    ]
    dicho = (
        "Y una segunda comprobación, que no habéis cargado saldo y ninguna consola API Si lo habéis hecho no pasa "
        "nada, tranquilos, no os habéis equivocado, ¿vale? Ese dinero no se va a ningún sitio, lo seguís teniendo ahí "
        "Posiblemente ya cuando hagamos finalmente los diferentes trabajos de fin de curso Pues podréis utilizarla, "
        "¿vale? Podréis hacerlo de otra manera, pero podréis utilizarla también Con lo cual no os preocupéis, no os "
        "habéis equivocado Más adelante a lo mejor podemos hacerle un uso pero eso sí necesitáis que la cuenta sea una "
        "cuenta de suscripción porque en los próximos vídeos vamos a hacer login a esa cuenta de suscripción vais a ver "
        "cómo se hace con lo cual es necesario que esta cuenta sí o sí la tengáis con esto vamos a recopilar las tres "
        "ideas que hemos visto en este vídeo"
    ).split()
    asr = [{"w": w, "inicio": i * 0.35, "fin": i * 0.35 + 0.3} for i, w in enumerate(dicho)]
    fr = frases_desde_dicho(frases, analizar(frases, asr))
    _ajustar_a_voz(fr, [], 0.35)
    dichas = [f for f in fr if not f.get("omitida")]
    for a, b in zip(dichas, dichas[1:]):
        assert a["fin"] <= b["inicio"], (a["texto"], a["fin"], b["inicio"])
    for f in dichas:
        assert all(f["inicio"] <= p["inicio"] <= f["fin"] for p in f["palabras"] if p["inicio"] is not None)
