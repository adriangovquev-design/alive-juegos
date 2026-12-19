// A'LIVE · Entrenador: registro automático de las manos de Texas, formato del replayer, privacidad de las cartas y API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const texas = require('../games/texas');
const bots = require('../bots/texas');
const E = require('../alive/entrenador-servidor');

const delay = ms => new Promise(r => setTimeout(r, ms));
const CARTA = /^[2-9TJQKA][shdc]$/;

// ---------- 1. Registro directo (jugadores y bots, sin red) ----------
function almacenFalso() { return { listo: Promise.resolve(), cerrado: () => null, marcar() {}, flush: async () => {}, datos: { sesiones: {}, marcas: {} } }; }

test('entrenador: todas las manos (con bots, ciegas, ante, straddle y all-ins) se guardan, validan y cuadran', async () => {
  const A = almacenFalso(), R = E.crearRegistro(A);
  const configs = [
    { n: 6, opciones: {} },
    { n: 3, opciones: { stack: 100, bb: 20 } },                       // pilas cortas: muchos all-in
    { n: 5, opciones: { ante: true, subida: 3, stack: 400 } },        // BB ante + niveles
    { n: 6, opciones: { cash: { sb: 5, bb: 10, straddle: 20, ante: 1 } }, stack: 500 }, // cash con straddle y ante de todos
  ];
  let esperadas = 0;
  for (const cfg of configs) {
    const room = { _roomId: 'TEST' + cfg.n, players: new Map(), bots: new Map(), game: 'texas', options: cfg.opciones };
    for (let i = 0; i < cfg.n; i++) { const b = bots.createBot(i); b.name = 'Bot' + (i + 1); room.bots.set(i, b); }
    let prev = null;
    for (let h = 0; h < 25; h++) {
      const st = texas.createState();
      st._options = { ...cfg.opciones };
      if (prev) texas.carryOver(prev, st, cfg.n);
      else if (cfg.stack) st.chips = new Array(cfg.n).fill(cfg.stack);
      texas.initGame(st, cfg.n);
      room.state = st; if (h === 0) room._entrSesion = null;
      R.empezarMano(room);
      let guard = 0;
      while (st.winner === null && guard++ < 400) {
        const cp = st.currentPlayer, mv = room.bots.get(cp).getMove(st);
        let err = texas.handleMove(mv, st, cp);
        if (err) err = texas.handleMove({ action: st.currentBet > st.bets[cp] ? 'fold' : 'check' }, st, cp);
        assert.equal(err, null);
      }
      assert.notEqual(st.winner, null);
      esperadas++;
      if (st.sessionOver || st.chips.filter(c => c > 0).length < 2) { prev = null; room._entrSesion = null; } else prev = st;
    }
  }
  await delay(300); // la validación del motor es asíncrona
  const sesiones = Object.values(A.datos.sesiones), manos = sesiones.flatMap(s => s.manos);
  assert.equal(manos.length, esperadas, 'se guardan todas las manos');
  for (const m of manos) {
    // el replayer reproduce la mano y cuadra con el servidor; la única excepción conocida es la ciega grande corta con ante (documentado)
    if (!m.valida) assert.equal(m.limitacion, 'bb_corta', m.id + ': ' + m.errorValidacion);
    assert.ok(Array.isArray(m.jugadores) && Array.isArray(m.acciones) && Array.isArray(m.board));
    assert.ok(m.jugadores.length >= 2 && m.sb > 0 && m.bb > 0);
    for (const j of m.jugadores) { assert.ok(j.cartas.length === 2 && j.cartas.every(c => CARTA.test(c))); assert.ok(j.stack > 0); }
    assert.ok(m.board.every(c => CARTA.test(c)));
    assert.ok([0, 3, 4, 5].includes(m.board.length));
    // todas las cartas repartidas son distintas
    const todas = [...m.jugadores.flatMap(j => j.cartas), ...m.board]; assert.equal(new Set(todas).size, todas.length);
    // las fichas se conservan: suma de ganancias = 0
    assert.equal(Object.values(m.resultado.ganancias).reduce((a, b) => a + b, 0), 0, m.id);
  }
  // hubo de todo: showdown, folds, all-in y manos con straddle/ante
  const acc = manos.flatMap(m => m.acciones);
  assert.ok(manos.some(m => m.resultado.termina === 'showdown') && manos.some(m => m.resultado.termina === 'fold'));
  assert.ok(acc.some(a => a.t === 'allin') && acc.some(a => a.t === 'raise') && acc.some(a => a.t === 'bet'));
  assert.ok(manos.some(m => m.straddle > 0) && manos.some(m => m.anteTipo === 'bb') && manos.some(m => m.anteTipo === 'todos'));
});

