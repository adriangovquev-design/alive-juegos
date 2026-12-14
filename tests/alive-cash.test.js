// A'LIVE · mesas de dinero de punta a punta (revisión ChatGPT 14:44, P3): servidor real, WS y cartera con archivo local.
// Fallos simulados con ALIVE_PRUEBA_FALLOS (solo fuera de Render). Cubre: 503/409 en crear, unirse y recomprar; arranque
// con la cartera cerrada; dos clientes con la misma entrada; irse mientras se espera; echar a un jugador; levantarse
// (pendiente → cobrado); muerte del proceso (mesa perdida visible al administrador).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const delay = ms => new Promise(r => setTimeout(r, ms));
let PORT = 3291;
const ENV = { JUEGOS_SECRETO: 'secreto-de-prueba', ALIVE_USUARIOS: 'adrian:Adrián:1111:admin,pedro:Pedro:2222,diana:Diana:3333' };

async function arrancar({ dir, fallos = '', cartera, extra = {} } = {}) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'alive-cash-'));
  const port = PORT++;
  if (cartera !== undefined) fs.writeFileSync(path.join(dir, 'cartera.json'), cartera);
  fs.writeFileSync(path.join(dir, 'fallos.txt'), fallos);
  const env = { ...process.env, ...ENV, PORT: String(port), CARTERA_ARCHIVO: path.join(dir, 'cartera.json'), REGISTRO_ARCHIVO: path.join(dir, 'registro.json'), ALIVE_PRUEBA_FALLOS: path.join(dir, 'fallos.txt'), ...extra };
  delete env.RENDER; delete env.CARTERA_RENDER_CLAVE; delete env.CARTERA_RENDER_SERVICIO;
  const srv = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { const r = await fetch(base + '/api/alive/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (r.status) break; } catch {}
    if (i > 80) throw new Error('no arranca: ' + log.slice(-300));
    await delay(100);
  }
  await delay(300); // la cartera se abre al leer lo guardado
  return { srv, dir, port, base, fallos: t => fs.writeFileSync(path.join(dir, 'fallos.txt'), t), log: () => log };
}
async function entrar(S, u, pin) { const r = await fetch(S.base + '/api/alive/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario: u, pin }) }); return (await r.json()).ficha; }
async function api(S, ficha, ruta, cuerpo) {
  const r = await fetch(S.base + '/api/cartera' + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ficha }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, d: await r.json() };
}
async function entrada(S, ficha, importe = 1000) { const r = await api(S, ficha, '/sentarse', { nivel: 'c25', importe }); assert.equal(r.status, 200, JSON.stringify(r.d)); return { ticket: r.d.ticket, nivel: r.d.nivel, firma: r.d.firma }; }
function cliente(S) {
  const ws = new WebSocket(`ws://127.0.0.1:${S.port}`);
  const c = { ws, msgs: [] };
  ws.on('message', raw => c.msgs.push(JSON.parse(raw.toString())));
  c.send = (type, data) => ws.send(JSON.stringify({ type, data }));
  c.open = new Promise(r => ws.on('open', r));
  c.espera = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = c.msgs.find(pred); if (m) return m; await delay(25); } return null; };
  return c;
}
const saldo = async (S, f) => (await api(S, f, '/')).d.saldo;
const parar = S => { try { S.srv.kill('SIGKILL'); } catch {} };

test('crear mesa: 503 al marcar la entrada → no hay mesa ni fichas; al arreglarse, se crea', async () => {
  const S = await arrancar();
  try {
    const f = await entrar(S, 'adrian', '1111');
    const cash = await entrada(S, f);
    S.fallos('marcar_ticket:nohecho');
    const c = cliente(S); await c.open;
    c.send('create_room', { game: 'texas', lang: 'es', cash });
    const e = await c.espera(m => m.type === 'error' && m.code === 'CASH_TICKET');
    assert.ok(e, 'debe dar error'); assert.match(e.message, /no se ha hecho nada/);
    assert.equal(c.msgs.find(m => m.type === 'room_created'), undefined);
    S.fallos('');
    c.send('create_room', { game: 'texas', lang: 'es', cash }); // misma entrada: sigue libre porque no se marcó
    assert.ok(await c.espera(m => m.type === 'room_created'), 'ahora sí');
    c.ws.close();
  } finally { parar(S); }
});

