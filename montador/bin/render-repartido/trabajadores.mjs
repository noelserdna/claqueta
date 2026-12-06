// Trabajadores del render repartido: este PC, otros PC por SSH y VM de Google Colab.
// Todos lanzan el mismo programa (claqueta-render-trabajador.mjs) y hablan con él igual: una línea JSON por tramo
// hacia allí; cabecera + bytes del MP4 de vuelta (ver ese fichero).
import {spawn, spawnSync} from 'node:child_process';
import {createWriteStream, existsSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {CACHE_VM, anotarUso, faltan, indiceNuevo, ocupadaPor, ocupar, sobran, soltar} from './cache.mjs';
import {join} from 'node:path';

export const MARCA = '@@CLAQUETA@@';
export const VERSION_REMOTION = '4.0.548';
const casa = (r) => (typeof r === 'string' ? r.replace(/^~(?=\/|$)/, homedir()) : r);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Lee la salida de un trabajador: cabeceras «MARCA{json}\n», y tras las de un tramo hecho, `bytes` bytes de MP4. */
export class Conexion {
  constructor(hijo, nombre) {
    this.hijo = hijo;
    this.nombre = nombre;
    this.buf = Buffer.alloc(0);
    this.esperando = null; // {ok, mal, destino, bytes, escritos, flujo, cabecera}
    this.cola = [];
    this.cerrada = false;
    this.error = '';
    hijo.stdout.on('data', (d) => this._datos(d));
    hijo.stderr?.on('data', (d) => (this.error = (this.error + d).slice(-4000)));
    hijo.on('close', (codigo) => {
      this.cerrada = true;
      const e = new Error(`${nombre}: el trabajador se cerró (código ${codigo}). ${this.error.trim().split('\n').slice(-6).join(' | ')}`);
      if (this.esperando) this.esperando.mal(e);
      for (const c of this.cola) c.mal(e);
      this.esperando = null;
      this.cola = [];
    });
  }

  /** Espera la próxima cabecera (p. ej. «listo»). */
  siguiente() {
    return new Promise((ok, mal) => {
      if (this.cerrada) return mal(new Error(`${this.nombre}: cerrado. ${this.error.slice(-800)}`));
      this.cola.push({ok, mal});
      this._datos(Buffer.alloc(0));
    });
  }

  /** Manda un tramo y espera su MP4, que se escribe en `destino`. */
  tramo(t, destino) {
    return new Promise((ok, mal) => {
      if (this.cerrada) return mal(new Error(`${this.nombre}: cerrado`));
      this.esperando = {ok, mal, destino, bytes: -1, escritos: 0, flujo: null};
      this.hijo.stdin.write(`${JSON.stringify({id: t.id, desde: t.desde, hasta: t.hasta, ...(t.fotogramas ? {fotogramas: t.fotogramas} : {}), ...(t.audio ? {audio: true} : {})})}\n`);
    });
  }

  _datos(d) {
    if (d.length) this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const e = this.esperando;
      if (e && e.bytes >= 0) {
        // dentro de los bytes de un MP4
        const n = Math.min(e.bytes - e.escritos, this.buf.length);
        if (n > 0) {
          e.flujo.write(this.buf.subarray(0, n));
          e.escritos += n;
          this.buf = this.buf.subarray(n);
        }
        if (e.escritos < e.bytes) return;
        this.esperando = null;
        e.flujo.end(() => e.ok(e.cabecera));
        continue;
      }
      const fin = this.buf.indexOf(10);
      if (fin < 0) return;
      const linea = this.buf.subarray(0, fin).toString('utf8');
      this.buf = this.buf.subarray(fin + 1);
      const i = linea.indexOf(MARCA);
      if (i < 0) continue; // ruido
      const cab = JSON.parse(linea.slice(i + MARCA.length));
      if (cab.listo || !e) {
        const c = this.cola.shift();
        if (c) c.ok(cab);
        continue;
      }
      if (cab.error) {
        this.esperando = null;
        e.mal(new Error(`${this.nombre}: ${cab.error.split('\n').slice(0, 4).join(' | ')}`));
        continue;
      }
      e.cabecera = cab;
      e.bytes = cab.bytes;
      e.flujo = createWriteStream(e.destino);
    }
  }

  cerrar() {
    try {
      this.hijo.stdin.end();
    } catch {
      /* ya cerrado */
    }
    setTimeout(() => this.hijo.kill('SIGTERM'), 5000).unref();
  }
}

