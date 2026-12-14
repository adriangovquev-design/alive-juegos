// A'LIVE · Idioma de toda la app (Adrián 14-dic 12:25 y 13:24): español o inglés, un solo ajuste para todo.
// - Español: tal cual (la jerga de póker ya va en inglés en los textos: call, fold, raise, check, all-in…).
// - Inglés: traduce en pantalla cada texto con el diccionario idioma_en.json (también lo que aparece después: menús, avisos).
// - Lo que no esté en el diccionario y parezca español se apunta en el registro («sin_traducir») para completarlo.
import { registrar } from './registro.js';
const CLAVE = 'alive-idioma';
const huella = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
export const idioma = () => { try { return localStorage.getItem(CLAVE) === 'en' ? 'en' : 'es'; } catch { return 'es'; } };
export function cambiarIdioma(l) { try { localStorage.setItem(CLAVE, l === 'en' ? 'en' : 'es'); localStorage.setItem('lang', l === 'en' ? 'en' : 'es'); } catch {} location.reload(); }
let D = null, claves = [];
const PALABRA_ES = /[áéíóúñ¿¡]|\b(de|del|la|las|los|el|que|con|para|por|una|un|tu|tus|sin|más|hoy|mañana|cuando|también|esta|este)\b/i;
const vistos = new Set();
// Reglas para textos con cifras (se aplican después del diccionario)
const REGLAS = [[/\bsin straddle\b/g, 'no straddle'], [/\bentrada\b/g, 'buy-in'], [/Cada día, si tienes menos de ([\d.,]+ ¥), se te rellena hasta ([\d.,]+ ¥)\./g, 'Each day, if you have less than $1, you are topped up to $2.'],
  [/Además tienes ([\d.,]+ ¥) sentados en mesas/g, 'You also have $1 sitting at tables'], [/^Mano (\d+)$/g, 'Hand $1'], [/(\d+) manos?\b/g, '$1 hands'], [/(\d+) sesiones\b/g, '$1 sessions'], [/(\d+) jugadores\b/g, '$1 players'], [/\bhace (\d+) min\b/g, '$1 min ago'], [/^Torneo · /g, 'Tournament · '], [/^Cash · /g, 'Cash · '], [/ (\d+) jug\./g, ' $1 players'], [/^Riesgo de arruinarte con ([\d.,]+) bb$/g, 'Risk of ruin with $1 bb']];
function traducir(t) {
  if (!D) return t;
  const lim = t.trim(); if (!lim) return t;
  if (D[lim] !== undefined) return t.replace(lim, D[lim]);
  let r = lim;
  for (const k of claves) if (r.includes(k)) r = r.split(k).join(D[k]); // frases dentro de textos compuestos
  for (const [re, x] of REGLAS) r = r.replace(re, x);
  if (r === lim && PALABRA_ES.test(lim) && /[a-z]{3}/i.test(lim) && vistos.size < 400 && !vistos.has(lim)) { vistos.add(lim); registrar('sin_traducir', { h: huella(lim), n: lim.length, pantalla: (location.pathname + location.hash).split('?')[0].slice(0, 60) }); } // solo huella: nunca el texto (puede ser de la persona)
  return t.replace(lim, r);
}
const ATRIB = ['placeholder', 'title', 'aria-label'];
function recorrer(raiz) {
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentNode && (/^(SCRIPT|STYLE|TEXTAREA|CODE)$/.test(n.parentNode.nodeName) || (n.parentNode.closest && n.parentNode.closest('[data-usuario],[contenteditable],[translate=no]'))) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodos = []; while (w.nextNode()) nodos.push(w.currentNode);
  for (const n of nodos) { const v = traducir(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
  if (raiz.querySelectorAll) for (const el of [raiz, ...raiz.querySelectorAll('[placeholder],[title],[aria-label]')]) for (const a of ATRIB) if (el.getAttribute && el.getAttribute(a)) { const v = traducir(el.getAttribute(a)); if (v !== el.getAttribute(a)) el.setAttribute(a, v); }
}
export async function iniciarIdioma(ruta = new URL('./idioma_en.json', import.meta.url).href) {
  document.documentElement.lang = idioma();
  if (idioma() !== 'en') return;
  try { const r = await fetch(ruta); if (!r.ok) throw new Error('HTTP ' + r.status); D = await r.json(); } catch (e) { registrar('error', { que: 'idioma_diccionario', msg: String(e && e.message) }); document.documentElement.lang = 'es'; return; } // sin diccionario: se queda en español y se apunta
  claves = Object.keys(D).filter(k => k.trim().split(/\s+/).length >= 3) // solo frases de 3+ palabras dentro de textos compuestos (no se tocan palabras sueltas escritas por la persona).sort((a, b) => b.length - a.length);
  const orig = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  window.alert = m => orig.alert.call(window, traducir(String(m))); window.confirm = m => orig.confirm.call(window, traducir(String(m))); window.prompt = (m, v) => orig.prompt.call(window, traducir(String(m)), v);
  recorrer(document.body);
  let pend = new Set(), prog = false;
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') pend.add(m.target.parentNode); else if (m.type === 'attributes') pend.add(m.target); else m.addedNodes.forEach(n => pend.add(n.nodeType === 3 ? n.parentNode : n)); }
    if (!prog) { prog = true; requestAnimationFrame(() => { prog = false; const p = pend; pend = new Set(); for (const n of p) if (n && n.isConnected) recorrer(n); }); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATRIB });
}
export const t = s => (idioma() === 'en' && D && D[s]) || s; // para textos que se dibujan fuera de la página (lienzo)
