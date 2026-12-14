// A'LIVE · cartera de ¥ de juego y entrada con PIN, dentro del servidor de juegos (sin cuentas ni servicios aparte).
// Misma lógica que el Worker (alive/cartera.mjs es copia exacta de v01/worker/src/cartera.js del repo alive).
// Guardado durable en variables del propio servicio de Render (alive/almacen.js); en local, archivo JSON.
// Personas: ALIVE_USUARIOS = "adrian:Adrián:PIN:admin,pedro:Pedro:PIN,..."  ·  Firma de sesiones y tickets: JUEGOS_SECRETO.
// Revisión ChatGPT 14-dic 14:44: R5 (registro con escritor único y estados confirmados), P2 (almacén) y P3 (entradas y cobros).
'use strict';
const crypto = require('crypto');
const path = require('path');
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;
const espera = ms => new Promise(r => setTimeout(r, ms));
const conTope = (p, ms) => Promise.race([Promise.resolve(p).catch(() => {}), espera(Math.max(0, ms))]);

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
const ipDe = req => { const c = String(process.env.IP_CABECERA || '').toLowerCase(); const v = c && String(req.get(c) || '').split(',')[0].trim(); return /^[0-9a-fA-F:.]{2,45}$/.test(v || '') ? v : (req.ip || ''); };
// Comparación en tiempo constante sobre BYTES (con texto Unicode la longitud en caracteres no basta: timingSafeEqual lanzaría).
const igual = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string') return false; const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8'); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function quienEs(req) {
  const m = /^Bearer ([\w.-]{1,40})\.(\d{10})\.([0-9a-f]{64})$/.exec(req.get('authorization') || ''); if (!m) return null;
  const p = usuarios().get(m[1]); if (!p) return null;
  if (+m[2] < Date.now() / 1000 || !igual(m[3], firmar(m[1] + '.' + m[2] + '.' + huellaPin(p)))) return null; // cambiar el PIN anula las sesiones
  return p;
}

const { almacenRender, almacenArchivo, modo } = require('./almacen');
// Solo pruebas locales (nunca en Render): ALIVE_PRUEBA_FALLOS=<archivo> con líneas «op:tipo» (tipo = nohecho|incierto).
async function pruebaFallo(op) {
  const f = process.env.ALIVE_PRUEBA_FALLOS; if (!f || process.env.RENDER || process.env.NODE_ENV === 'production') return;
  let txt = ''; try { txt = require('fs').readFileSync(f, 'utf8'); } catch { return; }
  for (const l of txt.split('\n')) { const [o, tipo] = l.trim().split(':'); if (o !== op) continue;
    if (tipo === 'lento') { await espera(1500); continue; }
    throw Object.assign(new Error('fallo de prueba ' + op), tipo === 'incierto' ? { incierto: true } : { noHecho: true }); }
}
const fallar = e => !!(e && (e.incierto || e.valla || e.recuperar)); // errores tras los que no se puede seguir escribiendo

