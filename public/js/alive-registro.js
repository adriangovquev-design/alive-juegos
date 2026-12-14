// A'LIVE: registro de actividad también en los juegos (Adrián 14-dic 13:16). Usa el mismo módulo que el póker.
// Apunta pantallas, errores, conexión y el TIPO de cada mensaje al servidor (nunca su contenido: ni chat ni nombres).
import { iniciarRegistro, registrar } from '/poquer/registro.js';
let quien = ''; try { quien = (JSON.parse(localStorage.getItem('alive-juegos-sesion') || 'null') || {}).nombre || localStorage.getItem('alive-usuario') || ''; } catch {}
iniciarRegistro(location.origin, quien || 'invitado', 'juegos');
registrar('pagina', { a: location.pathname });
const enviar = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m && m.type && m.type !== 'ping') registrar('juego_envia', { type: m.type, game: m.data && m.data.game }); } catch {} return enviar.call(this, d); };

// ---- Idioma (Adrián 14-dic 13:24): en modo español, lo que el juego deje en inglés o en chino se cambia por su versión
// española usando los propios paquetes (misma clave en en/zh/es). También en el lienzo (tableros dibujados).
(() => {
  const L = window.__LANG || {}, act = window.__ACTIVE_LANG;
  if (!L.es || !(act === 'es' || act === 'en')) return;
  const destino = L[act], mapa = new Map();
  for (const otro of ['en', 'zh', 'es']) { if (otro === act || !L[otro]) continue;
    for (const [k, v] of Object.entries(L[otro])) if (typeof v === 'string' && typeof destino[k] === 'string' && v.trim() && v !== destino[k] && !/%[sd]|\{/.test(v)) mapa.set(v.trim(), destino[k]); }
  if (act === 'es') { mapa.set('ROOM SETUP', 'PREPARAR SALA'); for (let i = 1; i <= 12; i++) { mapa.set('Player ' + i, 'Jugador ' + i); mapa.set('Player ' + i + ' (Tú)', 'Jugador ' + i + ' (Tú)'); mapa.set('Bot ' + i, 'Máquina ' + i); } }
  if (act === 'en') { for (let i = 1; i <= 12; i++) { mapa.set('Jugador ' + i, 'Player ' + i); mapa.set('Máquina ' + i, 'Bot ' + i); } }
  const tr = t => { if (typeof t !== 'string') return t; const l = t.trim(); const v = mapa.get(l); return v === undefined ? t : t.replace(l, v); };
  const ft = CanvasRenderingContext2D.prototype.fillText, st = CanvasRenderingContext2D.prototype.strokeText, mt = CanvasRenderingContext2D.prototype.measureText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { return ft.call(this, tr(t), ...r); };
  CanvasRenderingContext2D.prototype.strokeText = function (t, ...r) { return st.call(this, tr(t), ...r); };
  CanvasRenderingContext2D.prototype.measureText = function (t) { return mt.call(this, tr(t)); };
  const recorrer = raiz => { const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT); const ns = []; while (w.nextNode()) ns.push(w.currentNode); for (const n of ns) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } };
  const ir = () => { recorrer(document.body); new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(n => n.nodeType === 1 ? recorrer(n) : n.nodeType === 3 && (n.nodeValue = tr(n.nodeValue))); if (ms.some(m => m.type === 'characterData')) for (const m of ms) if (m.type === 'characterData') { const v = tr(m.target.nodeValue); if (v !== m.target.nodeValue) m.target.nodeValue = v; } }).observe(document.body, { childList: true, subtree: true, characterData: true }); };
  document.body ? ir() : addEventListener('DOMContentLoaded', ir);
})();
