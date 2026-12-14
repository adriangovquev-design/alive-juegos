// A'LIVE · registro del servidor (revisión ChatGPT 14:44, R5): una sola cola para lotes y recogida, estado confirmado
// que solo cambia tras guardar, ack solo de lo guardado, poda explícita, reenvíos, saneado en servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearRegistro, limpiarDatos, igual } = require('../alive/servidor');

const delay = ms => new Promise(r => setTimeout(r, ms));
// Almacén falso: guardar puede bloquearse (puerta) o fallar; registra el orden de escrituras.
function almacen({ max = 1e9 } = {}) {
  const A = { datos: null, escrituras: [], fallo: null, puerta: null, enCurso: 0, maxEnCurso: 0 };
  A.leer = async () => ({ datos: A.datos ? JSON.parse(JSON.stringify(A.datos)) : null, origen: 'prueba' });
  A.tamano = o => JSON.stringify(o).length; A.max = () => max; A.soltar = async () => {};
  A.guardar = async o => {
    A.enCurso++; A.maxEnCurso = Math.max(A.maxEnCurso, A.enCurso);
    try {
      if (A.puerta) await A.puerta;
      if (A.fallo) throw A.fallo;
      A.datos = JSON.parse(JSON.stringify(o)); A.escrituras.push(o.apuntes.map(a => a.id)); return 1;
    } finally { A.enCurso--; }
  };
  return A;
}
const ap = (id, extra = {}) => ({ id, t: Date.now(), tipo: 'pantalla', d: { a: 'menu' }, ...extra });

test('ack solo tras guardar; si guardar falla → lanza y nada queda confirmado ni «visto»', async () => {
  const A = almacen(); const R = crearRegistro(A, { espera: 10 }); await R.listo;
  A.fallo = new Error('render caído');
  await assert.rejects(R.recibir([ap('aaaaaa1')], 'pedro'));
  assert.equal(R.leer().total, 0);
  A.fallo = null;
  const r = await R.recibir([ap('aaaaaa1')], 'pedro'); // reenvío: ahora sí
  assert.deepEqual(r.ack, ['aaaaaa1']); assert.equal(R.leer().total, 1);
});

test('lotes y recogida en UNA cola: nunca dos guardados a la vez; recogida durante un guardado bloqueado', async () => {
  const A = almacen(); const R = crearRegistro(A, { espera: 5 }); await R.listo;
  await R.recibir([ap('bbbbbb1'), ap('bbbbbb2')], 'diana');
  let abrir; A.puerta = new Promise(r => { abrir = r; });
  const p1 = R.recibir([ap('bbbbbb3')], 'diana');
  await delay(30);
  const p2 = R.recogido(['bbbbbb1']);
  await delay(30);
  assert.equal(A.maxEnCurso, 1);
  assert.equal(R.leer().total, 2, 'GET solo ve lo confirmado mientras tanto');
  A.puerta = null; abrir();
  await p1; assert.equal(await p2, 1);
  assert.equal(A.maxEnCurso, 1);
  assert.deepEqual(R.leer().apuntes.map(a => a.id).sort(), ['bbbbbb2', 'bbbbbb3']);
  const r = await R.recibir([ap('bbbbbb1')], 'diana'); // reenvío tardío de uno ya recogido → ack sin duplicar
  assert.deepEqual(r.ack, ['bbbbbb1']); assert.equal(R.leer().total, 2);
});

test('recogida que falla al guardar → no cambia nada (ni apuntes ni recogidos)', async () => {
  const A = almacen(); const R = crearRegistro(A, { espera: 5 }); await R.listo;
  await R.recibir([ap('cccccc1')], 'pedro');
  A.fallo = new Error('caído');
  await assert.rejects(R.recogido(['cccccc1']));
  assert.equal(R.leer().total, 1);
  A.fallo = null;
  const r = await R.recibir([ap('cccccc1')], 'pedro');
  assert.deepEqual(r.ack, ['cccccc1']); assert.equal(R.leer().total, 1, 'sigue estando una vez');
});

