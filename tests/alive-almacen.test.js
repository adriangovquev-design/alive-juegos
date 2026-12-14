// Pruebas de fallos independientes de alive/almacen.js (guardado durable sobre variables de Render).
// API de Render falsa en memoria (globalThis.fetch) con fallos inyectables.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const crypto = require('crypto');

process.env.CARTERA_RENDER_SERVICIO = 'srv-test';
process.env.CARTERA_RENDER_CLAVE = 'clave-test';
const A = require('../alive/almacen.js');
Object.assign(A.T, { silencio: 120, esperaMax: 1500, peticion: 200, sondeo: 30, reintento: 5 });

const espera = ms => new Promise(r => setTimeout(r, ms));
const URL_RE = /^https:\/\/api\.render\.com\/v1\/services\/([^/]+)\/env-vars\/(.+)$/;

// ---------- Render falso ----------
// fallos: lista de { cuando({metodo,nombre,valor}) => bool, veces, accion: {status}|'tirarAntes'|'tirarDespues'|{retraso} }
function renderFalso() {
  const store = new Map();
  const fallos = [];
  const log = [];
  const resp = (status, obj) => ({ status, ok: status >= 200 && status < 300, json: async () => obj });
  const instancias = [];
  async function fetchFalso(url, opts = {}) {
    if (/\/services\/srv-test\/instances$/.test(url)) {
      const f = fallos.find(x => x.veces > 0 && x.cuando({ metodo: 'GET', nombre: '#instancias' }));
      if (f) { f.veces--; if (f.accion && f.accion.status) return resp(f.accion.status, {}); }
      return resp(200, instancias.map(id => ({ id, createdAt: '2026-12-14T00:00:00Z' })));
    }
    const m = URL_RE.exec(url); assert.ok(m, 'URL inesperada ' + url);
    assert.equal(m[1], 'srv-test');
    assert.equal(opts.headers.authorization, 'Bearer clave-test');
    const nombre = decodeURIComponent(m[2]), metodo = opts.method || 'GET';
    const valor = opts.body ? JSON.parse(opts.body).value : undefined;
    log.push({ metodo, nombre });
    const f = fallos.find(x => x.veces > 0 && x.cuando({ metodo, nombre, valor }));
    let accion = null;
    if (f) { f.veces--; accion = f.accion; }
    if (accion && accion.retraso) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, accion.retraso);
        if (opts.signal) opts.signal.addEventListener('abort', () => { clearTimeout(t); rej(opts.signal.reason || new Error('abort')); }, { once: true });
      });
    }
    if (accion === 'tirarAntes') throw new TypeError('fetch failed (red)');
    if (accion && accion.status) return resp(accion.status, { message: 'fallo' });
    let r;
    if (metodo === 'GET') r = store.has(nombre) ? resp(200, { key: nombre, value: store.get(nombre) }) : resp(404, { message: 'not found' });
    else if (metodo === 'PUT') { store.set(nombre, valor); r = resp(200, { key: nombre, value: valor }); }
    else if (metodo === 'DELETE') r = store.delete(nombre) ? resp(200, {}) : resp(404, {});
    if (accion === 'tirarDespues') throw new TypeError('fetch failed (respuesta perdida)');
    return r;
  }
  const falla = (cuando, accion, veces = Infinity) => { const f = { cuando, accion, veces }; fallos.push(f); return f; };
  return { store, fallos, log, instancias, fetch: fetchFalso, falla, limpiar: () => { fallos.length = 0; } };
}

let R;
const abiertos = [];
// Un «proceso»: una instancia de Render (se añade a la lista de instancias) con su cliente y su puerta de escritor único.
let nInst = 0;
function proceso({ registrar = true } = {}) {
  const id = 'srv-test-inst-' + (++nInst);
  if (registrar) R.instancias.push(id);
  const cli = A.clienteRender();
  const permiso = A.crearUnico(cli, id);
  abiertos.push(permiso);
  const fuera = () => { const k = R.instancias.indexOf(id); if (k >= 0) R.instancias.splice(k, 1); };
  const s0 = permiso.soltar; permiso.soltar = async () => { await s0(); fuera(); }; // apagarse = dejar de existir para Render
  return { id, cli, permiso, fuera, alm: (prefijo, o = {}) => A.almacenRender(prefijo, { cli, permiso, ...o }) };
}
test.beforeEach(() => {
  R = renderFalso();
  globalThis.fetch = R.fetch;
  A._reiniciarUnico();
  delete process.env.ALIVE_RECUPERAR;
});
test.afterEach(() => { for (const p of abiertos.splice(0)) p.soltar(); A._reiniciarUnico(); });