test('entrenador: con 100 manos de torneo con ante pasa lo documentado y el resto se reproduce al 100 %', async () => {
  const A = almacenFalso(), R = E.crearRegistro(A);
  const room = { _roomId: 'ANTE', players: new Map(), bots: new Map(), game: 'texas' };
  for (let i = 0; i < 5; i++) { const b = bots.createBot(i); b.name = 'B' + i; room.bots.set(i, b); }
  let prev = null;
  for (let h = 0; h < 120; h++) {
    const st = texas.createState(); st._options = { ante: true, subida: 2, stack: 300 };
    if (prev) texas.carryOver(prev, st, 5);
    texas.initGame(st, 5); room.state = st; R.empezarMano(room);
    for (let g = 0; st.winner === null && g < 400; g++) { const cp = st.currentPlayer; if (texas.handleMove(room.bots.get(cp).getMove(st), st, cp)) texas.handleMove({ action: st.currentBet > st.bets[cp] ? 'fold' : 'check' }, st, cp); }
    if (st.sessionOver || st.chips.filter(c => c > 0).length < 2) { prev = null; room._entrSesion = null; } else prev = st;
  }
  await delay(300);
  const manos = Object.values(A.datos.sesiones).flatMap(s => s.manos);
  assert.equal(manos.length, 120);
  assert.ok(manos.every(m => m.valida || m.limitacion === 'bb_corta'), 'solo se admite la limitación documentada');
});

test('entrenador: vistaMano oculta las cartas de los demás salvo las del showdown', () => {
  const m = { jugadores: [{ s: 0, usuario: 'ana', cartas: ['As', 'Ks'] }, { s: 1, usuario: 'beto', cartas: ['2c', '2d'] }, { s: 2, usuario: null, bot: true, cartas: ['7h', '8h'] }], resultado: { mostradas: [] } };
  let v = E.vistaMano(m, 'ana');
  assert.deepEqual(v.jugadores.map(j => j.cartas), [['As', 'Ks'], null, null]);
  assert.deepEqual(v.jugadores.map(j => j.heroe), [true, false, false]);
  m.resultado.mostradas = [1, 2];
  v = E.vistaMano(m, 'ana'); assert.deepEqual(v.jugadores.map(j => j.cartas), [['As', 'Ks'], ['2c', '2d'], ['7h', '8h']]);
  v = E.vistaMano(m, 'nadie'); assert.deepEqual(v.jugadores.map(j => j.cartas), [null, ['2c', '2d'], ['7h', '8h']]);
  assert.equal(m.jugadores[1].cartas[0], '2c', 'no se modifica el original');
});

