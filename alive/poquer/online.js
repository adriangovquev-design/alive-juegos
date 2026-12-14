// A'LIVE · Mesa de póker online entre amigos (Texas Hold'em sin límite, fichas de juego, sin dinero real).
// Habla con el servidor de juegos de A'LIVE (GameNest en Render) por WebSocket: salas privadas por código.
import * as M from './motor.js';
import { pintarMesa, reiniciarAnimaciones, cifra, esc, hoja, aviso } from './mesa.js';
import { guardarManoExterna } from './replayer.js';
import { llamar } from './cartera.js';

const $ = (s, r = document) => r.querySelector(s);
let CLAVE = 'poquer-online-sala';
const MANO_ES = { high_card: 'Carta alta', pair: 'Pareja', two_pair: 'Doble pareja', three: 'Trío', straight: 'Escalera', flush: 'Color', full_house: 'Full', four: 'Póker', straight_flush: 'Escalera de color' };
const ERRORES = { ROOM_NOT_FOUND: 'No existe ninguna mesa con ese código', g_not_your_turn: 'No es tu turno', tx_raise_too_low: 'El raise es demasiado pequeño', tx_not_enough_chips: 'No tienes tantas fichas', tx_raise_closed: 'Ya no puedes hacer raise: solo call o fold', g_invalid_action: 'Acción no válida', game_not_playing: 'La partida no ha empezado' };
// Emoticonos y frases que se lanzan entre jugadores (la misma lista cerrada que acepta el servidor).
// Animados: Noto Emoji Animation (Google, licencia CC BY 4.0) en emotes/<nombre>.webp; huevo y gallina no existen animados y se mueven solo con CSS.
export const EMOTES = { tomate: ['🍅', 'splat'], huevo: ['🥚', 'splat'], cerveza: ['🍻', 'brindis'], rosa: ['🌹', 'flota'], beso: ['😘', 'flota'], corazon: ['❤️', 'late'],
  aplauso: ['👏', 'salta'], risa: ['😂', 'salta'], llorar: ['😭', 'salta'], enfado: ['😡', 'tiembla'], pensar: ['🤔', 'salta'], fuego: ['🔥', 'salta'],
  pez: ['🐟', 'flota'], tiburon: ['🦈', 'muerde'], gallina: ['🐔', 'salta'], trofeo: ['🏆', 'brilla'],
  dinero: ['🤑', 'salta'], payaso: ['🤡', 'salta'], fiesta: ['🥳', 'brilla'], explota: ['🤯', 'tiembla'], billetes: ['💸', 'flota'], cien: ['💯', 'late'] };
const SIN_ANIMAR = new Set(['huevo', 'gallina']);
const FIJO = new Set(['pez', 'tiburon']); // en el selector, imagen fija: su animación entra y sale del cuadro y a ratos no se ve
// Dibujo del emoticono: imagen animada si la hay (con el emoji de texto como respaldo si no carga).
const dibujo = (k, cls = '') => SIN_ANIMAR.has(k) ? `<span class="emo-txt ${cls}">${EMOTES[k][0]}</span>`
  : `<img class="emo-img ${cls}" src="emotes/${k}.webp" alt="${EMOTES[k][0]}" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'emo-txt',textContent:this.alt}))">`;
export const FRASES = { f_buena: '¡Buena mano!', f_suerte: '¡Suerte!', f_gracias: 'Gracias', f_gg: 'Bien jugado', f_rapido: '¡Venga, que es para hoy!', f_ups: 'Ups…' };
const AVATARES = ['😎', '🦈', '🐟', '🦊', '🐺', '🦁', '🐯', '🐼', '🤠', '👑', '🎩', '🃏', '🔥', '💎', '🍀', '🚀'];
const miAvatar = () => localStorage.getItem('poquer-avatar') || '';
let ultimoEmote = 0;
let raiz, url, miNombre, volverA;
let opcionesSala = {}; // el servidor con modo torneo crea las salas con la marca «torneo»
let registro = null; // acciones de la mano en curso, para poder guardarla en el replayer
let ws = null, sala = null, jugadores = [], est = null, previo = null, etiquetas = {}, inicioMano = null, manoActual = null, conectando = false, reintento = null, cuentaAtras = null, salir = false;

const carta = c => (c.rank === '10' ? 'T' : c.rank) + c.suit;
export function iniciarOnline(elRaiz, urlJuegos, nombre, usuario = 'local') { CLAVE = 'poquer-online-sala:' + usuario; raiz = elRaiz; url = urlJuegos && urlJuegos.replace(/^http/, 'ws').replace(/\/$/, ''); miNombre = (nombre || 'Yo').slice(0, 8); }

function conectar(alAbrir) {
  if (!url) { aviso('El servidor de juegos no está configurado'); return; }
  conectando = true; salir = false; pintarEstado('Conectando con el servidor… (si estaba dormido, tarda hasta un minuto)');
  try { ws && ws.close(); } catch {}
  ws = new WebSocket(url);
  ws.onopen = () => { conectando = false; alAbrir && alAbrir(); };
  ws.onmessage = e => { let d; try { d = JSON.parse(e.data); } catch { return; } recibir(d); };
  ws.addEventListener('open', () => registrar('juego_conecta', {}));
  ws.onclose = () => { registrar('juego_desconecta', { sala: !!sala }); conectando = false; if (salir) return; const g = guardada(); if (g && sala) { pintarEstado('Conexión perdida. Reconectando…'); clearTimeout(reintento); reintento = setTimeout(() => conectar(() => manda('join_room', { roomId: g.roomId, resumeToken: g.resumeToken })), 2000); } };
  ws.onerror = () => { registrar('juego_error_conexion', {}); if (!sala) pintarEstado('No se ha podido conectar. Vuelve a intentarlo en unos segundos.'); };
}
import { registrar } from './registro.js';
const manda = (type, data = {}) => { registrar('juego_envia', { type, ...(data && typeof data === 'object' ? { e: data.e, to: data.to, action: data.action, amount: data.amount, nivel: data.cash && data.cash.nivel } : {}) }); if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type, data })); else registrar('juego_sin_conexion', { type }); };
const guardada = () => { try { return JSON.parse(localStorage.getItem(CLAVE)); } catch { return null; } };

