#!/usr/bin/env node
// Claqueta · el encargo sin interfaz (docs/ENCARGO.md y docs/PAQUETE.md).
//   node bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] [--json]
//   node bin/claqueta-encargo.mjs importar <carpeta-paquete> <proyecto> [--json]
//   node bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida-del-montador> [--notas <md>] [--json]
//   node bin/claqueta-encargo.mjs plantilla            (escribe la plantilla de encargo.json en la salida)
// comprobar e importar salen con 0 si el encargo vale (puede haber avisos) y 1 si hay errores; entregar, con 0 si hay
// entrega («ok» o «revisar») y 1 si es un «fallo». 2: la orden está mal escrita.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { comprobarEncargo, informeTexto } from '../encargo/encargo.mjs';
import { importarPaquete, informeImportar } from '../encargo/paquete.mjs';
import { entregarVideo, informeEntregar } from '../encargo/entrega.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const USO = `Uso: node bin/claqueta-encargo.mjs comprobar <proyecto> [<vídeo>] [--json]
     node bin/claqueta-encargo.mjs importar <carpeta-paquete> <proyecto> [--json]
     node bin/claqueta-encargo.mjs entregar <proyecto> <vídeo> --desde <salida-del-montador> [--notas <md>] [--json]
     node bin/claqueta-encargo.mjs plantilla`;

let a;
try {
  a = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: false },
      desde: { type: 'string' },
      notas: { type: 'string' },
      ayuda: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (e) { console.error(`${e.message}\n${USO}`); process.exit(2); }
const [orden, uno, dos] = a.positionals;
if (a.values.ayuda) { console.log(USO); process.exit(0); }
const muestra = (r, texto) => console.log(a.values.json ? JSON.stringify(r, null, 2) : texto(r));

if (orden === 'plantilla') {
  process.stdout.write(readFileSync(join(RAIZ, 'skills', 'claqueta-producir', 'plantilla-encargo.json'), 'utf8'));
  process.exit(0);
}
if (orden === 'comprobar' && uno) {
  const r = comprobarEncargo(resolve(uno), { video: dos });
  muestra(r, informeTexto);
  process.exit(r.ok ? 0 : 1);
}
if (orden === 'importar' && uno && dos) {
  const r = importarPaquete(uno, dos);
  muestra(r, informeImportar);
  process.exit(r.ok ? 0 : 1);
}
if (orden === 'entregar' && uno && dos && a.values.desde) {
  const r = entregarVideo(uno, dos, { desde: a.values.desde, notas: a.values.notas });
  muestra(r, informeEntregar);
  process.exit(r.estado === 'fallo' ? 1 : 0);
}
console.error(USO);
process.exit(2);