/** Ejecuta y devuelve {codigo, salida}; con `entrada` (Buffer, cadena o flujo) por la entrada estándar. */
export const ejecutar = (bin, args, {entrada, env, tiempo = 0} = {}) =>
  new Promise((ok) => {
    const p = spawn(bin, args, {env: env ?? process.env, stdio: ['pipe', 'pipe', 'pipe']});
    let salida = '';
    p.stdout.on('data', (d) => (salida += d));
    p.stderr.on('data', (d) => (salida += d));
    const reloj = tiempo ? setTimeout(() => p.kill('SIGKILL'), tiempo * 1000) : null;
    p.on('error', (e) => ok({codigo: -1, salida: String(e)}));
    p.on('close', (codigo) => {
      if (reloj) clearTimeout(reloj);
      ok({codigo, salida});
    });
    if (entrada?.pipe) entrada.pipe(p.stdin);
    else p.stdin.end(entrada ?? '');
  });

/** Lo común: estado, velocidad medida, y el reparto de tramos. */
class Trabajador {
  constructor(nombre, tipo) {
    this.nombre = nombre;
    this.tipo = tipo;
    this.con = null;
    this.listo_s = null;
    this.tramos = 0;
    this.fotogramas = 0;
    this.segundos = 0;
    this.retirado = null;
    this.t0 = Date.now();
  }
  get fps() {
    return this.segundos > 0 ? this.fotogramas / this.segundos : null;
  }
  async arrancarRunner(hijo) {
    this.con = new Conexion(hijo, this.nombre);
    const listo = await this.con.siguiente();
    this.listo_s = (Date.now() - this.t0) / 1000;
    this.hilos = listo.hilos;
    return listo;
  }
  async tramo(t, destino) {
    const tmp = `${destino}.${this.nombre}.tmp`;
    const t1 = Date.now();
    await this.con.tramo(t, tmp);
    const s = (Date.now() - t1) / 1000;
    this.tramos++;
    this.fotogramas += t.audio ? 0 : t.fotogramas?.length ?? t.hasta - t.desde + 1;
    this.segundos += s;
    return {tmp, s};
  }
  async cerrar() {
    this.con?.cerrar();
  }
}

/** Este PC: el programa en local, sobre el bundle tal cual. */
export class Local extends Trabajador {
  constructor(o) {
    super(o.nombre ?? 'local', 'local');
    this.o = o; // {runner, dir, opciones}
  }
  async preparar() {
    const hijo = spawn(process.execPath, [this.o.runner, '--dir', this.o.dir, '--opciones', this.o.opciones], {stdio: ['pipe', 'pipe', 'pipe']});
    return this.arrancarRunner(hijo);
  }
}

/** Guion de instalación del programa del trabajador (node_modules de @remotion/renderer + Chrome).
 *  Si a Chrome le faltan bibliotecas del sistema: con `conApt` (VM de Colab, root) se instalan con apt; si no (un PC
 *  ajeno), se bajan los .deb sin permisos de administrador y se desempaquetan en <dir>/libs (nada fuera de <dir>). */
