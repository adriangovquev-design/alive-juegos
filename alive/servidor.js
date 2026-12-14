// A'LIVE · cartera de ¥ de juego y entrada con PIN, dentro del servidor de juegos (sin cuentas ni servicios aparte).
// Misma lógica que el Worker (alive/cartera.mjs es copia exacta de v01/worker/src/cartera.js del repo alive).
// Guardado: Render Key Value (REDIS_URL) si está; si no, un archivo JSON (CARTERA_ARCHIVO, por defecto ./datos/cartera.json).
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
const igual = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function quienEs(req) {
  const m = /^Bearer ([\w.-]{1,40})\.(\d{10})\.([0-9a-f]{64})$/.exec(req.get('authorization') || ''); if (!m) return null;
  if (+m[2] < Date.now() / 1000 || !igual(m[3], firmar(m[1] + '.' + m[2]))) return null;
  const p = usuarios().get(m[1]); return p || null;
}

// --------- Almacén: mapa en memoria + guardado (Redis o archivo). Una operación detrás de otra. ---------
async function crearAlmacen() {
  const datos = new Map(); let guardar;
  if (process.env.CARTERA_RENDER_CLAVE && process.env.CARTERA_RENDER_SERVICIO) {
    // Render gratis no guarda disco: la cartera se guarda comprimida en una variable del propio servicio (API de Render).
    // Se lee al arrancar (también al despertar) y se escribe como mucho cada 3 s tras un cambio. Cambiar la variable no redespliega.
    const zlib = require('zlib');
    const url = `https://api.render.com/v1/services/${process.env.CARTERA_RENDER_SERVICIO}/env-vars/${process.env.CARTERA_RENDER_VAR || 'CARTERA_DATOS'}`;
    const cab = { authorization: 'Bearer ' + process.env.CARTERA_RENDER_CLAVE, 'content-type': 'application/json' };
    for (let i = 0; i < 5; i++) {
      try {
        const r = await fetch(url, { headers: cab });
        if (r.status === 404) break; // aún no hay nada guardado
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const v = (await r.json()).value || '';
        if (v) for (const [k, x] of Object.entries(JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString()))) datos.set(k, x);
        break;
      } catch (e) { console.error('[cartera] lectura Render', e.message); if (i === 4) throw new Error('No se pudo leer la cartera guardada: no arranco la cartera para no pisarla'); await new Promise(r => setTimeout(r, 2000 * (i + 1))); }
    }
    let pendiente = null, enCurso = Promise.resolve();
    const escribir = async () => {
      pendiente = null;
      let v = zlib.gzipSync(JSON.stringify(Object.fromEntries(datos))).toString('base64');
      // Tope sostenible: una variable de Render ≤ 90.000 caracteres. Si se acerca, se recortan los movimientos más viejos (los saldos nunca).
      while (v.length > 90000) { const m = [...datos.keys()].filter(k => k.startsWith('m:')).sort(); if (m.length < 50) break; for (const k of m.slice(0, Math.ceil(m.length / 4))) datos.delete(k); v = zlib.gzipSync(JSON.stringify(Object.fromEntries(datos))).toString('base64'); }
      if (v.length > 120000) { console.error('[cartera] demasiado grande para guardar:', v.length); return; }
      for (let i = 0; i < 6; i++) {
        try { const r = await fetch(url, { method: 'PUT', headers: cab, body: JSON.stringify({ value: v }) }); if (r.ok) return; throw new Error('HTTP ' + r.status); }
        catch (e) { console.error('[cartera] guardado Render', e.message); await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
      }
    };
    guardar = async () => { if (!pendiente) pendiente = setTimeout(() => { enCurso = enCurso.then(escribir); }, 3000); };
    const apagar = () => { if (pendiente) { clearTimeout(pendiente); enCurso = enCurso.then(escribir); } enCurso.finally(() => process.exit(0)); setTimeout(() => process.exit(0), 8000); };
    process.once('SIGTERM', apagar); process.once('SIGINT', apagar);
    console.log('[cartera] Render:', datos.size, 'claves');
  } else if (process.env.REDIS_URL) {
    const Redis = require('ioredis'); const r = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 5 });
    const todo = await r.hgetall('alive:cartera'); for (const [k, v] of Object.entries(todo)) datos.set(k, JSON.parse(v));
    guardar = async cambios => { if (cambios.length) await r.hset('alive:cartera', ...cambios.flatMap(([k, v]) => [k, JSON.stringify(v)])); };
    console.log('[cartera] Redis:', datos.size, 'claves');
  } else {
    const archivo = process.env.CARTERA_ARCHIVO || path.join(__dirname, '..', 'datos', 'cartera.json');
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(archivo, 'utf8')))) datos.set(k, v); } catch {}
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    guardar = async () => { const tmp = archivo + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(datos))); fs.renameSync(tmp, archivo); };
    console.log('[cartera] archivo', archivo, datos.size, 'claves');
  }
  // Movimientos viejos: se quedan los 3.000 más recientes (la cartera no crece sin fin).
  const podar = () => {
    const m = [...datos.keys()].filter(k => k.startsWith('m:')).sort(), fuera = m.slice(0, Math.max(0, m.length - 600)), ahora = Date.now();
    for (const [k, v] of datos) if ((k.startsWith('t:') && v.cerrado && ahora - (v.cerradoEn || 0) > 3 * 864e5) || (k.startsWith('p:') && v.estado !== 'pendiente' && ahora - (v.resuelta || 0) > 30 * 864e5)) fuera.push(k);
    return fuera;
  };
  const storage = {
    async get(k) { return datos.get(k); },
    async put(a, b) { const c = typeof a === 'object' ? Object.entries(a) : [[a, b]]; for (const [k, v] of c) datos.set(k, v); await guardar(c); },
    async list({ prefix, reverse, limit }) { let e = [...datos].filter(([k]) => k.startsWith(prefix)).sort((x, y) => x[0] < y[0] ? -1 : 1); if (reverse) e.reverse(); if (limit) e = e.slice(0, limit); return new Map(e); },
    podar, datos,
  };
  return storage;
}

