// A'LIVE · motor de reglas de Texas Hold'em sin límite (propio). Lo usan el grabador de manos, el
// reproductor y la evaluación de manos. Funciona igual en el navegador y en Node (pruebas).
// Cartas: 'As', 'Td', '9h', '2c' (T = diez). Asientos: 0..asientos-1 en el sentido de las agujas del reloj.

export const RANGOS = '23456789TJQKA';
export const PALOS = 'shdc';
export const MAZO = [...RANGOS].flatMap(r => [...PALOS].map(p => r + p));
export const CALLES = ['pre', 'flop', 'turn', 'river'];
export const NOMBRE_CALLE = { pre: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', rit: 'Segunda vuelta' };

// ---------- Evaluación de manos ----------
const NOMBRES = ['Carta alta', 'Pareja', 'Doble pareja', 'Trío', 'Escalera', 'Color', 'Full', 'Póker', 'Escalera de color'];
const R = c => RANGOS.indexOf(c[0]) + 2;
function cinco(cs) {
  const v = cs.map(R).sort((a, b) => b - a);
  const color = cs.every(c => c[1] === cs[0][1]);
  const unicos = [...new Set(v)];
  let alta = 0;
  if (unicos.length === 5) { if (v[0] - v[4] === 4) alta = v[0]; else if (v.join() === '14,5,4,3,2') alta = 5; }
  const cuenta = {}; v.forEach(x => cuenta[x] = (cuenta[x] || 0) + 1);
  const grupos = Object.entries(cuenta).map(([x, n]) => [n, +x]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const orden = grupos.map(g => g[1]);
  if (alta && color) return [8, alta];
  if (grupos[0][0] === 4) return [7, ...orden];
  if (grupos[0][0] === 3 && grupos[1][0] === 2) return [6, ...orden];
  if (color) return [5, ...v];
  if (alta) return [4, alta];
  if (grupos[0][0] === 3) return [3, ...orden];
  if (grupos[0][0] === 2 && grupos[1][0] === 2) return [2, ...orden];
  if (grupos[0][0] === 2) return [1, ...orden];
  return [0, ...v];
}
export function comparar(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }
export function mejorMano(cartas) {
  let mejor = null, cuales = null;
  const n = cartas.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const m = [cartas[a], cartas[b], cartas[c], cartas[d], cartas[e]]; const v = cinco(m);
    if (!mejor || comparar(v, mejor) > 0) { mejor = v; cuales = m; }
  }
  return mejor && { valor: mejor, nombre: NOMBRES[mejor[0]], cartas: cuales };
}

// Variantes (como Poker Bankroll): Hold'em y Omaha de 4, 5 o 6 cartas (en Omaha, exactamente 2 propias + 3 del board).
export const CARTAS_VARIANTE = { NLH: 2, PLO: 4, PLO5: 5, PLO6: 6 };
export const nCartas = mano => CARTAS_VARIANTE[mano && mano.variante] || 2;
export function evaluar(cartas, board, variante) {
  if ((CARTAS_VARIANTE[variante] || 2) === 2) return mejorMano(cartas.concat(board));
  let mejor = null;
  for (let i = 0; i < cartas.length; i++) for (let j = i + 1; j < cartas.length; j++) for (let a = 0; a < board.length; a++) for (let b = a + 1; b < board.length; b++) for (let c = b + 1; c < board.length; c++) {
    const m = mejorMano([cartas[i], cartas[j], board[a], board[b], board[c]]);
    if (!mejor || comparar(m.valor, mejor.valor) > 0) mejor = m;
  }
  return mejor;
}

// ---------- Equity (Monte Carlo rápido con cartas conocidas) ----------
export function equity(manos, board, veces = 1500) {
  const usadas = new Set([...board, ...manos.flat()]);
  const resto = MAZO.filter(c => !usadas.has(c));
  const gana = manos.map(() => 0);
  const faltan = 5 - board.length;
  const total = faltan === 0 ? 1 : veces;
  for (let t = 0; t < total; t++) {
    const extra = [];
    if (faltan) { const r = resto.slice(); for (let i = 0; i < faltan; i++) { const k = i + Math.floor(Math.random() * (r.length - i)); [r[i], r[k]] = [r[k], r[i]]; extra.push(r[i]); } }
    const b = board.concat(extra);
    const vals = manos.map(m => mejorMano(m.concat(b)).valor);
    let top = vals[0], quien = [0];
    for (let i = 1; i < vals.length; i++) { const c = comparar(vals[i], top); if (c > 0) { top = vals[i]; quien = [i]; } else if (c === 0) quien.push(i); }
    quien.forEach(i => gana[i] += 1 / quien.length);
  }
  return gana.map(g => g / total);
}

// ---------- Mesa ----------
// mano = { formato, asientos, boton, sb, bb, ante, anteTipo:'bb'|'todos'|'no', straddle,
//          variante:'NLH'|'PLO'|'PLO5'|'PLO6', bombPot (0 = no; si no, lo pone cada uno y se empieza en el flop),
//          tableros: 1|2 (doble board), runIt: 1|2 (run it twice si hay all-in antes del river), board2 (2.º board o 2.ª vuelta),
//          jugadores:[{s, nombre, stack, cartas:[c1,c2]|null, heroe}], acciones:[{j, t, a}], board:[...], ganador }
// t: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'; a = total apostado en la calle tras la acción (bet/raise).
export function ocupados(mano) { return mano.jugadores.map(j => j.s).sort((a, b) => a - b); }
function siguiente(lista, desde) { for (const s of lista) if (s > desde) return s; return lista[0]; }

export function posiciones(mano) {
  const occ = ocupados(mano); const n = occ.length; const out = {};
  if (n < 2) return out;
  let s = occ.includes(mano.boton) ? mano.boton : occ[0];
  const orden = [s]; for (let i = 1; i < n; i++) { s = siguiente(occ, s); orden.push(s); }
  // orden[0] = botón. Nombres desde el botón hacia atrás.
  if (n === 2) { out[orden[0]] = 'BTN/SB'; out[orden[1]] = 'BB'; return out; }
  out[orden[0]] = 'BTN'; out[orden[1]] = 'SB'; out[orden[2]] = 'BB';
  const resto = orden.slice(3); // de UTG a CO
  const NOM = [[], ['UTG'], ['UTG', 'CO'], ['UTG', 'HJ', 'CO'], ['UTG', 'LJ', 'HJ', 'CO'], ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO'], ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'], ['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO']][resto.length];
  resto.forEach((s2, i) => { out[s2] = NOM[i]; });
  return out;
}