test('cartera cerrada al arrancar (archivo ilegible) → las mesas de dinero fallan cerradas', async () => {
  const S = await arrancar({ cartera: '{esto no es json' });
  try {
    const f = await entrar(S, 'adrian', '1111');
    const r = await api(S, f, '/sentarse', { nivel: 'c25', importe: 1000 });
    assert.equal(r.status, 503);
    // una entrada firmada válida pero sin cartera: tampoco
    const c = cliente(S); await c.open;
    c.send('create_room', { game: 'texas', lang: 'es', cash: { ticket: { id: 'tfalso', u: 'adrian', nivel: 'c25', importe: 1000 }, nivel: { sb: 25, bb: 50, straddle: 0, ante: 0 }, firma: '0'.repeat(64) } });
    assert.ok(await c.espera(m => m.type === 'error' && m.code === 'CASH_TICKET'));
    c.ws.close();
  } finally { parar(S); }
});

test('unirse: 409 (ya usada) y 503 no sientan; dos clientes con la misma entrada → solo uno', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111'), fp = await entrar(S, 'pedro', '2222');
    const host = cliente(S); await host.open;
    host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa) });
    const sala = await host.espera(m => m.type === 'room_created'); assert.ok(sala);
    const cashP = await entrada(S, fp);
    S.fallos('marcar_ticket:nohecho');
    const p1 = cliente(S); await p1.open;
    p1.send('join_room', { roomId: sala.roomId, cash: cashP });
    assert.ok(await p1.espera(m => m.type === 'error' && /no se ha hecho nada/.test(m.message)));
    assert.equal(p1.msgs.find(m => m.type === 'room_joined'), undefined);
    S.fallos('');
    const p2 = cliente(S), p3 = cliente(S); await p2.open; await p3.open;
    p2.send('join_room', { roomId: sala.roomId, cash: cashP }); p3.send('join_room', { roomId: sala.roomId, cash: cashP });
    await delay(1200);
    const unidos = [p2, p3].filter(c => c.msgs.find(m => m.type === 'room_joined')).length;
    assert.equal(unidos, 1, 'la misma entrada solo sienta una vez');
    for (const c of [host, p1, p2, p3]) c.ws.close();
  } finally { parar(S); }
});

test('irse mientras la cartera confirma → se devuelve la entrada (saldo intacto)', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111'), fp = await entrar(S, 'pedro', '2222');
    const host = cliente(S); await host.open;
    host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa) });
    const sala = await host.espera(m => m.type === 'room_created');
    const antes = await saldo(S, fp);
    const cashP = await entrada(S, fp, 1500);
    S.fallos('marcar_ticket:lento'); // la cartera tarda 1,5 s en confirmar
    const p = cliente(S); await p.open;
    p.send('join_room', { roomId: sala.roomId, cash: cashP });
    await delay(300); p.ws.terminate(); // se va mientras espera
    await delay(2500);
    assert.equal(await saldo(S, fp), antes, 'se le devuelve todo, se haya sentado o no');
    host.ws.close();
  } finally { parar(S); }
});

test('recompra: 503 no da fichas; bien → cash_recarga', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111');
    const host = cliente(S); await host.open;
    host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa) });
    await host.espera(m => m.type === 'room_created');
    const rc = await entrada(S, fa, 1000);
    S.fallos('marcar_ticket:nohecho');
    host.send('cash_recompra', { cash: rc });
    assert.ok(await host.espera(m => m.type === 'error' && m.code === 'CASH_TICKET'));
    assert.equal(host.msgs.find(m => m.type === 'cash_recarga'), undefined);
    S.fallos('');
    host.send('cash_recompra', { cash: rc });
    assert.ok(await host.espera(m => m.type === 'cash_recarga'));
    host.ws.close();
  } finally { parar(S); }
});