function recibir(d) {
  switch (d.type) {
    case 'room_created': case 'room_joined':
      if (d.game !== 'texas') { aviso('Ese código es de otro juego'); manda('leave_room'); return; }
      sala = { roomId: d.roomId, yo: d.playerIndex, resumeToken: d.resumeToken, cash: d.options && d.options.cash ? d.options.cash : null }; cashPendiente = null; unirCon.codigo = null;
      localStorage.setItem(CLAVE, JSON.stringify({ roomId: d.roomId, resumeToken: d.resumeToken, url }));
      jugadores = d.players || []; opcionesSala = d.options || {}; if (d.state && d.phase === 'playing') nuevoEstado(d.state); else est = null;
      if (!(jugadores.find(p => p.index === sala.yo) || {}).name?.startsWith(miNombre)) manda('set_name', { name: miNombre });
      if (miAvatar()) manda('set_avatar', { avatar: miAvatar() });
      // Privacidad: la mesa no debe salir en la lista pública del servidor (/api/rooms). Se marca privada al crearla.
      if (d.type === 'room_created' && !d.isPrivate) manda('set_private', { isPrivate: true });
      sala.privada = !!d.isPrivate;
      pintar(); break;
    case 'room_update': case 'player_joined': case 'player_left': if (d.options) opcionesSala = d.options; if (sala && d.isPrivate !== undefined) sala.privada = !!d.isPrivate; jugadores = d.players || jugadores; if (d.phase && d.phase !== 'playing') est = null; pintar(); break;
    case 'host_changed': jugadores = jugadores.map(p => ({ ...p, isHost: p.index === d.hostIndex })); pintar(); break;
    case 'player_index_updated': if (sala) sala.yo = d.playerIndex; break;
    case 'game_started': case 'game_state': if (d.players) jugadores = d.players; nuevoEstado(d.state); pintar(); break;
    case 'kicked': aviso('Te han sacado de la mesa'); dejar(); break;
    case 'emote': mostrarEmote(d); break;
    case 'cash_cobrado': aviso('Te levantas con ' + yuan(d.importe) + ': vuelve a tu cartera', 3500); localStorage.removeItem(CLAVE); sala = null; est = null; manoActual = null; salir = true; try { ws && ws.close(); } catch {} ws = null; pintarLobby(); setTimeout(() => { if (!sala && $('#o-niv', raiz)) pintarLobby(); }, 1800); break;
    case 'cash_cobro_pendiente': aviso((d.motivo === 'reinicio' ? 'El servidor se reinicia: te levantamos con ' : 'Cobrando ') + yuan(d.importe) + '… (tu cartera lo confirma en un momento)', 4000); break;
    case 'cash_recarga': aviso('Recompra de ' + yuan(d.importe) + ': entra en la siguiente mano'); break;
    case 'error': registrar('juego_error', { code: d.code, msg: d.message }); if (d.code === 'CASH_TICKET' && unirCon.codigo && !cashPendiente) { aviso('Es una mesa de dinero: elige tu entrada'); pedirNivelDe(unirCon.codigo); unirCon.codigo = null; break; }
      if (d.code === 'CASH_POCOS') { pintarEstadoCash(d.message); break; }
      aviso(ERRORES[d.code] || d.message || 'Error'); if (d.code === 'ROOM_NOT_FOUND') { localStorage.removeItem(CLAVE); sala = null; pintarLobby(); } break;
  }
}

// Deduce lo que hizo cada jugador comparando con el estado anterior (el servidor no lo manda).
function nuevoEstado(s) {
  if (!s) return;
  const mano = s.handNumber + ':' + (s.dealer ?? '');
  if (mano !== manoActual) {
    manoActual = mano; etiquetas = {}; previo = null; clearTimeout(cuentaAtras);
    inicioMano = s.chips.map((c, i) => c + (s.bets[i] || 0) + (i === s.bigBlind && s.anteAmt ? s.anteAmt : 0));
    if (s.smallBlind != null) etiquetas[s.smallBlind] = 'SB'; if (s.bigBlind != null) etiquetas[s.bigBlind] = 'BB';
    // Solo se puede reconstruir la mano si la vemos desde el principio (preflop, sin acciones todavía).
    registro = s.phase === 'preflop' && s.winner == null && s.bets.filter(b => b > 0).length <= 2 ? { inicio: inicioMano.slice(), dealer: s.dealer, out: s.out.slice(), acciones: [], guardada: false } : null;
    reiniciarAnimaciones($('#mesa', raiz) || document.body);
  }
  if (previo && registro && previo.winner == null && previo.currentPlayer != null) {
    const i = previo.currentPlayer; let a;
    if (s.folded[i] && !previo.folded[i]) a = { t: 'fold' };
    else if (s.winner == null) {
      const pago = previo.chips[i] - s.chips[i];
      if (pago > 0 && pago >= previo.chips[i]) a = { t: 'allin' };
      else if (pago > 0) { const total = previo.bets[i] + pago; a = total > previo.currentBet ? { t: previo.currentBet === 0 ? 'bet' : 'raise', a: total } : { t: 'call' }; }
      else a = { t: 'check' };
    } else a = { t: previo.currentBet > previo.bets[i] ? 'call' : 'check' };
    registro.acciones.push(a);
    const nom = nombreDe(i), txt = a.t === 'fold' ? 'Fold' : a.t === 'check' ? 'Check' : a.t === 'call' ? 'Call ' + Math.min(previo.currentBet - previo.bets[i], previo.chips[i]) : a.t === 'allin' ? 'All-in' : (a.t === 'bet' ? 'Bet ' : 'Raise a ') + a.a;
    registro.log = registro.log || []; registro.log.push({ fase: previo.phase, txt: nom + ': ' + txt });
  }
  if (previo) {
    if (previo.phase !== s.phase) for (const k in etiquetas) if (!/fold|all/i.test(etiquetas[k])) delete etiquetas[k];
    s.chips.forEach((_, i) => {
      if (s.folded[i] && !previo.folded[i]) etiquetas[i] = 'Fold';
      else if (previo.phase === s.phase && s.bets[i] > previo.bets[i]) etiquetas[i] = s.allIn[i] ? 'All-in' : s.bets[i] > previo.currentBet ? (previo.currentBet === 0 ? 'Bet ' : 'Raise ') + s.bets[i] : 'Call';
      else if (previo.phase !== s.phase && s.allIn[i] && !previo.allIn[i]) etiquetas[i] = 'All-in';
      else if (previo.currentPlayer === i && previo.phase === s.phase && s.bets[i] === previo.bets[i] && !s.folded[i] && s.currentPlayer !== i) etiquetas[i] = 'Check';
      else if (previo.currentPlayer === i && previo.phase !== s.phase && !s.folded[i] && s.bets[i] === 0 && previo.bets[i] === previo.currentBet && !etiquetas[i]) etiquetas[i] = previo.currentBet ? 'Call' : 'Check';
    });
  }
  if (s.currentPlayer === sala?.yo && s.winner == null && (!previo || previo.currentPlayer !== s.currentPlayer || previo.phase !== s.phase)) { try { navigator.vibrate && navigator.vibrate(60); } catch {} sonido(); }
  previo = JSON.parse(JSON.stringify(s)); est = s;
}

// ---------- Pantallas ----------
export function pintarOnline(volver) {
  volverA = volver;
  const g = guardada();
  if (sala && ws && ws.readyState === 1) return pintar();
  if (g && g.url === url) { pintarLobby(); conectar(() => manda('join_room', { roomId: g.roomId, resumeToken: g.resumeToken })); return; }
  pintarLobby();
}

