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
export function registrar(tipo, datos) {
  const firma = tipo + '|' + (datos && (datos.msg || datos.que || datos.code || '')), ahora = Date.now(), r = repes.get(firma) || { n: 0, t: ahora };
  if (ahora - r.t > 60000) { r.n = 0; r.t = ahora; } r.n++; repes.set(firma, r); if (repes.size > 200) repes.clear();
  if (r.n > 5 && /error|lento|excepcion|sin_conexion|sin_traducir/.test(tipo)) return;
  cola.push({ a: ambito, id: sesion + '.' + ahora.toString(36) + Math.random().toString(36).slice(2, 6), t: ahora, s: sesion, v: VERSION, tipo: String(tipo).replace(/[^a-z_]/g, '').slice(0, 30), d: limpio(datos), red: navigator.onLine ? 1 : 0 });
  guardar();
}
const ficha = () => { try { const s = JSON.parse(localStorage.getItem('alive-juegos-sesion') || 'null'); return s && s.ficha; } catch { return null; } };
function lote() { const l = []; let n = 30; for (const a of cola) { const t = JSON.stringify(a).length + 1; if (n + t > LOTE_BYTES || l.length >= 200) break; l.push(a); n += t; } return l; }
export async function enviar(salida = false) {
  if (!cola.length || !base || !navigator.onLine) return;
  if (perdidos) registrar('perdidos', { n: perdidos }), perdidos = 0, (() => { try { localStorage.removeItem(CLAVE + '-perdidos'); } catch {} })();
  const l = lote(), cuerpo = JSON.stringify({ apuntes: l });
  // Al cerrar: se manda «por si acaso» pero NO se borra nada (el servidor descarta los repetidos y confirma en el siguiente envío).
  if (salida) { try { navigator.sendBeacon && navigator.sendBeacon(base + '/api/alive/registro', new Blob([cuerpo], { type: 'text/plain' })); } catch {} return; }
  if (enviando || Date.now() < proximo) return;
  enviando = true;
  try {
    const f = ficha(), cab = { 'content-type': 'text/plain' }; if (f) cab.authorization = 'Bearer ' + f;
    const r = await fetch(base + '/api/alive/registro', { method: 'POST', headers: cab, body: cuerpo });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json(); const ok = new Set(Array.isArray(d.ack) ? d.ack : []);
    const rechazados = l.filter(a => !ok.has(a.id)).length; // inválidos para el servidor: no se reintentan
    const enviados = new Set(l.map(a => a.id)); cola = cola.filter(a => !enviados.has(a.id)); perder(rechazados);
    guardar(); espera = 0; proximo = 0; if (cola.length) setTimeout(enviar, 500);
  } catch { espera = Math.min(espera ? espera * 2 : 5000, 300000); proximo = Date.now() + espera; }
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
  document.addEventListener('visibilitychange', () => { registrar('visible', { estado: document.visibilityState }); if (document.visibilityState === 'hidden') enviar(true); });
  try { new PerformanceObserver(l => { for (const x of l.getEntries()) if (x.duration > 200) registrar('lento', { ms: Math.round(x.duration), que: x.name }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  setInterval(enviar, 20000); setTimeout(enviar, 3000);
}