export function nuevaMesa(mano) {
  const occ = ocupados(mano);
  const st = { _bb: +mano.bb, muerto: 0, calle: 'pre', board: [], bote: 0, ganancias: {}, log: [], fin: false, necesita: 'accion', ultimo: null };
  st.j = {};
  for (const p of mano.jugadores) st.j[p.s] = { stack: +p.stack, apuesta: 0, aportado: 0, fold: false, allin: false, actuo: false, cerrado: false, accion: '' };
  st.occ = occ; st.pos = posiciones(mano);
  const n = occ.length;
  const btn = occ.includes(mano.boton) ? mano.boton : occ[0];
  const sb = n === 2 ? btn : siguiente(occ, btn);
  const bb = siguiente(occ, sb);
  st.sbS = sb; st.bbS = bb; st.btn = btn;
  // Los antes son dinero muerto: van al bote principal y no cuentan para los botes laterales.
  const poner = (s, x, muerto) => { const p = st.j[s]; const y = Math.min(x, p.stack); p.stack -= y; if (muerto) { st.bote += y; st.muerto += y; } else { p.apuesta += y; p.aportado += y; } if (p.stack === 0) p.allin = true; return y; };
  st.variante = mano.variante || 'NLH'; st.dobleBoard = +mano.tableros === 2; st.board2 = [];
  if (+mano.bombPot > 0) { // Bomb pot: todos ponen lo mismo, sin ciegas ni acción preflop; se empieza en el flop.
    for (const s of occ) { poner(s, +mano.bombPot); st.j[s].accion = 'Bomb'; }
    st.log.push({ tipo: 'ciegas', txt: 'Bomb pot: ' + mano.bombPot + ' cada uno' }); st.bomb = true;
    st.apuestaMax = Math.max(...occ.map(s => st.j[s].apuesta)); for (const s of occ) st.j[s].actuo = true;
    cerrarCalle(st); st.turno = null; st.necesita = 'flop';
    st.todosAllin = occ.filter(s => puedeActuar(st, s)).length <= 1;
    return st;
  }
  // Antes (muertos, van directos al bote)
  if (mano.ante > 0 && mano.anteTipo === 'todos') { for (const s of occ) poner(s, mano.ante, true); st.log.push({ tipo: 'ante', txt: 'Ante ' + mano.ante + ' cada uno' }); }
  if (mano.ante > 0 && mano.anteTipo === 'bb') { poner(bb, mano.ante, true); st.log.push({ tipo: 'ante', txt: 'BB ante ' + mano.ante }); }
  poner(sb, mano.sb); st.j[sb].accion = 'SB';
  poner(bb, mano.bb); st.j[bb].accion = 'BB';
  let ultimoCiego = bb; st.apuestaMax = Math.max(st.j[bb].apuesta, st.j[sb].apuesta); st.subida = mano.bb;
  if (mano.straddle > 0 && n > 2) { const str = siguiente(occ, bb); poner(str, mano.straddle); st.j[str].accion = 'STR'; ultimoCiego = str; st.apuestaMax = Math.max(st.apuestaMax, st.j[str].apuesta); st.subida = mano.straddle - mano.bb; st.strS = str; }
  st.log.push({ tipo: 'ciegas', txt: 'Ciegas ' + mano.sb + '/' + mano.bb + (st.strS != null ? ' · straddle ' + mano.straddle : '') });
  st.turno = ultimoCiego; st.turno = proximo(st, ultimoCiego);
  comprobarCierre(st);
  return st;
}

