#!/usr/bin/env node
// Normaliza la sonoridad de un MP4 a −16 LUFS: `claqueta-normalizar entrada.mp4 [salida.mp4] [--lufs -16]`.
import {register} from 'tsx/esm/api';

register();
const {normalizar} = await import('../src/cli/normalizar.ts');
const args = process.argv.slice(2);
const k = args.indexOf('--lufs');
const lufs = k >= 0 ? Number(args.splice(k, 2)[1]) : -16;
const [entrada, salida] = args;
if (!entrada) {
  console.error('Uso: claqueta-normalizar entrada.mp4 [salida.mp4] [--lufs -16]');
  process.exit(1);
}
const r = await normalizar(entrada, salida ?? entrada, {lufs});
console.log(r.hecho ? `✓ ${salida ?? entrada}: de ${r.medido_lufs} a ${r.objetivo_lufs} LUFS` : `Sin cambios: ${r.motivo}`);
