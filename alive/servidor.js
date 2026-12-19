// A'LIVE · cartera de ¥ de juego y entrada con PIN, dentro del servidor de juegos (sin cuentas ni servicios aparte).
// Misma lógica que el Worker (alive/cartera.mjs es copia exacta de v01/worker/src/cartera.js del repo alive).
// Guardado durable en variables del propio servicio de Render (alive/almacen.js); en local, archivo JSON.
// Personas: ALIVE_USUARIOS = "adrian:Adrián:PIN:admin,pedro:Pedro:PIN,..."  ·  Firma de sesiones y tickets: JUEGOS_SECRETO.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;

function usuarios() {
  const m = new Map();
  for (const t of String(process.env.ALIVE_USUARIOS || '').split(',')) {
    const [u, mostrar, pin, rol] = t.split(':').map(x => (x || '').trim());
    if (/^[\w.-]{1,40}$/.test(u || '') && /^\d{4,12}$/.test(pin || '')) m.set(u.toLowerCase(), { u: u.toLowerCase(), mostrar: mostrar || u, pin, admin: rol === 'admin' });
  }
  return m;
}
const firmar = txt => crypto.createHmac('sha256', String(process.env.JUEGOS_SECRETO || '')).update('sesion|' + txt).digest('hex');
const huellaPin = p => crypto.createHmac('sha256', String(process.env.JUEGOS_SECRETO || '')).update('pin|' + p.u + '|' + p.pin).digest('hex').slice(0, 16);
// IP real del cliente detrás del proxy de Render (IP_CABECERA=true-client-ip); si falta, la de express.
const ipDe = req => { const c = String(process.env.IP_CABECERA || '').toLowerCase(); const v = c && String(req.get(c) || '').split(',')[0].trim(); return v || req.ip || ''; };
const igual = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function quienPorFicha(ficha) {
  const m = /^([\w.-]{1,40})\.(\d{10})\.([0-9a-f]{64})$/.exec(String(ficha || '')); if (!m) return null;
  const p = usuarios().get(m[1]); if (!p) return null;
  if (+m[2] < Date.now() / 1000 || !igual(m[3], firmar(m[1] + '.' + m[2] + '.' + huellaPin(p)))) return null; // cambiar el PIN anula las sesiones
  return p;
}
function quienEs(req) { const m = /^Bearer (\S+)$/.exec(req.get('authorization') || ''); return m ? quienPorFicha(m[1]) : null; }

// --------- Cartera: mapa en memoria + guardado durable (alive/almacen.js) ---------
// Revisión ChatGPT 13:58 (P2): cada operación se hace sobre el mapa y SOLO se confirma cuando la instantánea está guardada;
// si el guardado falla, se deshace en memoria y se responde 503 («no se ha hecho nada»). Si al arrancar no se puede leer
// con seguridad lo guardado, la cartera queda cerrada (solo lectura imposible → 503), nunca arranca en blanco.
const { almacenRender, almacenArchivo, enRender } = require('./almacen');
async function crearAlmacen() {
  const datos = new Map();
  const alm = enRender() ? almacenRender(process.env.CARTERA_RENDER_VAR || 'CARTERA', { maxTrozos: 1, legado: 'CARTERA_DATOS' })
    : almacenArchivo(process.env.CARTERA_ARCHIVO || path.join(__dirname, '..', 'datos', 'cartera.json'));
  let cerrada = null;
  try {
    const { datos: d, origen } = await alm.leer();
    if (d) for (const [k, v] of Object.entries(d)) datos.set(k, v);
    console.log('[cartera]', origen, datos.size, 'claves');
    if (origen === 'legado') { await alm.guardar(Object.fromEntries(datos)); await alm.borrarLegado(); console.log('[cartera] migrada al formato A/B'); }
  } catch (e) { cerrada = 'No se pudo leer la cartera guardada (' + e.message + ')'; console.error('[cartera] CERRADA:', e.message); }
  // Poda: 600 movimientos más recientes, tickets cerrados > 3 días, peticiones resueltas > 30 días (nunca saldos ni tickets abiertos).
  const podar = () => {
    const m = [...datos.keys()].filter(k => k.startsWith('m:')).sort(), fuera = m.slice(0, Math.max(0, m.length - 600)), ahora = Date.now();
    for (const [k, v] of datos) if ((k.startsWith('t:') && v.cerrado && ahora - (v.cerradoEn || 0) > 3 * 864e5) || (k.startsWith('p:') && v.estado !== 'pendiente' && ahora - (v.resuelta || 0) > 30 * 864e5)) fuera.push(k);
    for (const k of fuera) datos.delete(k);
  };
  async function guardarTodo() {
    podar();
    let obj = Object.fromEntries(datos);
    while (alm.tamano(obj) > alm.max() * 0.9) { // si se acerca al tope, fuera movimientos viejos (nunca saldos)
      const m = [...datos.keys()].filter(k => k.startsWith('m:')).sort(); if (m.length < 20) break;
      for (const k of m.slice(0, Math.ceil(m.length / 4))) datos.delete(k); obj = Object.fromEntries(datos);
    }
    await alm.guardar(obj);
  }
  const storage = {
    async get(k) { return datos.get(k); },
    async put(a, b) { const c = typeof a === 'object' ? Object.entries(a) : [[a, b]]; for (const [k, v] of c) datos.set(k, v); },
    async list({ prefix, reverse, limit }) { let e = [...datos].filter(([k]) => k.startsWith(prefix)).sort((x, y) => x[0] < y[0] ? -1 : 1); if (reverse) e.reverse(); if (limit) e = e.slice(0, limit); return new Map(e); },
    datos, guardarTodo, cerrada: () => cerrada, cerrar: m => { cerrada = m; },
  };
  return storage;
}