function puedeActuar(st, s) { const p = st.j[s]; return p && !p.fold && !p.allin; }
function vivos(st) { return st.occ.filter(s => !st.j[s].fold); }
function proximo(st, desde) { let s = desde; for (let i = 0; i < st.occ.length; i++) { s = siguiente(st.occ, s); if (puedeActuar(st, s) && (!st.j[s].actuo || st.j[s].apuesta < st.apuestaMax)) return s; } return null; }

export function opciones(st) {
  if (st.fin || st.necesita !== 'accion' || st.turno == null) return null;
  const p = st.j[st.turno];
  const paga = Math.min(st.apuestaMax - p.apuesta, p.stack);
  const maxTotal = p.apuesta + p.stack;
  const minTotal = Math.min(st.apuestaMax + Math.max(st.subida, 1), maxTotal);
  const otrosPueden = st.occ.some(s => s !== st.turno && puedeActuar(st, s));
  return { jugador: st.turno, puedeCheck: paga === 0, paga, puedeSubir: !p.cerrado && maxTotal > st.apuestaMax && otrosPueden, minTotal, maxTotal, esBet: st.apuestaMax === 0 };
}

const TXT = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', allin: 'All-in' };
export function aplicar(st, acc) {
  const o = opciones(st);
  if (!o) return 'No hay acción pendiente';
  if (acc.j != null && acc.j !== o.jugador) return 'No es el turno de ese jugador';
  const s = o.jugador, p = st.j[s];
  let t = acc.t;
  if (t === 'check' && !o.puedeCheck) return 'No puede hacer check: hay que hacer call ' + o.paga;
  if (t === 'call' && o.paga === 0) t = 'check';
  if ((t === 'bet' || t === 'raise')) {
    const a = Math.round(+acc.a);
    if (!o.puedeSubir) return 'Ya no puede hacer raise';
    if (!(a > st.apuestaMax)) return 'El raise tiene que ser mayor que ' + st.apuestaMax;
    if (a > o.maxTotal) return 'No tiene tantas fichas (máximo ' + o.maxTotal + ')';
    if (a < o.minTotal && a < o.maxTotal) return 'Mínimo ' + o.minTotal;
    if (a === o.maxTotal) t = 'allin';
  }
  let total;
  if (t === 'fold') { p.fold = true; p.accion = 'Fold'; }
  else if (t === 'check') { p.accion = 'Check'; }
  else if (t === 'call') { const y = o.paga; p.stack -= y; p.apuesta += y; p.aportado += y; if (p.stack === 0) { p.allin = true; p.accion = 'Call all-in'; } else p.accion = 'Call'; }
  else {
    total = t === 'allin' ? o.maxTotal : Math.round(+acc.a);
    if (t === 'allin' && total > st.apuestaMax && !o.puedeSubir) return 'Ya no puede hacer raise: solo call o fold';
    if (t === 'allin' && total <= st.apuestaMax) { // all-in que solo paga
      const y = p.stack; p.stack = 0; p.apuesta += y; p.aportado += y; p.allin = true; p.accion = 'Call all-in'; t = 'call';
    } else {
      const inc = total - st.apuestaMax; const completa = inc >= st.subida;
      const y = total - p.apuesta; p.stack -= y; p.apuesta = total; p.aportado += y; if (p.stack === 0) p.allin = true;
      const eraBet = st.apuestaMax === 0;
      st.apuestaMax = total;
      if (completa) { st.subida = inc; for (const k of st.occ) if (k !== s) { st.j[k].actuo = false; st.j[k].cerrado = false; } }
      else for (const k of st.occ) if (k !== s && st.j[k].actuo) st.j[k].cerrado = true; else if (k !== s) st.j[k].actuo = false;
      p.accion = (p.allin ? 'All-in ' : eraBet ? 'Bet ' : 'Raise ') + total;
      if (!p.allin) t = eraBet ? 'bet' : 'raise';
    }
  }
  p.actuo = true;
  st.ultimo = { s, t, a: p.apuesta, txt: p.accion };
  st.log.push({ tipo: 'acc', calle: st.calle, s, t, a: p.apuesta, txt: TXT[t] + (t === 'bet' || t === 'raise' || t === 'allin' ? ' ' + p.apuesta : t === 'call' ? ' ' + (p.apuesta) : '') });
  st.turno = proximo(st, s);
  comprobarCierre(st);
  return null;
}