function pintarEstado(t) { const e = $('#estado-con', raiz); if (e) e.textContent = t; }
function pintarLobby() {
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Póker online</h1><span style="width:42px"></span></div>
    <div class="panel cash-lobby"><div class="fila" style="align-items:center"><b style="flex:1">💴 Mesas de dinero (cash, 8 jugadores)</b><span class="cash-saldo" id="o-saldo">…</span></div>
      <div class="cash-niveles" id="o-niv"><p class="sub">Cargando tu cartera…</p></div>
      <small class="sub">Yuanes de juego (sin valor real). Te sientas con lo que quieras de tu cartera y te levantas cuando quieras con lo que tengas.</small></div>
    <div class="tarjeta-modo" style="--c1:#2fae74;--c2:#6a3fd1;min-height:120px"><span class="deco">♠</span><b>Partida entre amigos</b><span>Mesa privada de 2 a 8 con fichas de juego, hasta que uno se queda con todo (modo torneo opcional).</span></div>
    <label>Tu nombre en la mesa<input id="o-nom" maxlength="8" value="${esc(miNombre)}"></label>
    <span class="etq">Tu avatar</span><div class="avatares" id="o-av">${AVATARES.map(a => `<button data-av="${a}" class="${a === miAvatar() ? 'on' : ''}">${a}</button>`).join('')}</div>
    <button class="b-oro" data-a="crear" style="padding:16px;font-size:17px">Crear mesa</button>
    <div class="panel"><b>Unirme a una mesa</b><small class="sub">Si es de dinero, te pedirá la entrada de tu cartera.</small><div class="fila"><input id="o-cod" maxlength="8" placeholder="Código" style="text-transform:uppercase;letter-spacing:.2em;font-weight:800;text-align:center"><button class="b-verde" data-a="unir" style="flex:0 0 auto">Entrar</button></div></div>
    <p class="sub" id="estado-con" style="text-align:center"></p></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => volverA();
  $('#o-av', raiz).onclick = e => { const b = e.target.closest('[data-av]'); if (!b) return; const on = b.classList.contains('on'); localStorage.setItem('poquer-avatar', on ? '' : b.dataset.av); raiz.querySelectorAll('#o-av button').forEach(x => x.classList.toggle('on', !on && x === b)); };
  const nombre = () => { miNombre = ($('#o-nom', raiz).value.trim() || 'Yo').slice(0, 8); localStorage.setItem('poquer-nombre:' + CLAVE.split(':')[1], miNombre); };
  raiz.querySelector('[data-a=crear]').onclick = () => { nombre(); conectar(() => manda('create_room', { game: 'texas', lang: 'es' })); };
  raiz.querySelector('[data-a=unir]').onclick = () => { nombre(); const c = $('#o-cod', raiz).value.trim().toUpperCase(); if (!c) return aviso('Escribe el código de la mesa'); unirCon(c); };
  pintarNivelesCash(nombre);
}
// ---------- Mesas de dinero (cash) ----------
const yuan = x => Math.round(x).toLocaleString('es-ES') + ' ¥';
let carteraCache = null, cashPendiente = null;
async function pintarNivelesCash(nombre) {
  const caja = $('#o-niv', raiz); if (!caja) return;
  try { carteraCache = await llamar('cartera'); } catch (e) { caja.innerHTML = `<p class="sub">${esc(e.message)}</p>`; return; }
  const s = $('#o-saldo', raiz); if (s) s.textContent = yuan(carteraCache.saldo);
  caja.innerHTML = Object.entries(carteraCache.niveles).map(([k, n]) => `<button data-niv="${k}"><b>${esc(n.nombre)}</b><small>${n.straddle ? 'straddle ' + n.straddle + ' · ante ' + n.ante : 'sin straddle'}</small><small>entrada ${yuan(n.min)} – ${yuan(n.max)}</small></button>`).join('');
  caja.onclick = e => { const b = e.target.closest('[data-niv]'); if (b) { nombre(); hojaEntrada(b.dataset.niv, null); } };
}
// Elegir cuánto llevar a la mesa y pedir la entrada firmada a la cartera.
function hojaEntrada(nivel, codigo, recompra = false) {
  const n = carteraCache && carteraCache.niveles[nivel]; if (!n) return aviso('Nivel no disponible');
  const max = Math.min(n.max, carteraCache.saldo), def = Math.max(n.min, Math.min(max, n.bb * 100));
  if (max < n.min) return aviso(`Necesitas al menos ${yuan(n.min)}: pide fondos al administrador desde «Mi cartera»`);
  const h = hoja(`<h3>${recompra ? 'Recomprar' : codigo ? 'Sentarme en ' + esc(codigo) : 'Nueva mesa'} · ${esc(n.nombre)}</h3>
    <div class="cash-entrada"><b id="ce-v">${yuan(def)}</b><small>${Math.round(def / n.bb)} ciegas grandes</small></div>
    <input type="range" id="ce-r" min="${n.min}" max="${max}" step="${n.bb}" value="${def}">
    <div class="fila"><small class="sub">mín. ${yuan(n.min)}</small><small class="sub" style="text-align:right">máx. ${yuan(max)}</small></div>
    <small class="sub">Tienes ${yuan(carteraCache.saldo)} en tu cartera.</small>
    <button class="b-oro" id="ce-ok" style="padding:15px">${recompra ? 'Recomprar' : codigo ? 'Sentarme' : 'Crear mesa y sentarme'}</button>`);
  const r = $('#ce-r', h); r.oninput = () => { $('#ce-v', h).textContent = yuan(+r.value); h.querySelector('.cash-entrada small').textContent = Math.round(+r.value / n.bb) + ' ciegas grandes'; };
  $('#ce-ok', h).onclick = async () => {
    const b = $('#ce-ok', h); b.disabled = true;
    try {
      const t = await llamar('cartera/sentarse', { nivel, importe: +r.value });
      const cash = { ticket: t.ticket, nivel: t.nivel, firma: t.firma }; carteraCache.saldo = t.saldo; h.cerrar();
      if (recompra) { manda('cash_recompra', { cash }); return; }
      cashPendiente = nivel;
      conectar(() => codigo ? manda('join_room', { roomId: codigo, cash }) : manda('create_room', { game: 'texas', lang: 'es', cash }));
    } catch (e) { b.disabled = false; aviso(e.message); }
  };
}
// Unirse con código: si la mesa es de dinero, primero se pide la entrada.
function unirCon(codigo) {
  conectar(() => { manda('join_room', { roomId: codigo }); unirCon.codigo = codigo; });
}

function pintar() {
  if (!sala) return pintarLobby();
  if (!est) return pintarEspera();
  pintarMesaOnline();
}

const colorAv = n => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 42%)`; };
function pintarEspera() {
  const yo = jugadores.find(p => p.index === sala.yo) || {}; const anfitrion = !!yo.isHost;
  const humanos = jugadores.filter(p => !p.isBot); const listos = humanos.every(p => p.ready || p.isHost);
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="salir">‹</button><h1>Mesa privada</h1><span style="width:42px"></span></div>
    <div class="panel" style="align-items:center"><span class="sub">Código de la mesa${sala.privada ? ' · 🔒 privada' : ' · haciéndola privada…'}</span><div class="codigo-sala">${esc(sala.roomId)}</div><button class="b-plano b-chico" data-a="compartir">Compartir código</button></div>
    <div class="panel"><b>Jugadores (${jugadores.length}/8)</b><div class="jugadores-sala">${jugadores.slice().sort((a, b) => a.index - b.index).map(p => `<div><span class="av" style="background:${p.isBot ? '#444' : colorAv(p.name)}">${p.isBot ? '🤖' : p.avatar && p.avatar !== '😊' ? esc(p.avatar) : esc((p.name || '?')[0].toUpperCase())}</span><b>${esc(p.name)}${p.index === sala.yo ? ' (tú)' : ''}</b>${p.isHost ? '<small style="color:var(--gold)">anfitrión</small>' : ''}${p.isBot ? (anfitrion ? `<button class="b-plano b-chico" style="margin-left:auto;flex:0" data-quita="${p.index}">Quitar</button>` : '') : p.isHost || p.ready ? '<span class="listo">✓ Listo</span>' : '<span class="espera">esperando…</span>'}</div>`).join('')}</div>
    ${anfitrion ? '<button class="b-plano" data-a="bot">＋ Añadir un bot</button>' : ''}</div>
    ${opcionesSala.torneo && !opcionesSala.cash ? panelTorneo(anfitrion) : ''}${opcionesSala.cash ? `<div class="panel"><b>💴 Mesa de dinero · ${esc(opcionesSala.cash.nombre || '')}</b><small class="sub">Cash de 8: cada uno entra con su entrada de la cartera. Al levantarte cobras lo que tengas.</small></div>` : ''}
    ${anfitrion ? `<button class="b-oro" data-a="empezar" style="padding:16px;font-size:17px" ${jugadores.length < 2 ? 'disabled' : ''}>Empezar partida</button><p class="sub" style="text-align:center">${jugadores.length < 2 ? 'Hace falta al menos otro jugador o un bot.' : listos ? 'Todos listos.' : 'Esperando a que los demás pulsen «Estoy listo».'}</p>` : `<button class="${yo.ready ? 'b-plano' : 'b-verde'}" data-a="listo" style="padding:16px;font-size:17px">${yo.ready ? 'No estoy listo' : 'Estoy listo'}</button><p class="sub" style="text-align:center">El anfitrión empieza la partida cuando todos estéis listos.</p>`}
    <p class="sub" style="text-align:center">${resumenOpciones()}</p></div>`;
  raiz.querySelector('[data-a=salir]').onclick = () => { if (confirm('¿Salir de la mesa?')) dejar(); };
  raiz.querySelector('[data-a=compartir]').onclick = async () => { const t = `Únete a mi mesa de póker en A'LIVE. Código: ${sala.roomId}`; if (navigator.share) { try { await navigator.share({ text: t }); return; } catch {} } try { await navigator.clipboard.writeText(sala.roomId); aviso('Código copiado'); } catch { aviso(sala.roomId); } };
  const bot = raiz.querySelector('[data-a=bot]'); if (bot) bot.onclick = () => manda('add_bot');
  raiz.querySelectorAll('[data-quita]').forEach(b => b.onclick = () => manda('remove_bot', { index: +b.dataset.quita, botIndex: +b.dataset.quita }));
  const emp = raiz.querySelector('[data-a=empezar]'); if (emp) emp.onclick = () => { if (!yo.ready) manda('player_ready', { ready: true }); setTimeout(() => manda('start_game'), 250); };
  const li = raiz.querySelector('[data-a=listo]'); if (li) li.onclick = () => manda('player_ready', { ready: !yo.ready });
  raiz.querySelectorAll('[data-op]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.op.split('='); manda('set_option', { key: k, value: v === 'true' ? true : v === 'false' ? false : +v }); });

}