// --------- Registro de actividad (Adrián 12:54; revisión ChatGPT 13:58 R1/R5) ---------
// - Solo campos técnicos de una lista cerrada; nada de texto libre, pilas, navegador completo ni textos de pantalla.
// - El usuario lo pone el servidor (sesión válida) o «anonimo»; nunca el móvil.
// - Se responde con los ID guardados SOLO cuando están guardados de verdad (el móvil borra únicamente esos).
// - Tope: 2 trozos por hueco (≈ 15.000 apuntes comprimidos). Si se llena, se descarta lo más viejo y se cuenta («perdidos»)
//   y se apunta un aviso; la recogida diaria lo manda a Drive (privado) y confirma ID a ID.
const CAMPOS = new Set(['a', 'ruta', 'estado', 'code', 'type', 'game', 'nivel', 'importe', 'accion', 'ms', 'que', 'archivo', 'linea', 'col', 'msg', 'pantalla', 'plataforma', 'navegador', 'memoria', 'nucleos', 'suelto', 'idioma', 'h', 'n', 'ok', 'sala', 'e', 'to', 'version', 'metodo', 'error', 'origen', 'perdidos', 'tamano']);
const limpioTxt = v => String(v).replace(/(["'«“]).*?(["'»”])/g, '…').replace(/[\u0000-\u001f]/g, ' ').slice(0, 120);
function crearRegistro() {
  let apuntes = [], perdidos = 0, recogidos = {}; // recogidos: día → huellas de 6 caracteres de los ID ya recogidos (2 días), para no duplicar reenvíos tardíos
  const huella = id => crypto.createHash('sha1').update(id).digest('hex').slice(0, 6);
  const yaRecogido = id => Object.values(recogidos).some(t => t.includes('|' + huella(id) + '|'));
  const alm = enRender() ? almacenRender(process.env.REGISTRO_VAR || 'REGISTRO', { maxTrozos: 2 }) : almacenArchivo(path.join(__dirname, '..', 'datos', 'registro.json'));
  const vistos = new Set();
  let cerrado = null;
  const listo = (async () => {
    try { const { datos } = await alm.leer(); if (datos) { apuntes = datos.apuntes || []; perdidos = datos.perdidos || 0; recogidos = datos.recogidos || {}; } }
    catch (e) { cerrado = e.message; console.error('[registro] CERRADO (no se pierde lo guardado; no se aceptan apuntes):', e.message); }
    for (const a of apuntes) vistos.add(a.id);
  })();
  // Escritura por lotes: un solo escritor; cada petición espera al guardado del lote en el que entra.
  let lote = null;
  function guardarLote() {
    if (lote) return lote.p;
    let ok, ko; const p = new Promise((a, b) => { ok = a; ko = b; }); lote = { p };
    setTimeout(async () => {
      lote = null;
      try {
        const hoy = new Date().toISOString().slice(0, 10), ayer = new Date(Date.now() - 864e5).toISOString().slice(0, 10); for (const k of Object.keys(recogidos)) if (k !== hoy && k !== ayer) delete recogidos[k];
        let obj = { apuntes, perdidos, recogidos };
        while (alm.tamano(obj) > alm.max() * 0.95 && apuntes.length > 50) { const q = Math.ceil(apuntes.length / 10); for (const a of apuntes.splice(0, q)) vistos.delete(a.id); perdidos += q; obj = { apuntes, perdidos, recogidos }; }
        await alm.guardar(obj); ok();
      } catch (e) { console.error('[registro] guardado', e.message); if (e.valla) cerrado = e.message; ko(e); }
    }, 2000);
    return p;
  }
  function meter(a, origen, usuario) {
    if (!a || typeof a !== 'object') return null;
    const id = String(a.id || '').slice(0, 60); if (!/^[\w.:-]{6,60}$/.test(id)) return null;
    if (vistos.has(id) || yaRecogido(id)) return id; // ya guardado o recogido antes: se confirma igual (el móvil puede borrarlo)
    const tipo = String(a.tipo || ''); if (!/^[a-z_]{2,30}$/.test(tipo)) return null;
    const t = Number(a.t), ahora = Date.now(); const tt = Number.isFinite(t) && t > ahora - 30 * 864e5 && t < ahora + 36e5 ? t : ahora;
    const d = {}; if (a.d && typeof a.d === 'object') for (const [k, v] of Object.entries(a.d).slice(0, 16)) { if (!CAMPOS.has(k)) continue; if (typeof v === 'number' && Number.isFinite(v)) d[k] = v; else if (typeof v === 'boolean') d[k] = v; else if (typeof v === 'string') d[k] = limpioTxt(v); }
    apuntes.push({ id, t: tt, r: ahora, o: origen, a: String(a.a || '').replace(/\W/g, '').slice(0, 12), u: usuario, s: String(a.s || '').replace(/\W/g, '').slice(0, 12), v: String(a.v || '').slice(0, 24), tipo, d, red: a.red ? 1 : 0 });
    vistos.add(id); return id;
  }
  return {
    listo, cerrado: () => cerrado,
    servidor(tipo, d = {}) { if (cerrado) return; meter({ id: 'srv.' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), t: Date.now(), tipo, d }, 'servidor', d.u ? String(d.u).slice(0, 40) : 'servidor'); guardarLote().catch(() => {}); },
    async recibir(lista, usuario) { if (cerrado) throw new Error('cerrado'); const ids = []; for (const a of lista.slice(0, 200)) { const id = meter(a, 'movil', usuario); if (id) ids.push(id); } await guardarLote(); return ids; },
    leer() { return { apuntes, perdidos, total: apuntes.length }; },
    async recogido(ids) { const set = new Set(ids); const antes = apuntes.length; const ahora = Date.now(); const hoy = new Date(ahora).toISOString().slice(0, 10); let h = recogidos[hoy] || '|'; apuntes = apuntes.filter(a => { if (set.has(a.id)) { h += huella(a.id) + '|'; vistos.delete(a.id); return false; } return true; }); recogidos[hoy] = h; const n = antes - apuntes.length; if (n) await guardarLote(); return n; },
  };
}

async function montarAlive(app) {
  const express = require('express');
  const C = await import('./cartera.mjs');
  const storage = await crearAlmacen();
  const cartera = new C.Cartera({ storage });
  let cola = Promise.resolve();
  // Cada operación: copia de seguridad del mapa → operación → guardado durable. Si el guardado falla, se deshace y 503.
  const pedir = datos => { const p = cola.then(async () => {
    if (storage.cerrada()) return { status: 503, d: { error: 'La cartera está cerrada por seguridad: ' + storage.cerrada() + '. No se ha hecho nada; avisa al administrador.' } };
    const antes = JSON.stringify([...storage.datos]); // copia profunda (la cartera modifica los objetos en el sitio)
    const r = await cartera.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify(datos) })); const d = await r.json();
    const cambio = JSON.stringify([...storage.datos]) !== antes;
    if (cambio) {
      try { await storage.guardarTodo(); }
      catch (e) { storage.datos.clear(); for (const [k, v] of JSON.parse(antes)) storage.datos.set(k, v); if (e.valla) storage.cerrar('otro proceso escribió la cartera'); console.error('[cartera] no guardada, deshecha:', e.message);
        return { status: 503, d: { error: 'No se ha podido guardar en la cartera: no se ha hecho nada. Prueba en un momento.' } }; }
    }
    return { status: r.status, d };
  }); cola = p.catch(() => {}); return p; };
  // Cobro directo (mismo proceso) al levantarse de una mesa de dinero; server.js reintenta mientras responda 5xx.
  globalThis.aliveCobro = (ticket, importe) => pedir({ op: 'cobro', ticket, importe }).then(r => { globalThis.aliveRegistro && globalThis.aliveRegistro.servidor('cobro_mesa', { estado: r.status, importe, error: r.d && r.d.error }); return r; });
  // Entradas firmadas: una sola vez aunque el servidor se reinicie (se marca en la cartera, que se guarda de forma durable).
  globalThis.aliveTicket = {
    abierto: id => { const t = storage.datos.get('t:' + id); return !!(t && !t.cerrado && !t.sentado); },
    marcar: id => pedir({ op: 'marcar_ticket', ticket: id }),
  };

  const json = express.json({ limit: '8kb' });
  const R = crearRegistro(); await R.listo; globalThis.aliveRegistro = R;
  R.servidor('servidor_arranca', { version: process.env.RENDER_GIT_COMMIT ? process.env.RENDER_GIT_COMMIT.slice(0, 7) : 'local', estado: storage.cerrada() ? 'cartera_cerrada' : 'ok' });
  process.on('uncaughtExceptionMonitor', e => R.servidor('servidor_excepcion', { msg: String(e && e.message) }));
  // Apagado ordenado (Render da ~30 s): termina la cola de la cartera antes de salir.
  process.once('SIGTERM', () => { Promise.allSettled([cola, globalThis.aliveEntrenadorFlush && globalThis.aliveEntrenadorFlush()]).finally(() => process.exit(0)); setTimeout(() => process.exit(0), 25000); });

  // ---- Registro: POST con freno por IP, por usuario y global; el usuario sale de la sesión, nunca del móvil ----
  const cors = (req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); res.set('Access-Control-Allow-Headers', 'content-type, authorization'); if (req.method === 'OPTIONS') return res.sendStatus(204); next(); };
  const frenos = new Map(); let globalR = { n: 0, t: Date.now() };
  const frena = (clave, max, ventana) => { const ahora = Date.now(); const f = (frenos.get(clave) || []).filter(t => ahora - t < ventana); if (f.length >= max) return true; f.push(ahora); frenos.set(clave, f); return false; };
  setInterval(() => { const ahora = Date.now(); for (const [k, f] of frenos) if (!f.length || ahora - f[f.length - 1] > 15 * 60e3) frenos.delete(k); }, 5 * 60e3).unref();
  app.use('/api/alive/registro', cors);
  app.post('/api/alive/registro', express.text({ limit: '64kb', type: () => true }), async (req, res) => {
    const p = quienEs(req), quien = p ? p.u : 'anonimo';
    if (frena('ip|' + ipDe(req), 30, 60e3) || frena('u|' + quien, p ? 60 : 200, 60e3)) return res.status(429).json({ error: 'despacio' });
    const ahora = Date.now(); if (ahora - globalR.t > 60e3) globalR = { n: 0, t: ahora }; if (++globalR.n > 600) return res.status(429).json({ error: 'despacio' });
    let b; try { b = JSON.parse(req.body || '{}'); } catch { return res.status(400).json({ error: 'json' }); }
    if (!Array.isArray(b.apuntes)) return res.status(400).json({ error: 'apuntes' });
    try { const ack = await R.recibir(b.apuntes, quien); res.json({ ok: true, ack }); }
    catch (e) { res.status(503).json({ error: 'no guardado' }); }
  });
  const claveR = req => !!(process.env.REGISTRO_CLAVE && igual(String(req.get('x-registro-clave') || ''), process.env.REGISTRO_CLAVE));
  app.get('/api/alive/registro', (req, res) => { if (!claveR(req)) return res.status(403).json({ error: 'no' }); res.json(R.leer()); });
  app.post('/api/alive/registro/recogido', express.json({ limit: '2mb' }), async (req, res) => {
    if (!claveR(req)) return res.status(403).json({ error: 'no' });
    const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.filter(x => typeof x === 'string').slice(0, 50000) : null; if (!ids) return res.status(400).json({ error: 'ids' });
    try { res.json({ ok: true, borrados: await R.recogido(ids) }); } catch (e) { res.status(503).json({ error: 'no guardado' }); }
  });

  // ---- Entrar con PIN: freno por IP+nombre, por nombre y global; la sesión depende del PIN (cambiarlo la revoca) ----
  app.post('/api/alive/entrar', json, (req, res) => {
    if (!process.env.JUEGOS_SECRETO) return res.status(503).json({ error: 'Servidor sin configurar' });
    const u = String((req.body || {}).usuario || '').toLowerCase().trim().slice(0, 40), pin = String((req.body || {}).pin || '').trim().slice(0, 12);
    const fallos = k => (frenos.get(k) || []).filter(t => Date.now() - t < 15 * 60e3).length;
    if (fallos('pin|' + ipDe(req) + '|' + u) >= 8 || fallos('pinU|' + u) >= 20 || fallos('pinG') >= 100) return res.status(429).json({ error: 'Demasiados intentos: espera 15 minutos' });
    const p = usuarios().get(u);
    if (!p || !igual(pin.padEnd(12), p.pin.padEnd(12))) { R.servidor('entrar_fallo', {}); for (const k of ['pin|' + ipDe(req) + '|' + u, 'pinU|' + u, 'pinG']) frena(k, 1e9, 15 * 60e3); return res.status(401).json({ error: 'Nombre o PIN incorrecto' }); }
    frenos.delete('pin|' + ipDe(req) + '|' + u); R.servidor('entrar_ok', { u: p.u });
    const caduca = Math.floor(Date.now() / 1000) + 90 * 86400;
    res.json({ nombre: p.u, mostrar: p.mostrar, admin: p.admin, caduca, ficha: `${p.u}.${caduca}.${firmar(p.u + '.' + caduca + '.' + huellaPin(p))}` });
  });
  app.use('/api/cartera', json, async (req, res) => {
    try {
      const p = quienEs(req); if (!p) return res.status(401).json({ error: 'Sin acceso' });
      const b = req.body || {}, ruta = req.path.replace(/\/$/, '') || '/';
      let r;
      if (ruta === '/' && req.method === 'GET') r = await pedir({ op: 'ver', usuario: p.u });
      else if (ruta === '/pedir' && req.method === 'POST') r = await pedir({ op: 'pedir', usuario: p.u, cantidad: b.cantidad, motivo: b.motivo });
      else if (ruta === '/sentarse' && req.method === 'POST') {
        r = await pedir({ op: 'sentarse', usuario: p.u, nivel: b.nivel, importe: b.importe });
        if (r.d.ok) { const n = C.NIVELES[r.d.ticket.nivel]; r.d = { ...r.d, nivel: n, firma: await C.firmaTicket(process.env.JUEGOS_SECRETO, r.d.ticket, n) }; }
      } else if (ruta === '/admin') {
        if (!p.admin) return res.status(403).json({ error: 'Solo administradores' });
        r = req.method === 'GET' ? await pedir({ op: 'admin_ver' }) : await pedir({ ...b, op: 'admin', por: p.mostrar });
        if (req.method === 'GET' && r.d && !r.d.error) r.d.personas = [...usuarios().values()].map(x => ({ u: x.u, mostrar: x.mostrar, admin: x.admin }));
      } else return res.status(404).json({ error: 'No encontrado' });
      R.servidor('cartera_' + (ruta.replace(/\W/g, '') || 'ver'), { u: p.u, metodo: req.method, estado: r.status, nivel: b.nivel, importe: b.importe, accion: b.accion });
      res.status(r.status).json(r.d);
    } catch (e) { console.error('[cartera]', e); R.servidor('cartera_excepcion', { msg: String(e && e.message) }); res.status(500).json({ error: 'Error de la cartera: no se ha hecho nada' }); }
  });
  // Entrenador Nexa: registro de manos de Texas, API de sesiones y /entrenador/ (solo con PIN)
  require('./entrenador-servidor').montar(app, express, { quienPorFicha, ipDe });
  // Póker de A'LIVE (copia de v01/app/poquer): /poquer/
  app.use('/poquer', express.static(path.join(__dirname, 'poquer'), { setHeaders: (res, f) => res.setHeader('Cache-Control', /\/emotes\//.test(f) ? 'public, max-age=2592000, immutable' : 'no-cache') }));
  console.log('[alive] cartera y póker montados;', usuarios().size, 'personas');
}
module.exports = { montarAlive, quienPorFicha };
