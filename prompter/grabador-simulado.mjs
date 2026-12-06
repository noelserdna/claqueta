#!/usr/bin/env node
// Grabador simulado: habla el mismo protocolo que el real (docs/CONTRATO.md §4)
// pero no captura nada. Crea ficheros .mov vacíos y un voz.wav en silencio.
// Para probar fallos: CLAQUETA_SIM_ERROR=permiso_micro (u otro código) hace que «preparar» falle.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const emitir = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const FALLO = process.env.CLAQUETA_SIM_ERROR || null;
// CLAQUETA_SIM_MUDO=1: el micro no da señal (silencio digital), para ver el aviso del medidor.
// CLAQUETA_SIM_MUDO=bajo: ruido de fondo de −70 dBFS (avisa solo al grabar).
const MUDO = process.env.CLAQUETA_SIM_MUDO || null;
const JPEG = fs.readFileSync(new URL('./miniatura-simulada.jpg', import.meta.url)).toString('base64');
let miniatura = null;

let fps = 30;
let preparado = null;
let nivel = null;
let grabacion = null;

function relojISO(d = new Date()) {
  const p = (n, l = 2) => String(Math.abs(n)).padStart(l, '0');
  const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${o < 0 ? '-' : '+'}${p(Math.floor(Math.abs(o) / 60))}:${p(Math.abs(o) % 60)}`;
}

function wavSilencio(fichero, segundos) {
  const hz = 48000, bytes = 3;
  const datos = Math.round(Math.min(segundos, 600) * hz) * bytes;
  const c = Buffer.alloc(44);
  c.write('RIFF', 0); c.writeUInt32LE(36 + datos, 4); c.write('WAVE', 8);
  c.write('fmt ', 12); c.writeUInt32LE(16, 16); c.writeUInt16LE(1, 20); c.writeUInt16LE(1, 22);
  c.writeUInt32LE(hz, 24); c.writeUInt32LE(hz * bytes, 28); c.writeUInt16LE(bytes, 32); c.writeUInt16LE(24, 34);
  c.write('data', 36); c.writeUInt32LE(datos, 40);
  fs.writeFileSync(fichero, Buffer.concat([c, Buffer.alloc(datos)]));
}

function parar() {
  if (!grabacion) return;
  const g = grabacion;
  grabacion = null;
  const dur = Math.round((Date.now() - g.t0)) / 1000;
  const fotogramas = Math.round(dur * fps);
  const pistas = {};
  if (g.pistas.includes('camara')) pistas.camara = { fichero: 'camara.mov', inicio_s: 0, fps, ancho: 1920, alto: 1080, fotogramas, perdidos: 0 };
  if (g.pistas.includes('pantalla')) pistas.pantalla = { fichero: 'pantalla.mov', inicio_s: 0.012, fps, ancho: 1920, alto: 1080, fotogramas, perdidos: 0, ventana: preparado?.ventana?.titulo ?? 'Ventana simulada' };
  // Relleno para que los clips simulados tengan tamaño (no son vídeo de verdad).
  for (const p of g.pistas) if (p !== 'voz') fs.writeFileSync(path.join(g.dir, `${p}.mov`), Buffer.alloc(150_000));
  if (g.pistas.includes('voz')) {
    wavSilencio(path.join(g.dir, 'voz.wav'), dur);
    pistas.voz = { fichero: 'voz.wav', inicio_s: 0.004, hz: 48000 };
  }
  emitir({ ev: 'parado', duracion_s: dur, pistas });
}

const CAMARAS = [{ id: 'sim-cam-1', nombre: 'Cámara simulada', defecto: true }];
const MICROS = [{ id: 'sim-mic-1', nombre: 'Micrófono simulado', defecto: true }];
const VENTANAS = [
  { id: 1001, app: 'Terminal', titulo: 'zsh — simulada', ancho: 1920, alto: 1080 },
  { id: 1002, app: 'Code', titulo: 'proyecto — simulada', ancho: 1920, alto: 1080 },
];

function orden(o) {
  switch (o.cmd) {
    case 'dispositivos': return emitir({ ev: 'dispositivos', camaras: CAMARAS, micros: MICROS });
    case 'ventanas': return emitir({ ev: 'ventanas', ventanas: VENTANAS });
    case 'preparar':
      if (FALLO) return emitir({ ev: 'error', codigo: FALLO, mensaje: `fallo simulado (${FALLO})` });
      fps = o.fps || 30;
      preparado = {
        camara: CAMARAS.find((c) => c.id === o.camara) ?? null,
        micro: MICROS.find((m) => m.id === o.micro) ?? null,
        ventana: VENTANAS.find((v) => v.id === o.ventana) ?? null,
      };
      setTimeout(() => emitir({ ev: 'preparado', ...preparado }), 80);
      nivel ??= setInterval(() => {
        const base = MUDO === 'bajo' ? -74 : grabacion ? -20 : -42;
        const db = MUDO === '1' ? -120 : Math.round((base + Math.sin(Date.now() / 300) * (MUDO ? 3 : 8) + Math.random() * 6) * 10) / 10;
        // De vez en cuando un golpe por encima de −6 dBFS, para ver la zona roja y el pico retenido.
        const pico = MUDO === '1' ? -120 : MUDO ? db + 6 : Math.min(-0.5, Math.round((db + 9 + (Math.random() < 0.04 ? 14 : Math.random() * 4)) * 10) / 10);
        emitir({ ev: 'nivel', db, pico });
      }, 55);
      return;
    case 'grabar':
      if (grabacion) return emitir({ ev: 'error', codigo: 'interno', mensaje: 'ya se está grabando' });
      try {
        fs.mkdirSync(o.dir, { recursive: true });
        for (const p of o.pistas ?? []) if (p !== 'voz') fs.writeFileSync(path.join(o.dir, `${p}.mov`), '');
      } catch (e) {
        return emitir({ ev: 'error', codigo: 'disco', mensaje: e.message });
      }
      grabacion = { dir: o.dir, pistas: o.pistas ?? [], t0: Date.now() };
      return emitir({ ev: 'grabando', inicio_reloj: relojISO() });
    case 'parar': return parar();
    case 'miniatura': {
      const f = Math.min(Math.max(Number(o.fps) || 0, 0), 15);
      clearInterval(miniatura);
      miniatura = f > 0 ? setInterval(() => { if (preparado?.camara) emitir({ ev: 'miniatura', jpeg: JPEG }); }, 1000 / f) : null;
      return;
    }
    case 'salir': parar(); return process.exit(0);
    default: return emitir({ ev: 'error', codigo: 'interno', mensaje: `orden desconocida: ${o.cmd}` });
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (l) => {
  if (!l.trim()) return;
  try { orden(JSON.parse(l)); } catch (e) { emitir({ ev: 'error', codigo: 'interno', mensaje: `línea no válida: ${e.message}` }); }
});
rl.on('close', () => { parar(); process.exit(0); });
process.stderr.write('claqueta-grabador SIMULADO: no se captura nada\n');
emitir({ ev: 'listo', version: '0.2.0-simulado' });