// --------- Registro de actividad (Adrián 14-dic 12:54) ---------
// Apuntes del móvil (POST /api/alive/registro, sin sesión, con freno por IP) y del propio servidor.
// Se guardan en variables del servicio REGISTRO_DATOS_0..5 (gzip+base64, ≤ 90.000 caracteres cada una) o en un archivo en local.
// La tarea diaria de Claude los recoge (GET con REGISTRO_CLAVE), los sube a GitHub y Drive y los marca como recogidos.
function crearRegistro() {
  const zlib = require('zlib'); let apuntes = [], perdidos = 0, listo, guardarR;
  const comprimir = () => zlib.gzipSync(JSON.stringify({ apuntes, perdidos })).toString('base64');
  if (process.env.CARTERA_RENDER_CLAVE && process.env.CARTERA_RENDER_SERVICIO) {
    // Sostenible (Adrián 13:23): cada variable de Render ≤ 90.000 caracteres (Linux no arranca un proceso con una variable de
    // entorno de más de 128 KB) y como mucho 6 trozos (REGISTRO_DATOS_0..5, ~540 KB comprimidos ≈ 30.000 apuntes).
    // Si se llena antes de la recogida diaria, se descarta lo más viejo y se cuenta en «perdidos»; nunca falla el servidor.
    const base = `https://api.render.com/v1/services/${process.env.CARTERA_RENDER_SERVICIO}/env-vars/`;
    const cab = { authorization: 'Bearer ' + process.env.CARTERA_RENDER_CLAVE, 'content-type': 'application/json' };
    const TROZO = 90000, TROZOS = 6; let enRender = 0;
    listo = (async () => {
      try {
        let v = '';
        for (let k = 0; k < TROZOS + 2; k++) { const r = await fetch(base + (process.env.REGISTRO_VAR || 'REGISTRO_DATOS') + '_' + k, { headers: cab }); if (!r.ok) break; v += (await r.json()).value || ''; enRender = k + 1; }
        if (!process.env.REGISTRO_VAR) { // versión anterior: una sola variable REGISTRO_DATOS; se lee si no hay trozos y se borra
          const r = await fetch(base + 'REGISTRO_DATOS', { headers: cab });
          if (r.ok) { const w = (await r.json()).value || ''; if (!v && w) { v = w; enRender = 0; } }
          if (r.ok) setTimeout(() => guardarR(), 1000), setTimeout(() => fetch(base + 'REGISTRO_DATOS', { method: 'DELETE', headers: cab }).catch(() => {}), 45000);
        }
        if (v) { const d = JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')).toString()); apuntes = d.apuntes || []; perdidos = d.perdidos || 0; }
      } catch (e) { console.error('[registro] lectura', e.message); }
    })();
    let pend = null;
    guardarR = () => { if (pend) return; pend = setTimeout(async () => {
      pend = null; let v = comprimir();
      while (v.length > TROZO * TROZOS && apuntes.length > 50) { const q = Math.ceil(apuntes.length / 5); apuntes.splice(0, q); perdidos += q; v = comprimir(); }
      const trozos = []; for (let k = 0; k < v.length; k += TROZO) trozos.push(v.slice(k, k + TROZO));
      try {
        for (let k = 0; k < trozos.length; k++) { let ok = false; for (let i = 0; i < 3 && !ok; i++) { try { ok = (await fetch(base + (process.env.REGISTRO_VAR || 'REGISTRO_DATOS') + '_' + k, { method: 'PUT', headers: cab, body: JSON.stringify({ value: trozos[k] }) })).ok; } catch {} if (!ok) await new Promise(r => setTimeout(r, 2000 * (i + 1))); } }
        for (let k = trozos.length; k < enRender; k++) await fetch(base + (process.env.REGISTRO_VAR || 'REGISTRO_DATOS') + '_' + k, { method: 'DELETE', headers: cab }).catch(() => {});
        enRender = trozos.length;
      } catch (e) { console.error('[registro] guardado', e.message); }
    }, 30000); };
  } else {
    const archivo = path.join(__dirname, '..', 'datos', 'registro.json');
    try { const d = JSON.parse(fs.readFileSync(archivo, 'utf8')); apuntes = d.apuntes || []; perdidos = d.perdidos || 0; } catch {}
    listo = Promise.resolve();
    guardarR = () => { if (apuntes.length > 30000) { const q = apuntes.length - 30000; apuntes.splice(0, q); perdidos += q; } try { fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, JSON.stringify({ apuntes, perdidos })); } catch {} };
  }
  const vistos = new Set(apuntes.map(a => a.id));
  const limpio = x => typeof x === 'string' ? x.slice(0, 300) : (typeof x === 'number' || typeof x === 'boolean' || x === null) ? x : undefined;
  function meter(a, origen) {
    if (!a || typeof a !== 'object') return false;
    const id = String(a.id || '').slice(0, 60); if (!id || vistos.has(id)) return false;
    const d = {}; if (a.d && typeof a.d === 'object') for (const [k, v] of Object.entries(a.d).slice(0, 20)) { if (/pin|ficha|firma|token|clave|secreto|password/i.test(k)) continue; const w = limpio(v); if (w !== undefined) d[String(k).slice(0, 30)] = w; }
    apuntes.push({ id, t: Number(a.t) || Date.now(), r: Date.now(), o: origen, a: String(a.a || '').slice(0, 20), u: String(a.u || '').slice(0, 40), s: String(a.s || '').slice(0, 20), v: String(a.v || '').slice(0, 40), tipo: String(a.tipo || '').slice(0, 40), d, red: a.red ? 1 : 0 });
    vistos.add(id); return true;
  }
  return {
    listo,
    servidor(tipo, d = {}) { meter({ id: 'srv.' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), t: Date.now(), u: d.u || 'servidor', tipo, d }, 'servidor'); guardarR(); },
    recibir(lista, ip) { let n = 0; for (const a of lista.slice(0, 300)) if (meter(a, 'movil')) n++; if (n) guardarR(); return n; },
    leer(desde) { return { apuntes: apuntes.filter(a => a.r > desde), perdidos, total: apuntes.length }; },
    recogido(hasta) { const antes = apuntes.length; apuntes = apuntes.filter(a => a.r > hasta); for (const id of [...vistos]) if (!apuntes.some(a => a.id === id)) vistos.delete(id); guardarR(); return antes - apuntes.length; },
  };
}

