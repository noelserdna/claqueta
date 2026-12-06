"""Improvisar no es un fallo: casos reales de la grabación de 1.1.20 (6-12-2026).

Andrés dice el guion a su manera: con otras palabras, con añadidos, con anécdotas. El veredicto solo informa y
nunca descarta (lo que él marca como bueno es bueno); «falsa» queda para el fallo técnico (sin voz) o para cuando
no se dijo buena parte del contenido.
"""

from claqueta_procesador.contenido import alinear_contenido, analizar, parecido, veredicto
from claqueta_procesador.vocabulario import Vocabulario

VOC = Vocabulario.de_texto("Claude = cloud, clod @ clod\nClaude Code = cloud code, clod code @ clod coud\ntokens = toquens\n")


def asr(texto: str, paso: float = 0.4):
    return [{"w": w, "inicio": round(i * paso, 3), "fin": round(i * paso + paso * 0.75, 3)} for i, w in enumerate(texto.split())]


def test_parecido_tolera_terminaciones_y_erratas():
    assert parecido("fijaos", "fijaros") == 1.5
    assert parecido("cambian", "cambia") == 1.5
    assert parecido("practica", "practica") == 2.0
    assert parecido("puerta", "cuenta") == 0.0


def test_lo_improvisado_queda_como_hueco_y_no_como_sustitucion():
    pares = alinear_contenido("pues por una razon muy practica".split(), "ademas tiene una razon practica".split())
    assert (3, 3) in pares and (5, 4) in pares


def test_anade_frases_es_ok():
    # toma 1, trozo 1: añade «como nos los enviáis vosotros», «de inteligencia artificial», preguntas de más…
    frases = [
        "Os voy a leer tres mensajes que nos han llegado al campus, tal cual.",
        "Uno: «¿qué tipo de cuenta necesito?».",
        "Dos: «¿tengo que comprar una bolsa de tokens?».",
        "Y tres: «me he quedado sin créditos en el tercer vídeo».",
    ]
    dicho = (
        "Os voy a leer tres mensajes que nos han llegado al campus tal cual, como nos los enviáis vosotros. El primero dice, "
        "¿qué tipo de cuenta de inteligencia artificial necesito? ¿Cuál es la que tengo que contratar? El segundo dice, tengo que "
        "comprar una bolsa de tokens, ¿cuántos tokens voy a necesitar en realidad para poder realizar todos los vídeos de este curso? "
        "Y la tercera, me he quedado sin créditos en el tercer vídeo"
    )
    an = analizar(frases, asr(dicho), VOC)
    v, notas = veredicto(an, True)
    assert v == "ok" and an.omitidas == [] and an.falta == 0
    assert any("con añadidos" in n or "otras palabras" in n for n in notas)
    # cada palabra dicha va a una frase; lo de antes del «¿qué tipo…» es la entrada de la frase 2
    texto = lambda f: " ".join(t.w for t in an.tokens[an.tramos[f][0] : an.tramos[f][1] + 1])
    assert texto(0).endswith("El primero dice,") or texto(1).startswith("El primero dice,")
    assert texto(3) == "Y la tercera, me he quedado sin créditos en el tercer vídeo"


def test_dicho_con_otras_palabras_es_ok():
    # toma 5, trozo 4: «¿Y por qué? Pues por una razón muy práctica» → «Además tiene una razón práctica y es que»
    frases = [
        "¿Y por qué? Pues por una razón muy práctica:",
        "es la única pantalla que se ve EXACTAMENTE igual en Windows, en Mac y en Linux.",
        "De tal manera que lo que veáis en mi pantalla es lo que vais a ver en la vuestra.",
    ]
    dicho = (
        "Además tiene una razón práctica y es que es la única pantalla que se ve exactamente igual en Windows, en Mac y en Linux "
        "De tal manera que lo veáis, lo que vais a ver en mi pantalla es lo mismo que vais a ver la vuestra independientemente "
        "del sistema que estéis utilizando, del sistema operativo"
    )
    an = analizar(frases, asr(dicho), VOC)
    assert veredicto(an, True)[0] == "ok"
    assert an.omitidas == []
    # y la primera frase empieza donde él empezó
    assert an.tramos[0][0] == 0


