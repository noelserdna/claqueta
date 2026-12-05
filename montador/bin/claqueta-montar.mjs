#!/usr/bin/env node
// Monta un vídeo: `claqueta-montar <vídeo> --proyecto <carpeta> …` (ver --ayuda).
// El código está en TypeScript (src/cli/montar.ts); tsx lo carga sin compilar.
import {register} from 'tsx/esm/api';

register();
await import('../src/cli/montar.ts');