test('levantarse: «cobrando» hasta que la cartera confirma; con el cobro fallando sigue pendiente y reintenta', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111');
    const antes = await saldo(S, fa);
    const host = cliente(S); await host.open;
    host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa, 1000) });
    await host.espera(m => m.type === 'room_created');
    S.fallos('cobro:nohecho');
    host.send('cash_levantarse', {});
    assert.ok(await host.espera(m => m.type === 'cash_cobro_pendiente'));
    await delay(1500);
    assert.equal(host.msgs.find(m => m.type === 'cash_cobrado'), undefined, 'no se dice «cobrado» sin el ack');
    const adm = await api(S, fa, '/admin');
    assert.ok(adm.d.cobrosPendientes.length >= 1, 'el administrador ve el cobro pendiente');
    S.fallos('');
    const ok = await host.espera(m => m.type === 'cash_cobrado', 6000);
    assert.ok(ok); assert.equal(ok.importe, 1000);
    assert.equal(await saldo(S, fa), antes);
    host.ws.close();
  } finally { parar(S); }
});

test('echar a un jugador le paga lo que tiene', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111'), fp = await entrar(S, 'pedro', '2222');
    const host = cliente(S); await host.open;
    host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa) });
    const sala = await host.espera(m => m.type === 'room_created');
    const antes = await saldo(S, fp);
    const p = cliente(S); await p.open;
    p.send('join_room', { roomId: sala.roomId, cash: await entrada(S, fp, 1200) });
    const j = await p.espera(m => m.type === 'room_joined'); assert.ok(j);
    host.send('kick_player', { playerIndex: j.playerIndex });
    await delay(800);
    assert.equal(await saldo(S, fp), antes, 'cobra sus 1200 al ser echado');
    host.ws.close(); p.ws.close();
  } finally { parar(S); }
});

test('muerte del proceso con gente sentada → al volver, el administrador ve la mesa perdida y puede cerrarla', async () => {
  const S = await arrancar();
  const fa0 = await entrar(S, 'adrian', '1111');
  const host = cliente(S); await host.open;
  host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa0, 1000) });
  await host.espera(m => m.type === 'room_created');
  S.srv.kill('SIGKILL'); await delay(300);
  const S2 = await arrancar({ dir: S.dir });
  try {
    const fa = await entrar(S2, 'adrian', '1111');
    const adm = await api(S2, fa, '/admin');
    const perdidas = adm.d.mesas.filter(m => !m.activa);
    assert.equal(perdidas.length, 1, 'una mesa abierta en la cartera sin mesa en el servidor');
    const antes = await saldo(S2, fa);
    const r = await api(S2, fa, '/admin', { accion: 'cerrar_mesa', ticket: perdidas[0].id, importe: 1000 });
    assert.equal(r.status, 200);
    assert.equal(await saldo(S2, fa), antes + 1000);
    // un segundo cobro con otro importe → alerta, no se paga
    const r2 = await api(S2, fa, '/admin', { accion: 'cerrar_mesa', ticket: perdidas[0].id, importe: 5 });
    assert.equal(r2.status, 404); // ya cerrada para el administrador
  } finally { parar(S2); }
});

test('SIGTERM con gente sentada → se les paga antes de salir', async () => {
  const S = await arrancar();
  const fa0 = await entrar(S, 'adrian', '1111');
  const antes = await saldo(S, fa0);
  const host = cliente(S); await host.open;
  host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa0, 1000) });
  await host.espera(m => m.type === 'room_created');
  S.srv.kill('SIGTERM');
  await new Promise(r => S.srv.on('exit', r));
  assert.ok(host.msgs.find(m => m.type === 'cash_cobro_pendiente' && m.motivo === 'reinicio'));
  const S2 = await arrancar({ dir: S.dir });
  try {
    const fa = await entrar(S2, 'adrian', '1111');
    assert.equal(await saldo(S2, fa), antes);
    const adm = await api(S2, fa, '/admin');
    assert.equal(adm.d.mesas.length, 0);
  } finally { parar(S2); }
});