const es = (nombre, metodo) => x => x.nombre === nombre && (!metodo || x.metodo === metodo);
const gz = obj => zlib.gzipSync(JSON.stringify(obj)).toString('base64');
const man = p => JSON.parse(R.store.get(p + '_MAN'));
const silencio = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

// ---------- 1 ----------
test('1a. PUT 404 en un trozo → guardar falla y un lector nuevo ve lo anterior', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  R.falla(es('C_B_0', 'PUT'), { status: 404 });
  await assert.rejects(s.guardar({ v: 2 }), /HTTP 404/);
  assert.equal(R.log.filter(x => x.nombre === 'C_B_0' && x.metodo === 'PUT').length, 1, '404 en PUT no se reintenta');
  await p1.permiso.soltar();
  const p2 = proceso(); const r = await p2.alm('C').leer();
  assert.deepEqual(r, { datos: { v: 1 }, origen: 'actual' });
});

test('1b. PUT 404 en _MAN → guardar falla (noHecho) y un lector nuevo ve lo anterior', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  R.falla(es('C_MAN', 'PUT'), { status: 404 });
  await assert.rejects(s.guardar({ v: 2 }), e => e.noHecho === true);
  await p1.permiso.soltar();
  const p2 = proceso(); const r = await p2.alm('C').leer();
  assert.deepEqual(r, { datos: { v: 1 }, origen: 'actual' });
});

// ---------- 2 ----------
test('2a. respuesta perdida tras aplicar el PUT de _MAN (todos los intentos) → reconcilia como hecho', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  R.falla(es('C_MAN', 'PUT'), 'tirarDespues');
  const gen = await s.guardar({ v: 2 });
  assert.equal(gen, 2);
  assert.ok(R.log.filter(x => x.nombre === 'C_MAN' && x.metodo === 'PUT').length >= 2);
  R.limpiar();
  await s.guardar({ v: 3 }); // el índice en memoria es coherente: no hay valla
  await p1.permiso.soltar();
  const r = await proceso().alm('C').leer();
  assert.deepEqual(r, { datos: { v: 3 }, origen: 'actual' });
});

test('2a-bis. respuesta perdida una sola vez → el reintento lo aplica y guarda', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer();
  R.falla(es('C_MAN', 'PUT'), 'tirarDespues', 1);
  assert.equal(await s.guardar({ v: 1 }), 1);
  assert.equal(man('C').gen, 1);
});

test('2b. respuesta perdida y PUT de _MAN NO aplicado → noHecho, datos anteriores intactos', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  const antes = R.store.get('C_MAN');
  R.falla(es('C_MAN', 'PUT'), 'tirarAntes');
  await assert.rejects(s.guardar({ v: 2 }), e => e.noHecho === true && !e.incierto);
  assert.equal(R.store.get('C_MAN'), antes);
  R.limpiar();
  assert.equal(await s.guardar({ v: 3 }), 2, 'tras noHecho se puede volver a guardar');
});

test('2b-bis. primer guardado (sin _MAN) con PUT de _MAN perdido sin aplicar → noHecho', async () => {
  const s = proceso().alm('C');
  await s.leer();
  R.falla(es('C_MAN', 'PUT'), 'tirarAntes');
  await assert.rejects(s.guardar({ v: 1 }), e => e.noHecho === true);
  assert.equal(R.store.has('C_MAN'), false);
  assert.equal([...R.store.keys()].some(k => k.startsWith('C_A_')), false, 'sin índice inicial no se escribe ningún trozo');
});