const OP = { stack: [[1000, '1.000'], [5000, '5.000'], [10000, '10.000'], [20000, '20.000']], bb: [[20, '10/20'], [50, '25/50'], [100, '50/100'], [200, '100/200']], subida: [[0, 'Nunca'], [5, 'Cada 5 manos'], [10, 'Cada 10'], [15, 'Cada 15']], ante: [[false, 'Sin ante'], [true, 'BB ante']] };
const valorOp = k => opcionesSala[k] ?? ({ stack: 1000, bb: 20, subida: 0, ante: false })[k];
function resumenOpciones() {
  const st = valorOp('stack'), bb = valorOp('bb'), su = valorOp('subida'), an = valorOp('ante');
  return `Cada jugador empieza con ${(+st).toLocaleString('es-ES')} fichas. Ciegas ${bb / 2}/${bb}${an === true || an === 'true' ? ' con BB ante' : ''}${+su ? ', suben cada ' + su + ' manos' : ''}.`;
}
function panelTorneo(anfitrion) {
  const fila = (k, tit) => `<label>${tit}<div class="chips-sel">${OP[k].map(([v, t]) => `<button ${anfitrion ? `data-op="${k}=${v}"` : 'disabled'} class="${String(valorOp(k)) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div></label>`;
  return `<div class="panel"><b>Modo torneo</b>${anfitrion ? '' : '<span class="sub">Lo elige el anfitrión.</span>'}${fila('stack', 'Fichas iniciales')}${fila('bb', 'Ciegas iniciales')}${fila('subida', 'Subida de ciegas')}${fila('ante', 'Ante')}</div>`;
}

function nombreDe(i) { const p = jugadores.find(x => x.index === i); return p ? p.name : 'Asiento ' + (i + 1); }
function pintarMesaOnline() {
  const s = est; const yo = sala.yo; const n = s.chips.length;
  if (!$('#mesa', raiz)) {
    scrollTo(0, 0); raiz.innerHTML = `<div class="vista con-barra">
      <div class="cab"><button class="ico b-plano" data-a="menu">‹</button><h1 style="font-size:16px">Mesa ${esc(sala.roomId)} · <span id="o-mano"></span></h1><button class="ico b-plano" data-a="emo" title="Emoticonos">😀</button><button class="ico b-plano" data-a="info">ⓘ</button></div>
      <div class="mesa-caja" id="mesa"></div>
      <div class="barra-accion" id="barra"></div></div>`;
    raiz.querySelector('[data-a=menu]').onclick = () => { const h = hoja(`<h3>Mesa ${esc(sala.roomId)}${sala.cash ? ' · ' + esc(sala.cash.nombre || '') + ' ¥' : ''}</h3><button class="b-plano" data-m="comp">Compartir código</button>${sala.cash ? '<button class="b-plano" data-m="rec">＋ Recomprar fichas</button><button class="b-rojo" data-m="cobrar">Levantarme y cobrar</button>' : '<button class="b-rojo" data-m="salir">Levantarme y salir</button>'}`); h.onclick = async e => { const a = e.target.closest('[data-m]')?.dataset.m; if (!a) return; h.cerrar(); if (a === 'salir') dejar(); if (a === 'cobrar') manda('cash_levantarse'); if (a === 'rec') { try { carteraCache = await llamar('cartera'); } catch {} hojaEntrada(sala.cash.nivelId, null, true); } if (a === 'comp') { try { await navigator.clipboard.writeText(sala.roomId); aviso('Código copiado'); } catch {} } }; };
    raiz.querySelector('[data-a=emo]').onclick = () => elegirEmote(-1); precargarHD();
    // Tocar a otro jugador: lanzarle un emoticono
    $('#mesa', raiz).onclick = e => { const a = e.target.closest('.asiento[data-s]'); if (!a) return; const s = +a.dataset.s; if (s !== sala.yo) elegirEmote(s); };
    raiz.querySelector('[data-a=info]').onclick = () => {
      const h = hoja(`<h3>Historial de la mano</h3>${historialHtml()}<div class="chips-sel" style="justify-content:center"><button id="o-son" class="${localStorage.getItem('poquer-sonido') === '0' ? '' : 'on'}">🔔 Sonido cuando te toca</button></div><p class="sub">Texas Hold'em sin límite. Cada uno empieza con 1.000 fichas y ciegas 10/20; gana quien se quede con todas. El anfitrión reparte la siguiente mano (sola a los pocos segundos). Si se te cae la conexión, vuelves a tu mismo asiento. Al acabar una mano puedes guardarla en el replayer.</p>`);
      $('#o-son', h).onclick = e => { const on = localStorage.getItem('poquer-sonido') === '0'; localStorage.setItem('poquer-sonido', on ? '1' : '0'); e.target.classList.toggle('on', on); };
    };
  }
  if (s.cash) { $('#o-mano', raiz).textContent = 'Cash ' + s.sbAmt + (s.cashStraddle ? '-' + s.bbAmt + '-' + s.cashStraddle : '/' + s.bbAmt) + ' ¥ · mano ' + (s.handNumber || 1); } else
  $('#o-mano', raiz).textContent = 'Mano ' + (s.handNumber || 1) + (s.bbAmt ? ' · ' + s.sbAmt + '/' + s.bbAmt + (s.anteAmt ? ' (ante)' : '') + (s.manosParaSubir ? ' · sube en ' + s.manosParaSubir : '') : '');
  const sentados = s.chips.map((_, i) => i).filter(i => !s.out[i]);
  const pos = M.posiciones({ jugadores: sentados.map(i => ({ s: i })), boton: s.dealer });
  const fin = s.winner != null; const show = fin && s.showdownHands && s.showdownHands.length > 1;
  const manosShow = {}; if (show) s.showdownHands.forEach(h => manosShow[h.player] = h);
  const ganadores = fin ? (s.showdownWinners && s.showdownWinners.length ? s.showdownWinners : [s.winner]) : [];
  let ganadoras = null;
  if (show && ganadores.length) { const best = manosShow[ganadores[0]]; if (best && best.hand && best.hand.cards) ganadoras = best.hand.cards.map(carta); }
  const sumaApuestas = s.bets.reduce((a, b) => a + b, 0);
  const boteFin = fin && s.sidePots && s.sidePots.length ? s.sidePots.reduce((a, p) => a + p.amount, 0) : null;
  const v = { asientos: n, abajo: yo, boton: s.dealer, bote: fin ? boteFin : s.pot, board: s.communityCards.map(carta), unidad: 'fichas', bb: s.bbAmt || 20, ganadoras,
    jugadores: s.chips.map((c, i) => {
      const mia = i === yo; let cartas = null;
      if (mia && s.holeCards && s.holeCards.length) cartas = s.holeCards.map(carta);
      else if (manosShow[i]) cartas = manosShow[i].cards.map(carta);
      else if (!s.folded[i] && (s.opponentHoleCounts[i] || 0) > 0) cartas = 'dorso';
      const gana = fin && inicioMano ? Math.max(0, c - inicioMano[i]) : 0;
      const pj = jugadores.find(p => p.index === i) || {};
      return { s: i, avatar: pj.isBot ? '🤖' : pj.avatar && pj.avatar !== '😊' ? pj.avatar : '', nombre: nombreDe(i) + (pj.connected === false ? ' 📶' : ''), stack: c, pos: s.out[i] ? '' : pos[i], cartas, apuesta: fin ? 0 : s.bets[i], fold: s.folded[i] || s.out[i], allin: s.allIn[i], turno: !fin && s.currentPlayer === i, accion: s.out[i] ? 'Eliminado' : fin ? '' : etiquetas[i] || '', heroe: mia, gana: ganadores.includes(i) ? gana : 0, mano: manosShow[i] && !s.folded[i] ? MANO_ES[manosShow[i].hand.type] : '' };
    }) };
  if (fin) {
    const g = ganadores.map(i => nombreDe(i)).join(' y ');
    const mano = show && manosShow[ganadores[0]] ? MANO_ES[manosShow[ganadores[0]].hand.type] : '';
    v.cartel = s.sessionOver ? `🏆 ${esc(nombreDe(s.winner))} gana la partida<small>Se ha quedado con todas las fichas</small>` : `${esc(g)} ${ganadores.length > 1 ? 'se reparten' : 'se lleva'} el bote${mano ? `<small>${mano}</small>` : '<small>Los demás se retiraron</small>'}`;
  }
  pintarMesa($('#mesa', raiz), v);
  efectos(s, fin, ganadores);
  barra(s, fin);
}