// --------- Cartera: mapa en memoria + guardado durable ---------
// Cada operación se hace sobre el mapa y SOLO se confirma cuando la instantánea está guardada. Si el guardado no se hizo
// (noHecho), se deshace en memoria y 503 («no se ha hecho nada»). Si es incierto, hay otro escritor o falta recuperar, la
// cartera se CIERRA (503 con «no se sabe si se guardó»). Hasta leer con seguridad lo guardado, la cartera está cerrada.
function crearAlmacen() {
  const datos = new Map();
  let alm = null, cerrada = 'arrancando (leyendo la cartera guardada)';
  try {
    alm = modo() === 'render' ? almacenRender(process.env.CARTERA_RENDER_VAR || 'CARTERA', { maxTrozos: 1, legado: 'CARTERA_DATOS' })
      : almacenArchivo(process.env.CARTERA_ARCHIVO || path.join(__dirname, '..', 'datos', 'cartera.json'));
  } catch (e) { cerrada = 'configuración: ' + e.message; console.error('[cartera] CERRADA:', e.message); }
  const listo = (async () => {
    if (!alm) return;
    try {
      const { datos: d, origen } = await alm.leer();
      if (d) for (const [k, v] of Object.entries(d)) datos.set(k, v);
      console.log('[cartera]', origen, datos.size, 'claves');
      if (origen === 'legado') { await alm.guardar(Object.fromEntries(datos)); await alm.borrarLegado(); console.log('[cartera] migrada al formato A/B'); }
      cerrada = null;
    } catch (e) { cerrada = 'No se pudo leer la cartera guardada (' + e.message + ')'; console.error('[cartera] CERRADA:', e.message); }
  })();
  // Poda: 600 movimientos más recientes, tickets cerrados > 3 días, peticiones resueltas > 30 días, alertas vistas > 30 días
  // (nunca saldos, tickets abiertos ni alertas sin ver).
  const podar = () => {
    const m = [...datos.keys()].filter(k => k.startsWith('m:')).sort(), fuera = m.slice(0, Math.max(0, m.length - 600)), ahora = Date.now();
    for (const [k, v] of datos) if ((k.startsWith('t:') && v.cerrado && ahora - (v.cerradoEn || 0) > 3 * 864e5) || (k.startsWith('p:') && v.estado !== 'pendiente' && ahora - (v.resuelta || 0) > 30 * 864e5) || (k.startsWith('al:') && v.vista && ahora - (v.en || 0) > 30 * 864e5)) fuera.push(k);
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
  return {
    async get(k) { return datos.get(k); },
    async put(a, b) { const c = typeof a === 'object' ? Object.entries(a) : [[a, b]]; for (const [k, v] of c) datos.set(k, v); },
    async list({ prefix, reverse, limit }) { let e = [...datos].filter(([k]) => k.startsWith(prefix)).sort((x, y) => x[0] < y[0] ? -1 : 1); if (reverse) e.reverse(); if (limit) e = e.slice(0, limit); return new Map(e); },
    datos, guardarTodo, listo, cerrada: () => cerrada, cerrar: m => { cerrada = m; console.error('[cartera] CERRADA:', m); }, soltar: () => alm && alm.soltar(),
  };
}

// --------- Registro de actividad (Adrián 12:54; revisión ChatGPT 13:58 R1/R5 y 14:44 R5) ---------
// - Campos de una lista cerrada. Casi todos son CÓDIGOS (letras, números y . _ : / # x -, ≤ 60); solo msg y error son texto,
//   y se sanean también aquí: sin comillas, URLs, correos, números largos, cadenas tipo clave ni «pin/clave/token …».
// - El usuario lo pone el servidor (sesión válida) o «anonimo»; nunca el móvil.
// - Estados: «pendiente» (en memoria, aún no guardado) → «confirmado» (guardado de verdad). La respuesta al móvil:
//   ack = ID guardados (o ya guardados/recogidos), rechazados = inválidos (definitivo), descartados = no caben (definitivo).
//   Un 503 = nada confirmado: el móvil conserva y reintenta.
// - Un solo escritor: guardar lotes y la recogida van en UNA cola; el estado confirmado solo cambia tras guardar.
// - Recogidos: huella de 64 bits por ID durante 7 días; los apuntes con más de 7 días se rechazan (ventana explícita).
// - GET devuelve solo lo confirmado.
const VENTANA = 7 * 864e5;
const CODIGOS = new Set(['a', 'ruta', 'estado', 'code', 'type', 'game', 'nivel', 'accion', 'que', 'archivo', 'pantalla', 'plataforma', 'idioma', 'sala', 'e', 'to', 'version', 'metodo', 'origen']);
const NUMEROS = new Set(['importe', 'ms', 'linea', 'col', 'memoria', 'nucleos', 'h', 'n', 'perdidos', 'tamano', 'estado', 'to']);
const BOOLEANOS = new Set(['suelto', 'ok']);
const TEXTOS = new Set(['msg', 'error']);
const limpioTxt = v => String(v).normalize('NFKC')
  .replace(/(["'«“]).*?(["'»”])/g, '…').replace(/https?:\/\/\S+|www\.\S+/gi, '[url]').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
  .replace(/\b(bearer|token|pin|clave|password|contrase(?:ñ|n)a|secret[oa]?|ficha)\b\s*[:=]?\s*\S*/gi, '$1 [x]')
  .replace(/[A-Za-z0-9+/_=-]{20,}/g, '[x]').replace(/\d{4,}/g, '#').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120);
const codigo = v => { const s = String(v).normalize('NFKC'); return /^[\w.:/#x-]{0,60}$/.test(s) && !/\d{6,}/.test(s) ? s : null; };
function limpiarDatos(d0) {
  const d = {}; if (!d0 || typeof d0 !== 'object') return d;
  for (const [k, v] of Object.entries(d0).slice(0, 16)) {
    if (typeof v === 'number' && Number.isFinite(v) && NUMEROS.has(k)) d[k] = v;
    else if (typeof v === 'boolean' && BOOLEANOS.has(k)) d[k] = v;
    else if (typeof v === 'string' && TEXTOS.has(k)) d[k] = limpioTxt(v);
    else if (typeof v === 'string' && CODIGOS.has(k)) { const c = codigo(v); if (c !== null) d[k] = c; }
  }
  return d;
}
const huella = id => crypto.createHash('sha256').update('alive-registro|' + id).digest('hex').slice(0, 16);
function crearRegistro(alm, { espera: ESPERA = 2000 } = {}) {
  if (!alm) { try { alm = modo() === 'render' ? almacenRender(process.env.REGISTRO_VAR || 'REGISTRO', { maxTrozos: 2 }) : almacenArchivo(process.env.REGISTRO_ARCHIVO || path.join(__dirname, '..', 'datos', 'registro.json')); } catch (e) { alm = null; } }
  let conf = { apuntes: [], perdidos: 0, recogidos: {} }; // CONFIRMADO (lo que hay guardado)
  let idsConf = new Set(), hRecog = new Set();
  const reindex = () => { idsConf = new Set(conf.apuntes.map(a => a.id)); hRecog = new Set(Object.values(conf.recogidos).flat()); };
  let pendientes = new Map(); // id → apunte (aún sin guardar)
  let ronda = null;           // lote en espera: {p, ok, ko, ids}
  let cola = Promise.resolve(), cerrado = alm ? 'arrancando' : 'sin almacén configurado', parado = false;
  const listo = (async () => {
    if (!alm) return;
    try { const { datos } = await alm.leer(); if (datos) conf = { apuntes: datos.apuntes || [], perdidos: datos.perdidos || 0, recogidos: datos.recogidos || {} }; reindex(); cerrado = null; }
    catch (e) { cerrado = e.message; console.error('[registro] CERRADO (no se pierde lo guardado; no se aceptan apuntes):', e.message); }
  })();
  const enCola = f => { const p = cola.then(f); cola = p.catch(() => {}); return p; };
  const hoy = () => new Date().toISOString().slice(0, 10);
  const diasVivos = r => { const o = {}; const lim = new Date(Date.now() - VENTANA).toISOString().slice(0, 10); for (const [k, v] of Object.entries(r)) if (k >= lim) o[k] = v; return o; };
  function escribirLote(r) {
    return enCola(async () => {
      if (cerrado) throw new Error('cerrado');
      const nuevos = [...r.ids].map(id => pendientes.get(id)).filter(Boolean);
      const apuntes = conf.apuntes.concat(nuevos); let perdidos = conf.perdidos; const recogidos = diasVivos(conf.recogidos);
      const fuera = new Set();
      let obj = { apuntes, perdidos, recogidos };
      while (alm.tamano(obj) > alm.max() * 0.95 && apuntes.length > 50) { const q = Math.ceil(apuntes.length / 10); for (const a of apuntes.splice(0, q)) fuera.add(a.id); perdidos += q; obj = { apuntes, perdidos, recogidos }; }
      try { await alm.guardar(obj); }
      catch (e) { for (const id of r.ids) pendientes.delete(id); if (fallar(e)) cerrado = e.message; throw e; }
      conf = obj; reindex(); for (const id of r.ids) pendientes.delete(id);
      return { descartados: [...r.ids].filter(id => fuera.has(id)) };
    });
  }
  function programar(ids) {
    if (!ronda) {
      let ok, ko; const p = new Promise((a, b) => { ok = a; ko = b; }); p.catch(() => {});
      ronda = { p, ok, ko, ids: new Set() };
      const r = ronda;
      setTimeout(() => { ronda = null; escribirLote(r).then(r.ok, r.ko); }, ESPERA);
    }
    for (const id of ids) ronda.ids.add(id);
    return ronda.p;
  }
  // Valida y normaliza. {id} si vale; {rechazo:id|null} si no.
  function validar(a, origen, usuario) {
    if (!a || typeof a !== 'object') return { rechazo: null };
    const id = String(a.id || '').slice(0, 60); if (!/^[\w.:-]{6,60}$/.test(id)) return { rechazo: null };
    const tipo = String(a.tipo || ''); if (!/^[a-z_]{2,30}$/.test(tipo)) return { rechazo: id };
    const t = Number(a.t), ahora = Date.now();
    if (!Number.isFinite(t) || t < ahora - VENTANA || t > ahora + 36e5) return { rechazo: id }; // fuera de la ventana de 7 días
    return { id, apunte: { id, t, r: ahora, o: origen, a: String(a.a || '').replace(/\W/g, '').slice(0, 12), u: usuario, s: String(a.s || '').replace(/\W/g, '').slice(0, 12), v: String(a.v || '').replace(/[^\w.-]/g, '').slice(0, 24), tipo, d: limpiarDatos(a.d), red: a.red ? 1 : 0 } };
  }
  return {
    listo, cerrado: () => cerrado,
    servidor(tipo, d = {}) {
      if (cerrado || parado) return;
      const v = validar({ id: 'srv.' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'), t: Date.now(), tipo, d }, 'servidor', d.u ? String(d.u).replace(/[^\w.-]/g, '').slice(0, 40) : 'servidor');
      if (!v.id) return; pendientes.set(v.id, v.apunte); programar([v.id]).catch(() => {});
    },
    async recibir(lista, usuario) {
      if (cerrado || parado) throw new Error('cerrado');
      const ack = [], rechazados = [], esperar = [];
      for (const a of lista.slice(0, 200)) {
        const v = validar(a, 'movil', usuario);
        if (!v.id) { if (v.rechazo) rechazados.push(v.rechazo); continue; }
        if (idsConf.has(v.id) || hRecog.has(huella(v.id))) { ack.push(v.id); continue; } // ya guardado o recogido: se confirma
        if (!pendientes.has(v.id)) pendientes.set(v.id, v.apunte);
        esperar.push(v.id);
      }
      let descartados = [];
      if (esperar.length) {
        await programar(esperar); // lanza si no se guardó: el móvil no borra nada
        for (const id of esperar) if (idsConf.has(id)) ack.push(id); else descartados.push(id);
      }
      return { ack, rechazados, descartados };
    },
    leer() { return { apuntes: conf.apuntes, perdidos: conf.perdidos, total: conf.apuntes.length }; }, // solo lo confirmado
    // Recogida: misma cola que los lotes. El estado confirmado solo cambia si se guarda; si falla, lanza y no cambia nada.
    recogido(ids) {
      return enCola(async () => {
        if (cerrado) throw new Error('cerrado');
        const set = new Set(ids), d = hoy();
        const recogidos = diasVivos(conf.recogidos); const lista = (recogidos[d] || []).slice();
        const quedan = []; let n = 0;
        for (const a of conf.apuntes) { if (set.has(a.id)) { lista.push(huella(a.id)); n++; } else quedan.push(a); }
        if (!n) return 0;
        recogidos[d] = lista;
        const obj = { apuntes: quedan, perdidos: conf.perdidos, recogidos };
        try { await alm.guardar(obj); } catch (e) { if (fallar(e)) cerrado = e.message; throw e; }
        conf = obj; reindex(); return n;
      });
    },
    // Apagado: deja de admitir apuntes y escribe lo pendiente.
    async vaciar() { parado = true; if (ronda) { const r = ronda; ronda = null; await escribirLote(r).then(r.ok, r.ko).catch(() => {}); } await cola; },
    soltar: () => alm && alm.soltar(),
  };
}

function montarAlive(app) {
  const express = require('express');
  const storage = crearAlmacen();
  let cartera = null, C = null;
  const R = crearRegistro(); globalThis.aliveRegistro = R;
  let cola = Promise.resolve(), apagando = false;
  // Cada operación: copia del mapa → operación → guardado durable. No hecho → se deshace y 503. Incierto → se cierra y 503.
  const pedir = (datos, { interno = false } = {}) => { const p = cola.then(async () => {
    if (apagando && !interno) return { status: 503, d: { error: 'El servidor se está reiniciando: no se ha hecho nada. Prueba en un minuto.' } };
    if (storage.cerrada() || !cartera) return { status: 503, d: { error: 'La cartera está cerrada por seguridad: ' + (storage.cerrada() || 'arrancando') + '. No se ha hecho nada; avisa al administrador.' } };
    const antes = JSON.stringify([...storage.datos]); // copia profunda (la cartera modifica los objetos en el sitio)
    const r = await cartera.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify(datos) })); const d = await r.json();
    if (JSON.stringify([...storage.datos]) !== antes) {
      try { await pruebaFallo(datos.op); await storage.guardarTodo(); }
      catch (e) {
        storage.datos.clear(); for (const [k, v] of JSON.parse(antes)) storage.datos.set(k, v);
        if (fallar(e)) { storage.cerrar(e.incierto ? 'guardado incierto: hay que revisar la cartera' : e.message); R.servidor('cartera_cerrada', { error: e.message });
          return { status: 503, d: { error: 'La cartera se ha cerrado por seguridad: no se sabe si la última operación quedó guardada. Avisa al administrador.', incierto: true } }; }
        console.error('[cartera] no guardada, deshecha:', e.message);
        return { status: 503, d: { error: 'No se ha podido guardar en la cartera: no se ha hecho nada. Prueba en un momento.' } };
      }
    }
    return { status: r.status, d };
  }); cola = p.catch(() => {}); return p; };
  const lista = (async () => { C = await import('./cartera.mjs'); await storage.listo; cartera = new C.Cartera({ storage }, { caducaEntrada: !process.env.RENDER && +process.env.ALIVE_CADUCA_ENTRADA_MS || undefined }); await R.listo;
    R.servidor('servidor_arranca', { version: process.env.RENDER_GIT_COMMIT ? process.env.RENDER_GIT_COMMIT.slice(0, 7) : 'local', estado: storage.cerrada() ? 'cartera_cerrada' : 'ok' }); })();
  lista.catch(e => { storage.cerrar('no se pudo montar: ' + e.message); });
  // Cobro directo (mismo proceso). Devuelve {status, d}; server.js reintenta los 5xx sin fin (outbox en memoria + apagado ordenado).
  globalThis.aliveCobro = (ticket, importe, por) => pedir({ op: 'cobro', ticket, importe, por }, { interno: true }).then(r => { R.servidor('cobro_mesa', { estado: r.status, importe, error: r.d && r.d.error }); return r; });
  // Entradas: se marcan en la cartera (durable) ANTES de dar fichas; abierto() falla cerrado si la cartera no está lista.
  globalThis.aliveTicket = {
    lista: () => !!cartera && !storage.cerrada(),
    abierto: id => { if (!cartera || storage.cerrada()) return false; const t = storage.datos.get('t:' + id); return !!(t && !t.cerrado && !t.sentado); },
    marcar: (id, principal) => pedir({ op: 'marcar_ticket', ticket: id, principal }, { interno: true }),
    alerta: a => pedir({ op: 'alerta', ...a }, { interno: true }),
    estado: fichas => pedir({ op: 'mesa_estado', fichas }, { interno: true }), // fichas exactas al acabar cada mano (para reconciliar)
  };
  const json = express.json({ limit: '8kb' });
  process.on('uncaughtExceptionMonitor', e => R.servidor('servidor_excepcion', { msg: String(e && e.message) }));
  // Apagado ordenado (Render da ~30 s): no se admiten operaciones nuevas; se liquidan las mesas de dinero, se vacía la cola de
  // la cartera y el registro, y se suelta el permiso de escritura. Si algo no termina a tiempo, la entrada sigue abierta en la
  // cartera (con su última cifra conocida) y aparece al administrador como mesa perdida para cerrarla.
  process.once('SIGTERM', async () => {
    apagando = true; const fin = Date.now() + 24000;
    try { if (globalThis.aliveApagarMesas) await conTope(globalThis.aliveApagarMesas(), fin - Date.now() - 8000); } catch {}
    await conTope(cola, fin - Date.now() - 5000);
    await conTope(R.vaciar(), fin - Date.now() - 3000);
    await conTope(Promise.all([storage.soltar(), R.soltar()]), 3000);
    process.exit(0);
  });

  // ---- Registro: POST con freno por IP, por usuario y global; el usuario sale de la sesión, nunca del móvil ----
  const cors = (req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); res.set('Access-Control-Allow-Headers', 'content-type, authorization'); if (req.method === 'OPTIONS') return res.sendStatus(204); next(); };
  const frenos = new Map(); let globalR = { n: 0, t: Date.now() };
  const frena = (clave, max, ventana) => { const ahora = Date.now(); const f = (frenos.get(clave) || []).filter(t => ahora - t < ventana); if (f.length >= max) return true; f.push(ahora); frenos.set(clave, f); return false; };
  setInterval(() => { const ahora = Date.now(); for (const [k, f] of frenos) if (!f.length || ahora - f[f.length - 1] > 15 * 60e3) frenos.delete(k); }, 5 * 60e3).unref();
  app.use('/api/alive/registro', cors);
  app.post('/api/alive/registro', express.text({ limit: '64kb', type: () => true }), async (req, res) => {
    const p = quienEs(req), quien = p ? p.u : 'anonimo';
    // Sesión presente pero no válida (caducada, PIN cambiado, falsa) → 401: el móvil conserva el lote hasta renovarla.
    // Nunca se atribuye a «anonimo» un lote que venía identificado (revisión ChatGPT 17:18, R5).
    if (!p && req.get('authorization')) return res.status(401).json({ error: 'sesion' });
    if (frena('ip|' + ipDe(req), 30, 60e3) || frena('u|' + quien, p ? 60 : 200, 60e3)) return res.status(429).json({ error: 'despacio' });
    const ahora = Date.now(); if (ahora - globalR.t > 60e3) globalR = { n: 0, t: ahora }; if (++globalR.n > 600) return res.status(429).json({ error: 'despacio' });
    let b; try { b = JSON.parse(req.body || '{}'); } catch { return res.status(400).json({ error: 'json' }); }
    if (!b || !Array.isArray(b.apuntes)) return res.status(400).json({ error: 'apuntes' });
    try { const r = await R.recibir(b.apuntes, quien); res.json({ ok: true, ...r }); }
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
    const u = String((req.body || {}).usuario || '').normalize('NFKC').toLowerCase().trim().slice(0, 40), pin = String((req.body || {}).pin || '').trim().slice(0, 12);
    const fallos = k => (frenos.get(k) || []).filter(t => Date.now() - t < 15 * 60e3).length;
    if (fallos('pin|' + ipDe(req) + '|' + u) >= 8 || fallos('pinU|' + u) >= 20 || fallos('pinG') >= 100) return res.status(429).json({ error: 'Demasiados intentos: espera 15 minutos' });
    const p = usuarios().get(u);
    if (!p || !/^\d{4,12}$/.test(pin) || !igual(pin.padEnd(12), p.pin.padEnd(12))) { R.servidor('entrar_fallo', {}); for (const k of ['pin|' + ipDe(req) + '|' + u, 'pinU|' + u, 'pinG']) frena(k, 1e9, 15 * 60e3); return res.status(401).json({ error: 'Nombre o PIN incorrecto' }); }
    frenos.delete('pin|' + ipDe(req) + '|' + u); R.servidor('entrar_ok', { u: p.u });
    const caduca = Math.floor(Date.now() / 1000) + 90 * 86400;
    res.json({ nombre: p.u, mostrar: p.mostrar, admin: p.admin, caduca, ficha: `${p.u}.${caduca}.${firmar(p.u + '.' + caduca + '.' + huellaPin(p))}` });
  });
  app.use('/api/cartera', json, async (req, res) => {
    try {
      const p = quienEs(req); if (!p) return res.status(401).json({ error: 'Sin acceso' });
      await conTope(lista, 0);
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
        if (req.method === 'GET' && r.d && !r.d.error) {
          r.d.personas = [...usuarios().values()].map(x => ({ u: x.u, mostrar: x.mostrar, admin: x.admin }));
          const activas = globalThis.aliveMesasActivas ? globalThis.aliveMesasActivas() : new Set();
          if (Array.isArray(r.d.mesas)) for (const m of r.d.mesas) m.activa = activas.has(m.id); // abierta en la cartera pero sin mesa → perdida (p. ej. reinicio)
          r.d.cobrosPendientes = globalThis.aliveCobrosPendientes ? globalThis.aliveCobrosPendientes() : [];
        }
      } else return res.status(404).json({ error: 'No encontrado' });
      R.servidor('cartera_' + (ruta.replace(/\W/g, '') || 'ver'), { u: p.u, metodo: req.method, estado: r.status, nivel: b.nivel, importe: b.importe, accion: b.accion });
      res.status(r.status).json(r.d);
    } catch (e) { console.error('[cartera]', e); R.servidor('cartera_excepcion', { msg: String(e && e.message) }); res.status(500).json({ error: 'Error de la cartera: no se ha hecho nada' }); }
  });
  // Póker de A'LIVE (copia de v01/app/poquer): /poquer/
  app.use('/poquer', express.static(path.join(__dirname, 'poquer'), { setHeaders: (res, f) => res.setHeader('Cache-Control', /\/emotes\//.test(f) ? 'public, max-age=2592000, immutable' : 'no-cache') }));
  console.log('[alive] cartera y póker montados (la cartera abre al leer lo guardado);', usuarios().size, 'personas');
  return lista;
}
module.exports = { montarAlive, crearRegistro, crearAlmacen, limpiarDatos, limpioTxt, igual, huella };
