// A'LIVE · Replayer de manos: montar manos (torneo o cash) jugándolas paso a paso y reproducirlas.
// Las manos se guardan solo en este dispositivo (IndexedDB de la persona).
import * as M from './motor.js';
import { estadisticasJugadores } from './estadisticas.js';
import { pintarMesa, reiniciarAnimaciones, htmlCarta, cifra, esc, hoja, aviso, elegirCartas } from './mesa.js';

const $ = (s, r = document) => r.querySelector(s);
let BD = null, raiz = null, ajustes = null, volverA = null, repintar = null;
addEventListener('resize', () => { if (repintar && $('#mesa', raiz)) repintar(); });

// ---------- Almacén ----------
function abrir(usuario) {
  return new Promise((ok, mal) => { const r = indexedDB.open('alive-poquer-' + usuario, 1); r.onupgradeneeded = () => r.result.createObjectStore('manos', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
}
const tx = (modo, fn) => new Promise((ok, mal) => { const t = BD.transaction('manos', modo); const q = fn(t.objectStore('manos')); t.oncomplete = () => ok(q && q.result); t.onerror = () => mal(t.error); });
const todas = () => tx('readonly', s => s.getAll());
const una = id => tx('readonly', s => s.get(id));
const guardar = m => tx('readwrite', s => s.put(m));
const borrar = id => tx('readwrite', s => s.delete(id));

export async function guardarManoExterna(m) { await guardar(m); }
export async function iniciarReplayer(elRaiz, usuario, opts) { raiz = elRaiz; ajustes = opts; BD = await abrir(usuario); }

// ---------- Lista ----------
export async function pintarLista(volver) {
  volverA = volver;
  let manos = (await todas()).sort((a, b) => b.creada - a.creada);
  if (!manos.length && !localStorage.getItem('poquer-ejemplo')) { localStorage.setItem('poquer-ejemplo', '1'); await guardar(EJEMPLO()); manos = await todas(); }
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Replayer de manos</h1><button class="ico b-plano" data-a="stats" title="Estadísticas de jugadores">📊</button><button class="ico b-plano" data-a="importar" title="Importar">⇩</button></div>
    <button class="b-oro" data-a="nueva" style="padding:16px;font-size:17px">＋ Montar una mano</button>
    <div class="lista-manos">${manos.length ? manos.map(m => {
      const h = m.jugadores.find(j => j.heroe);
      return `<button class="item-mano" data-id="${m.id}"><span class="mini">${(h && h.cartas ? h.cartas : [null, null]).map(c => htmlCarta(c)).join('')}</span><span class="txt"><b>${esc(m.titulo || 'Mano sin título')}</b><small>${m.formato === 'cash' ? 'Cash' : 'Torneo'} · ${m.sb}/${m.bb}${m.ante ? ' · ante ' + m.ante : ''} · ${m.jugadores.length} jug. · ${new Date(m.creada).toLocaleDateString('es-ES')}</small></span><span style="color:var(--gold);font-size:22px">▶</span></button>`;
    }).join('') : '<p class="vacio-txt">Aún no hay manos. Pulsa «Montar una mano»: eliges la mesa, los jugadores y la juegas acción por acción.</p>'}</div>
    <div class="ayuda-rep"><b>Trucos</b><span>🃏 Las manos que juegues en «Póker online» se guardan aquí: al acabar cada mano, pulsa «💾 Guardar esta mano en el replayer».</span><span>⇩ Arriba a la derecha importas manos que te pasen (archivo .json); desde cada mano puedes exportarla.</span><span>🔒 Las manos se quedan solo en este móvil.</span></div>
    <input type="file" accept="application/json,.json" id="f-imp" hidden></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => volverA();
  raiz.querySelector('[data-a=nueva]').onclick = () => editarMesa(nuevaMano());
  raiz.querySelector('[data-a=stats]').onclick = () => pintarStats(manos);
  raiz.querySelector('[data-a=importar]').onclick = () => $('#f-imp', raiz).click();
  $('#f-imp', raiz).onchange = async e => {
    try { const d = JSON.parse(await e.target.files[0].text()); const lista = Array.isArray(d) ? d : [d]; let n = 0;
      for (const m of lista) if (m && Array.isArray(m.jugadores) && Array.isArray(m.acciones)) { m.id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); m.creada = m.creada || Date.now(); await guardar(m); n++; }
      aviso(n ? n + (n === 1 ? ' mano importada' : ' manos importadas') : 'El archivo no tiene manos válidas'); pintarLista(volverA);
    } catch { aviso('No se ha podido leer el archivo'); }
  };
  raiz.querySelectorAll('.item-mano').forEach(b => b.onclick = async () => reproducir(await una(b.dataset.id)));
}

// Mano de ejemplo para ver cómo funciona (se puede borrar).
const EJEMPLO = () => ({ id: 'ejemplo', creada: Date.now(), titulo: 'Ejemplo · AQ de corazones contra 99', formato: 'torneo', asientos: 8, boton: 5, sb: 1500, bb: 3000, ante: 3000, anteTipo: 'bb', straddle: 0, stackDefecto: 90000,
  jugadores: [{ s: 0, nombre: 'Laura', stack: 74000, cartas: null }, { s: 1, nombre: 'Marco', stack: 120000, cartas: null }, { s: 2, nombre: 'Yo', stack: 96000, cartas: ['Ah', 'Qh'], heroe: true }, { s: 3, nombre: 'Rafa', stack: 51000, cartas: null }, { s: 4, nombre: 'Iván', stack: 88000, cartas: null }, { s: 5, nombre: 'Sofía', stack: 64000, cartas: ['9s', '9d'] }, { s: 6, nombre: 'Tomás', stack: 140000, cartas: null }, { s: 7, nombre: 'Nadia', stack: 45000, cartas: null }],
  acciones: [{ t: 'fold' }, { t: 'fold' }, { t: 'raise', a: 6600 }, { t: 'fold' }, { t: 'fold' }, { t: 'raise', a: 21000 }, { t: 'fold' }, { t: 'fold' }, { t: 'call' }, { t: 'check' }, { t: 'allin' }, { t: 'call' }],
  board: ['Kh', '7h', '2c', '9c', '4h'], ganador: null, notas: 'Mano de ejemplo para ver el replayer. Puedes borrarla desde ⋯.' });

function nuevaMano() {
  return { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), creada: Date.now(), titulo: '', formato: 'torneo', asientos: 8, boton: 0, sb: 500, bb: 1000, ante: 1000, anteTipo: 'bb', straddle: 0, variante: 'NLH', bombPot: 0, tableros: 1, runIt: 1, jugadores: [], acciones: [], board: [], board2: [], ganador: null, notas: '', stackDefecto: 30000 };
}

// ---------- Estadísticas de jugadores (VPIP, PFR, 3bet) ----------
function pintarStats(manos) {
  const l = estadisticasJugadores(manos); const pc = x => x == null ? '—' : Math.round(x * 100) + ' %';
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Jugadores</h1><span style="width:42px"></span></div>
    <div class="panel">${l.length ? `<div class="br-tabla st-tabla"><span>Jugador</span><span>Manos</span><span>VPIP</span><span>PFR</span><span>3bet</span>
      ${l.map(x => `<b>${esc(x.nombre)}</b><span>${x.manos}</span><span>${pc(x.pVpip)}</span><span>${pc(x.pPfr)}</span><span>${x.op3 ? pc(x.p3bet) + `<small> ${x.tres}/${x.op3}</small>` : '—'}</span>`).join('')}</div>` : '<p class="sub">Monta manos para ver aquí cómo juega cada rival.</p>'}</div>
    <p class="sub">Sale de las manos guardadas en el replayer (por nombre del jugador). VPIP: pone dinero preflop por voluntad. PFR: hace raise preflop. 3bet: hace 3bet ante un raise, sobre las veces que pudo. Con pocas manos los porcentajes engañan; los bomb pots no cuentan.</p></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => pintarLista(volverA);
}

// ---------- Paso 1: la mesa ----------
function editarMesa(m) {
  const tieneAcc = m.acciones.length > 0;
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Montar mano · 1/3</h1><span style="width:42px"></span></div>
    <div class="panel">
      <label>Título (opcional)<input id="e-tit" maxlength="70" placeholder="p. ej. Burbuja del Main Event, AK vs QQ" value="${esc(m.titulo)}"></label>
      <label>Formato<div class="chips-sel" id="e-form"><button data-v="torneo">Torneo</button><button data-v="cash">Cash</button></div></label>
      <label>Jugadores en la mesa<div class="chips-sel" id="e-asi">${[2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-v="${n}">${n}</button>`).join('')}</div></label>
      <div class="fila"><label>Ciega pequeña<input id="e-sb" type="number" inputmode="numeric" min="0" value="${m.sb}"></label><label>Ciega grande<input id="e-bb" type="number" inputmode="numeric" min="1" value="${m.bb}"></label></div>
      <div class="fila"><label>Ante<input id="e-ante" type="number" inputmode="numeric" min="0" value="${m.ante}"></label><label>Tipo de ante<select id="e-at"><option value="bb">BB ante (lo pone la BB)</option><option value="todos">Todos ponen ante</option><option value="no">Sin ante</option></select></label></div>
      <div class="fila" id="e-strf"><label>Straddle (0 = sin straddle)<input id="e-str" type="number" inputmode="numeric" min="0" value="${m.straddle || 0}"></label><label>Stack inicial por defecto<input id="e-stk" type="number" inputmode="numeric" min="1" value="${m.stackDefecto || 30000}"></label></div>
      ${tieneAcc ? '<p class="sub">Esta mano ya tiene acciones: si cambias la mesa, se borran las acciones y el board.</p>' : ''}
    </div>
    <div class="panel"><b>Juego</b>
      <div class="chips-sel" id="e-var">${[['NLH', "Hold'em"], ['PLO', 'Omaha 4'], ['PLO5', 'Omaha 5'], ['PLO6', 'Omaha 6']].map(([v, n]) => `<button data-v="${v}">${n}</button>`).join('')}</div>
      <label>Bomb pot: lo que pone cada uno (0 = no es bomb pot)<input id="e-bomb" type="number" inputmode="numeric" min="0" value="${m.bombPot || 0}"></label>
      <div class="chips-sel"><button id="e-doble">Doble board</button><button id="e-rit">Run it twice</button></div>
      <small class="sub">Bomb pot: todos ponen lo mismo y se empieza en el flop. Doble board: dos boards a la vez y cada uno se lleva la mitad del bote. Run it twice: si quedan todos all-in antes del river, se reparte dos veces.</small></div>
    <button class="b-oro" data-a="sig" style="padding:15px">Siguiente: jugadores</button></div>`;
  const marca = (cont, v) => cont.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v == v));
  marca($('#e-form', raiz), m.formato); marca($('#e-asi', raiz), m.asientos); $('#e-at', raiz).value = m.anteTipo;
  m.variante = m.variante || 'NLH'; marca($('#e-var', raiz), m.variante);
  const marcaExtra = () => { $('#e-doble', raiz).classList.toggle('on', +m.tableros === 2); $('#e-rit', raiz).classList.toggle('on', +m.runIt === 2); }; marcaExtra();
  $('#e-var', raiz).onclick = e => { const b = e.target.closest('button'); if (!b) return; m.variante = b.dataset.v; marca($('#e-var', raiz), m.variante); };
  $('#e-doble', raiz).onclick = () => { m.tableros = +m.tableros === 2 ? 1 : 2; if (m.tableros === 2) m.runIt = 1; marcaExtra(); };
  $('#e-rit', raiz).onclick = () => { m.runIt = +m.runIt === 2 ? 1 : 2; if (m.runIt === 2) m.tableros = 1; marcaExtra(); };
  const antesJuego = JSON.stringify([m.variante, m.bombPot, m.tableros, m.runIt]);
  $('#e-form', raiz).onclick = e => { const b = e.target.closest('button'); if (!b) return; m.formato = b.dataset.v; marca($('#e-form', raiz), m.formato); if (m.formato === 'cash' && m.anteTipo === 'bb') { $('#e-at', raiz).value = 'no'; $('#e-ante', raiz).value = 0; } };
  $('#e-asi', raiz).onclick = e => { const b = e.target.closest('button'); if (!b) return; m.asientos = +b.dataset.v; marca($('#e-asi', raiz), m.asientos); };
  raiz.querySelector('[data-a=volver]').onclick = () => pintarLista(volverA);
  raiz.querySelector('[data-a=sig]').onclick = () => {
    const antes = JSON.stringify([m.asientos, m.sb, m.bb, m.ante, m.anteTipo, m.straddle]) + antesJuego;
    m.bombPot = Math.max(0, +$('#e-bomb', raiz).value || 0);
    m.titulo = $('#e-tit', raiz).value.trim(); m.sb = Math.max(0, +$('#e-sb', raiz).value || 0); m.bb = Math.max(1, +$('#e-bb', raiz).value || 1);
    m.ante = Math.max(0, +$('#e-ante', raiz).value || 0); m.anteTipo = m.ante ? $('#e-at', raiz).value : 'no'; m.straddle = Math.max(0, +$('#e-str', raiz).value || 0); m.stackDefecto = Math.max(1, +$('#e-stk', raiz).value || 30000);
    if (m.sb > m.bb) return aviso('La ciega pequeña no puede ser mayor que la grande');
    if (m.straddle && m.straddle < m.bb * 2) return aviso('El straddle suele ser el doble de la BB o más');
    m.jugadores = m.jugadores.filter(j => j.s < m.asientos);
    if (antes !== JSON.stringify([m.asientos, m.sb, m.bb, m.ante, m.anteTipo, m.straddle]) + JSON.stringify([m.variante, m.bombPot, m.tableros, m.runIt])) { m.acciones = []; m.board = []; m.board2 = []; m.ganador = null; }
    const k = M.nCartas(m); m.jugadores.forEach(j => { if (j.cartas && j.cartas.length !== k) j.cartas = null; });
    if (m.boton >= m.asientos) m.boton = 0;
    editarJugadores(m);
  };
}

// ---------- Paso 2: jugadores ----------
const cartasUsadas = (m, salvo) => [...m.board, ...(m.board2 || []), ...m.jugadores.filter(j => j !== salvo).flatMap(j => j.cartas || [])].filter(Boolean);
function editarJugadores(m) {
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Montar mano · 2/3</h1><span style="width:42px"></span></div>
    <p class="sub" style="text-align:center">Toca un asiento para poner jugador, stack y cartas. Toca a un jugador para editarlo o darle el botón.</p>
    <div class="mesa-caja" id="mesa"></div>
    <div class="fila"><button class="b-plano" data-a="rellenar">Rellenar asientos vacíos</button><button class="b-plano" data-a="giro">Mover botón ⟳</button></div>
    <button class="b-oro" data-a="sig" style="padding:15px">Siguiente: jugar la mano</button></div>`;
  const pinta = () => {
    const heroe = m.jugadores.find(j => j.heroe); const pos = M.posiciones(m);
    reiniciarAnimaciones($('#mesa', raiz));
    pintarMesa($('#mesa', raiz), { asientos: m.asientos, abajo: heroe ? heroe.s : 0, boton: m.boton, bote: null, board: [], unidad: 'fichas', bb: m.bb, mostrarVacios: true,
      jugadores: m.jugadores.map(j => ({ s: j.s, nombre: j.nombre, stack: j.stack, pos: pos[j.s], cartas: j.cartas && j.cartas.length ? j.cartas : null, heroe: j.heroe })) });
  };
  pinta(); repintar = pinta;
  $('#mesa', raiz).onclick = e => { const a = e.target.closest('.asiento'); if (a) editarAsiento(m, +a.dataset.s, pinta); };
  raiz.querySelector('[data-a=volver]').onclick = () => editarMesa(m);
  raiz.querySelector('[data-a=rellenar]').onclick = () => { for (let s = 0; s < m.asientos; s++) if (!m.jugadores.some(j => j.s === s)) m.jugadores.push({ s, nombre: 'Jugador ' + (s + 1), stack: m.stackDefecto, cartas: null, heroe: false }); if (!m.jugadores.some(j => j.heroe)) m.jugadores.sort((a, b) => a.s - b.s)[0].heroe = true; m.acciones = []; m.board = []; pinta(); };
  raiz.querySelector('[data-a=giro]').onclick = () => { const occ = M.ocupados(m); if (occ.length < 2) return; const i = occ.indexOf(m.boton); m.boton = occ[(i + 1) % occ.length]; m.acciones = []; m.board = []; pinta(); };
  raiz.querySelector('[data-a=sig]').onclick = () => {
    if (m.jugadores.length < 2) return aviso('Hacen falta al menos 2 jugadores');
    if (!M.ocupados(m).includes(m.boton)) m.boton = M.ocupados(m)[0];
    grabar(m);
  };
}

function editarAsiento(m, s, alCambiar) {
  let j = m.jugadores.find(x => x.s === s); const nuevo = !j;
  if (!j) j = { s, nombre: '', stack: m.stackDefecto, cartas: null, heroe: !m.jugadores.some(x => x.heroe) };
  const h = hoja(`<h3>Asiento ${s + 1}</h3>
    <label>Nombre<input id="j-n" maxlength="18" value="${esc(j.nombre)}" placeholder="Nick o nombre"></label>
    <label>Stack (fichas, o en ciegas: «45bb»)<input id="j-s" inputmode="decimal" value="${j.stack}"></label>
    <label>Cartas<div class="fila"><span id="j-c" style="display:flex;gap:${M.nCartas(m) > 2 ? 2 : 6}px;flex:0 0 auto;container-type:inline-size;width:${M.nCartas(m) > 2 ? M.nCartas(m) * 30 : 92}px"></span><button class="b-plano" id="j-bc">Elegir cartas</button></div></label>
    <div class="chips-sel"><button id="j-h">Soy yo (héroe)</button><button id="j-d">Botón aquí</button></div>
    <div class="fila">${nuevo ? '' : '<button class="b-rojo" id="j-q">Quitar</button>'}<button class="b-oro" id="j-ok">Guardar</button></div>`);
  const K = M.nCartas(m), anchoC = K > 2 ? 28 : 42;
  const pc = () => { $('#j-c', h).innerHTML = (j.cartas || Array(K).fill(null)).map(c => htmlCarta(c).replace('class="carta', `style="width:${anchoC}px;height:${Math.round(anchoC * 1.38)}px;border-radius:6px;font-size:${K > 2 ? 15 : 20}px" class="carta`)).join(''); $('#j-h', h).classList.toggle('on', !!j.heroe); $('#j-d', h).classList.toggle('on', m.boton === s); };
  pc();
  $('#j-bc', h).onclick = async () => { const c = await elegirCartas({ titulo: 'Cartas de ' + ($('#j-n', h).value || 'asiento ' + (s + 1)), cuantas: K, usadas: cartasUsadas(m, j), actuales: j.cartas || [], permitirVacio: true, validos: [0, K] }); if (c) { j.cartas = c.length ? c : null; pc(); } };
  $('#j-h', h).onclick = () => { j.heroe = !j.heroe; pc(); };
  $('#j-d', h).onclick = () => { m.boton = s; pc(); };
  if (!nuevo) $('#j-q', h).onclick = () => { m.jugadores = m.jugadores.filter(x => x !== j); m.acciones = []; m.board = []; m.board2 = []; h.cerrar(); alCambiar(); };
  $('#j-ok', h).onclick = () => {
    const crudo = $('#j-s', h).value.trim().toLowerCase().replace(/\./g, '').replace(',', '.');
    const stack = Math.round(/bb$/.test(crudo) ? parseFloat(crudo) * m.bb : /k$/.test(crudo) ? parseFloat(crudo) * 1000 : +crudo);
    if (!(stack > 0)) return aviso('El stack tiene que ser mayor que 0 (p. ej. 30000, 45bb o 30k)');
    const cambiaStack = j.stack !== stack;
    j.nombre = $('#j-n', h).value.trim() || 'Jugador ' + (s + 1); j.stack = stack;
    if (j.heroe) m.jugadores.forEach(x => { if (x !== j) x.heroe = false; });
    if (nuevo) m.jugadores.push(j);
    if (nuevo || cambiaStack) { m.acciones = []; m.board = []; m.board2 = []; }
    h.cerrar(); alCambiar();
  };
}

// ---------- Paso 3: jugar la mano para grabarla ----------
function rehacer(m) {
  const st = M.nuevaMesa(m); const eventos = []; let ia = 0, ib = 0, error = null;
  for (let g = 0; g < 400 && !st.fin; g++) {
    if (st.necesita === 'accion') { if (ia >= m.acciones.length) break; const e = M.aplicar(st, m.acciones[ia]); if (e) { error = e; m.acciones.length = ia; break; } ia++; eventos.push('a'); }
    else if (['flop', 'turn', 'river'].includes(st.necesita)) { const n = st.necesita === 'flop' ? 3 : 1; if (ib + n > m.board.length || (st.dobleBoard && ib + n > (m.board2 || []).length)) break; M.ponerBoard(st, m.board.slice(ib, ib + n), st.dobleBoard ? m.board2.slice(ib, ib + n) : null); ib += n; eventos.push('b' + n); }
    else break;
  }
  m.board.length = ib; // cartas de board que ya no se usan (tras deshacer) se quitan
  if (st.dobleBoard) m.board2.length = Math.min((m.board2 || []).length, ib);
  else if (+m.runIt === 2 && m.board2 && m.board2.length && !(st.necesita === 'showdown' && M.runItValido(m, st))) m.board2 = [];
  return { st, eventos, error };
}
function deshacer(m) {
  const { eventos } = rehacer(m); const u = eventos.pop(); if (!u) return;
  if (u === 'a') m.acciones.pop(); else { m.board.splice(m.board.length - +u[1]); if (+m.tableros === 2) m.board2.splice(m.board2.length - +u[1]); }
  if (+m.runIt === 2) m.board2 = [];
  m.ganador = null;
}

function vistaGrabando(m, st) {
  const pos = M.posiciones(m); const heroe = m.jugadores.find(j => j.heroe);
  return { asientos: m.asientos, abajo: heroe ? heroe.s : 0, boton: m.boton, bote: st.bote + st.occ.reduce((a, s) => a + st.j[s].apuesta, 0), board: st.board, board2: st.dobleBoard ? st.board2 : (m.board2 && m.board2.length === 5 ? m.board2 : null), nCartas: M.nCartas(m), unidad: 'fichas', bb: m.bb,
    jugadores: m.jugadores.map(j => { const p = st.j[j.s]; return { s: j.s, nombre: j.nombre, stack: p.stack, pos: pos[j.s], cartas: p.fold ? null : j.cartas && j.cartas.length ? j.cartas : 'dorso', apuesta: p.apuesta, fold: p.fold, allin: p.allin, turno: st.turno === j.s, accion: p.accion, heroe: j.heroe }; }) };
}

function grabar(m) {
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista con-barra">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Montar mano · 3/3</h1><button class="ico b-plano" data-a="deshacer" title="Deshacer">↶</button></div>
    <div class="mesa-caja" id="mesa"></div>
    <div class="barra-accion" id="barra"></div></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => editarJugadores(m);
  raiz.querySelector('[data-a=deshacer]').onclick = () => { deshacer(m); paso(); };
  const paso = async () => {
    const { st } = rehacer(m);
    pintarMesa($('#mesa', raiz), vistaGrabando(m, st)); repintar = () => pintarMesa($('#mesa', raiz), vistaGrabando(m, st));
    const barra = $('#barra', raiz);
    if (st.fin) return terminar(m, st);
    if (['flop', 'turn', 'river'].includes(st.necesita)) {
      const k = st.necesita, n = k === 'flop' ? 3 : 1;
      barra.innerHTML = `<div class="quien">Toca repartir el <b>${M.NOMBRE_CALLE[k]}</b></div><button class="b-oro" id="b-board">Elegir ${n === 3 ? 'las 3 cartas del flop' : 'la carta del ' + k}</button>`;
      const pedir = async () => {
        const c = await elegirCartas({ titulo: M.NOMBRE_CALLE[k] + (st.dobleBoard ? ' · board 1' : ''), cuantas: n, usadas: cartasUsadas(m) }); if (!c || c.length !== n) return;
        if (st.dobleBoard) { m.board2 = m.board2 || []; const c2 = await elegirCartas({ titulo: M.NOMBRE_CALLE[k] + ' · board 2', cuantas: n, usadas: [...cartasUsadas(m), ...c] }); if (!c2 || c2.length !== n) return; m.board2.push(...c2); }
        m.board.push(...c); paso();
      };
      $('#b-board', barra).onclick = pedir; pedir(); return;
    }
    if (st.necesita === 'showdown' && !st.dobleBoard && +m.runIt === 2 && st.corteRIT != null && st.corteRIT < 5 && !M.runItValido(m, st)) {
      const faltan = 5 - st.corteRIT;
      barra.innerHTML = `<div class="quien"><b>Run it twice</b>: elige las ${faltan} cartas de la segunda vuelta (el ${st.corteRIT ? 'board hasta el ' + (st.corteRIT === 3 ? 'flop' : 'turn') : 'preflop'} es común)</div><div class="fila"><button class="b-oro" id="b-rit">Elegir segunda vuelta</button><button class="b-plano" id="b-una">Solo una vuelta</button></div>`;
      const pedir2 = async () => { const c = await elegirCartas({ titulo: 'Segunda vuelta', cuantas: faltan, usadas: cartasUsadas(m) }); if (c && c.length === faltan) { m.board2 = st.board.slice(0, st.corteRIT).concat(c); paso(); } };
      $('#b-rit', barra).onclick = pedir2; $('#b-una', barra).onclick = () => { m.runIt = 1; m.board2 = []; paso(); }; return;
    }
    if (st.necesita === 'showdown') return showdown(m, st, paso);
    const o = M.opciones(st); const j = m.jugadores.find(x => x.s === o.jugador); const p = st.j[o.jugador];
    const boteTotal = st.bote + st.occ.reduce((a, s) => a + st.j[s].apuesta, 0);
    const min = o.minTotal, max = o.maxTotal;
    barra.innerHTML = `<div class="quien">Habla <b>${esc(j.nombre)}</b> (${M.posiciones(m)[o.jugador] || ''}) · ${M.NOMBRE_CALLE[st.calle]} · tiene ${cifra(p.stack)}</div>
      ${o.puedeSubir ? `<div class="atajos" id="atajos"></div><div class="deslizador"><input type="range" id="r-a" min="${min}" max="${max}" step="1" value="${min}"><input type="number" id="n-a" inputmode="numeric" min="${min}" max="${max}" value="${min}"></div>` : ''}
      <div class="botones-acc ${o.puedeSubir ? 'cuatro' : 'dos'}"><button class="b-plano" data-t="fold">Fold</button>${o.puedeCheck ? '<button class="b-verde" data-t="check">Check</button>' : `<button class="b-verde" data-t="call">${o.paga >= p.stack ? 'All-in' : 'Call'} ${cifra(o.paga)}</button>`}${o.puedeSubir ? `<button class="b-oro" data-t="sube">${o.esBet ? 'Bet' : 'Raise'}</button><button class="b-rojo" data-t="allin">All-in</button>` : ''}</div>`;
    if (o.puedeSubir) {
      const r = $('#r-a', barra), nI = $('#n-a', barra); const sync = v => { v = Math.max(min, Math.min(max, Math.round(v))); r.value = v; nI.value = v; $('[data-t=sube]', barra).textContent = (o.esBet ? 'Bet ' : 'Raise ') + cifra(v); };
      r.oninput = () => sync(+r.value); nI.onchange = () => sync(+nI.value); sync(min);
      const at = st.calle === 'pre' && o.esBet === false && st.apuestaMax <= (m.straddle || m.bb) ? [['2x', 2 * st.apuestaMax], ['2,5x', 2.5 * st.apuestaMax], ['3x', 3 * st.apuestaMax]] : st.apuestaMax > 0 ? [['x2,5', st.apuestaMax * 2.5], ['x3', st.apuestaMax * 3]] : [];
      const pctBote = f => p.apuesta + Math.round((boteTotal + 2 * (st.apuestaMax - p.apuesta)) * f) + (st.apuestaMax - p.apuesta);
      at.push(['⅓ bote', pctBote(1 / 3)], ['½ bote', pctBote(.5)], ['⅔ bote', pctBote(2 / 3)], ['Bote', pctBote(1)]);
      $('#atajos', barra).innerHTML = at.filter(([, v]) => v >= min && v <= max).map(([t, v]) => `<button data-v="${Math.round(v)}">${t}</button>`).join('');
      $('#atajos', barra).onclick = e => { const b = e.target.closest('button'); if (b) sync(+b.dataset.v); };
    }
    barra.onclick = e => {
      const b = e.target.closest('[data-t]'); if (!b) return; let t = b.dataset.t; const acc = { t };
      if (t === 'sube') { acc.t = o.esBet ? 'bet' : 'raise'; acc.a = +$('#n-a', barra).value; }
      const prueba = JSON.parse(JSON.stringify(m)); prueba.acciones.push(acc); const r2 = rehacer(prueba);
      if (r2.error) return aviso(r2.error);
      m.acciones.push(acc); paso();
    };
  };
  paso();
}

async function showdown(m, st, seguir) {
  const vivos = st.occ.filter(s => !st.j[s].fold);
  const K = M.nCartas(m);
  const sinCartas = vivos.filter(s => { const j = m.jugadores.find(x => x.s === s); return !(j.cartas && j.cartas.length === K); });
  const barra = $('#barra', raiz);
  if (sinCartas.length) {
    barra.innerHTML = `<div class="quien"><b>Showdown</b>: faltan las cartas de ${sinCartas.map(s => esc(m.jugadores.find(x => x.s === s).nombre)).join(', ')}</div>
      <div class="fila"><button class="b-oro" id="b-ver">Poner sus cartas</button><button class="b-plano" id="b-gan">No se vieron: elegir ganador</button></div>`;
    $('#b-ver', barra).onclick = async () => { for (const s of sinCartas) { const j = m.jugadores.find(x => x.s === s); const c = await elegirCartas({ titulo: 'Cartas de ' + j.nombre, cuantas: K, usadas: cartasUsadas(m, j), permitirVacio: true, validos: [0, K] }); if (c && c.length === K) j.cartas = c; } seguir(); };
    $('#b-gan', barra).onclick = () => {
      const h = hoja(`<h3>¿Quién se lleva el bote?</h3><div class="lista-manos">${vivos.map(s => `<button class="item-mano" data-s="${s}"><span class="txt"><b>${esc(m.jugadores.find(x => x.s === s).nombre)}</b></span></button>`).join('')}</div>`);
      h.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; m.ganador = +b.dataset.s; h.cerrar(); terminar(m, null); };
    };
    return;
  }
  terminar(m, null);
}

