from claqueta_procesador.normalizar import clave, limpiar_token, normalizar, palabras_de_frase, quitar_acentos


def test_minusculas_y_puntuacion():
    assert normalizar("¡Hola, soy Andrés León! ¿Y la seguridad?") == ["hola", "soy", "andrés", "león", "y", "la", "seguridad"]


def test_mayusculas_de_enfasis_fuera():
    assert normalizar("Esto es MUY importante") == normalizar("esto es muy importante")


def test_numeros_a_letras():
    assert normalizar("Tengo 3 tomas y 25 vídeos") == ["tengo", "tres", "tomas", "y", "veinticinco", "vídeos"]
    assert normalizar("en 2026") == ["en", "dos", "mil", "veintiséis"]
    assert normalizar("son 1.500 alumnos") == ["son", "mil", "quinientos", "alumnos"]


def test_decimales_y_porcentajes():
    assert normalizar("un WER de 0,08") == ["un", "wer", "de", "cero", "coma", "cero", "ocho"]
    assert normalizar("el 50% del tiempo") == ["el", "cincuenta", "por", "ciento", "del", "tiempo"]
    assert normalizar("la versión 1.3") == ["la", "versión", "uno", "punto", "tres"]


def test_ordinales():
    assert normalizar("la 1ª lección y el 2º vídeo") == ["la", "primera", "lección", "y", "el", "segundo", "vídeo"]


def test_numero_al_final_de_frase_no_se_come_el_punto():
    assert normalizar("Quedan 3.") == ["quedan", "tres"]


def test_dominios_y_guiones():
    assert normalizar("Te espero en desarrollomcp.com.") == ["te", "espero", "en", "desarrollomcp", "punto", "com"]
    assert normalizar("mensaje JSON-RPC") == ["mensaje", "json", "rpc"]
    assert normalizar("con Node.js") == ["con", "node", "punto", "js"]


def test_letras_pegadas_a_cifras():
    assert normalizar("wav2vec2") == ["wav", "dos", "vec", "dos"]


def test_clave_sin_tildes_pero_con_ene():
    assert clave("Qué") == clave("que") == "que"
    assert clave("año") == "año" != clave("ano")
    assert clave("pingüino") == "pinguino"
    assert clave("un") == clave("una") == clave("uno")
    assert quitar_acentos("ÁÉÍÓÚ Ñ ü") == "AEIOU Ñ u"


def test_cada_palabra_recuerda_su_token():
    assert palabras_de_frase("El 50% de 3 tomas.") == [
        ("el", 0), ("cincuenta", 1), ("por", 1), ("ciento", 1), ("de", 2), ("tres", 3), ("tomas", 4),
    ]


def test_signos_sueltos_no_son_palabras():
    assert normalizar("Eso es — sin más — todo…") == ["eso", "es", "sin", "más", "todo"]


def test_limpiar_token():
    assert limpiar_token("¿seguridad?") == "seguridad"
    assert limpiar_token("«MCP»:") == "MCP"
    assert limpiar_token("50%") == "50%"
    assert limpiar_token("desarrollomcp.com.") == "desarrollomcp.com"
