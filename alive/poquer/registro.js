// A'LIVE · Registro de actividad (Adrián 14-dic 12:54): todo lo que pasa en la app, para revisar que funciona y corregir fallos.
// - Se guarda primero en el móvil (cola en localStorage, hasta 800 apuntes por apartado, ~250 KB); si no hay internet, espera.
// - Sostenible (Adrián 13:23): topes en el móvil, un mismo aviso repetido se apunta como mucho 5 veces por minuto,
//   y si el móvil no tiene sitio se queda con los 100 más recientes sin romper nada de la app.
// - Cuando hay conexión se manda al servidor de juegos (/api/alive/registro), que lo guarda; una tarea diaria lo copia a GitHub y a Drive.
// - Nunca se apuntan PIN, fichas de sesión ni textos escritos por la persona: solo pantallas, acciones, errores, conexión y rendimiento.
const MAX = 800, VERSION = '0.1-20261214', SERVIDOR = 'https://alive-juegos.onrender.com';
let CLAVE = 'alive-registro-cola', ambito = 'poquer';
let cola = [];
const cargar = () => { try { cola = JSON.parse(localStorage.getItem(CLAVE) || '[]'); if (!Array.isArray(cola)) cola = []; } catch { cola = []; } };
let base = '', usuario = 'anonimo', enviando = false;
const sesion = Math.random().toString(36).slice(2, 10);
const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(cola.slice(-MAX))); } catch { cola = cola.slice(-100); try { localStorage.setItem(CLAVE, JSON.stringify(cola)); } catch { try { localStorage.removeItem(CLAVE); } catch {} } } };
const repes = new Map(); // freno de avisos repetidos (bucles de error)
const limpio = v => { // quita lo que nunca se apunta y acorta
  if (v == null) return v;
  if (typeof v === 'string') return v.slice(0, 300);
  if (typeof v !== 'object') return v;
  const o = Array.isArray(v) ? [] : {};
  for (const [k, x] of Object.entries(v).slice(0, 20)) { if (/pin|ficha|firma|token|clave|secreto|password|texto|mensaje|nota|motivo/i.test(k)) continue; o[k] = typeof x === 'object' && x !== null ? JSON.stringify(x).slice(0, 200) : limpio(x); }
  return o;
};
export function cambiarUsuario(u) { usuario = String(u || 'anonimo').slice(0, 40); try { localStorage.setItem('alive-usuario', usuario); } catch {} }
export function registrar(tipo, datos) {
  const firma = tipo + '|' + (datos && (datos.msg || datos.que || datos.code || '')), ahora = Date.now(), r = repes.get(firma) || { n: 0, t: ahora };
  if (ahora - r.t > 60000) { r.n = 0; r.t = ahora; } r.n++; repes.set(firma, r); if (repes.size > 200) repes.clear();
  if (r.n > 5 && /error|lento|excepcion|sin_conexion/.test(tipo)) return;
  cola.push({ a: ambito, id: sesion + '.' + (Date.now().toString(36)) + Math.random().toString(36).slice(2, 5), t: Date.now(), u: usuario, s: sesion, v: VERSION, tipo: String(tipo).slice(0, 40), d: limpio(datos), red: navigator.onLine ? 1 : 0 });
  if (cola.length > MAX) cola.splice(0, cola.length - MAX);
  guardar();
}
export async function enviar(salida = false) {
  if (enviando || !cola.length || !base || !navigator.onLine) return;
  const lote = cola.slice(0, 300), cuerpo = JSON.stringify({ apuntes: lote });
  if (salida && navigator.sendBeacon) { if (navigator.sendBeacon(base + '/api/alive/registro', new Blob([cuerpo], { type: 'text/plain' }))) { const ids = new Set(lote.map(a => a.id)); cola = cola.filter(a => !ids.has(a.id)); guardar(); } return; }
  enviando = true;
  try {
    const r = await fetch(base + '/api/alive/registro', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: cuerpo, keepalive: true });
    if (r.ok) { const ids = new Set(lote.map(a => a.id)); cola = cola.filter(a => !ids.has(a.id)); guardar(); if (cola.length) setTimeout(enviar, 500); }
  } catch {} finally { enviando = false; }
}
// ambito: qué parte de la app apunta (app, poquer, calma, rutinas, fisico, juegos); cada una con su cola en el móvil.
export function iniciarRegistro(servidor, quien, donde = 'poquer') {
  ambito = String(donde).slice(0, 20); CLAVE = 'alive-registro-cola' + (ambito === 'poquer' ? '' : '-' + ambito); cargar();
  base = String(servidor || SERVIDOR).replace(/\/$/, ''); usuario = String(quien || (() => { try { return localStorage.getItem('alive-usuario'); } catch { return ''; } })() || 'anonimo').slice(0, 40);
  registrar('abre', { pantalla: innerWidth + 'x' + innerHeight, ua: navigator.userAgent.slice(0, 160), memoria: navigator.deviceMemory || null, nucleos: navigator.hardwareConcurrency || null, suelto: window.parent === window, idioma: navigator.language });
  addEventListener('error', e => registrar('error', { msg: e.message, archivo: (e.filename || '').split('/').pop(), linea: e.lineno, col: e.colno, pila: e.error && e.error.stack }));
  addEventListener('unhandledrejection', e => registrar('error_promesa', { msg: e.reason && (e.reason.message || String(e.reason)), pila: e.reason && e.reason.stack }));
  addEventListener('hashchange', () => registrar('pantalla', { a: location.hash.slice(1) || 'portada' }));
  addEventListener('online', () => { registrar('conexion', { estado: 'online' }); enviar(); });
  addEventListener('offline', () => registrar('conexion', { estado: 'offline' }));
  document.addEventListener('visibilitychange', () => { registrar('visible', { estado: document.visibilityState }); if (document.visibilityState === 'hidden') enviar(true); });
  try { new PerformanceObserver(l => { for (const x of l.getEntries()) if (x.duration > 200) registrar('lento', { ms: Math.round(x.duration), que: x.name }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  setInterval(enviar, 20000); setTimeout(enviar, 3000);
}