async function terminar(m, _st) {
  const r = M.pasos(m); const fin = r.pasos.at(-1).st;
  if (fin.reparto && fin.reparto.some(x => !x.gan)) { aviso('Falta decidir quién gana algún bote'); }
  if (!m.titulo) { const h = m.jugadores.find(j => j.heroe); m.titulo = (h && h.cartas ? h.cartas.map(c => c[0].replace('T', '10')).join('') + (h.cartas[0][1] === h.cartas[1][1] ? 's' : 'o') + ' · ' : '') + (m.formato === 'cash' ? 'Cash ' : 'Torneo ') + m.sb + '/' + m.bb; }
  await guardar(m); aviso('Mano guardada'); reproducir(m, true);
}

// ---------- Reproductor ----------
function reproducir(m, alFinal = false) {
  const r = M.pasos(m); const P = r.pasos;
  let i = alFinal ? P.length - 1 : 0, juega = false, vel = 1, temp = null;
  let unidad = localStorage.getItem('poquer-unidad') || 'fichas', verTodas = localStorage.getItem('poquer-vertodas') === '1', conEq = localStorage.getItem('poquer-eq') === '1';
  const pos = M.posiciones(m); const heroe = m.jugadores.find(j => j.heroe);
  const cacheEq = {};
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1 style="font-size:17px">${esc(m.titulo)}</h1><button class="ico b-plano" data-a="menu">⋯</button></div>
    ${r.error ? `<p class="sub" style="color:var(--red)">${esc(r.error)}</p>` : ''}
    <div class="dos-col"><div class="col-mesa" style="display:flex;flex-direction:column;gap:12px">
    <div class="mesa-caja" id="mesa"></div>
    <div class="progreso" id="prog"><i></i></div>
    <div class="paso-txt" id="ptxt"></div>
    <div class="controles"><button class="b-plano" data-c="ini">⏮</button><button class="b-plano" data-c="atras">◀</button><button class="b-oro play" data-c="play">▶</button><button class="b-plano" data-c="sig">▶︎▏</button><button class="b-plano" data-c="fin">⏭</button></div>
    <div class="chips-sel" style="justify-content:center"><button data-v="0.5">0,5x</button><button data-v="1">1x</button><button data-v="2">2x</button><span style="width:10px"></span><button data-u="fichas">Fichas</button><button data-u="bb">BB</button></div>
    <div class="chips-sel" style="justify-content:center"><button data-o="todas">Ver todas las cartas</button><button data-o="eq">Equity %</button></div>
    </div><div class="col-info">
    <div class="panel"><b>Resultado</b><div class="resultado" id="res"></div></div>
    <div class="panel"><b>Historial</b><div class="registro" id="reg"></div></div>
    ${m.notas ? `<div class="panel"><b>Notas</b><p class="sub" style="color:var(--ink);white-space:pre-wrap">${esc(m.notas)}</p></div>` : ''}</div></div></div>`;
  const marcar = () => { raiz.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', +b.dataset.v === vel)); raiz.querySelectorAll('[data-u]').forEach(b => b.classList.toggle('on', b.dataset.u === unidad)); $('[data-o=todas]', raiz).classList.toggle('on', verTodas); $('[data-o=eq]', raiz).classList.toggle('on', conEq); };
  // Historial agrupado por calle
  const reg = $('#reg', raiz);
  let htmlReg = '', calleAct = null;
  P.forEach((p, k) => {
    const c = p.calle || (k === 0 ? 'pre' : null);
    const bd = c === 'rit' ? p.st.board2 : p.st.board;
    if (c && c !== calleAct) { calleAct = c; htmlReg += `<div class="calle">${M.NOMBRE_CALLE[c]}${bd.length ? ' <span style="display:flex;gap:3px;container-type:inline-size;width:' + (bd.length * 26) + 'px">' + bd.map(x => htmlCarta(x).replace('class="carta', 'style="width:23px;height:32px;border-radius:4px" class="carta')).join('') + '</span>' : ''}</div>`; if (k) return; }
    htmlReg += `<div class="linea" data-k="${k}">${esc(p.txt)}</div>`;
  });
  reg.innerHTML = htmlReg;
  reg.onclick = e => { const l = e.target.closest('[data-k]'); if (l) { para(); i = +l.dataset.k; pinta(); } };
  const fin = P.at(-1).st;
  $('#res', raiz).innerHTML = m.jugadores.slice().sort((a, b) => a.s - b.s).map(j => { const d = fin.j[j.s].stack - j.stack; return `<span>${esc(j.nombre)} <small style="color:var(--mut)">${pos[j.s] || ''}</small></span><span class="${d > 0 ? 'mas' : d < 0 ? 'menos' : 'cero'}">${d > 0 ? '+' : ''}${cifra(d, unidad, m.bb)}</span>`; }).join('');
  const pinta = () => {
    const p = P[i]; const st = p.st; const ultimo = i === P.length - 1;
    const enShow = ultimo && st.manos && Object.keys(st.manos).length > 1;
    let ganadoras = null; const gan = {};
    if (ultimo && st.reparto) { st.reparto.forEach(x => (x.gan || []).forEach(s => gan[s] = (gan[s] || 0) + x.cant / x.gan.length)); const g0 = Object.keys(gan)[0]; if (enShow && g0 != null && st.manos[g0]) ganadoras = st.manos[g0].cartas; }
    let eqs = null;
    if (conEq && !ultimo) {
      const vivos = st.occ.filter(s => !st.j[s].fold); const manos = vivos.map(s => m.jugadores.find(x => x.s === s).cartas);
      if (vivos.length > 1 && M.nCartas(m) === 2 && !st.dobleBoard && manos.every(c => c && c.length === 2)) { eqs = cacheEq[i] || (cacheEq[i] = M.equity(manos, st.board, 700)); eqs = Object.fromEntries(vivos.map((s, k) => [s, eqs[k]])); }
    }
    const boteVis = st.bote + st.occ.reduce((a, s) => a + st.j[s].apuesta, 0);
    pintarMesa($('#mesa', raiz), { asientos: m.asientos, abajo: heroe ? heroe.s : 0, boton: m.boton, bote: ultimo && st.reparto ? st.reparto.reduce((a, x) => a + x.cant, 0) : boteVis, board: st.board, board2: st.board2 && st.board2.length ? st.board2 : null, nCartas: M.nCartas(m), unidad, bb: m.bb, ganadoras,
      jugadores: m.jugadores.map(j => { const q = st.j[j.s]; const conocidas = j.cartas && j.cartas.length === M.nCartas(m);
        const ver = conocidas && (j.heroe || verTodas || (enShow && !q.fold));
        return { s: j.s, nombre: j.nombre, stack: q.stack, pos: pos[j.s], cartas: q.fold && !ver ? null : ver ? j.cartas : 'dorso', apuesta: q.apuesta, fold: q.fold, allin: q.allin, turno: p.s === j.s, accion: ultimo ? '' : p.s === j.s && st.ultimo ? st.ultimo.txt : q.accion, heroe: j.heroe, gana: gan[j.s] ? Math.round(gan[j.s]) : 0, mano: enShow && !q.fold && st.manos[j.s] ? st.manos[j.s].nombre + (st.manos2 && st.manos2[j.s] ? ' / ' + st.manos2[j.s].nombre : '') : '', eq: eqs && eqs[j.s] != null ? eqs[j.s] : null };
      }) });
    $('#ptxt', raiz).textContent = p.txt + (ultimo && st.reparto ? ' · ' + st.reparto.map(x => x.nombre + ' ' + cifra(x.cant, unidad, m.bb) + (x.gan ? ' para ' + x.gan.map(s => m.jugadores.find(j => j.s === s).nombre).join(' y ') + (x.mano ? ' (' + x.mano + ')' : '') : '')).join(' · ') : '');
    $('#prog i', raiz).style.width = (P.length > 1 ? (i / (P.length - 1)) * 100 : 100) + '%';
    reg.querySelectorAll('.linea').forEach(l => l.classList.toggle('actual', +l.dataset.k === i));
    $('[data-c=play]', raiz).textContent = juega ? '⏸' : '▶';
    marcar();
  };
  const para = () => { juega = false; clearTimeout(temp); };
  const avanza = () => { if (!juega) return; if (i >= P.length - 1) { para(); pinta(); return; } i++; pinta(); temp = setTimeout(avanza, (P[i].calle ? 1500 : 1050) / vel); };
  raiz.querySelector('.controles').onclick = e => { const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
    if (c === 'play') { if (juega) para(); else { if (i >= P.length - 1) { i = 0; reiniciarAnimaciones($('#mesa', raiz)); } juega = true; temp = setTimeout(avanza, 500 / vel); } }
    else { para(); if (c === 'ini') { i = 0; reiniciarAnimaciones($('#mesa', raiz)); } if (c === 'atras') { i = Math.max(0, i - 1); reiniciarAnimaciones($('#mesa', raiz)); } if (c === 'sig') i = Math.min(P.length - 1, i + 1); if (c === 'fin') i = P.length - 1; }
    pinta(); };
  $('#prog', raiz).onclick = e => { const r2 = e.currentTarget.getBoundingClientRect(); para(); i = Math.round(((e.clientX - r2.left) / r2.width) * (P.length - 1)); reiniciarAnimaciones($('#mesa', raiz)); pinta(); };
  raiz.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { vel = +b.dataset.v; marcar(); });
  raiz.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { unidad = b.dataset.u; localStorage.setItem('poquer-unidad', unidad); reproducir.ref = null; $('#res', raiz).innerHTML = m.jugadores.slice().sort((a, b) => a.s - b.s).map(j => { const d = fin.j[j.s].stack - j.stack; return `<span>${esc(j.nombre)} <small style="color:var(--mut)">${pos[j.s] || ''}</small></span><span class="${d > 0 ? 'mas' : d < 0 ? 'menos' : 'cero'}">${d > 0 ? '+' : ''}${cifra(d, unidad, m.bb)}</span>`; }).join(''); pinta(); });
  $('[data-o=todas]', raiz).onclick = () => { verTodas = !verTodas; localStorage.setItem('poquer-vertodas', verTodas ? '1' : '0'); pinta(); };
  $('[data-o=eq]', raiz).onclick = () => { conEq = !conEq; localStorage.setItem('poquer-eq', conEq ? '1' : '0'); pinta(); };
  raiz.querySelector('[data-a=volver]').onclick = () => { para(); pintarLista(volverA); };
  raiz.querySelector('[data-a=menu]').onclick = () => {
    para();
    const h = hoja(`<h3>${esc(m.titulo)}</h3>
      <button class="b-plano" data-m="editar">✎ Editar la mano</button>
      <button class="b-plano" data-m="notas">🗒 Notas</button>
      <button class="b-plano" data-m="dup">⧉ Duplicar (para probar otra línea)</button>
      <button class="b-plano" data-m="texto">📋 Copiar como texto</button>
      <button class="b-plano" data-m="exp">⇪ Exportar / compartir archivo</button>
      <button class="b-rojo" data-m="borrar">Borrar la mano</button>`);
    h.onclick = async e => { const a = e.target.closest('[data-m]')?.dataset.m; if (!a) return; h.cerrar();
      if (a === 'editar') editarMesa(m);
      if (a === 'notas') { const n = hoja(`<h3>Notas de la mano</h3><textarea id="t-n" rows="7" style="font:inherit;color:var(--ink);background:#1a1730;border:1px solid var(--line);border-radius:12px;padding:12px">${esc(m.notas || '')}</textarea><button class="b-oro" id="t-ok">Guardar</button>`); $('#t-ok', n).onclick = async () => { m.notas = $('#t-n', n).value; await guardar(m); n.cerrar(); reproducir(m, i === P.length - 1); }; }
      if (a === 'dup') { const c = JSON.parse(JSON.stringify(m)); c.id = 'm' + Date.now().toString(36); c.creada = Date.now(); c.titulo = m.titulo + ' (copia)'; await guardar(c); editarMesa(c); }
      if (a === 'texto') { try { await navigator.clipboard.writeText(textoMano(m)); aviso('Copiada como texto'); } catch { aviso('No se ha podido copiar'); } }
      if (a === 'exp') { const blob = new Blob([JSON.stringify(m, null, 1)], { type: 'application/json' }); const nombre = (m.titulo || 'mano').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40) + '.json'; const f = new File([blob], nombre, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: m.titulo }); return; } catch {} }
        const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = nombre; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
      if (a === 'borrar') { if (confirm('¿Borrar esta mano?')) { await borrar(m.id); pintarLista(volverA); } }
    };
  };
  pinta(); repintar = pinta;
}

export function textoMano(m) {
  const pos = M.posiciones(m); const r = M.pasos(m); const nom = s => (m.jugadores.find(j => j.s === s) || {}).nombre;
  const extra = [m.variante && m.variante !== 'NLH' ? { PLO: 'Omaha', PLO5: 'Omaha 5', PLO6: 'Omaha 6' }[m.variante] : '', +m.bombPot ? 'bomb pot ' + m.bombPot : '', +m.tableros === 2 ? 'doble board' : '', +m.runIt === 2 ? 'run it twice' : ''].filter(Boolean).join(' · ');
  const l = [`${m.titulo}`, (extra ? extra + ' · ' : '') + `${m.formato === 'cash' ? 'Cash' : 'Torneo'} · ciegas ${m.sb}/${m.bb}${m.ante ? ' · ante ' + m.ante + (m.anteTipo === 'bb' ? ' (BB ante)' : '') : ''}${m.straddle ? ' · straddle ' + m.straddle : ''}`, ''];
  for (const j of m.jugadores.slice().sort((a, b) => a.s - b.s)) l.push(`${pos[j.s] || ''} ${j.nombre}: ${j.stack}${j.cartas ? ' [' + j.cartas.join(' ') + ']' : ''}${j.heroe ? ' (héroe)' : ''}`);
  for (const p of r.pasos.slice(1)) l.push((p.calle ? '\n' : '') + p.txt);
  const f = r.pasos.at(-1).st; if (f.reparto) l.push('', f.reparto.map(x => x.nombre + ' ' + x.cant + (x.gan ? ' → ' + x.gan.map(nom).join(' y ') + (x.mano ? ' (' + x.mano + ')' : '') : '')).join('\n'));
  return l.join('\n');
}