function barra(s, fin) {
  const b = $('#barra', raiz); const yo = sala.yo; const anfitrion = !!(jugadores.find(p => p.index === yo) || {}).isHost;
  clearTimeout(cuentaAtras);
  if (fin) {
    if (anfitrion) {
      let t = s.sessionOver ? 0 : 6;
      b.innerHTML = `<button class="b-oro" id="b-sig" style="padding:16px;font-size:17px">${s.sessionOver ? 'Nueva partida' : 'Siguiente mano'}</button>${botonGuardar()}`;
      const tick = () => { if (!$('#b-sig', b)) return; if (t <= 0) { if (!s.sessionOver) manda('game_restart'); return; } $('#b-sig', b).textContent = 'Siguiente mano (' + t-- + ')'; cuentaAtras = setTimeout(tick, 1000); };
      $('#b-sig', b).onclick = () => { clearTimeout(cuentaAtras); manda('game_restart'); };
      if (!s.sessionOver) tick();
    } else b.innerHTML = `<div class="quien">${s.sessionOver ? 'Partida terminada. El anfitrión puede empezar otra.' : 'Siguiente mano en unos segundos…'}</div>${botonGuardar()}`;
    const g = $('#b-guardar', b); if (g) g.onclick = () => { clearTimeout(cuentaAtras); const sg = $('#b-sig', b); if (sg) sg.textContent = s.sessionOver ? 'Nueva partida' : 'Siguiente mano'; guardarEnReplayer(s); };
    return;
  }
  if (s.currentPlayer !== yo) { b.innerHTML = `<div class="quien">Habla <b>${esc(nombreDe(s.currentPlayer))}</b>…</div>`; return; }
  const misF = s.chips[yo], mia = s.bets[yo]; const paga = Math.min(s.currentBet - mia, misF);
  const BB = s.bbAmt || 20; const maxT = mia + misF; const minT = Math.min(s.currentBet + Math.max(s.lastRaise || BB, BB), maxT);
  const otros = s.chips.some((c, i) => i !== yo && !s.folded[i] && !s.out[i] && !s.allIn[i]);
  const puedeSubir = !s.raiseClosed && maxT > s.currentBet && otros;
  const bote = s.pot;
  b.innerHTML = `<div class="quien"><b>Te toca</b> · tienes ${cifra(misF)}${paga > 0 ? ' · para ver: ' + cifra(paga) : ''}</div>
    ${puedeSubir ? `<div class="atajos" id="atajos"></div><div class="deslizador"><input type="range" id="r-a" min="${minT}" max="${maxT}" step="${Math.max(1, BB / 2)}" value="${minT}"><input type="number" id="n-a" inputmode="numeric" min="${minT}" max="${maxT}" value="${minT}"></div>` : ''}
    <div class="botones-acc ${puedeSubir ? '' : 'dos'}"><button class="b-plano" data-t="fold">Fold</button>${paga === 0 ? '<button class="b-verde" data-t="check">Check</button>' : `<button class="b-verde" data-t="call">${paga >= misF ? 'All-in ' + cifra(paga) : 'Call ' + cifra(paga)}</button>`}${puedeSubir ? `<button class="b-oro" data-t="raise">${s.currentBet ? 'Raise' : 'Bet'}</button>` : ''}</div>`;
  if (puedeSubir) {
    const r = $('#r-a', b), nI = $('#n-a', b);
    const sync = x => { x = Math.max(minT, Math.min(maxT, Math.round(x))); r.value = x; nI.value = x; $('[data-t=raise]', b).textContent = x >= maxT ? 'All-in ' + cifra(x) : (s.currentBet ? 'Raise ' : 'Bet ') + cifra(x); };
    r.oninput = () => sync(+r.value); nI.onchange = () => sync(+nI.value); sync(minT);
    const conPagar = bote + Math.max(0, s.currentBet - mia);
    const at = [['½ bote', mia + Math.max(0, s.currentBet - mia) + conPagar * .5], ['⅔ bote', mia + Math.max(0, s.currentBet - mia) + conPagar * 2 / 3], ['Bote', mia + Math.max(0, s.currentBet - mia) + conPagar], ['All-in', maxT]];
    if (s.phase === 'preflop' && s.currentBet <= BB) at.unshift(['2,5 BB', 2.5 * BB], ['3 BB', 3 * BB]);
    const red = x => Math.round(x / (BB / 2)) * (BB / 2) || x;
    $('#atajos', b).innerHTML = at.filter(([, x]) => red(x) >= minT && red(x) <= maxT).map(([t, x]) => `<button data-v="${red(x)}">${t}</button>`).join('');
    $('#atajos', b).onclick = e => { const x = e.target.closest('button'); if (x) sync(+x.dataset.v); };
  }
  b.onclick = e => {
    const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return;
    if (t === 'raise') { const a = +$('#n-a', b).value; manda('game_move', a >= maxT ? { action: 'all_in' } : { action: 'raise', amount: a }); }
    else if (t === 'call' && paga >= misF) manda('game_move', { action: 'all_in' });
    else manda('game_move', { action: t });
    b.innerHTML = '<div class="quien">…</div>';
  };
}