def test_anecdota_larga_es_ok_y_la_frase_parafraseada_cuenta_como_dicha():
    # toma 11, trozo 2: la anécdota de los planes de 20; «No os voy a decir precios…» dicho a su manera
    frases = [
        "Dos, empezad por el plan de pago más pequeño que lo incluya.",
        "No os voy a decir precios, porque cambian; los tenéis actualizados en la nota de debajo del vídeo.",
        "Y si algún día se os queda corto, se sube en un clic, que al revés duele más.",
    ]
    dicho = (
        "Y la segunda, empezar por el plan de pago más pequeño que le incluya, que incluya Claude Code. No os voy a mencionar "
        "precios porque es una cosa que cambia y vosotros podéis, bueno, lo mismo que estáis viendo aquí en la página web, podéis "
        "vosotros buscarlo también. Si algún día se os queda corto, es muy fácil, un solo clic y se sube la cuota. Y os voy a decir "
        "que al revés, duele bastante más. Yo empecé así, empecé pagando la de 20, luego pagué 2 de 20, 3 de 20, 4 de 20 y cuando "
        "fui a pagar la quinta de 20, que ya eran 100, pagué directamente la de 100 que me daba más tokens."
    )
    an = analizar(frases, asr(dicho), VOC)
    assert an.omitidas == []
    assert veredicto(an, True)[0] in ("ok", "revisar")
    f1 = " ".join(t.w for t in an.tokens[an.tramos[1][0] : an.tramos[1][1] + 1])
    assert f1.startswith("No os voy a mencionar precios")


def test_frase_no_dicha_va_en_las_notas_sin_descartar():
    # toma 13, trozo 2: «El enlace está debajo del vídeo.» no se dijo
    frases = [
        "El enlace está debajo del vídeo.",
        "Y ahora os toca a vosotros, porque no quiero que paséis al siguiente vídeo sin vuestra ficha de cuatro líneas.",
        "La tenéis en pantalla.",
        "Una: mi plan.",
        "Dos: ¿incluye Claude Code? Sí o no.",
    ]
    dicho = (
        "Y ahora os toca a vosotros, porque no quiero que paséis el siguiente vídeo sin vuestra ficha de cuatro líneas, "
        "la tenéis en pantalla, una, mi plan, dos, incluye Claude Code, sí o no"
    )
    an = analizar(frases, asr(dicho), VOC)
    v, notas = veredicto(an, True)
    assert an.omitidas == [0] and v == "ok"
    assert any("frase 1 no dicha" in n for n in notas)


def test_tropiezo_es_una_nota():
    # toma 15, trozo 2: «donde va a vivir todo nuestro, vamos a vivir durante todo nuestro máster»
    frases = ["Y vamos a crear la carpeta donde va a vivir todo vuestro máster.", "Pues hasta aquí el vídeo: nos vemos allí."]
    dicho = "y vamos a crear la carpeta donde va a vivir todo nuestro, vamos a vivir durante todo nuestro máster. Pues hasta aquí el vídeo, nos vemos allí."
    an = analizar(frases, asr(dicho), VOC)
    v, notas = veredicto(an, True)
    assert v == "ok"
    assert an.tropiezos and any(n.startswith("posible tropiezo en 0:0") for n in notas)


def test_volver_a_la_idea_tras_un_punto_no_es_tropiezo():
    # toma 7, trozo 1: «…token del modelo. Un token del modelo es un trocito de palabra.»
    frases = ["La palabra de hoy es TOKEN DEL MODELO.", "Un token del modelo es un trocito de palabra,"]
    an = analizar(frases, asr("La palabra de hoy es token del modelo. Un token del modelo es un trocito de palabra."), VOC)
    assert an.tropiezos == []


def test_sin_voz_es_falsa_por_fallo_tecnico():
    an = analizar(["Hola, soy Andrés."], [], VOC)
    v, notas = veredicto(an, False)
    assert v == "falsa" and "sin voz" in notas[0]


def test_otra_cosa_entera_es_falsa():
    frases = ["La receta lleva harina, huevos y azúcar.", "Se hornea durante cuarenta minutos."]
    an = analizar(frases, asr("Hoy te explico qué es el protocolo y por qué lo usan las aplicaciones"), VOC)
    assert veredicto(an, True)[0] == "falsa"
