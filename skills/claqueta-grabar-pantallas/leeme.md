# El LEEME de los clips: `recursos/<vídeo>/LEEME.md`

Lo lee quien monta (persona o agente) sin ver los clips, y quien regraba meses después. Tiene que bastar para colocar
cada clip, saber qué tapar y qué no salió como decía el guion. Tiempos en segundos del fichero (±1 s, con coma
decimal), regiones en fracción **x, y, w, h** del fotograma completo, con origen arriba a la izquierda.

```markdown
# <vídeo> · pantallas grabadas (<fecha>)

Grabado con el grabador de Claqueta (solo pantalla, una ventana por clip). <App y perfil: VS Code con perfil limpio,
terminal integrado en tmux; Claude Code <versión> con perfil limpio, modelo fijo, arrancado con …>. Carpeta de
trabajo <ruta sin datos personales>, sacada de <zip/repo@ref>.

**Lo más importante:** <lo que difiere del guion o de la hoja, en dos o tres frases>.

**Formato:** <ancho>×<alto>, HEVC, cadencia variable (<fps medidos>). <Recortar la barra de arriba: y 0–0,034, si
la hay>. Para sacar fotogramas, `fps=10,select=gte(t\,S)`, no `-ss`. Si el editor da saltos, pasar antes a 30 fps
constantes.

## Tapar en todos los clips

| Qué | Región (x, y, w, h) | Intervalo |
|---|---|---|
| … | … | todo |

## toma-03-tools-por-tarea.mov · 47,8 s (toma 3, pieza 3a)

<Una frase: qué enseña y desde qué estado empieza.>

| s | Qué pasa |
|---|---|
| 0–1,5 | quieto, `src/mcp/tools.ts` plegado |
| **2,1** | **se teclea el prompt** |
| 12–31,5 | Claude Code pensando (acelerar) |
| ≈32 | respuesta: «…» (literal si importa) |
| 40–fin | quieto: <lo que queda visible> |

Para señalar: `'buscar_pedido'` (0,18, 0,31, 0,16, 0,03) · …

Tapar:

| Qué | Región | Intervalo |
|---|---|---|
| … | … | 3,2–9 |

Comprobaciones: «en pantalla aparece …» ✓ (fotograma 33 s).

## Lo que cambia respecto al guion

- Toma N: el guion dice «…»; en pantalla sale «…». Propuesta: «…».

## Para el montaje

| Pieza | Fichero | Tramo | Velocidad | Notas |
|---|---|---|---|---|
| 3a | toma-03-tools-por-tarea.mov | 1,5–47 | ajustar; 12–31,5 ×6 | |

## Estado que queda

<Carpeta de trabajo borrada o conservada (y por qué), servidores parados, perfiles devueltos.>

## Pendiente

- pendiente (toma N): necesita … — porque …

Revisados fotogramas a 1440×810 en: toma-03 1/12/33/45 · …
```

Si se regraba más tarde, no se reescribe: se añade al final una sección **«Segunda pasada · <fecha>»** que manda sobre
lo de arriba, y los clips viejos se apartan a `recursos/<vídeo>/.antes-<fecha>/`. Mismo encuadre y mismo nombre de
fichero, para que la hoja no cambie.