// Aviso suave de que te toca (sin archivos de audio). Se puede quitar en ⓘ.
let audio = null;
function sonido() {
  if (localStorage.getItem('poquer-sonido') === '0') return;
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const t = audio.currentTime;
    for (const [f, d] of [[660, 0], [880, 0.09]]) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16); o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.18); }
  } catch {}
}
const FASE = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };
function historialHtml() {
  if (!registro || !registro.log || !registro.log.length) return '<p class="sub">Aún no ha hablado nadie en esta mano.</p>';
  let f = null, h = '';
  for (const l of registro.log) { if (l.fase !== f) { f = l.fase; h += `<div class="calle">${FASE[f] || f}</div>`; } h += `<div class="linea">${esc(l.txt)}</div>`; }
  return `<div class="registro">${h}</div>`;
}

function botonGuardar() { return registro && !registro.guardada ? '<button class="b-plano" id="b-guardar">💾 Guardar esta mano en el replayer</button>' : registro && registro.guardada ? '<div class="quien">Mano guardada en el replayer ✓</div>' : ''; }

// Convierte la mano jugada en una mano del replayer y la comprueba con el motor antes de guardarla.
export function manoDesdeOnline(reg, s, yo, nombres) {
  const n = s.chips.length;
  const jug = []; for (let i = 0; i < n; i++) if (!reg.out[i]) jug.push({ s: i, nombre: nombres(i), stack: reg.inicio[i], cartas: null, heroe: i === yo });
  const h = jug.find(j => j.heroe); if (h && s.holeCards && s.holeCards.length === 2) h.cartas = s.holeCards.map(carta);
  for (const sh of s.showdownHands || []) { const j = jug.find(x => x.s === sh.player); if (j && sh.cards && sh.cards.length === 2) j.cartas = sh.cards.map(carta); }
  const m = { id: 'o' + Date.now().toString(36), creada: Date.now(), titulo: 'Online · mano ' + (s.handNumber || 1) + (h && h.cartas ? ' · ' + h.cartas.join(' ') : ''), formato: s.anteAmt || (s.nivel || 1) > 1 ? 'torneo' : 'cash', asientos: n, boton: reg.dealer, sb: s.sbAmt || 10, bb: s.bbAmt || 20, ante: s.anteAmt || 0, anteTipo: s.anteAmt ? 'bb' : 'no', straddle: 0,
    jugadores: jug, acciones: reg.acciones.slice(), board: s.communityCards.map(carta), ganador: s.showdownWinners && s.showdownWinners.length === 1 ? s.showdownWinners[0] : null, notas: 'Jugada en la mesa online ' + (sala ? sala.roomId : '') + '.' };
  const r = M.pasos(m); const fin = r.pasos.at(-1).st;
  const cuadra = r.completa && !r.error && jug.every(j => fin.j[j.s].stack === s.chips[j.s]);
  return { m, cuadra, error: r.error };
}
async function guardarEnReplayer(s) {
  const { m, cuadra, error } = manoDesdeOnline(registro, s, sala.yo, nombreDe);
  if (!cuadra) { aviso('No he podido reconstruir esta mano con seguridad' + (error ? ': ' + error : '')); return; }
  await guardarManoExterna(m); registro.guardada = true; aviso('Mano guardada en el replayer'); barra(s, true);
}

function dejar() {
  salir = true; manda('leave_room'); localStorage.removeItem(CLAVE); sala = null; est = null; manoActual = null; clearTimeout(cuentaAtras); clearTimeout(reintento);
  try { ws && ws.close(); } catch {} ws = null; pintarLobby();
}


