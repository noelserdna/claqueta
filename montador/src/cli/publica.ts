// Carpeta pública del render: tipografías, y enlaces a las tomas y al proyecto.
import {cpSync, mkdirSync, rmSync, symlinkSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const prepararPublica = (trabajo: string, tomasVideo: string | null, proyecto: string): string => {
  const publica = join(trabajo, 'public');
  rmSync(publica, {recursive: true, force: true});
  mkdirSync(publica, {recursive: true});
  cpSync(join(RAIZ, 'public'), publica, {recursive: true});
  if (tomasVideo) symlinkSync(resolve(tomasVideo), join(publica, 'tomas'), 'dir');
  symlinkSync(resolve(proyecto), join(publica, 'proyecto'), 'dir');
  return publica;
};