export const guionInstalar = (dir, conApt) => `set -e
mkdir -p ${dir} && cd ${dir}
[ -f package.json ] || echo '{"name":"claqueta-render-trabajador","private":true,"type":"module"}' > package.json
if [ ! -d node_modules/@remotion/renderer ] || ! grep -q '"version": "${VERSION_REMOTION}"' node_modules/@remotion/renderer/package.json; then
  npm install --no-audit --no-fund --loglevel=error @remotion/renderer@${VERSION_REMOTION} >/dev/null
fi
node --input-type=module -e "const r = await import('@remotion/renderer'); await r.ensureBrowser();" >/dev/null
B=$(find node_modules/.remotion -name chrome-headless-shell -type f 2>/dev/null | head -1)
export LD_LIBRARY_PATH=${dir}/libs/raiz/usr/lib/x86_64-linux-gnu
FALTAN=$(ldd "$B" 2>/dev/null | grep 'not found' | awk '{print $1}' | tr '\n' ' ')
if [ -n "$FALTAN" ]; then
  PAQ=""
  for l in $FALTAN; do
    case "$l" in
      libnspr4*) p=libnspr4;; libnss3*|libnssutil3*|libsmime3*) p=libnss3;; libatk-1*) p=libatk1.0-0t64;;
      libatk-bridge*) p=libatk-bridge2.0-0t64;; libcups*) p=libcups2t64;; libxkbcommon*) p=libxkbcommon0;;
      libXcomposite*) p=libxcomposite1;; libXdamage*) p=libxdamage1;; libXfixes*) p=libxfixes3;; libXrandr*) p=libxrandr2;;
      libgbm*) p=libgbm1;; libasound*) p=libasound2t64;; libpango-1*) p=libpango-1.0-0;; libcairo*) p=libcairo2;;
      libdrm*) p=libdrm2;; libdbus-1*) p=libdbus-1-3;; libatspi*) p=libatspi2.0-0t64;; *) p="";;
    esac
    PAQ="$PAQ $p"
  done
  ${conApt
    ? 'export DEBIAN_FRONTEND=noninteractive; (apt-get update -qq && apt-get install -y -qq $PAQ) >/dev/null 2>&1 || true'
    : 'mkdir -p libs/debs libs/raiz && (cd libs/debs && apt-get download $PAQ >/dev/null 2>&1) && for f in libs/debs/*.deb; do dpkg -x "$f" libs/raiz; done; rm -rf libs/debs'}
  FALTAN=$(ldd "$B" 2>/dev/null | grep 'not found' | awk '{print $1}' | tr '\n' ' ')
  [ -z "$FALTAN" ] || { echo "A Chrome le siguen faltando bibliotecas: $FALTAN" >&2; exit 3; }
fi
echo instalado
`;