test('2c. PUT de _MAN falla y luego _MAN no se puede leer → incierto', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  R.falla(es('C_MAN', 'PUT'), 'tirarDespues');
  // la comprobación de valla (1er GET) funciona; el GET de reconciliación falla siempre
  let gets = 0;
  R.falla(x => x.nombre === 'C_MAN' && x.metodo === 'GET' && ++gets > 1, { status: 500 });
  await assert.rejects(s.guardar({ v: 2 }), e => e.incierto === true && !e.noHecho);
});

test('2d. PUT de _MAN falla y el índice real es otro (ni el nuevo ni el viejo) → incierto', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  R.falla(es('C_MAN', 'PUT'), 'tirarAntes');
  let gets = 0;
  const raro = JSON.stringify({ ...man('C'), gen: 99, op: 'otro' });
  R.falla(x => x.nombre === 'C_MAN' && x.metodo === 'GET' && ++gets === 2 && (R.store.set('C_MAN', raro), true), 'nada', 1);
  await assert.rejects(s.guardar({ v: 2 }), e => e.incierto === true);
});

test('2e. PUT de _MAN con valor devuelto distinto → error de protocolo sin reintento', async () => {
  const p1 = proceso(); const s = p1.alm('C');
  await s.leer(); await s.guardar({ v: 1 });
  const orig = R.fetch;
  const n0 = R.log.filter(x => x.nombre === 'C_MAN' && x.metodo === 'PUT').length;
  globalThis.fetch = async (u, o) => { const r = await orig(u, o); if (o.method === 'PUT' && u.endsWith('C_MAN')) return { status: 200, ok: true, json: async () => ({ key: 'C_MAN', value: 'otro' }) }; return r; };
  // el PUT se aplicó de verdad (el falso lo guardó) → la reconciliación lo da por hecho
  assert.equal(await s.guardar({ v: 2 }), 2);
  assert.equal(R.log.filter(x => x.nombre === 'C_MAN' && x.metodo === 'PUT').length - n0, 1, 'sin reintento');
});

test('2f. 500 transitorio en un trozo → se reintenta y guarda', async () => {
  const s = proceso().alm('C');
  await s.leer();
  R.falla(es('C_A_0', 'PUT'), { status: 500 }, 2);
  assert.equal(await s.guardar({ v: 1 }), 1);
  assert.equal(R.log.filter(x => x.nombre === 'C_A_0' && x.metodo === 'PUT').length, 3);
});

// ---------- 3 ----------
test('3a. relevo sin solapamiento: B espera mientras A existe; A sigue escribiendo; al desaparecer A, B lee lo último de A', async () => {
  const a = proceso(); const sa = a.alm('C');
  await sa.leer(); await sa.guardar({ v: 1 });
  const b = proceso(); const sb = b.alm('C');
  let leido = null; const pb = sb.leer().then(r => { leido = r; });
  await espera(200);
  assert.equal(leido, null, 'B no lee mientras A existe');
  await sa.guardar({ v: 2 }); // A sigue siendo el escritor hasta irse
  a.fuera();                  // Render apaga A
  await pb;
  assert.deepEqual(leido.datos, { v: 2 });
  await sb.guardar({ v: 3 });
  assert.equal(man('C').gen, 3);
});

test('3b. nunca queda sola (otra instancia viva) → esperaMax: error, no lee ni escribe', async () => {
  proceso(); const b = proceso(); const sb = b.alm('C');
  await silencio(() => assert.rejects(sb.leer(), /otra instancia/));
  await assert.rejects(sb.guardar({ v: 1 }), /no se leyó/);
});

test('3c. sin id de instancia → no escribe (fallo cerrado)', async () => {
  const cli = A.clienteRender(); const permiso = A.crearUnico(cli, '');
  await assert.rejects(A.almacenRender('C', { cli, permiso }).leer(), /RENDER_INSTANCE_ID/);
});

test('3d. la lista de instancias falla (500) → no se habilita hasta que responda bien', async () => {
  const b = proceso(); const sb = b.alm('C');
  R.falla(es('#instancias'), { status: 500 }, 3);
  const t0 = Date.now();
  await silencio(() => sb.leer());
  assert.ok(Date.now() - t0 >= A.T.sondeo * 3, 'esperó a que la lista respondiera');
});