function cerrarCalle(st) {
  // Devuelve lo no igualado
  const vs = st.occ.filter(s => st.j[s].apuesta > 0);
  if (vs.length) {
    const orden = vs.map(s => st.j[s].apuesta).sort((a, b) => b - a);
    const max = orden[0], seg = orden[1] || 0;
    if (max > seg) { const s = vs.find(k => st.j[k].apuesta === max); const d = max - seg; st.j[s].apuesta -= d; st.j[s].aportado -= d; st.j[s].stack += d; if (d && st.j[s].stack > 0) st.j[s].allin = false; st.log.push({ tipo: 'devuelve', s, txt: 'Se devuelven ' + d }); }
  }
  for (const s of st.occ) { st.bote += st.j[s].apuesta; st.j[s].apuesta = 0; st.j[s].actuo = false; st.j[s].cerrado = false; if (!st.j[s].fold) st.j[s].accion = st.j[s].allin ? 'All-in' : ''; }
  st.apuestaMax = 0;
}

function comprobarCierre(st) {
  const v = vivos(st);
  if (v.length === 1) { cerrarCalle(st); st.fin = true; st.necesita = 'fin'; st.turno = null; repartir(st, null); return; }
  const pueden = v.filter(s => puedeActuar(st, s));
  const pendiente = pueden.some(s => !st.j[s].actuo || st.j[s].apuesta < st.apuestaMax);
  const soloUnoSinIgualar = pueden.length === 1 && st.j[pueden[0]].apuesta >= st.apuestaMax;
  if (pendiente && !(pueden.length === 1 && soloUnoSinIgualar)) { if (st.turno == null) st.turno = pueden[0]; return; }
  if (pueden.length === 1 && st.j[pueden[0]].apuesta < st.apuestaMax) { st.turno = pueden[0]; return; }
  // calle terminada
  cerrarCalle(st);
  st.turno = null;
  const quedan = vivos(st).filter(s => puedeActuar(st, s)).length;
  st.todosAllin = quedan <= 1;
  if (st.todosAllin && st.corteRIT == null && st.calle !== 'river') st.corteRIT = st.board.length;
  if (st.calle === 'river') { st.necesita = 'showdown'; return; }
  st.necesita = CALLES[CALLES.indexOf(st.calle) + 1];
}

