// VM de Colab calientes: lo que se queda en cada VM entre un render y otro, y quién la está usando.
//
// · Caché de medios en la VM (/content/claqueta/cache): el envío (bundle + medios citados) se sube solo en lo que
//   cambia. Cada fichero lleva una clave (tamaño + hash: entero si es pequeño, del primer y último MB si es grande);
//   la VM guarda su índice {ruta: {c: clave, b: bytes}} y solo viaja lo que no está o ha cambiado.
// · calientes.json (~/claqueta/.colab): cuándo se usó cada VM por última vez. claqueta-colab-calientes apaga las que
//   llevan más de 45 min sin trabajo.
// · <vm>.ocupada: el render (o la precarga) que la está usando, con su pid. Dos renders a la vez no comparten VM.
import {createHash} from 'node:crypto';
import {closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, relative} from 'node:path';

const casa = (r) => r.replace(/^~(?=\/|$)/, homedir());
export const DIR_COLAB = casa('~/claqueta/.colab');
export const CACHE_VM = '/content/claqueta/cache';
const MB = 1024 * 1024;

/** Clave de un fichero: tamaño + sha1 (entero hasta 8 MB; si no, del primer y último MB). */
export const claveFichero = (f) => {
  const b = statSync(f).size;
  const h = createHash('sha1');
  const fd = openSync(f, 'r');
  try {
    const leer = (pos, n) => {
      const buf = Buffer.alloc(n);
      const l = readSync(fd, buf, 0, n, pos);
      h.update(buf.subarray(0, l));
    };
    if (b <= 8 * MB) leer(0, b);
    else {
      leer(0, MB);
      leer(b - MB, MB);
    }
  } finally {
    closeSync(fd);
  }
  return `${b}:${h.digest('hex').slice(0, 20)}`;
};

/** Todos los ficheros de `dir` (siguiendo enlaces simbólicos) → Map(ruta relativa → {c, b}). */
export const manifiesto = (dir) => {
  const m = new Map();
  const andar = (d) => {
    for (const e of readdirSync(d)) {
      const f = join(d, e);
      let s;
      try {
        s = statSync(f); // sigue enlaces
      } catch {
        continue; // enlace roto
      }
      if (s.isDirectory()) andar(f);
      else if (s.isFile()) m.set(relative(dir, f), {c: claveFichero(f), b: s.size});
    }
  };
  andar(dir);
  return m;
};

/** Lo que hay que subir: lo del manifiesto que la VM no tiene con la misma clave. */
export const faltan = (local, remoto) => [...local].filter(([r, x]) => remoto?.[r]?.c !== x.c).map(([r]) => r).sort();

/** Lo que sobra en la VM si la caché pasa de `limite` bytes: todo lo que este envío no usa (de lo más viejo a lo más nuevo). */
export const sobran = (local, remoto, limite) => {
  const total = Object.values(remoto ?? {}).reduce((n, x) => n + (x.b ?? 0), 0);
  if (total <= limite) return [];
  return Object.entries(remoto)
    .filter(([r]) => !local.has(r))
    .sort((a, b) => (a[1].t ?? 0) - (b[1].t ?? 0))
    .map(([r]) => r);
};

/** El índice nuevo de la VM tras subir `subidos` y borrar `borrados`. */
export const indiceNuevo = (local, remoto, subidos, borrados = []) => {
  const n = {...(remoto ?? {})};
  for (const r of borrados) delete n[r];
  const ahora = Date.now();
  for (const r of subidos) n[r] = {...local.get(r), t: ahora};
  for (const r of local.keys()) if (n[r]) n[r].t = ahora; // usado ahora: lo último en borrarse
  return n;
};

// ── Estado de las VM calientes ────────────────────────────────────────────────────────────────────────────────────
const rutaCalientes = (dir) => join(dir, 'calientes.json');
export const leerCalientes = (dir = DIR_COLAB) => {
  try {
    return JSON.parse(readFileSync(rutaCalientes(dir), 'utf8'));
  } catch {
    return {};
  }
};
const guardarCalientes = (c, dir) => {
  mkdirSync(dir, {recursive: true});
  const f = rutaCalientes(dir);
  writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify(c, null, 2));
  renameSync(`${f}.${process.pid}.tmp`, f);
};
/** Anota que la VM acaba de trabajar (o la quita, con null). */
export const anotarUso = (nombre, datos, dir = DIR_COLAB) => {
  const c = leerCalientes(dir);
  if (datos === null) delete c[nombre];
  else c[nombre] = {...(c[nombre] ?? {}), ...datos, ultimo_uso: new Date().toISOString()};
  guardarCalientes(c, dir);
};

const vivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const rutaOcupada = (nombre, dir) => join(dir, `${nombre}.ocupada`);
/** Quién la usa ahora ({pid, para, desde}) o null. */
export const ocupadaPor = (nombre, dir = DIR_COLAB) => {
  const f = rutaOcupada(nombre, dir);
  if (!existsSync(f)) return null;
  try {
    const x = JSON.parse(readFileSync(f, 'utf8'));
    return vivo(x.pid) ? x : null;
  } catch {
    return null;
  }
};
/** La reserva para este proceso; false si la tiene otro proceso vivo. */
export const ocupar = (nombre, para, dir = DIR_COLAB) => {
  mkdirSync(dir, {recursive: true});
  const f = rutaOcupada(nombre, dir);
  const otro = ocupadaPor(nombre, dir);
  if (otro && otro.pid !== process.pid) return false;
  if (!otro) rmSync(f, {force: true});
  try {
    writeFileSync(f, JSON.stringify({pid: process.pid, para, desde: new Date().toISOString()}), {flag: otro ? 'w' : 'wx'});
  } catch {
    return ocupadaPor(nombre, dir)?.pid === process.pid; // otro la cogió justo ahora
  }
  return true;
};
export const soltar = (nombre, dir = DIR_COLAB) => {
  const f = rutaOcupada(nombre, dir);
  if (ocupadaPor(nombre, dir)?.pid === process.pid || !ocupadaPor(nombre, dir)) rmSync(f, {force: true});
};

/** Las VM que toca apagar: sin uso desde hace más de `minutos` y sin nadie usándolas. */
export const inactivas = (minutos, ahora = Date.now(), dir = DIR_COLAB) =>
  Object.entries(leerCalientes(dir))
    .filter(([n, x]) => !ocupadaPor(n, dir) && ahora - Date.parse(x.ultimo_uso ?? 0) > minutos * 60_000)
    .map(([n]) => n);