/** Otro PC por SSH (Linux, o Windows con WSL: «prefijo» = ["wsl", "-d", "Ubuntu-24.04", "--"]). */
export class Ssh extends Trabajador {
  constructor(m, o) {
    super(m.nombre, 'ssh');
    this.m = m;
    this.o = o; // {envio, runner, trabajo, opciones (objeto)}
    this.dir = m.dir ?? '~/claqueta';
    this.rt = `${this.dir}/render-trabajador`;
    // Carpeta por vídeo que se queda entre renders: rsync solo manda lo que ha cambiado (las de más de 3 días se borran).
    this.job = `${this.dir}/render/${o.video ?? o.trabajo}`;
  }
  ssh(...args) {
    return ['-T', '-o', 'BatchMode=yes', '-o', 'LogLevel=ERROR', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', ...this.m.ssh.map(casa), ...(this.m.prefijo ?? []), ...args];
  }
  rsyncArgs() {
    const destino = this.m.ssh[this.m.ssh.length - 1];
    const opciones = this.m.ssh.slice(0, -1).map(casa);
    const rsh = ['ssh', '-o', 'BatchMode=yes', '-o', 'LogLevel=ERROR', ...opciones].join(' ');
    const pre = (this.m.prefijo ?? []).join(' ');
    return {destino, rsh, ruta: pre ? `${pre} rsync` : 'rsync'};
  }
  async rsync(origen, destino, extra = []) {
    const r = this.rsyncArgs();
    const x = await ejecutar('rsync', ['-a', '-L', '--mkpath', '-e', r.rsh, `--rsync-path=${r.ruta}`, ...extra, origen, `${r.destino}:${destino}`]);
    if (x.codigo !== 0) throw new Error(`${this.nombre}: rsync: ${x.salida.trim().split('\n').slice(-3).join(' | ')}`);
  }
  async bash(guion, tiempo = 900) {
    // El guion va como fichero: ni PowerShell ni la shell remota tocan las comillas.
    const r = await ejecutar('ssh', this.ssh('bash', '-l', '-s'), {entrada: guion, tiempo});
    if (r.codigo !== 0) throw new Error(`${this.nombre}: ${r.salida.trim().split('\n').slice(-4).join(' | ')}`);
    return r.salida;
  }
  async preparar() {
    await Promise.all([
      this.bash(`${guionInstalar(this.rt, false)}\nfind ${this.dir}/render -mindepth 1 -maxdepth 1 -type d -mtime +3 -exec rm -rf {} + 2>/dev/null || true\n`),
      this.rsync(`${this.o.envio}/`, `${this.job}/`, ['--delete']),
    ]);
    await this.rsync(this.o.runner, `${this.rt}/claqueta-render-trabajador.mjs`);
    await this.bash(`cat > ${this.job}/opciones.json <<'FIN'\n${JSON.stringify(this.o.opciones)}\nFIN\n`);
    const libs = `LD_LIBRARY_PATH=${this.rt}/libs/raiz/usr/lib/x86_64-linux-gnu`;
    const hijo = spawn('ssh', this.ssh('env', libs, 'node', `${this.rt}/claqueta-render-trabajador.mjs`, '--dir', this.job), {stdio: ['pipe', 'pipe', 'pipe']});
    return this.arrancarRunner(hijo);
  }
  async cerrar() {
    await super.cerrar();
    // La carpeta se queda para el próximo render de este vídeo (se borra a los 3 días sin uso).
    if (!this.o.video) {
      await new Promise((ok) => setTimeout(ok, 1500));
      await this.bash(`rm -rf ${this.job}`, 60).catch(() => undefined);
    }
  }
}

/** El CLI de Colab (google-colab-cli), con las credenciales de ~/claqueta/.colab. */
export class Colab {
  constructor(c = {}) {
    this.cli = casa(c.cli ?? '~/claqueta/herramientas/bin/colab');
    this.cred = casa(c.credenciales ?? '~/claqueta/.colab/credenciales.json');
    this.sesiones = casa(c.sesiones ?? '~/claqueta/.colab/sesiones.json');
    this.clave = casa(c.clave_ssh ?? '~/claqueta/.colab/id_ed25519');
    this.env = {...process.env, ...(existsSync(this.cred) ? {GOOGLE_APPLICATION_CREDENTIALS: this.cred} : {})};
  }
  get disponible() {
    return existsSync(this.cli);
  }
  args(...a) {
    return [...(existsSync(this.cred) ? ['--auth', 'adc'] : []), '--config', this.sesiones, ...a];
  }
  run(a, o = {}) {
    return ejecutar(this.cli, this.args(...a), {env: this.env, ...o});
  }
  spawn(a) {
    return spawn(this.cli, this.args(...a), {env: this.env, stdio: ['pipe', 'pipe', 'pipe']});
  }
  async usage() {
    const r = await this.run(['usage'], {tiempo: 60});
    const n = (re) => Number(re.exec(r.salida)?.[1] ?? NaN);
    return {saldo: n(/balance:\s*([\d.]+)/), ritmo: n(/rate:\s*([\d.]+)/), asignaciones: n(/assignments:\s*(\d+)/)};
  }
  async parar(nombre) {
    return this.run(['stop', '-s', nombre], {tiempo: 90});
  }
  /** Las sesiones que este PC tiene anotadas (sesiones.json del CLI). */
  sesionesAnotadas() {
    try {
      return JSON.parse(readFileSync(this.sesiones, 'utf8'));
    } catch {
      return {};
    }
  }
  /** ¿Hay una VM con ese nombre, de la forma pedida, que responde? (--force: corta un SSH colgado de un render
   *  anterior; nadie más la usa, eso lo garantiza el fichero .ocupada). Si Colab la recicló, el CLI la olvida y da no. */
  async viva(nombre, highMem) {
    const s = this.sesionesAnotadas()[nombre];
    if (!s) return false;
    if (highMem !== undefined && (s.machine_shape === 'HIGH_RAM') !== !!highMem) return false;
    const r = await this.run(['ssh', '-s', nombre, '-i', this.clave, '--force', '--', 'echo vm-viva'], {tiempo: 60});
    return /vm-viva/.test(r.salida);
  }
}

/** Las subidas a Colab comparten la línea de subida de casa: de una en una, la primera VM empieza antes
 *  (en paralelo acabarían todas a la vez, y tarde). */
let turnoSubida = Promise.resolve();
const enTurno = (f) => {
  const r = turnoSubida.then(f, f);
  turnoSubida = r.catch(() => undefined);
  return r;
};

/** Una VM de Colab (CPU high-mem por defecto).
 *  Caliente (por defecto): si ya hay una VM con ese nombre y responde, se reutiliza (Remotion y Chrome ya instalados,
 *  y en su caché los medios de renders anteriores: solo se sube lo nuevo); al acabar no se apaga, se anota su último
 *  uso y claqueta-colab-calientes la apaga tras 45 min sin trabajo. Si Colab la ha reciclado (o no responde), se
 *  crea otra. Fría (--vm-fria): se crea y se suelta en cada render, como antes. */
export class VmColab extends Trabajador {
  constructor(nombre, colab, o) {
    super(nombre, 'colab');
    this.colab = colab;
    this.o = o; // {envio, manifiesto, runner, opciones, highMem, gpu, caliente, haceFalta, para}
    this.creada = false;
  }
  sshArgs(cmd) {
    return ['ssh', '-s', this.nombre, '-i', this.colab.clave, '--', cmd];
  }
  run(cmd, o) {
    return this.colab.run(this.sshArgs(cmd), o);
  }
  /** Crea la VM (o reutiliza la caliente) e instala Remotion + Chrome. Devuelve si se reutilizó. */
  async encender() {
    if (!ocupar(this.nombre, this.o.para ?? 'render')) throw new Error(`${this.nombre}: la está usando otro render (${ocupadaPor(this.nombre)?.para ?? '?'})`);
    this.ocupada = true;
    this.reusada = false;
    if (this.o.caliente !== false && (await this.colab.viva(this.nombre, this.o.highMem))) this.reusada = true;
    else {
      await this.colab.parar(this.nombre).catch(() => undefined); // la que hubiera (reciclada o rota) se suelta
      const a = ['new', '-s', this.nombre, ...(this.o.highMem ? ['--high-mem'] : []), ...(this.o.gpu ? ['--gpu', this.o.gpu] : [])];
      const r = await this.colab.run(a, {tiempo: 300});
      if (!/READY/.test(r.salida)) throw new Error(`${this.nombre}: colab new: ${r.salida.trim().split('\n').slice(-2).join(' | ')}`);
    }
    this.creada = true;
    this.creada_en ??= Date.now();
    if (this.o.caliente !== false) anotarUso(this.nombre, {high_mem: !!this.o.highMem});
    // Instalar (Remotion + Chrome, ~20 s; en una VM caliente solo comprueba). Por SSH: `colab exec` pierde la
    // conexión en esperas largas. Un reintento si la instalación falla (npm o apt a veces fallan a la primera).
    let ri = {salida: ''};
    for (let intento = 1; intento <= 2 && !/instalado/.test(ri.salida); intento++)
      ri = await this.run('bash -s', {entrada: guionInstalar('/content/claqueta/rt', true), tiempo: 900});
    if (!/instalado/.test(ri.salida)) throw new Error(`${this.nombre}: instalación: ${ri.salida.trim().split('\n').slice(-4).join(' | ')}`);
    return this.reusada;
  }
  /** Sube a la caché de la VM lo que le falta de `base` (manifiesto: Map ruta → {c, b}). Devuelve {ficheros, bytes}. */
  async subirCache(base, man, {limite = 40e9} = {}) {
    const ri = await this.run(`mkdir -p ${CACHE_VM} && cat ${CACHE_VM}/indice.json 2>/dev/null; echo; echo fin-indice`, {tiempo: 120});
    if (!/fin-indice/.test(ri.salida)) throw new Error(`${this.nombre}: no se pudo leer la caché: ${ri.salida.slice(-300)}`);
    let remoto = {};
    for (const l of ri.salida.split('\n'))
      if (l.startsWith('{'))
        try {
          remoto = JSON.parse(l);
        } catch {
          /* índice roto: se sube todo */
        }
    const subir = faltan(man, remoto);
    const bytes = subir.reduce((n, r) => n + man.get(r).b, 0);
    const borrar = sobran(man, remoto, limite);
    if (borrar.length) await this.run(`cd ${CACHE_VM} && xargs -d '\\n' rm -f`, {entrada: borrar.join('\n') + '\n', tiempo: 300});
    if (subir.length) {
      const lista = join(tmpdir(), `claqueta-subir-${this.nombre}-${process.pid}.txt`);
      writeFileSync(lista, subir.join('\n') + '\n');
      // Sin comprimir: casi todo es vídeo y audio ya comprimidos (gzip solo gastaría CPU).
      const tar = spawn('tar', ['-C', base, '-chf', '-', '-T', lista], {stdio: ['ignore', 'pipe', 'inherit']});
      const rs = await this.run(`tar -xf - -C ${CACHE_VM} && echo subido`, {entrada: tar.stdout, tiempo: 7200});
      rmSync(lista, {force: true});
      if (!/subido/.test(rs.salida)) throw new Error(`${this.nombre}: subida: ${rs.salida.trim().split('\n').slice(-3).join(' | ')}`);
    }
    const ix = await this.run(`cat > ${CACHE_VM}/indice.json`, {entrada: JSON.stringify(indiceNuevo(man, remoto, subir, borrar)), tiempo: 120});
    if (ix.codigo !== 0) throw new Error(`${this.nombre}: índice de la caché: ${ix.salida.slice(-300)}`);
    return {ficheros: subir.length, bytes};
  }
  async preparar() {
    try {
      await this._preparar();
    } catch (e) {
      if (!this.reusada || this.con?.cerrada === false || /ya no hace falta/.test(e.message)) throw e;
      // La VM caliente respondía pero algo falló después (reciclada a medias, disco lleno…): otra nueva, una vez.
      log(`${this.nombre}: la VM caliente falló (${e.message.slice(0, 160)}); creo otra`);
      await this.colab.parar(this.nombre).catch(() => undefined);
      this.o = {...this.o, caliente: false};
      try {
        await this._preparar();
      } finally {
        this.o = {...this.o, caliente: true};
      }
    }
    return this.listo;
  }
  async _preparar() {
    await this.encender();
    let t = Date.now();
    // La subida, en su turno (comparten la línea de casa). Con la caché casi siempre es poco o nada.
    const subir = enTurno(async () => {
      // Si mientras esperaba turno los demás ya se han repartido todo, no merece la pena subir.
      if (this.o.haceFalta && !this.o.haceFalta()) throw new Error('ya no hace falta (los demás tienen todos los tramos)');
      t = Date.now();
      return this.subirCache(this.o.envio, this.o.manifiesto);
    });
    const sub = await subir;
    this.subida_s = (Date.now() - t) / 1000;
    this.subida = sub;
    const runner = readFileSync(this.o.runner, 'utf8');
    const ro = await this.run('cat > /content/claqueta/rt/claqueta-render-trabajador.mjs', {entrada: runner, tiempo: 120});
    if (ro.codigo !== 0) throw new Error(`${this.nombre}: no se pudo copiar el programa: ${ro.salida.slice(-300)}`);
    const op = await this.run(`cat > ${CACHE_VM}/opciones.json`, {entrada: JSON.stringify(this.o.opciones), tiempo: 120});
    if (op.codigo !== 0) throw new Error(`${this.nombre}: opciones: ${op.salida.slice(-300)}`);
    const hijo = this.colab.spawn(this.sshArgs(`node /content/claqueta/rt/claqueta-render-trabajador.mjs --dir ${CACHE_VM}`));
    this.listo = await this.arrancarRunner(hijo);
  }
  /** Colab ha reciclado la VM a mitad de render: se suelta y se monta otra (con la caché vacía). */
  async revivir() {
    this.con?.cerrar();
    await this.colab.parar(this.nombre).catch(() => undefined);
    this.reusada = false;
    this.o = {...this.o, caliente: false};
    try {
      await this._preparar();
    } finally {
      this.o = {...this.o, caliente: true};
    }
  }
  async cerrar() {
    await super.cerrar();
    if (this.creada) {
      this.minutos = (Date.now() - (this.creada_en ?? this.t0)) / 60000;
      if (this.o.caliente !== false && !(this.retirado && !/ya no hace falta/.test(this.retirado))) anotarUso(this.nombre, {});
      else {
        await this.colab.parar(this.nombre);
        anotarUso(this.nombre, null);
      }
      this.creada = false;
    }
    if (this.ocupada) soltar(this.nombre);
    this.ocupada = false;
  }
}

export const anotar = log;
export {spawnSync, rmSync, renameSync, join};