// Pone las cartas de la calle que toca (flop 3, turn 1, river 1) y abre la acción.
export function ponerBoard(st, cartas, cartas2) {
  const k = st.necesita; const n = k === 'flop' ? 3 : 1;
  if (!['flop', 'turn', 'river'].includes(k)) return 'No toca repartir';
  if (!cartas || cartas.length !== n) return 'Faltan cartas del ' + NOMBRE_CALLE[k];
  if (st.dobleBoard && (!cartas2 || cartas2.length !== n)) return 'Faltan cartas del 2.º board';
  if (st.todosAllin && st.corteRIT == null) st.corteRIT = st.board.length; // cartas comunes antes de una 2.ª vuelta
  st.board.push(...cartas); if (st.dobleBoard) st.board2.push(...cartas2); st.calle = k;
  st.log.push({ tipo: 'calle', calle: k, txt: NOMBRE_CALLE[k] + ': ' + cartas.join(' ') + (st.dobleBoard ? ' | ' + cartas2.join(' ') : '') });
  for (const s of st.occ) st.j[s].accion = st.j[s].fold ? 'Fold' : st.j[s].allin ? 'All-in' : '';
  st.subida = st._bb || st.subida; st.apuestaMax = 0;
  if (st.todosAllin) { st.necesita = k === 'river' ? 'showdown' : CALLES[CALLES.indexOf(k) + 1]; return null; }
  st.necesita = 'accion'; st.turno = proximo(st, st.btn);
  if (st.turno == null) { st.necesita = k === 'river' ? 'showdown' : CALLES[CALLES.indexOf(k) + 1]; }
  return null;
}

// Botes (principal y laterales) y reparto. ganadorManual: asiento que se lleva lo que no se pueda evaluar.
export function botes(st) {
  const todos = st.occ.map(s => ({ s, a: st.j[s].aportado, fold: st.j[s].fold }));
  const niveles = [...new Set(todos.filter(x => !x.fold && x.a > 0).map(x => x.a))].sort((a, b) => a - b);
  const res = []; let previo = 0;
  for (const nv of niveles) {
    let cant = 0; for (const x of todos) cant += Math.max(0, Math.min(x.a, nv) - previo);
    const opt = todos.filter(x => !x.fold && x.a >= nv).map(x => x.s);
    if (cant > 0) res.push({ cant, opt }); previo = nv;
  }
  // Dinero muerto por encima del último nivel (no debería pasar tras devolver): al último bote
  let extra = 0; for (const x of todos) extra += Math.max(0, x.a - previo);
  if (extra && res.length) res[res.length - 1].cant += extra;
  // Antes (muertos): al bote principal; si nadie apostó nada más, un bote solo con ellos para los que siguen
  if (st.muerto) { if (res.length) res[0].cant += st.muerto; else res.push({ cant: st.muerto, opt: todos.filter(x => !x.fold).map(x => x.s) }); }
  return res;
}

export function repartir(st, cartasDe, ganadorManual) {
  st.fin = true; st.necesita = 'fin'; st.turno = null;
  const bs = botes(st); st.reparto = []; st.ganancias = {};
  const k = CARTAS_VARIANTE[st.variante] || 2;
  const tableros = [st.board]; if (st.board2 && st.board2.length === 5) tableros.push(st.board2);
  const evalTablero = bd => { const m = {}; if (cartasDe) for (const s of st.occ) { const c = cartasDe(s); if (c && c.length === k && bd.length === 5) m[s] = evaluar(c, bd, st.variante); } return m; };
  const manosT = tableros.map(evalTablero);
  st.manos = manosT[0]; if (manosT[1]) st.manos2 = manosT[1];
  // Con dos boards (doble board o run it twice) cada bote se parte en dos mitades, una por board.
  const partes = [];
  bs.forEach((b, i) => { if (tableros.length === 1) partes.push({ ...b, i, t: 0 }); else { const m1 = Math.ceil(b.cant / 2); partes.push({ ...b, cant: m1, i, t: 0 }, { ...b, cant: b.cant - m1, i, t: 1 }); } });
  partes.forEach(b => { const manos = manosT[b.t], i = b.i, sufijo = tableros.length > 1 ? (b.t ? ' · board 2' : ' · board 1') : '';
    let gan;
    if (b.opt.length === 1) gan = b.opt;
    else {
      const conocidos = b.opt.filter(s => manos[s]);
      if (conocidos.length === b.opt.length) {
        let top = null; gan = [];
        for (const s of b.opt) { const c = top ? comparar(manos[s].valor, top) : 1; if (c > 0) { top = manos[s].valor; gan = [s]; } else if (c === 0) gan.push(s); }
      } else if (ganadorManual != null && b.opt.includes(ganadorManual)) gan = [ganadorManual];
      else gan = null;
    }
    if (!gan) { st.reparto.push({ cant: b.cant, opt: b.opt, gan: null, nombre: (i ? 'Bote lateral ' + i : 'Bote') + sufijo, tablero: b.t }); return; }
    const parte = Math.floor(b.cant / gan.length); let resto = b.cant - parte * gan.length;
    for (const s of gan) { const y = parte + (resto-- > 0 ? 1 : 0); st.j[s].stack += y; st.ganancias[s] = (st.ganancias[s] || 0) + y; }
    st.reparto.push({ cant: b.cant, opt: b.opt, gan, nombre: (i ? 'Bote lateral ' + i : 'Bote') + sufijo, tablero: b.t, mano: gan.length && manos[gan[0]] ? manos[gan[0]].nombre : null });
  });
  st.bote = 0;
  st.log.push({ tipo: 'fin', txt: st.reparto.map(r => r.nombre + ' ' + r.cant + (r.gan ? ' → ' + r.gan.join(', ') : ' → sin decidir')).join(' · ') });
}