// ---------- 2. Servidor real: WebSocket + API + página ----------
const PORT = 3217;
async function conServidor(fn) {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'entr-')), 'entrenador.json');
  const env = { ...process.env, PORT: String(PORT), JUEGOS_SECRETO: 'secreto-de-prueba', ALIVE_USUARIOS: 'ana:Ana:1111:admin,beto:Beto:2222,carla:Carla:3333,zoe:Zoe:4444',
    ENTRENADOR_ARCHIVO: archivo, ENTRENADOR_RETARDO_MS: '200', CARTERA_ARCHIVO: path.join(path.dirname(archivo), 'cartera.json'), CARTERA_RENDER_CLAVE: '', CARTERA_RENDER_SERVICIO: '' };
  const srv = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'], cwd: path.join(__dirname, '..') });
  let err = ''; srv.stderr.on('data', d => { err += d; });
  try {
    await new Promise((res, rej) => {
      const t = setInterval(async () => { try { const r = await fetch(`http://127.0.0.1:${PORT}/api/entrenador/yo`); if (r.status === 401) { clearInterval(t); res(); } } catch {} }, 200);
      setTimeout(() => rej(new Error('servidor no arranca: ' + err.slice(-300))), 12000);
    });
    await fn(archivo);
  } finally { srv.kill(); }
}
const api = async (ruta, ficha, opts = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${ruta}`, { ...opts, headers: { ...(ficha ? { authorization: 'Bearer ' + ficha } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) } });
  let d = null; try { d = await r.json(); } catch {}
  return { status: r.status, d, headers: r.headers };
};
async function entrar(usuario, pin) { const r = await api('/api/alive/entrar', null, { method: 'POST', body: JSON.stringify({ usuario, pin }) }); assert.equal(r.status, 200); return r.d.ficha; }
async function cliente() {
  const msgs = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  ws.on('message', raw => msgs.push(JSON.parse(raw.toString())));
  await new Promise(r => ws.on('open', r));
  const c = { ws, msgs, send: (type, data) => ws.send(JSON.stringify({ type, data })), estado: null, yo: null, ultimo: null };
  ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.state && m.state.chips) { c.estado = m.state; c.yourTurn = m.yourTurn; } if (m.playerIndex !== undefined) c.yo = m.playerIndex; if (m.type === 'player_index_updated') c.yo = m.playerIndex; });
  return c;
}

test('entrenador: mesa privada con cuentas, 8 manos, API de sesiones, privacidad, marcar y página protegida', async () => {
  await conServidor(async archivo => {
    // sin sesión: nada
    assert.equal((await api('/api/entrenador/sesiones')).status, 401);
    assert.equal((await api('/api/entrenador/sesion/x', 'ana.1.' + 'a'.repeat(64))).status, 401);
    const pagina = await fetch(`http://127.0.0.1:${PORT}/entrenador/`);
    assert.equal(pagina.status, 401); assert.match(await pagina.text(), /PIN/);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/entrenador/index.html`)).status, 401);

    const fAna = await entrar('ana', '1111'), fBeto = await entrar('beto', '2222'), fCarla = await entrar('carla', '3333'), fZoe = await entrar('zoe', '4444');
    const ana = await cliente(), beto = await cliente(), carla = await cliente();
    ana.send('create_room', { game: 'texas', lang: 'es', ficha: fAna });
    await delay(300);
    const sala = ana.msgs.find(m => m.type === 'room_created'); assert.ok(sala);
    for (const [c, f] of [[beto, fBeto], [carla, fCarla]]) { c.send('join_room', { roomId: sala.roomId, lang: 'es', ficha: f }); await delay(200); }
    for (const c of [ana, beto, carla]) c.send('player_ready');
    await delay(300);
    const lista = ana.msgs.filter(m => m.players).at(-1).players;
    assert.deepEqual(lista.map(p => p.name).sort(), ['Ana', 'Beto', 'Carla']);
    ana.send('set_option', { key: 'stack', value: 5000 }); ana.send('set_option', { key: 'bb', value: 20 }); ana.send('set_option', { key: 'ante', value: true }); await delay(150);
    ana.send('start_game'); await delay(500);
    assert.ok(ana.estado && ana.estado.handNumber === 1);

    // el estado que recibe cada jugador solo trae sus cartas (el servidor ya lo hacía; se comprueba que sigue así)
    for (const c of [ana, beto, carla]) assert.equal(c.estado.holeCards.length, 2);

    // juegan 8 manos: decisiones pseudoaleatorias reproducibles
    let semilla = 12345; const azar = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
    const todos = [ana, beto, carla];
    for (let mano = 1; mano <= 8; mano++) {
      for (let paso = 0; paso < 200; paso++) {
        const st = ana.estado;
        if (st.winner !== null && st.winner !== undefined) break;
        const c = todos.find(x => x.yo === st.currentPlayer); assert.ok(c, 'hay un jugador con el turno');
        const sv = c.estado, r = azar();
        const aPagar = sv.currentBet - sv.bets[c.yo];
        let acc;
        if (mano % 2 === 1 && r < 0.45 && aPagar > 0) acc = { action: 'fold' };          // manos impares: se tiran muchas
        else if (r > 0.88 && mano === 8) acc = { action: 'all_in' }; // all-in solo en la última mano (si no, la partida acaba antes de las 8 manos)
        else if (r > 0.7 && sv.chips[c.yo] > aPagar + sv.bbAmt * 2) acc = { action: 'raise', amount: sv.currentBet + Math.max(sv.lastRaise, sv.bbAmt) };
        else acc = aPagar > 0 ? { action: sv.chips[c.yo] <= aPagar ? 'all_in' : 'call' } : { action: 'check' };
        const antes = ana.estado;
        c.send('game_move', acc);
        for (let k = 0; k < 40 && ana.estado === antes; k++) await delay(15);
        if (ana.estado === antes) { c.send('game_move', aPagar > 0 ? { action: 'fold' } : { action: 'check' }); await delay(80); }
      }
      assert.ok(ana.estado.winner !== null && ana.estado.winner !== undefined, 'la mano ' + mano + ' termina');
      if (ana.estado.sessionOver) break;
      ana.send('game_restart'); await delay(250);
      assert.equal(ana.estado.handNumber, mano + 1);
    }
    await delay(800); // validación + guardado diferido

    // ---- API de Ana ----
    const ls = await api('/api/entrenador/sesiones', fAna);
    assert.equal(ls.status, 200); assert.equal(ls.d.sesiones.length, 1);
    const s0 = ls.d.sesiones[0]; assert.equal(s0.manos, 8); assert.equal(s0.sala, sala.roomId); assert.match(s0.id, new RegExp('^' + sala.roomId + '_\\d{8}-\\d{6}Z$'));
    assert.equal(typeof s0.resultado, 'number'); assert.deepEqual(s0.jugadores.sort(), ['Ana', 'Beto', 'Carla']);
    const sesion = await api('/api/entrenador/sesion/' + s0.id, fAna);
    assert.equal(sesion.status, 200); assert.equal(sesion.d.manos.length, 8);
    let showdowns = 0, folds = 0;
    for (const m of sesion.d.manos) {
      assert.ok(m.valida || m.limitacion === 'bb_corta', m.id + m.errorValidacion);
      const yo = m.jugadores.find(j => j.usuario === 'ana'); assert.ok(yo.heroe && yo.cartas.length === 2);
      for (const j of m.jugadores) {
        if (j.usuario === 'ana') continue;
        if (m.resultado.mostradas.includes(j.s)) { assert.equal(j.cartas.length, 2); showdowns++; }
        else { assert.equal(j.cartas, null, 'cartas ocultas de ' + j.nombre + ' en ' + m.id); folds++; }
      }
    }
    assert.ok(showdowns > 0 && folds > 0, 'hubo manos con showdown y sin showdown');
    // el texto crudo de la respuesta no contiene las cartas ocultas de otros (comprobación independiente de la estructura)
    const completo = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    let verificadas = 0;
    for (const m of Object.values(completo.sesiones)[0].manos) {
      for (const j of m.jugadores) if (j.usuario !== 'ana' && !m.resultado.mostradas.includes(j.s)) {
        for (const carta of j.cartas) { const apareceComoPropia = m.jugadores.find(x => x.usuario === 'ana').cartas.includes(carta); if (!apareceComoPropia) { assert.ok(!JSON.stringify(sesion.d.manos.find(x => x.n === m.n)).includes('"' + carta + '"') || m.board.includes(carta), 'fuga de ' + carta); verificadas++; } }
      }
    }
    assert.ok(verificadas > 0);
    // Beto ve lo suyo, no lo de Ana
    const bs = await api('/api/entrenador/sesion/' + s0.id, fBeto);
    for (const m of bs.d.manos) { assert.ok(m.jugadores.find(j => j.usuario === 'beto').cartas); const a = m.jugadores.find(j => j.usuario === 'ana'); if (!m.resultado.mostradas.includes(a.s)) assert.equal(a.cartas, null); }
    // el resultado de la sesión suma 0 entre los tres
    const rs = (await Promise.all([fAna, fBeto, fCarla].map(async f => (await api('/api/entrenador/sesiones', f)).d.sesiones[0].resultado)));
    assert.equal(rs.reduce((a, b) => a + b, 0), 0);
    // Zoe no estaba en la mesa: ni lista ni sesión
    assert.deepEqual((await api('/api/entrenador/sesiones', fZoe)).d.sesiones, []);
    assert.equal((await api('/api/entrenador/sesion/' + s0.id, fZoe)).status, 404);
    // lectura incremental
    assert.equal((await api('/api/entrenador/sesion/' + s0.id + '?desde=6', fAna)).d.manos.length, 2);

    // ---- marcar ----
    assert.equal((await api('/api/entrenador/marcar', fZoe, { method: 'POST', body: JSON.stringify({ sesion: s0.id, mano: 3, nota: 'x' }) })).status, 404);
    assert.equal((await api('/api/entrenador/marcar', null, { method: 'POST', body: JSON.stringify({ sesion: s0.id, mano: 3 }) })).status, 401);
    const mk = await api('/api/entrenador/marcar', fAna, { method: 'POST', body: JSON.stringify({ sesion: s0.id, mano: 3, nota: 'Revisar el call del river' }) });
    assert.equal(mk.status, 200); assert.equal(mk.d.marca.nota, 'Revisar el call del river');
    assert.equal((await api('/api/entrenador/sesion/' + s0.id, fAna)).d.marcas['3'].nota, 'Revisar el call del river');
    assert.deepEqual((await api('/api/entrenador/sesion/' + s0.id, fBeto)).d.marcas, {}, 'las marcas son de cada persona');
    assert.equal((await api('/api/entrenador/sesiones', fAna)).d.sesiones[0].marcadas, 1);

    // ---- página: cookie → sirve el marcador ----
    const ck = await api('/api/entrenador/cookie', fAna, { method: 'POST' });
    assert.equal(ck.status, 200); const cookie = ck.headers.get('set-cookie'); assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=(Lax|None)/);
    const val = cookie.split(';')[0];
    const ok = await fetch(`http://127.0.0.1:${PORT}/entrenador/`, { headers: { cookie: val } });
    assert.equal(ok.status, 200); assert.match(ok.headers.get('cache-control'), /no-cache|no-store/); assert.match(await ok.text(), /Entrenador Nexa/);
    assert.equal((await api('/api/entrenador/sesiones', null, { headers: { cookie: val } })).status, 200, 'la cookie vale para la API');

    // ---- persistencia: sobrevive al archivo ----
    await delay(600);
    const g = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    assert.equal(Object.values(g.sesiones)[0].manos.length, 8); assert.ok(Object.keys(g.marcas).length === 1);
    for (const c of todos) c.ws.close();
  });
});