// ---------- Emoticonos, frases y efectos ----------
function elegirEmote(destino) {
  const quien = destino >= 0 ? nombreDe(destino) : 'toda la mesa';
  const h = hoja(`<h3>${destino >= 0 ? 'Lanzar a ' + esc(quien) : 'Para toda la mesa'}</h3>
    <div class="emote-grid">${Object.keys(EMOTES).map(k => `<button data-e="${k}">${FIJO.has(k) ? `<img class="emo-img" src="emotes/fijo/${k}.webp" alt="${EMOTES[k][0]}" draggable="false">` : dibujo(k)}</button>`).join('')}</div>
    <div class="frases-grid">${Object.entries(FRASES).map(([k, f]) => `<button data-e="${k}">${f}</button>`).join('')}</div>
    <small class="sub">Toca a un jugador en la mesa para lanzarle algo solo a él.</small>
    <small class="sub credito">Emoticonos animados: Noto Emoji Animation (Google), CC BY 4.0.</small>`);
  h.onclick = e => { const b = e.target.closest('[data-e]'); if (!b) return;
    if (Date.now() - ultimoEmote < 1300) return aviso('Espera un segundo');
    ultimoEmote = Date.now(); manda('emote', { e: b.dataset.e, to: destino }); h.cerrar(); };
}
function centroDe(i) {
  const caja = $('#mesa', raiz); if (!caja) return null;
  const el = i >= 0 ? (caja.querySelector(`.asiento[data-s="${i}"] .av`) || caja.querySelector(`.asiento[data-s="${i}"]`)) : caja.querySelector('.centro-mesa') || caja;
  if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function mostrarEmote(d) {
  if (!est || !$('#mesa', raiz)) return;
  if (FRASES[d.e]) { // bocadillo sobre quien habla
    const a = centroDe(d.from); if (!a) return;
    const b = document.createElement('div'); b.className = 'bocadillo'; b.textContent = FRASES[d.e] + (d.to >= 0 && d.to !== d.from ? ' → ' + nombreDe(d.to) : '');
    b.style.left = a.x + 'px'; b.style.top = a.y + 'px'; document.body.append(b); setTimeout(() => b.remove(), 2800); efectoSonido('frase'); return;
  }
  const def = EMOTES[d.e]; if (!def) return;
  const a = centroDe(d.from), z = centroDe(d.to >= 0 ? d.to : -1); if (!a || !z) return;
  const el = document.createElement('div'); el.className = 'emote-vuela'; el.innerHTML = dibujo(d.e);
  el.style.left = a.x + 'px'; el.style.top = a.y + 'px'; document.body.append(el);
  const dx = z.x - a.x, dy = z.y - a.y, alto = Math.min(140, Math.hypot(dx, dy) * 0.45);
  const anim = el.animate([
    { transform: 'translate(-50%,-50%) scale(.5) rotate(0deg)', opacity: .9 },
    { transform: `translate(calc(-50% + ${dx / 2}px), calc(-50% + ${dy / 2 - alto}px)) scale(1.35) rotate(${def[1] === 'splat' ? 300 : 20}deg)`, opacity: 1, offset: .5 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${def[1] === 'splat' ? 540 : 0}deg)`, opacity: 1 }], { duration: 800, easing: 'cubic-bezier(.33,.66,.4,1)' });
  anim.onfinish = () => {
    el.remove();
    const im = document.createElement('div'); im.className = 'emote-impacto ' + def[1]; im.style.left = z.x + 'px'; im.style.top = z.y + 'px';
    im.innerHTML = def[1] === 'splat' ? `<span class="mancha ${d.e}"></span><b>${dibujo(d.e)}</b>${'<i></i>'.repeat(8)}` : def[1] === 'brindis' ? `<b>${dibujo(d.e)}</b><em>✨</em>` : `<b>${dibujo(d.e)}</b>${def[1] === 'brilla' || def[1] === 'late' ? '<em>✨</em>' : ''}`;
    document.body.append(im); setTimeout(() => im.remove(), 2300); efectoSonido(def[1]);
    if (def[1] === 'splat') salpicar(z.x, z.y, d.e, d.to === sala.yo);
    else if (d.to === sala.yo || d.to < 0) pantallaEmote(d.e, d.to === sala.yo);
    if (navigator.vibrate && d.to === sala.yo) try { navigator.vibrate(60); } catch {}
  };
}
// ---------- Reventón de tomate / huevo ----------
// Dibujo propio en SVG: mancha irregular, gotas que salen volando, chorretones que caen y trozos (pepitas o cáscara).
// A quien le da: le tapa toda la pantalla y chorrea hacia abajo. Los demás: reventón grande sobre su asiento.
function manchaSVG(tipo, R) {
  const tom = tipo !== 'huevo', rnd = (a, b) => a + Math.random() * (b - a);
  const col = tom ? ['#ff3b2f', '#c8141c', '#8e0b12'] : ['#fffaf0', '#f3e6c8', '#d9c49a'];
  const borde = n => { const pts = Array.from({ length: n }, (_, k) => { const a = k / n * Math.PI * 2, r = R * rnd(.72, 1.08) * (k % 2 ? rnd(.82, .95) : 1); return [Math.cos(a) * r, Math.sin(a) * r]; });
    return 'M' + pts.map((p, k) => { const q = pts[(k + 1) % n]; return `${p[0].toFixed(1)},${p[1].toFixed(1)} Q${((p[0] + q[0]) / 2 * 1.12).toFixed(1)},${((p[1] + q[1]) / 2 * 1.12).toFixed(1)} `; }).join('') + 'Z'; };
  let g = `<defs><radialGradient id="mg${tipo}" cx="40%" cy="35%"><stop offset="0" stop-color="${col[0]}"/><stop offset=".7" stop-color="${col[1]}"/><stop offset="1" stop-color="${col[2]}"/></radialGradient></defs>`;
  // chorretones (caen después)
  for (let k = 0; k < 7; k++) { const x = rnd(-R * .8, R * .8), w = rnd(R * .07, R * .16), h = rnd(R * .7, R * 1.9);
    g += `<rect class="chorro" x="${(x - w / 2).toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(w / 2).toFixed(1)}" fill="url(#mg${tipo})" style="animation-delay:${rnd(.25, .6).toFixed(2)}s"/>`; }
  g += `<path d="${borde(18)}" fill="url(#mg${tipo})"/>`;
  // gotas alrededor
  for (let k = 0; k < 16; k++) { const a = rnd(0, Math.PI * 2), d = R * rnd(1.05, 1.7), r = R * rnd(.03, .11);
    g += `<circle cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" r="${r.toFixed(1)}" fill="${col[1]}"/>`; }
  if (tom) { // pepitas y brillo
    for (let k = 0; k < 14; k++) { const a = rnd(0, Math.PI * 2), d = R * rnd(.1, .6);
      g += `<ellipse cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" rx="${(R * .035).toFixed(1)}" ry="${(R * .02).toFixed(1)}" transform="rotate(${rnd(0, 180).toFixed(0)} ${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)})" fill="#ffd76a" opacity=".9"/>`; }
    g += `<ellipse cx="${(-R * .25).toFixed(1)}" cy="${(-R * .3).toFixed(1)}" rx="${(R * .22).toFixed(1)}" ry="${(R * .1).toFixed(1)}" fill="#fff" opacity=".35" transform="rotate(-30 ${(-R * .25).toFixed(1)} ${(-R * .3).toFixed(1)})"/>`;
  } else { // yema y brillo
    const yx = rnd(-R * .15, R * .15), yy = rnd(-R * .15, R * .1);
    g += `<circle cx="${yx.toFixed(1)}" cy="${yy.toFixed(1)}" r="${(R * .34).toFixed(1)}" fill="#ffb300"/><circle cx="${yx.toFixed(1)}" cy="${yy.toFixed(1)}" r="${(R * .3).toFixed(1)}" fill="#ffc928"/>`;
    g += `<ellipse cx="${(yx - R * .1).toFixed(1)}" cy="${(yy - R * .12).toFixed(1)}" rx="${(R * .1).toFixed(1)}" ry="${(R * .06).toFixed(1)}" fill="#fff" opacity=".7"/>`;
  }
  const M = R * 2.2;
  return `<svg viewBox="${-M} ${-M} ${2 * M} ${2 * M + R * 2}" width="${2 * M}" height="${2 * M + R * 2}">${g}</svg>`;
}
function salpicar(x, y, tipo, aMi) {
  const R = aMi ? Math.max(innerWidth, innerHeight) * .38 : 90;
  const capa = document.createElement('div'); capa.className = 'reventon' + (aMi ? ' pantalla' : '');
  const M = R * 2.2; capa.style.left = (x - M) + 'px'; capa.style.top = (y - M) + 'px';
  capa.innerHTML = manchaSVG(tipo, R);
  // trozos que salen disparados (cáscara o pulpa)
  const trozos = Array.from({ length: 12 }, () => { const a = Math.random() * Math.PI * 2, d = R * (0.9 + Math.random() * 1.2);
    return `<i style="left:${M}px;top:${M}px;--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d).toFixed(0)}px;--r:${(Math.random() * 720 - 360).toFixed(0)}deg" class="${tipo === 'huevo' ? 'cascara' : 'pulpa'}"></i>`; }).join('');
  capa.insertAdjacentHTML('beforeend', trozos);
  document.body.append(capa);
  if (aMi) { const f = document.createElement('div'); f.className = 'reventon-flash'; document.body.append(f); setTimeout(() => f.remove(), 500);
    if (navigator.vibrate) try { navigator.vibrate([40, 30, 90]); } catch {} }
  setTimeout(() => capa.remove(), aMi ? 3400 : 2600);
}
// ---------- Efecto a pantalla completa (HD) para quien recibe el emoticono ----------
// Emoticono grande animado (emotes/hd, 256 px) + partículas animadas por toda la pantalla, distintas según el emoticono.
const EFECTO_PANTALLA = { corazon: 'sube', beso: 'sube', rosa: 'cae', risa: 'cae', llorar: 'lagrimas', dinero: 'cae', billetes: 'cae', cien: 'estalla',
  fiesta: 'estalla', explota: 'estalla', trofeo: 'estalla', aplauso: 'estalla', fuego: 'llamas', cerveza: 'brindis', pez: 'cruza', tiburon: 'cruza',
  enfado: 'temblor', pensar: 'nube', payaso: 'cae', gallina: 'cruza' };
// Descarga en segundo plano de los emoticonos HD (una vez por sesión; el service worker los deja guardados en el móvil).
// Uno detrás de otro y en momentos libres, para no frenar la partida; con «ahorro de datos» no se precargan.
let hdPrecargado = false;
function precargarHD() {
  if (hdPrecargado) return; hdPrecargado = true;
  if (navigator.connection && navigator.connection.saveData) return;
  const lista = Object.keys(EMOTES).filter(k => !SIN_ANIMAR.has(k) && k !== 'tomate');
  const libre = window.requestIdleCallback || (f => setTimeout(f, 300));
  const sig = () => { const k = lista.shift(); if (!k) return; libre(() => fetch(`emotes/hd/${k}.webp`, { priority: 'low' }).catch(() => {}).finally(() => setTimeout(sig, 150))); };
  setTimeout(sig, 2500);
}
const MOV_REDUCIDO = matchMedia('(prefers-reduced-motion: reduce)').matches;
function pantallaEmote(k, aMi) {
  const tipo = EFECTO_PANTALLA[k]; if (!tipo || document.querySelector('.pe-capa')) return;
  const W = innerWidth, H = innerHeight, rnd = (a, b) => a + Math.random() * (b - a);
  const capa = document.createElement('div'); capa.className = 'pe-capa pe-' + tipo + (aMi ? ' pe-ami' : '');
  const grande = SIN_ANIMAR.has(k) ? `<span class="pe-grande emo-txt">${EMOTES[k][0]}</span>` : `<img class="pe-grande" src="emotes/hd/${k}.webp" alt="">`;
  const peq = () => dibujo(k);
  let parts = '';
  const POCA_MAQUINA = (navigator.deviceMemory && navigator.deviceMemory < 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4);
  const n = MOV_REDUCIDO || tipo === 'cruza' ? 0 : POCA_MAQUINA ? 6 : tipo === 'temblor' || tipo === 'nube' ? 8 : 16;
  for (let i = 0; i < n; i++) {
    const t = rnd(28, 62), del = rnd(0, .9).toFixed(2), dur = rnd(1.6, 2.6).toFixed(2);
    let st = '';
    if (tipo === 'cae' || tipo === 'lagrimas') st = `left:${rnd(0, W)}px;top:-80px;--dy:${H + 160}px;--dx:${rnd(-60, 60)}px;--r:${rnd(-200, 200)}deg`;
    else if (tipo === 'sube' || tipo === 'llamas' || tipo === 'brindis') st = `left:${rnd(0, W)}px;top:${H + 40}px;--dy:${-H - 160}px;--dx:${rnd(-80, 80)}px;--r:${rnd(-40, 40)}deg`;
    else { const a = rnd(0, Math.PI * 2), d = rnd(.35, .75) * Math.max(W, H); st = `left:${W / 2}px;top:${H / 2}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--r:${rnd(-360, 360)}deg`; }
    const cuerpo = tipo === 'lagrimas' ? '<span class="gota"></span>' : tipo === 'llamas' ? dibujo('fuego') : peq();
    parts += `<span class="pe-p" style="${st};width:${t}px;height:${t}px;animation-delay:${del}s;animation-duration:${dur}s">${cuerpo}</span>`;
  }
  capa.innerHTML = `<div class="pe-fondo"></div>${parts}${tipo === 'cruza' ? `<div class="pe-cruza">${grande}</div>` : grande}`;
  // Se decodifica la imagen grande ANTES de pintarla (si no, el primer fotograma da un tirón); máximo 400 ms de espera.
  const img = capa.querySelector('img.pe-grande');
  const listo = img && img.decode ? Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 400))]) : Promise.resolve();
  listo.then(() => { document.body.append(capa); requestAnimationFrame(() => capa.classList.add('pe-va')); });
  if (tipo === 'temblor') { const m = $('#mesa', raiz); m && m.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-9px,4px)' }, { transform: 'translate(8px,-5px)' }, { transform: 'translate(-6px,-3px)' }, { transform: 'translate(5px,6px)' }, { transform: 'translate(0,0)' }], { duration: 520, iterations: 2 }); }
  if (aMi && navigator.vibrate) try { navigator.vibrate(tipo === 'temblor' ? [80, 40, 80] : 50); } catch {}
  capa.onclick = () => capa.remove();
  setTimeout(() => capa.remove(), 3700);
}
let ultimaFiesta = '';
function efectos(s, fin, ganadores) {
  // Confeti cuando ganas un bote grande (≥ 15 ciegas) o la partida
  const clave = (s.handNumber || 0) + ':' + fin;
  if (!fin || ultimaFiesta === clave) { ultimaFiesta = fin ? ultimaFiesta : ''; return; }
  ultimaFiesta = clave;
  if (!ganadores.includes(sala.yo)) return;
  const bote = (s.sidePots || []).reduce((a, p) => a + p.amount, 0) || s.pot || 0;
  if (!(s.sessionOver || bote >= 15 * (s.bbAmt || 20))) return;
  const c = centroDe(sala.yo) || { x: innerWidth / 2, y: innerHeight / 2 };
  const capa = document.createElement('div'); capa.className = 'confeti';
  const colores = ['#ffc94a', '#46c98b', '#7c5cff', '#ff6b6b', '#4cc9f0', '#fff'];
  capa.innerHTML = Array.from({ length: s.sessionOver ? 70 : 36 }, (_, k) => { const ang = Math.random() * Math.PI * 2, dist = 80 + Math.random() * (s.sessionOver ? 260 : 170);
    return `<i style="left:${c.x}px;top:${c.y}px;--dx:${Math.cos(ang) * dist}px;--dy:${Math.sin(ang) * dist - 60}px;--r:${Math.random() * 720 - 360}deg;background:${colores[k % colores.length]};animation-delay:${Math.random() * .15}s"></i>`; }).join('');
  document.body.append(capa); setTimeout(() => capa.remove(), 2200); efectoSonido('gana');
}
let audioEf = null;
function efectoSonido(tipo) {
  if (localStorage.getItem('poquer-sonido') === '0') return;
  try {
    audioEf = audioEf || new (window.AudioContext || window.webkitAudioContext)(); const t = audioEf.currentTime;
    const nota = (f, ini, dur, tipoOnda = 'sine', vol = .07) => { const o = audioEf.createOscillator(), g = audioEf.createGain(); o.type = tipoOnda; o.frequency.setValueAtTime(f, t + ini); g.gain.setValueAtTime(vol, t + ini); g.gain.exponentialRampToValueAtTime(.0001, t + ini + dur); o.connect(g).connect(audioEf.destination); o.start(t + ini); o.stop(t + ini + dur); };
    if (tipo === 'splat') { nota(180, 0, .18, 'triangle', .1); nota(90, .03, .22, 'sawtooth', .05); }
    else if (tipo === 'brindis') { nota(1568, 0, .25, 'sine', .05); nota(2093, .08, .3, 'sine', .04); }
    else if (tipo === 'gana') { [523, 659, 784, 1047].forEach((f, i) => nota(f, i * .09, .25, 'triangle', .06)); }
    else if (tipo === 'frase') nota(880, 0, .12, 'sine', .04);
    else { nota(660, 0, .12, 'sine', .05); nota(990, .07, .14, 'sine', .04); }
  } catch {}
}

function pedirNivelDe(codigo) {
  // No sabemos el nivel de la mesa hasta entrar: el jugador lo elige (si no coincide, el servidor devuelve la entrada).
  llamar('cartera').then(c => { carteraCache = c;
    const h = hoja(`<h3>Mesa ${esc(codigo)}: ¿de qué nivel es?</h3><div class="cash-niveles">${Object.entries(c.niveles).map(([k, n]) => `<button data-niv="${k}"><b>${esc(n.nombre)}</b><small>entrada ${yuan(n.min)} – ${yuan(n.max)}</small></button>`).join('')}</div><small class="sub">Si te equivocas de nivel, la entrada vuelve sola a tu cartera.</small>`);
    h.onclick = e => { const b = e.target.closest('[data-niv]'); if (b) { h.cerrar(); hojaEntrada(b.dataset.niv, codigo); } };
  }).catch(e => aviso(e.message));
}
function pintarEstadoCash(msg) { const b = $('#barra', raiz); if (b) b.innerHTML = `<div class="quien">${esc(msg)}</div>`; else aviso(msg); }