// La 2.ª vuelta comparte las cartas que había al quedar todos all-in y no repite ninguna carta en juego.
export function runItValido(mano, st) {
  const b2 = mano.board2 || []; if (b2.length !== 5) return false;
  for (let i = 0; i < st.corteRIT; i++) if (b2[i] !== st.board[i]) return false;
  const usadas = new Set([...st.board, ...mano.jugadores.flatMap(j => j.cartas || [])]);
  const nuevas = b2.slice(st.corteRIT); return nuevas.every(c => !usadas.has(c)) && new Set(nuevas).size === nuevas.length;
}

// Reproduce una mano guardada y devuelve una foto por paso (para el reproductor).
export function pasos(mano) {
  const cl = o => JSON.parse(JSON.stringify(o));
  const cartasDe = s => { const p = mano.jugadores.find(x => x.s === s); return p && p.cartas && p.cartas.every(Boolean) ? p.cartas : null; };
  let st = nuevaMesa(mano); st._bb = mano.bb;
  const out = [{ st: cl(st), txt: +mano.bombPot > 0 ? 'Bomb pot · ' + mano.bombPot + ' cada uno' : 'Reparto' + (mano.ante ? ' · ante ' + mano.ante : '') + ' · ciegas ' + mano.sb + '/' + mano.bb }];
  let ia = 0, ib = 0, guard = 0, error = null;
  while (!st.fin && guard++ < 500) {
    if (st.necesita === 'accion') {
      const a = mano.acciones[ia++]; if (!a) break;
      const s = st.turno; const e = aplicar(st, a);
      if (e) { error = 'Acción ' + ia + ': ' + e; break; }
      out.push({ st: cl(st), txt: (mano.jugadores.find(p => p.s === s)?.nombre || 'Asiento ' + (s + 1)) + ': ' + st.ultimo.txt, s });
    } else if (['flop', 'turn', 'river'].includes(st.necesita)) {
      const n = st.necesita === 'flop' ? 3 : 1; const c = (mano.board || []).slice(ib, ib + n), c2 = st.dobleBoard ? (mano.board2 || []).slice(ib, ib + n) : null;
      if (c.length < n || (c2 && c2.length < n)) break;
      ib += n; const k = st.necesita; const e = ponerBoard(st, c, c2); if (e) { error = e; break; }
      out.push({ st: cl(st), txt: NOMBRE_CALLE[k] + ' ' + c.join(' ') + (c2 ? ' | ' + c2.join(' ') : ''), calle: k });
    } else if (st.necesita === 'showdown') {
      // Run it twice: segunda vuelta con las cartas comunes que había al quedar todos all-in.
      if (!st.dobleBoard && +mano.runIt === 2 && st.corteRIT != null && st.corteRIT < 5 && runItValido(mano, st)) {
        st.board2 = mano.board2.slice(); out.push({ st: cl(st), txt: 'Segunda vuelta: ' + mano.board2.slice(st.corteRIT).join(' '), calle: 'rit' });
      }
      repartir(st, cartasDe, mano.ganador); out.push({ st: cl(st), txt: 'Showdown', fin: true });
    } else break;
  }
  if (st.fin && !out[out.length - 1].fin) out.push({ st: cl(st), txt: 'Fin de la mano', fin: true });
  return { pasos: out, error, completa: st.fin };
}
