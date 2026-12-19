// A'LIVE · módulo de póker (dentro de la app): portada, replayer y mesa online.
import { iniciarReplayer, pintarLista } from './replayer.js';
import { iniciarOnline, pintarOnline } from './online.js';
import { iniciarBankroll, pintarBankroll } from './bankroll.js';
import { iniciarCalculadoras, pintarCalculadoras } from './calculadoras.js';
import { iniciarCartera, pintarCartera, pintarAdmin, llamar } from './cartera.js';
import { SUELTO, sesion, pantallaEntrar, salir } from './suelto.js';
import { iniciarRegistro, registrar } from './registro.js';
import { iniciarIdioma, idioma, cambiarIdioma } from './idioma.js';

const q = new URLSearchParams(location.search);
const raiz = document.getElementById('raiz');
// Suelto (enlace del servidor de juegos): la persona y el servidor salen de su sesión, no de la app.
const ses = SUELTO ? sesion() : null;
const usuario = ((ses && ses.nombre) || q.get('u') || 'local').replace(/[^\w-]/g, '').slice(0, 30) || 'local';
const juegos = q.get('j') || (SUELTO ? location.origin : '');
const nombre = localStorage.getItem('poquer-nombre:' + usuario) || (ses && ses.mostrar) || q.get('n') || 'Yo';
if (localStorage.getItem('poquer-4colores') === '1') document.body.classList.add('c4');

function portada() {
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab">${SUELTO ? '<button class="ico b-plano" id="p-salir" title="Salir">⎋</button>' : '<button class="ico b-plano" id="p-volver">‹</button>'}<h1>Póker</h1><span><button class="ico b-plano" id="p-idioma" title="Idioma">${idioma() === 'en' ? 'ES' : 'EN'}</button><button class="ico b-plano" id="p-aj" title="Ajustes">⚙</button></span></div>
    <button class="cart-barra" data-ir="cartera"><span>💵 Mi cartera</span><b id="p-saldo">…</b><small id="p-adm"></small></button>
    <div class="portada">
      <button class="tarjeta-modo principal" data-ir="entrenador" style="--c1:#5b6cff;--c2:#1f9d55"><span class="deco">♦</span><b>Entrenador</b><span>Lo principal: entrena tus decisiones mano a mano, con EV, ganadores y Wizard.</span></button>
      <button class="tarjeta-modo" data-ir="bankroll" style="--c1:#1a9a4b;--c2:#2f7bff"><span class="deco">📈</span><b>Bankroll</b><span>Sesiones en vivo con cronómetro, gastos, monedas, gráficos, estadísticas por lugar y ciegas, CSV y notas de jugadores.</span></button>
      <button class="tarjeta-modo" data-ir="online" style="--c1:#2fae74;--c2:#6a3fd1"><span class="deco">♠</span><b>Jugar con amigos</b><span>Mesa privada con Pedro, Diana o quien quieras. Se guardan todas las manos y luego las corriges en el entrenador.</span></button>
      <button class="tarjeta-modo" data-ir="replayer" style="--c1:#e8b23a;--c2:#c94b4b"><span class="deco">▶</span><b>Replayer de manos</b><span>Hold'em y Omaha, bomb pots, doble board y run it twice. Monta, reproduce y comparte; con VPIP, PFR y 3bet de tus rivales.</span></button>
      <button class="tarjeta-modo" data-ir="calculadoras" style="--c1:#8a5cff;--c2:#ff7b3d"><span class="deco">%</span><b>Calculadoras</b><span>Equity en Hold'em y Omaha (4, 5 y 6 cartas), ICM y pacto Chip-Chop, premios de torneo y varianza.</span></button>
    </div></div>`;
  if (SUELTO) raiz.querySelector('#p-salir').onclick = () => { if (confirm('¿Salir de tu cuenta en este móvil?')) salir(); };
  else raiz.querySelector('#p-volver').onclick = () => parent.postMessage({ alive: 'volver' }, location.origin);
  raiz.querySelector('#p-idioma').onclick = () => cambiarIdioma(idioma() === 'en' ? 'es' : 'en');
  raiz.querySelector('#p-aj').onclick = () => {
    const c4 = document.body.classList.toggle('c4'); localStorage.setItem('poquer-4colores', c4 ? '1' : '0');
    const a = document.createElement('div'); a.className = 'aviso'; a.textContent = c4 ? 'Baraja de 4 colores' : 'Baraja de 2 colores'; document.body.append(a); setTimeout(() => a.remove(), 1600);
  };
  // 19-dic (Adrián): el Entrenador y Jugar son el Entrenador Nexa con modo Jugar, dentro de la app (sustituyen al entrenador y al online antiguos).
  const ENT = (juegos || 'https://alive-juegos.onrender.com').replace(/\/$/, '') + '/entrenador/';
  raiz.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => b.dataset.ir === 'entrenador' ? location.assign(ENT) : b.dataset.ir === 'online' ? location.assign(ENT + '#jugar') : ir(b.dataset.ir));
  llamar('cartera').then(c => { const s = $s('#p-saldo'); if (s) s.textContent = Math.round(c.saldo).toLocaleString('es-ES') + ' ¥'; }).catch(() => { const s = $s('#p-saldo'); if (s) s.textContent = '—'; })
    .finally(() => import('./cartera.js').then(m => { const a = $s('#p-adm'); if (a && m.admin()) a.textContent = '🛠 Administrador'; }));
}
const $s = s => raiz.querySelector(s);
let listo = Promise.resolve();
function ir(d) {
  registrar('toca', { a: d });
  if (d === 'entrenador') return parent.postMessage({ alive: 'entrenador' }, location.origin);
  location.hash = d; mostrar();
}
async function mostrar() {
  const d = location.hash.slice(1);
  const volver = () => { history.replaceState(null, '', location.pathname + location.search); portada(); };
  if (d === 'replayer') { await listo; return pintarLista(volver); }
  if (d === 'online') return pintarOnline(volver);
  if (d === 'bankroll') return pintarBankroll(volver);
  if (d === 'calculadoras') return pintarCalculadoras(volver);
  if (d === 'cartera') return pintarCartera(volver);
  if (d === 'admin') return pintarAdmin(volver);
  portada();
}
iniciarRegistro(juegos, ses ? ses.nombre : usuario);
iniciarIdioma();
if (SUELTO && !ses) pantallaEntrar(raiz); // sin sesión solo se ve «Entrar»
else arrancar();
function arrancar() {
  listo = iniciarReplayer(raiz, usuario);
  iniciarOnline(raiz, juegos, nombre, usuario);
  iniciarBankroll(raiz, usuario);
  iniciarCalculadoras(raiz);
  iniciarCartera(raiz);
  addEventListener('hashchange', mostrar);
  mostrar();
}
