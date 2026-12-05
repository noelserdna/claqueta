#!/usr/bin/env node
// Rejillas para fijar regiones: `claqueta-regiones <vídeo> --proyecto <carpeta> --toma N …` (ver --ayuda).
import {register} from 'tsx/esm/api';

register();
await import('../src/cli/regiones.ts');