test('entrada pedida y nunca usada → se devuelve sola al caducar', async () => {
  const S = await arrancar({ extra: { ALIVE_CADUCA_ENTRADA_MS: '500' } });
  try {
    const fa = await entrar(S, 'adrian', '1111');
    const antes = await saldo(S, fa);
    const cash = await entrada(S, fa, 1000);
    assert.equal(await saldo(S, fa), antes - 1000);
    await delay(700);
    assert.equal(await saldo(S, fa), antes, 'devuelta al consultar la cartera');
    const c = cliente(S); await c.open;
    c.send('create_room', { game: 'texas', lang: 'es', cash });
    assert.ok(await c.espera(m => m.type === 'error' && m.code === 'CASH_TICKET'), 'ya no vale');
    c.ws.close();
  } finally { parar(S); }
});

test('marcado INCIERTO (la cartera no sabe si guardó) → no dice «no se ha hecho nada», la entrada queda bloqueada y la cartera cerrada', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111');
    const cash = await entrada(S, fa);
    S.fallos('marcar_ticket:incierto');
    const c = cliente(S); await c.open;
    c.send('create_room', { game: 'texas', lang: 'es', cash });
    const e = await c.espera(m => m.type === 'error' && m.code === 'CASH_TICKET');
    assert.ok(e); assert.match(e.message, /No se sabe/); assert.doesNotMatch(e.message, /no se ha hecho nada/);
    S.fallos('');
    c.send('create_room', { game: 'texas', lang: 'es', cash }); // no se reintenta con la misma entrada
    await delay(400);
    assert.equal(c.msgs.find(m => m.type === 'room_created'), undefined);
    const r = await api(S, fa, '/sentarse', { nivel: 'c25', importe: 1000 });
    assert.equal(r.status, 503, 'la cartera queda cerrada hasta revisarla');
    c.ws.close();
  } finally { parar(S); }
});

test('caída brusca antes de la primera mano, con recompra → cierre con la última cifra exacta (entrada + recompra)', async () => {
  const S = await arrancar();
  const fa0 = await entrar(S, 'adrian', '1111');
  const antes = await saldo(S, fa0);
  const host = cliente(S); await host.open;
  host.send('create_room', { game: 'texas', lang: 'es', cash: await entrada(S, fa0, 1000) });
  await host.espera(m => m.type === 'room_created');
  host.send('cash_recompra', { cash: await entrada(S, fa0, 1500) });
  await host.espera(m => m.type === 'cash_recarga');
  S.srv.kill('SIGKILL'); await delay(300);
  const S2 = await arrancar({ dir: S.dir });
  try {
    const fa = await entrar(S2, 'adrian', '1111');
    const adm = await api(S2, fa, '/admin');
    const principal = adm.d.mesas.find(m => !m.principal);
    assert.equal(principal.activa, false); assert.equal(principal.ultimo, 2500);
    const r = await api(S2, fa, '/admin', { accion: 'cerrar_mesa_ultimo', ticket: principal.id });
    assert.equal(r.status, 200);
    assert.equal(await saldo(S2, fa), antes, 'recupera exactamente lo que tenía en la mesa');
    assert.equal((await api(S2, fa, '/admin')).d.mesas.length, 0, 'recompra cerrada también');
  } finally { parar(S2); }
});

test('cobro rechazado por la cartera queda visible al administrador (alerta durable)', async () => {
  const S = await arrancar();
  try {
    const fa = await entrar(S, 'adrian', '1111');
    const host = cliente(S); await host.open;
    const cash = await entrada(S, fa, 1000);
    host.send('create_room', { game: 'texas', lang: 'es', cash });
    await host.espera(m => m.type === 'room_created');
    const adm0 = await api(S, fa, '/admin');
    await api(S, fa, '/admin', { accion: 'cerrar_mesa', ticket: adm0.d.mesas[0].id, importe: 5 }); // el admin la cierra con otra cifra
    host.send('cash_levantarse', {});
    await host.espera(m => m.type === 'error' && m.code === 'CASH_COBRO');
    const adm = await api(S, fa, '/admin');
    assert.ok(adm.d.cobrosPendientes.some(x => x.estado === 'rechazado'));
    assert.ok(adm.d.alertas.some(a => a.tipo === 'cobro_distinto' && !a.vista));
    host.ws.close();
  } finally { parar(S); }
});
