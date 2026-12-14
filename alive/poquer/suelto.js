// A'LIVE · Póker «suelto»: abierto con un enlace en el navegador (servido por el servidor de juegos), sin la app.
// Entrar con tu nombre y tu PIN; el servidor de juegos guarda la cartera de ¥ de juego y da una ficha de sesión.
export const SUELTO = window.parent === window;
const CLAVE = 'alive-juegos-sesion';
export function sesion() {
  try { const s = JSON.parse(localStorage.getItem(CLAVE) || 'null'); return s && s.ficha && s.caduca > Date.now() / 1000 ? s : null; } catch { return null; }
}
export function salir() { try { localStorage.removeItem(CLAVE); } catch {} location.reload(); }
export async function api(ruta, datos) {
  const s = sesion(); if (!s) throw new Error('Entra con tu nombre y tu PIN');
  const r = await fetch('/api/' + ruta, { method: datos === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + s.ficha }, body: datos === undefined ? undefined : JSON.stringify(datos) });
  let d = {}; try { d = await r.json(); } catch {}
  if (r.status === 401) { salir(); throw new Error('Sesión caducada'); }
  if (!r.ok) throw new Error(d.error || ('Error ' + r.status));
  return d;
}
export function pantallaEntrar(raiz) {
  import('./idioma.js').then(m => m.iniciarIdioma());
  raiz.innerHTML = `<div class="vista entrar-suelto"><div class="marca">A'LIVE <span>Póker</span></div>
    <p class="sub">Entra con tu nombre y tu PIN.</p>
    <label>Nombre<input id="e-u" autocomplete="username" autocapitalize="none" placeholder="adrian"></label>
    <label>PIN<input id="e-p" type="password" inputmode="numeric" autocomplete="current-password" placeholder="······"></label>
    <button class="b-oro" id="e-ok">Entrar</button><p class="sub" id="e-msg"></p>
    <small class="sub">Fichas de juego (¥ ficticios): no se compra ni se cobra nada.</small></div>`;
  const ok = async () => {
    const msg = raiz.querySelector('#e-msg'); msg.textContent = 'Entrando…';
    try {
      const r = await fetch('/api/alive/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario: raiz.querySelector('#e-u').value.trim().toLowerCase(), pin: raiz.querySelector('#e-p').value.trim() }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = d.error || 'No se ha podido entrar'; return; }
      localStorage.setItem(CLAVE, JSON.stringify(d)); location.reload();
    } catch { msg.textContent = 'Sin conexión con el servidor (si llevaba rato parado, tarda ~30 s en despertar: vuelve a probar)'; }
  };
  raiz.querySelector('#e-ok').onclick = ok;
  raiz.querySelector('#e-p').onkeydown = e => { if (e.key === 'Enter') ok(); };
}