async function montarAlive(app) {
  const express = require('express');
  const C = await import('./cartera.mjs');
  const storage = await crearAlmacen();
  const cartera = new C.Cartera({ storage });
  let cola = Promise.resolve();
  const pedir = datos => { const p = cola.then(async () => { const r = await cartera.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify(datos) })); return { status: r.status, d: await r.json() }; }); cola = p.catch(() => {}); return p; };
  // Cobro directo (mismo proceso): lo usa server.js al levantarse alguien de una mesa de dinero.
  globalThis.aliveCobro = (ticket, importe) => pedir({ op: 'cobro', ticket, importe }).then(r => { globalThis.aliveRegistro && globalThis.aliveRegistro.servidor('cobro_mesa', { estado: r.status, importe, error: r.d && r.d.error }); return r; });

  const json = express.json({ limit: '8kb' });
  const R = crearRegistro(); await R.listo; globalThis.aliveRegistro = R;
  R.servidor('servidor_arranca', { version: process.env.RENDER_GIT_COMMIT ? process.env.RENDER_GIT_COMMIT.slice(0, 7) : 'local' });
  process.on('uncaughtExceptionMonitor', e => R.servidor('servidor_excepcion', { msg: String(e && e.message), pila: String(e && e.stack).slice(0, 300) }));
  const cors = (req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); res.set('Access-Control-Allow-Headers', 'content-type'); if (req.method === 'OPTIONS') return res.sendStatus(204); next(); };
  const frenoR = new Map();
  app.use('/api/alive/registro', cors);
  app.post('/api/alive/registro', express.text({ limit: '300kb', type: () => true }), (req, res) => {
    const ip = req.ip || '', ahora = Date.now(), f = (frenoR.get(ip) || []).filter(t => ahora - t < 60e3);
    if (f.length >= 30) return res.status(429).json({ error: 'despacio' }); f.push(ahora); frenoR.set(ip, f);
    let b; try { b = JSON.parse(req.body || '{}'); } catch { return res.status(400).json({ error: 'json' }); }
    if (!Array.isArray(b.apuntes)) return res.status(400).json({ error: 'apuntes' });
    res.json({ ok: true, nuevos: R.recibir(b.apuntes, ip) });
  });
  const claveR = req => process.env.REGISTRO_CLAVE && igual(String(req.get('x-registro-clave') || ''), process.env.REGISTRO_CLAVE) || (quienEs(req) || {}).admin;
  app.get('/api/alive/registro', (req, res) => { if (!claveR(req)) return res.status(403).json({ error: 'no' }); res.json(R.leer(Number(req.query.desde) || 0)); });
  app.post('/api/alive/registro/recogido', json, (req, res) => { if (!claveR(req)) return res.status(403).json({ error: 'no' }); res.json({ ok: true, borrados: R.recogido(Number((req.body || {}).hasta) || 0) }); });
  const intentos = new Map(); // freno de PIN: 8 fallos por IP y nombre cada 15 min
  app.post('/api/alive/entrar', json, (req, res) => {
    if (!process.env.JUEGOS_SECRETO) return res.status(503).json({ error: 'Servidor sin configurar' });
    const u = String((req.body || {}).usuario || '').toLowerCase().trim(), pin = String((req.body || {}).pin || '').trim();
    const clave = (req.ip || '') + '|' + u, ahora = Date.now(), f = (intentos.get(clave) || []).filter(t => ahora - t < 15 * 60e3);
    if (f.length >= 8) return res.status(429).json({ error: 'Demasiados intentos: espera 15 minutos' });
    const p = usuarios().get(u);
    if (!p || !igual(pin.padEnd(12), p.pin.padEnd(12))) { R.servidor('entrar_fallo', { u: u.slice(0, 40) }); f.push(ahora); intentos.set(clave, f); return res.status(401).json({ error: 'Nombre o PIN incorrecto' }); }
    intentos.delete(clave); R.servidor('entrar_ok', { u: p.u });
    const caduca = Math.floor(ahora / 1000) + 90 * 86400;
    res.json({ nombre: p.u, mostrar: p.mostrar, admin: p.admin, caduca, ficha: `${p.u}.${caduca}.${firmar(p.u + '.' + caduca)}` });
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
        if (req.method === 'GET') r.d.personas = [...usuarios().values()].map(x => ({ u: x.u, mostrar: x.mostrar, admin: x.admin }));
      } else return res.status(404).json({ error: 'No encontrado' });
      R.servidor('cartera_' + (ruta.replace(/\W/g, '') || 'ver'), { u: p.u, metodo: req.method, estado: r.status, nivel: b.nivel, importe: b.importe, accion: b.accion, error: r.d && r.d.error });
      const viejos = storage.podar(); for (const k of viejos) storage.datos.delete(k);
      res.status(r.status).json(r.d);
    } catch (e) { console.error('[cartera]', e); R.servidor('cartera_excepcion', { msg: String(e && e.message) }); res.status(500).json({ error: 'Error de la cartera' }); }
  });
  // Póker de A'LIVE (copia de v01/app/poquer): /poquer/
  app.use('/poquer', express.static(path.join(__dirname, 'poquer'), { setHeaders: (res, f) => res.setHeader('Cache-Control', /\/emotes\//.test(f) ? 'public, max-age=2592000, immutable' : 'no-cache') }));
  console.log('[alive] cartera y póker montados;', usuarios().size, 'personas');
}
module.exports = { montarAlive };