test('3e. otra instancia aparece durante el silencio → vuelve a esperar', async () => {
  const b = proceso(); const sb = b.alm('C');
  let ok = false; const p = sb.leer().then(() => { ok = true; });
  await espera(40); const c = proceso({ registrar: true }); // aparece durante el silencio de B
  await espera(A.T.silencio + 60);
  assert.equal(ok, false, 'no se habilita con otra instancia viva');
  c.fuera(); await p; assert.equal(ok, true);
});

test('3f. PUT tardío de una instancia vieja que llega después de que B leyó → la valla lo detecta en el siguiente guardado de B', async () => {
  const a = proceso(); const sa = a.alm('C');
  await sa.leer(); await sa.guardar({ v: 1 });
  a.fuera();
  const b = proceso(); const sb = b.alm('C');
  await sb.leer();
  // simulación: llega tarde un índice escrito por A (p. ej. petición retenida en la red)
  const m = man('C'); R.store.set('C_MAN', JSON.stringify({ ...m, gen: m.gen + 1, op: 'tardio' }));
  await assert.rejects(sb.guardar({ v: 2 }), e => e.valla === true);
});

test('3g. al apagarse (soltar) no se reintenta el índice y no se escribe más', async () => {
  const a = proceso(); const sa = a.alm('C');
  await sa.leer(); await sa.guardar({ v: 1 });
  await a.permiso.soltar();
  await assert.rejects(sa.guardar({ v: 2 }), e => e.valla === true);
});

test('4. valla por índice viejo: otro escritor cambió _MAN → guardar falla con valla y no toca nada', async () => {
  const p = proceso(); const s1 = p.alm('C'), s2 = p.alm('C');
  await s1.leer(); await s1.guardar({ v: 1 });
  await s2.leer(); await s2.guardar({ v: 2 }); // s1 queda con un índice viejo
  const antes = new Map(R.store);
  const nPut = R.log.filter(x => x.metodo === 'PUT' && x.nombre.startsWith('C_')).length;
  await assert.rejects(s1.guardar({ v: 3 }), e => e.valla === true);
  assert.equal(R.log.filter(x => x.metodo === 'PUT' && x.nombre.startsWith('C_')).length, nPut, 'no debe escribir trozos');
  for (const [k, v] of antes) if (k.startsWith('C_')) assert.equal(R.store.get(k), v);
});

test('4-bis. valla: _MAN apareció cuando lo leímos vacío', async () => {
  const p = proceso(); const s1 = p.alm('C'), s2 = p.alm('C');
  await s1.leer(); await s2.leer();
  await s2.guardar({ v: 1 });
  await assert.rejects(s1.guardar({ v: 2 }), e => e.valla === true);
});

test('4-ter. guardar sin leer antes → error', async () => {
  await assert.rejects(proceso().alm('C').guardar({ v: 1 }), /no se leyó/);
});

// ---------- 5 ----------
async function preparaRota(p) {
  const s = p.alm('C');
  await s.leer(); await s.guardar({ v: 1 }); await s.guardar({ v: 2 }); // A = v1 (prev), B = v2 (cur)
  const m = man('C'); assert.equal(m.cur.slot, 'B'); assert.equal(m.prev.slot, 'A');
  R.store.set('C_B_0', 'XX' + R.store.get('C_B_0').slice(2)); // corrompe la copia actual
  await p.permiso.soltar();
}

test('5a. copia actual rota, anterior buena → leer falla con recuperar:true', async () => {
  await preparaRota(proceso());
  await assert.rejects(proceso().alm('C').leer(), e => e.recuperar === true);
});

