# Formato de los ficheros de grabación y montaje

Tres ficheros derivados por vídeo. La fuente sigue siendo `escaletas/` (verdad) → `guiones-lectura/` (voz) → `material/` (rótulos y página). Si algo cambia, se cambia allí y se regeneran estos.

## 1. `prompter/NN-código.txt` — lo que se lee
Texto plano UTF-8, sin Markdown (ni `**`, ni `#`, ni comillas invertidas).
- Cada toma empieza con una línea `=== TOMA 7 · Bloque 3 (2/4) · demo ===` (plano: cámara | pantalla | demo).
- Una frase por línea, tal cual el guion (mismas palabras). Línea en blanco = pausa.
- La palabra acentuada del guion (negrita) va en MAYÚSCULAS.
- Acciones de pantalla: una línea corta que empieza por `>> ` (p. ej. `>> teclear: npm test`, `>> clic: Ver → Terminal`, `>> esperar al agente`). Solo las que Andrés tiene que hacer con las manos; nada de rótulos ni notas de montaje.
- Lo que depende de lo que salga en directo: `(( di la cifra real: vueltas ))`. Variantes aún no decididas: `--- SI sale A ---` / `--- SI sale B ---`.
- Nada más: ni pendientes, ni [REPO…], [ENSAYADO…], [DECIDIDO…], ni recuentos de palabras.

## 2. `montaje/NN-código.json` — lo que lee el sistema de montaje
```json
{
  "codigo": "1.3.70", "titulo": "…", "modulo": "m27 030",
  "repo": { "etiqueta": "v1.3.70", "rama": "trabajo-1.3.70" },
  "reglas_globales": ["tapar nombre de modelo", "tapar correo", "…"],
  "tomas": [
    { "n": 1, "bloque": "Gancho", "plano": "camara|pantalla|demo",
      "palabras": 95, "duracion_estimada_s": 41,
      "texto": ["frase 1", "frase 2"],
      "acciones": [ { "tras_frase": "frase exacta o null (inicio de toma)", "accion": "teclear|clic|esperar|abrir", "detalle": "npm test" } ],
      "piezas": [
        { "id": 3, "tipo": "rotulo_inferior|slide|tabla|glosario|aviso|captura_señalada|analogia|inserto",
          "entra_en_frase": "frase exacta del texto de esta toma (o null = inicio de toma)",
          "texto": "TEXTO EXACTO EN PANTALLA (con \n si son varias líneas)",
          "duracion_s": 4, "glosario_n": null,
          "montaje": "resaltar … / tapar … / acelerar ×3",
          "recurso": "ruta de la captura/clip/slide si existe, o null" } ],
      "tapar": ["correo", "nombre de modelo en la cabecera"],
      "acelerar": [ { "desde_frase": "…", "motivo": "espera del agente" } ],
      "variantes": [], "pendientes": [] } ],
  "clips_aparte": [ { "id": "clip-1", "descripcion": "…", "estado": "pendiente|grabado" } ],
  "pagina_texto": "material/NN-código/pagina-texto.md"
}
```
Reglas: JSON válido (`python3 -m json.tool`); `texto` = las mismas frases del prompter, en orden; cada `entra_en_frase` y `tras_frase` debe ser una cadena que exista literalmente en `texto` de esa toma; los `id` de pieza son los de `rotulos.md`; todas las piezas de `rotulos.md` aparecen una vez.

## 3. `hojas-grabacion/NN-código.md` — una página para antes y durante
- **Antes de grabar**: etiqueta y rama, comandos de arranque exactos (perfil de grabación, modo de permisos, modelo si la demo lo fija), ventanas abiertas, estado que hay que restaurar entre tomas, qué tener preparado (ficheros, pestañas).
- **Toma a toma (solo demos)**: qué teclear literal (prompts y comandos, copiables), qué debe verse, y **plan B** si no sale (con la ruta del fichero grabado o de referencia).
- **Después**: qué capturas o clips aparte grabar, cómo dejar limpio el repo.
- **Pendiente antes de este vídeo**: lo que siga abierto y de quién es (Andrés / campus / Windows).