test('error incierto o de valla → el registro se cierra (no acepta más)', async () => {
  const A = almacen(); const R = crearRegistro(A, { espera: 5 }); await R.listo;
  A.fallo = Object.assign(new Error('incierto'), { incierto: true });
  await assert.rejects(R.recibir([ap('dddddd1')], 'pedro'));
  assert.ok(R.cerrado());
  A.fallo = null;
  await assert.rejects(R.recibir([ap('dddddd2')], 'pedro'));
});

test('poda: lo que no cabe del propio lote se devuelve como «descartados» (no como ack)', async () => {
  const A = almacen({ max: 9000 }); const R = crearRegistro(A, { espera: 5 }); await R.listo;
  const lote = []; for (let i = 0; i < 120; i++) lote.push(ap('eeeee' + String(i).padStart(3, '0'), { d: { msg: 'x'.repeat(60) } }));
  const r = await R.recibir(lote, 'pedro');
  assert.ok(r.descartados.length > 0);
  for (const id of r.descartados) assert.ok(!r.ack.includes(id));
  assert.equal(r.ack.length + r.descartados.length, 120);
  assert.ok(R.leer().perdidos >= r.descartados.length);
});

test('rechazados explícitos: tipo inválido o fuera de la ventana de 7 días', async () => {
  const A = almacen(); const R = crearRegistro(A, { espera: 5 }); await R.listo;
  const r = await R.recibir([ap('ffffff1', { tipo: 'Mal Tipo' }), ap('ffffff2', { t: Date.now() - 8 * 864e5 }), ap('ffffff3')], 'pedro');
  assert.deepEqual(r.rechazados.sort(), ['ffffff1', 'ffffff2']); assert.deepEqual(r.ack, ['ffffff3']);
});

test('saneado en servidor: sin URLs, números largos, claves ni texto libre en campos de código', () => {
  const d = limpiarDatos({ msg: 'fallo en https://x.com/a?token=abc pin 1234 con "texto escrito" y clave: Zk9sdkfj3k4j5kl6j7k8 eyJhbGciOiJIUzI1NiJ9abcdefghi', ruta: '/poquer/mesa', a: 'menu de cosas con espacios', navegador: 'Mozilla/5.0 …', importe: 1000, que: '12345678901' });
  assert.ok(!/https?:|x\.com/.test(d.msg)); assert.ok(!/1234/.test(d.msg)); assert.ok(!/texto escrito/.test(d.msg)); assert.ok(!/Zk9sdkfj|eyJhbG/.test(d.msg));
  assert.equal(d.ruta, '/poquer/mesa'); assert.equal(d.a, undefined, 'código con espacios fuera'); assert.equal(d.navegador, undefined); assert.equal(d.importe, 1000); assert.equal(d.que, undefined, 'números largos fuera');
});

test('igual(): texto Unicode de distinta longitud en bytes no lanza', () => {
  assert.equal(igual('ñññ', 'abc'), false); assert.equal(igual('abc', 'abc'), true); assert.equal(igual('€', 'ab'), false);
});

test('POST con sesión no válida → 401 (no se atribuye a anónimo)', async () => {
  const express = require('express'); const http = require('http');
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'reg-'));
  process.env.REGISTRO_ARCHIVO = dir + '/r.json'; process.env.CARTERA_ARCHIVO = dir + '/c.json'; process.env.JUEGOS_SECRETO = 'x'; process.env.ALIVE_USUARIOS = 'pedro:Pedro:2222';
  const app = express(); require('../alive/servidor').montarAlive(app);
  const srv = http.createServer(app).listen(0); await new Promise(r => srv.once('listening', r));
  try {
    const url = 'http://127.0.0.1:' + srv.address().port + '/api/alive/registro';
    const caducada = 'pedro.1000000000.' + 'a'.repeat(64);
    let r = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + caducada }, body: JSON.stringify({ apuntes: [ap('gggggg1')] }) });
    assert.equal(r.status, 401);
    r = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer basura' }, body: JSON.stringify({ apuntes: [ap('gggggg2')] }) });
    assert.equal(r.status, 401);
    r = await fetch(url, { method: 'POST', body: JSON.stringify({ apuntes: [ap('gggggg3')] }) });
    assert.equal(r.status, 200, 'sin cabecera sí es anónimo');
  } finally { srv.close(); }
});