test('5b. con ALIVE_RECUPERAR → origen anterior_recuperada y el siguiente guardar escribe en el hueco roto', async () => {
  await preparaRota(proceso());
  process.env.ALIVE_RECUPERAR = 'OTRO, C';
  const s = proceso().alm('C');
  const r = await s.leer();
  assert.deepEqual(r, { datos: { v: 1 }, origen: 'anterior_recuperada' });
  const buenoA = R.store.get('C_A_0');
  const putsA0 = () => R.log.filter(x => x.nombre.startsWith('C_A_') && x.metodo !== 'GET').length;
  const antesA = putsA0();
  await s.guardar({ v: 3 });
  assert.equal(R.store.get('C_A_0'), buenoA, 'la copia buena no se toca');
  assert.equal(putsA0(), antesA);
  const m = man('C');
  assert.equal(m.cur.slot, 'B'); assert.equal(m.prev.slot, 'A');
  delete process.env.ALIVE_RECUPERAR;
  await s.soltar();
  assert.deepEqual(await proceso().alm('C').leer(), { datos: { v: 3 }, origen: 'actual' });
});

test('5c. ALIVE_RECUPERAR de otro prefijo no vale', async () => {
  await preparaRota(proceso());
  process.env.ALIVE_RECUPERAR = 'CC,XC';
  await assert.rejects(proceso().alm('C').leer(), e => e.recuperar === true);
});

test('5d. ambas copias rotas → error, nunca en blanco', async () => {
  await preparaRota(proceso());
  R.store.delete('C_A_0');
  process.env.ALIVE_RECUPERAR = 'C';
  await assert.rejects(proceso().alm('C').leer(), /ninguna copia íntegra/);
});

test('5e. GET 500 persistente en un trozo → leer falla (no se toma como rota ni vacía)', async () => {
  const p = proceso(); const s = p.alm('C');
  await s.leer(); await s.guardar({ v: 1 }); await p.permiso.soltar();
  R.falla(es('C_A_0', 'GET'), { status: 500 });
  await assert.rejects(proceso().alm('C').leer(), /HTTP 500/);
});

test('5f. retraso mayor que T.peticion en GET de _MAN → se aborta y reintenta, y lee bien', async () => {
  const p = proceso(); const s = p.alm('C');
  await s.leer(); await s.guardar({ v: 1 }); await p.permiso.soltar();
  R.falla(es('C_MAN', 'GET'), { retraso: 1000 }, 1);
  assert.deepEqual(await proceso().alm('C').leer(), { datos: { v: 1 }, origen: 'actual' });
});

// ---------- 6 ----------
test('6a. sin _MAN pero con trozos de un hueco → leer falla (no arranca en blanco)', async () => {
  R.store.set('C_B_0', gz({ v: 1 }));
  await assert.rejects(proceso().alm('C').leer(), /falta el índice/);
});

test('6b. sin nada → origen vacio, y se puede guardar', async () => {
  const s = proceso().alm('C');
  assert.deepEqual(await s.leer(), { datos: null, origen: 'vacio' });
  assert.equal(await s.guardar({ v: 1 }), 1);
});

test('6c. GET 500 al comprobar huecos sin _MAN → leer falla (no vacio)', async () => {
  R.falla(es('C_A_0', 'GET'), { status: 500 });
  await assert.rejects(proceso().alm('C').leer(), /HTTP 500/);
});

