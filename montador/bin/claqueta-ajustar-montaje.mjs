#!/usr/bin/env node
// Ajusta la hoja de montaje a lo que se dijo de verdad: `claqueta-ajustar-montaje <vídeo> --proyecto … --tomas … --tiempos …`
// (ver --ayuda). El código está en TypeScript (src/cli/ajustar.ts); tsx lo carga sin compilar.
import {register} from 'tsx/esm/api';

register();
await import('../src/cli/ajustar.ts');
