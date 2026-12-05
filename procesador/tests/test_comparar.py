from claqueta_procesador.comparar import alinear_secuencias, comparar, veredicto
from claqueta_procesador.vocabulario import Vocabulario

VOC = Vocabulario.de_texto(
    """
    # comentario
    Claude = cloud, clod @ clod
    Claude Code = cloud code, clod code @ clod coud
    MCP = eme ce pe, emecepé @ eme ce pe
    GitLab = guitlab
    DesarrolloMCP = desarrollo mcp
    """
)


def dicho(texto: str, paso: float = 0.5):
    """Simula la salida del ASR: una palabra cada `paso` segundos."""
    return [{"w": w, "inicio": round(i * paso, 3), "fin": round(i * paso + paso * 0.8, 3)} for i, w in enumerate(texto.split())]


def test_alinear_secuencias_basico():
    ops = alinear_secuencias(["a", "b", "c"], ["a", "x", "c", "d"])
    assert [o[0] for o in ops] == ["ok", "sub", "ok", "ins"]


def test_identico_salvo_puntuacion_y_mayusculas():
    frases = ["Hola, soy Andrés León.", "¿Y la SEGURIDAD?"]
    c = comparar(frases, dicho("hola soy Andrés León y la seguridad"), VOC)
    assert c.wer == 0 and c.diff == [] and c.omitidas == []
    assert c.cobertura == [1.0, 1.0]
    assert veredicto(c.wer, len(c.omitidas), c.falta) == "ok"


def test_tildes_no_cuentan():
    c = comparar(["¿Qué es esto?"], dicho("que es esto"), VOC)
    assert c.wer == 0


def test_numeros_en_cifra_o_en_letra():
    c = comparar(["Tengo 3 tomas y el 50% hecho."], dicho("Tengo tres tomas y el cincuenta por ciento hecho."), VOC)
    assert c.wer == 0
    c = comparar(["Tengo tres tomas."], dicho("Tengo 3 tomas."), VOC)
    assert c.wer == 0


def test_sustitucion_con_tiempo():
    c = comparar(["el modelo responde bien"], dicho("el modelos responde bien"), VOC)
    assert c.diff == [{"op": "sub", "guion": "modelo", "dicho": "modelos", "t": 0.5}]
    assert c.wer == 0.25


def test_omision_e_insercion():
    c = comparar(["uno dos tres cuatro"], dicho("uno dos cuatro"), VOC)
    assert [(d["op"], d["guion"]) for d in c.diff] == [("omi", "tres")]
    assert c.diff[0]["t"] == 0.9  # donde acabó la última palabra dicha
    c = comparar(["uno dos tres"], dicho("uno dos eh tres"), VOC)
    assert [(d["op"], d["dicho"], d["t"]) for d in c.diff] == [("ins", "eh", 1.0)]
    assert len(c.inserciones) == 1 and c.inserciones[0].antes_de == 2


def test_equivalencias_del_vocabulario():
    c = comparar(["Abre Claude Code y conecta el MCP."], dicho("Abre cloud code y conecta el eme ce pe."), VOC)
    assert c.wer == 0, c.diff
    c = comparar(["Pregúntale a Claude."], dicho("Pregúntale a Clod."), VOC)
    assert c.wer == 0


def test_palabras_pegadas_o_separadas():
    c = comparar(["Súbelo a GitLab hoy"], dicho("Súbelo a Git Lab hoy"), VOC)
    assert c.wer == 0, c.diff
    c = comparar(["Te espero en desarrollomcp.com."], dicho("Te espero en desarrollo mcp punto com"), VOC)
    assert c.wer == 0, c.diff
    c = comparar(["Te espero en desarrollomcp.com."], dicho("Te espero en DesarrolloMCP .com"), VOC)  # así lo parte Whisper
    assert c.wer == 0, c.diff


def test_frase_que_no_se_dice():
    frases = ["Hola, soy Andrés.", "Esta frase no la digo nunca jamás.", "Te espero en el curso."]
    c = comparar(frases, dicho("Hola soy Andrés te espero en el curso"), VOC)
    assert c.omitidas == [1]
    assert c.anclas[1] is None and c.anclas[0] == (0.0, 1.4, 0.4)
    assert veredicto(c.wer, len(c.omitidas), c.falta) in ("revisar", "falsa")
    # con WER bajo pero una frase omitida nunca es «ok»
    assert veredicto(0.05, 1, 0.05) == "revisar"


def test_texto_que_no_tiene_nada_que_ver():
    frases = ["La receta lleva harina, huevos y azúcar.", "Se hornea durante cuarenta minutos."]
    c = comparar(frases, dicho("Hoy te explico qué es el protocolo y por qué lo usan las aplicaciones"), VOC)
    assert c.wer > 0.4
    assert veredicto(c.wer, len(c.omitidas), c.falta) == "falsa"


def test_no_se_dijo_nada():
    c = comparar(["Hola, soy Andrés."], [], VOC)
    assert c.wer == 1.0 and c.omitidas == [0] and c.falta == 1.0
    assert veredicto(c.wer, len(c.omitidas), c.falta) == "falsa"


def test_umbrales_del_veredicto():
    assert veredicto(0.08, 0, 0.0) == "ok"
    assert veredicto(0.09, 0, 0.0) == "revisar"
    assert veredicto(0.40, 0, 0.0) == "revisar"
    assert veredicto(0.41, 0, 0.0) == "falsa"
    assert veredicto(0.30, 3, 0.6) == "falsa"   # falta más de la mitad
    assert veredicto(0.10, 0, 0.0, {"wer_ok": 0.15}) == "ok"


def test_frase_sin_palabras_no_cuenta_como_omitida():
    c = comparar(["Hola.", "…", "Adiós."], dicho("hola adiós"), VOC)
    assert c.omitidas == [] and c.cobertura == [1.0, None, 1.0]


def test_vocabulario_pista_y_pronunciacion():
    assert VOC.pista().startswith("Claude, Claude Code, MCP")
    assert VOC.pronunciacion[("mcp",)] == ("eme", "ce", "pe")
    assert VOC.equivalencias[("cloud", "code")] == ("claude", "code")