// ---------- 7 ----------
test('7. modo(): producción sin credenciales lanza; local sin credenciales → archivo; con ellas → render', () => {
  const g = k => process.env[k]; const guard = { RENDER: g('RENDER'), NODE_ENV: g('NODE_ENV'), C: g('CARTERA_RENDER_CLAVE'), S: g('CARTERA_RENDER_SERVICIO') };
  try {
    assert.equal(A.modo(), 'render');
    delete process.env.CARTERA_RENDER_CLAVE;
    process.env.RENDER = 'true';
    assert.throws(() => A.modo(), /faltan CARTERA_RENDER/);
    delete process.env.RENDER; process.env.NODE_ENV = 'production';
    assert.throws(() => A.modo(), /faltan/);
    delete process.env.NODE_ENV;
    assert.equal(A.modo(), 'archivo');
    process.env.CARTERA_RENDER_CLAVE = 'x'; delete process.env.CARTERA_RENDER_SERVICIO; process.env.RENDER = 'true';
    assert.throws(() => A.modo(), /faltan/);
  } finally {
    for (const [k, v] of [['RENDER', guard.RENDER], ['NODE_ENV', guard.NODE_ENV], ['CARTERA_RENDER_CLAVE', guard.C], ['CARTERA_RENDER_SERVICIO', guard.S]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

// ---------- 8 ----------
test('8. objeto grande en 2 trozos ida y vuelta; al encoger a 1 trozo se borra solo el sobrante de ese hueco', async () => {
  const grande = { b: crypto.randomBytes(70000).toString('base64') };
  const p = proceso(); const s = p.alm('C');
  assert.ok(s.tamano(grande) > 90000 && s.tamano(grande) <= s.max());
  await s.leer();
  await s.guardar(grande); // A: 2 trozos
  assert.ok(R.store.has('C_A_0') && R.store.has('C_A_1'));
  await s.guardar(grande); // B: 2 trozos
  assert.ok(R.store.has('C_B_1'));
  await p.permiso.soltar();
  const q = proceso(); const s2 = q.alm('C');
  assert.deepEqual(await s2.leer(), { datos: grande, origen: 'actual' });
  await s2.guardar({ pequeño: 1 }); // A: 1 trozo → borra C_A_1
  await espera(30); // el borrado no se espera
  assert.equal(R.store.has('C_A_1'), false, 'sobrante del hueco A borrado');
  assert.ok(R.store.has('C_B_0') && R.store.has('C_B_1'), 'el hueco B (copia anterior) intacto');
  await q.permiso.soltar();
  assert.deepEqual(await proceso().alm('C').leer(), { datos: { pequeño: 1 }, origen: 'actual' });
});

test('8-bis. demasiado grande → error grande sin escribir', async () => {
  const s = proceso().alm('C');
  await s.leer();
  const enorme = { b: crypto.randomBytes(200000).toString('base64') };
  await assert.rejects(s.guardar(enorme), e => e.grande === true);
  assert.equal(R.log.filter(x => x.metodo === 'PUT' && x.nombre.startsWith('C_')).length, 0);
});

// ---------- 9 ----------
test('9. migración: variable legada sin _MAN → origen legado; guardar crea _MAN; borrarLegado la quita', async () => {
  R.store.set('VIEJA', gz({ saldo: 5 }));
  const p = proceso(); const s = p.alm('C', { legado: 'VIEJA' });
  assert.deepEqual(await s.leer(), { datos: { saldo: 5 }, origen: 'legado' });
  assert.equal(await s.guardar({ saldo: 6 }), 1);
  await s.borrarLegado();
  assert.equal(R.store.has('VIEJA'), false);
  await p.permiso.soltar();
  assert.deepEqual(await proceso().alm('C', { legado: 'VIEJA' }).leer(), { datos: { saldo: 6 }, origen: 'actual' });
});

test('9-bis. con _MAN presente se ignora la variable legada', async () => {
  const p = proceso(); const s = p.alm('C');
  await s.leer(); await s.guardar({ v: 1 }); await p.permiso.soltar();
  R.store.set('VIEJA', gz({ v: 'vieja' }));
  assert.deepEqual(await proceso().alm('C', { legado: 'VIEJA' }).leer(), { datos: { v: 1 }, origen: 'actual' });
});

// ---------- Observaciones (comportamiento actual, documentado) ----------
test('OBS-1 (corregido). primer guardado con noHecho en el índice: queda el índice inicial y el siguiente arranque es «vacío», no bloqueado', async () => {
  const p = proceso(); const s = p.alm('C');
  await s.leer();
  let n = 0; R.falla(x => x.nombre === 'C_MAN' && x.metodo === 'PUT' && ++n > 1, { status: 404 }); // el inicial entra; el definitivo no
  await assert.rejects(s.guardar({ v: 1 }), e => e.noHecho === true);
  await p.permiso.soltar();
  R.limpiar();
  assert.equal((await proceso().alm('C').leer()).origen, 'vacio');
});

test('OBS-2. legado presente + trozos sin _MAN → devuelve legado (no aplica la regla «sin índice con huecos → error»)', async () => {
  R.store.set('VIEJA', gz({ v: 'vieja' }));
  R.store.set('C_A_0', gz({ v: 'nueva' }));
  assert.equal((await proceso().alm('C', { legado: 'VIEJA' }).leer()).origen, 'legado');
});
