#!/usr/bin/env node
// Render repartido: el mismo montaje que claqueta-montar, pero los fotogramas se reparten entre este PC, otros PC por SSH
// y varias VM de Google Colab a la vez. Ver docs/COLAB.md.
//
// 1. claqueta-montar --solo-plan calcula el plan (todas las opciones del montaje se le pasan tal cual).
// 2. Se empaqueta el bundle de Remotion una vez y se prepara lo que hay que enviar: el bundle y solo los medios que cita el plan.
// 3. Todos los trabajadores arrancan a la vez; cada uno, en cuanto está listo, va tirando de una cola de tramos de fotogramas.
//    El que va más rápido hace más tramos (reparto proporcional a la velocidad real, sin reparto fijo). Al final, un
//    trabajador libre repite el tramo más atrasado de otro más lento (gana el primero que acaba).
// 4. Cada tramo sale en MKV: H.264 que empieza en fotograma clave (mismas opciones en todas las máquinas) y audio PCM.
//    Se unen con ffmpeg concat: el vídeo sin recodificar y el audio, pegado muestra a muestra, a AAC una sola vez.
//    Luego, −16 LUFS como siempre.
// Si un trabajador falla, su tramo vuelve a la cola y él se retira; si fallan todos los de fuera, lo hace todo este PC.
// Las VM de Colab se sueltan siempre al acabar (también con Ctrl-C o error).
import {register} from 'tsx/esm/api';

register();
const {main} = await import('./render-repartido/principal.mjs');
await main(process.argv.slice(2));
