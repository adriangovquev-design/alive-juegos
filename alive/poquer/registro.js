// A'LIVE · Registro de actividad (Adrián 14-dic 12:54): todo lo que pasa en la app, para revisar que funciona y corregir fallos.
// - Se guarda primero en el móvil (cola en localStorage, hasta 800 apuntes por apartado, ~250 KB); si no hay internet, espera.
// - Sostenible (Adrián 13:23): topes en el móvil, un mismo aviso repetido se apunta como mucho 5 veces por minuto,
//   y si el móvil no tiene sitio se queda con los 100 más recientes sin romper nada de la app.
// - Cuando hay conexión se manda al servidor de juegos (/api/alive/registro), que lo guarda; una tarea diaria lo copia a Drive (privado)
//   y en GitHub solo deja resúmenes por día (Adrián 14:11: «Solo en Drive»).
// - Nunca se apuntan PIN, fichas de sesión ni textos escritos por la persona: solo pantallas, acciones, errores, conexión y rendimiento.
const MAX = 800, MAX_BYTES = 200000, LOTE_BYTES = 48000, VERSION = '0.1-20261214', SERVIDOR = 'https://alive-juegos.onrender.com';
// Revisión ChatGPT 13:58 (R1): el móvil SOLO borra los apuntes que el servidor confirma por ID (después de guardarlos de verdad);
// lotes por tamaño, reintentos con espera creciente, topes en bytes y un contador de perdidos que se guarda y se manda.
// Privacidad: solo códigos técnicos (pantalla, acción, error resumido, conexión, rendimiento); nada de texto escrito, pilas
// ni navegador completo (solo tipo de plataforma). El usuario lo decide el servidor con la sesión, no el móvil.
let CLAVE = 'alive-registro-cola', ambito = 'poquer';
let cola = [], perdidos = 0;
const cargar = () => { try { cola = JSON.parse(localStorage.getItem(CLAVE) || '[]'); if (!Array.isArray(cola)) cola = []; perdidos = +localStorage.getItem(CLAVE + '-perdidos') || 0; } catch { cola = []; } };
let base = '', enviando = false, espera = 0, proximo = 0;
const sesion = Math.random().toString(36).slice(2, 10);
const perder = n => { if (!n) return; perdidos += n; try { localStorage.setItem(CLAVE + '-perdidos', String(perdidos)); } catch {} };
const guardar = () => {
  if (cola.length > MAX) perder(cola.splice(0, cola.length - MAX).length);
  let txt = JSON.stringify(cola); while (txt.length > MAX_BYTES && cola.length > 20) { perder(cola.splice(0, Math.ceil(cola.length / 5)).length); txt = JSON.stringify(cola); }
  try { localStorage.setItem(CLAVE, txt); } catch { perder(Math.max(0, cola.length - 100)); cola = cola.slice(-100); try { localStorage.setItem(CLAVE, JSON.stringify(cola)); } catch {} }
};
const repes = new Map(); // freno de avisos repetidos (bucles de error)
const CAMPOS = /^(a|ruta|estado|code|type|game|nivel|importe|accion|ms|que|archivo|linea|col|msg|pantalla|plataforma|memoria|nucleos|suelto|idioma|h|n|ok|sala|e|to|version|metodo|error|origen|tamano)$/;
const resumen = v => String(v).replace(/(["'«“]).*?(["'»”])/g, '…').replace(/https?:\/\/\S+/g, '[url]').replace(/\d{4,}/g, '#').slice(0, 120);
const limpio = v => { // lista cerrada de campos; valores cortos; nada de objetos anidados
  const o = {}; if (!v || typeof v !== 'object') return o;
  for (const [k, x] of Object.entries(v).slice(0, 16)) { if (!CAMPOS.test(k)) continue; if (typeof x === 'number' || typeof x === 'boolean') o[k] = x; else if (typeof x === 'string') o[k] = resumen(x); }
  return o;
};
const plataforma = () => { const u = navigator.userAgent; return /iPhone|iPad/.test(u) ? 'ios' : /Android/.test(u) ? 'android' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : /Linux/.test(u) ? 'linux' : 'otra'; };
export function cambiarUsuario() {} // el usuario lo pone el servidor a partir de la sesión
// Revisión ChatGPT R1/R5 (14-dic): identidad separada de la cola. Cada apunte guarda en «q» quién tenía la sesión al apuntarlo
// ('' = sin sesión); solo se manda con la ficha de esa misma persona, y los de sin sesión van sin ficha (servidor: «anonimo»).
const leerSesion = () => { try { const s = JSON.parse(localStorage.getItem('alive-juegos-sesion') || 'null'); return s && typeof s.ficha === 'string' ? s.ficha : ''; } catch { return ''; } };
const usuarioDe = f => (f ? String(f).split('.')[0] : '');
export function registrar(tipo, datos) {
  const firma = tipo + '|' + (datos && (datos.msg || datos.que || datos.code || '')), ahora = Date.now(), r = repes.get(firma) || { n: 0, t: ahora };
  if (ahora - r.t > 60000) { r.n = 0; r.t = ahora; } r.n++; repes.set(firma, r); if (repes.size > 200) repes.clear();
  if (r.n > 5 && /error|lento|excepcion|sin_conexion|sin_traducir/.test(tipo)) return;
  cola.push({ a: ambito, id: sesion + '.' + ahora.toString(36) + Math.random().toString(36).slice(2, 6), t: ahora, s: sesion, v: VERSION, tipo: String(tipo).replace(/[^a-z_]/g, '').slice(0, 30), d: limpio(datos), red: navigator.onLine ? 1 : 0, q: usuarioDe(leerSesion()) });
  guardar();
}
// Lote de una sola persona (q), por tamaño; «q» no se manda (el servidor decide quién es por la ficha).
function lote(q) { const l = []; let n = 30; for (const a of cola) { if ((a.q || '') !== q) continue; const { q: _, ...b } = a; const t = JSON.stringify(b).length + 1; if (n + t > LOTE_BYTES || l.length >= 200) break; l.push(b); n += t; } return l; }
const atras = () => { espera = Math.min(espera ? espera * 2 : 5000, 300000); proximo = Date.now() + espera; };
// Contador de perdidos: se toma el número, se pone a 0 y se guarda ANTES de apuntarlo; si al apuntarlo se recorta la cola,
// esos nuevos perdidos se suman al contador (ya a 0) y no se borran.
function emitirPerdidos() {
  if (!perdidos) return;
  const n = perdidos; perdidos = 0; try { localStorage.setItem(CLAVE + '-perdidos', '0'); } catch {}
  registrar('perdidos', { n });
}
// Manda un lote de la persona q (con su ficha) o de sin sesión (q === '', sin ficha). true = todo el lote resuelto.
async function mandar(q, f, salida) {
  const l = lote(q); if (!l.length) return true;
  const cab = { 'content-type': 'text/plain' }; if (q && f) cab.authorization = 'Bearer ' + f;
  const r = await fetch(base + '/api/alive/registro', { method: 'POST', headers: cab, body: JSON.stringify({ apuntes: l }), keepalive: !!salida });
  if (!r.ok) throw new Error('HTTP ' + r.status); // 503, 429…: nada confirmado, no se borra nada
  const d = await r.json();
  if (!d || !Array.isArray(d.ack)) throw new Error('protocolo'); // sin «ack»: no se borra nada
  const arr = x => (Array.isArray(x) ? x : []);
  const mios = new Set(l.map(a => a.id)), ack = new Set(arr(d.ack)), malos = new Set(arr(d.rechazados).concat(arr(d.descartados)).filter(id => mios.has(id) && !ack.has(id)));
  // Solo se borran los ID que el servidor nombra (guardados, inválidos o sin sitio); los inválidos y sin sitio cuentan como perdidos.
  const quitar = new Set([...ack, ...malos].filter(id => mios.has(id)));
  cola = cola.filter(a => !quitar.has(a.id)); perder(malos.size); guardar();
  return quitar.size === l.length;
}
export async function enviar(salida = false) {
  if (!base || !navigator.onLine || enviando || Date.now() < proximo) return;
  emitirPerdidos(); // también con la cola vacía (solo con servidor y conexión, y respetando la espera: no da vueltas)
  if (!cola.length) return;
  enviando = true;
  const f = leerSesion(), yo = usuarioDe(f); let completo = true;
  try {
    // Primero los de la persona con sesión ahora; después los de sin sesión. Los de otra persona esperan a su sesión.
    for (const q of yo ? [yo, ''] : ['']) if (!(await mandar(q, f, salida))) completo = false;
    if (completo) { espera = 0; proximo = 0; } else atras(); // confirmación parcial: lo no confirmado se reintenta más tarde
    if (completo && cola.some(a => (a.q || '') === yo || !a.q)) setTimeout(enviar, 500);
  } catch { atras(); } // sin conexión, fetch roto, 503/429 o respuesta sin «ack»: no se borra nada
  finally { enviando = false; }
}
// ambito: qué parte de la app apunta (app, poquer, calma, rutinas, fisico, juegos); cada una con su cola en el móvil.
export function iniciarRegistro(servidor, quien, donde = 'poquer') {
  ambito = String(donde).slice(0, 20); CLAVE = 'alive-registro-cola' + (ambito === 'poquer' ? '' : '-' + ambito); cargar();
  base = String(servidor || SERVIDOR).replace(/\/$/, '');
  registrar('abre', { pantalla: innerWidth + 'x' + innerHeight, plataforma: plataforma(), memoria: navigator.deviceMemory || 0, nucleos: navigator.hardwareConcurrency || 0, suelto: window.parent === window, idioma: String(navigator.language || '').slice(0, 5) });
  addEventListener('error', e => registrar('error', { msg: e.message, archivo: (e.filename || '').split('/').pop().split('?')[0], linea: e.lineno, col: e.colno }));
  addEventListener('unhandledrejection', e => registrar('error_promesa', { msg: e.reason && (e.reason.name || 'Error') + ': ' + (e.reason.message || '') }));
  addEventListener('hashchange', () => registrar('pantalla', { a: (location.hash.slice(1) || 'portada').split(/[/?]/)[0] }));
  addEventListener('online', () => { registrar('conexion', { estado: 'online' }); proximo = 0; enviar(); });
  addEventListener('offline', () => registrar('conexion', { estado: 'offline' }));
  document.addEventListener('visibilitychange', () => { registrar('visible', { estado: document.visibilityState }); if (document.visibilityState === 'hidden') enviar(true); }); // sin sendBeacon (iba sin ficha): fetch normal con keepalive
  try { new PerformanceObserver(l => { for (const x of l.getEntries()) if (x.duration > 200) registrar('lento', { ms: Math.round(x.duration), que: x.name }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  setInterval(enviar, 20000); setTimeout(enviar, 3000);
}
