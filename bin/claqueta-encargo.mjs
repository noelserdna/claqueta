#!/usr/bin/env node
// Claqueta · comprueba un encargo sin interfaz (docs/ENCARGO.md).
//   node bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] [--json]
//   node bin/claqueta-encargo.mjs plantilla            (escribe la plantilla de encargo.json en la salida)
// Sale con 0 si el encargo vale (puede haber avisos), 1 si hay errores y 2 si la orden está mal escrita.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { comprobarEncargo, informeTexto } from '../encargo/encargo.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const USO = `Uso: node bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] [--json]
     node bin/claqueta-encargo.mjs plantilla`;

let a;
try {
  a = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean', default: false }, ayuda: { type: 'boolean', short: 'h', default: false } } });
} catch (e) { console.error(`${e.message}\n${USO}`); process.exit(2); }
const [orden, proyecto, video] = a.positionals;
if (a.values.ayuda) { console.log(USO); process.exit(0); }

if (orden === 'plantilla') {
  process.stdout.write(readFileSync(join(RAIZ, 'skills', 'claqueta-producir', 'plantilla-encargo.json'), 'utf8'));
  process.exit(0);
}
if (orden !== 'comprobar' || !proyecto) { console.error(USO); process.exit(2); }

const r = comprobarEncargo(resolve(proyecto), { video });
console.log(a.values.json ? JSON.stringify(r, null, 2) : informeTexto(r));
process.exit(r.ok ? 0 : 1);
