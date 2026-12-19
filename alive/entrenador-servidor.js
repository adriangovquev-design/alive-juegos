// A'LIVE · Entrenador Nexa, parte del servidor: registro automático de TODAS las manos de las mesas de Texas,
// sesiones por jugador, API para revisarlas y servir /entrenador/ solo a quien se ha identificado con su PIN.
// - Formato de mano = el del replayer de alive/poquer (ver alive/entrenador/FORMATO_MANO.md).
// - Guardado: el mismo mecanismo que la cartera y el registro (alive/almacen.js): variables del propio servicio de Render
//   (instantánea A/B con suma de control) y, fuera de Render, un archivo JSON. Ningún servicio nuevo ni de pago.
// - Privacidad: el servidor guarda las cartas de todos, pero cada persona solo recibe las suyas y las que se mostraron en el showdown.
'use strict';
const path = require('path');
const crypto = require('crypto');
const texas = require('../games/texas');
const { almacenRender, almacenArchivo, enRender } = require('./almacen');

const MAX_TROZOS = Math.max(1, Math.min(10, parseInt(process.env.ENTRENADOR_TROZOS, 10) || 6)); // 6 × 90 kB de base64 ≈ 540 kB comprimidos
const FORMATO = 1;
const COOKIE = 'entrenador';

// ---------- Validación con el motor del replayer (alive/poquer/motor.js es un módulo ES del navegador) ----------
let motorP = null;
function motor() {
  if (!motorP) {
    const fs = require('fs');
    const src = fs.readFileSync(path.join(__dirname, 'poquer', 'motor.js'), 'utf8');
    motorP = import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  }
  return motorP;
}
// Reproduce la mano con el motor del replayer y comprueba que las fichas finales cuadran con las del servidor.
// Dos diferencias conocidas del motor del replayer frente al servidor (documentadas en FORMATO_MANO.md):
//  · bote_partido: la ficha impar de un bote dividido va al jugador a la izquierda del botón (servidor) y no al primero de la lista
//    (replayer): se acepta una diferencia de 1 ficha por bote dividido y se avisa.
//  · bb_corta: si alguien no tiene ni para las ciegas/ante que le tocan (ciega grande corta, ante que lo deja all-in...), el servidor exige igualar la ciega entera
//    y el replayer solo lo que se puso: la mano no se reproduce (los datos del servidor son correctos).
async function validarMano(m, fichasFinales, divididos = 0) {
  try {
    const M = await motor();
    const r = M.pasos(m);
    const pos = m.resultado.posiciones || {};
    const bbCorta = () => m.jugadores.some(j => j.stack <= (m.anteTipo === 'todos' ? m.ante : 0) + (j.s === pos.sb ? m.sb : 0) + (j.s === pos.bb ? m.bb + (m.anteTipo === 'bb' ? m.ante : 0) : 0) + (j.s === pos.straddle ? m.straddle : 0));
    if (r.error || !r.completa) return { ok: false, error: r.error || 'la mano no llega al final', limitacion: bbCorta() ? 'bb_corta' : 'desconocida' };
    const fin = r.pasos.at(-1).st;
    let aviso = null;
    for (const j of m.jugadores) {
      const d = Math.abs(fin.j[j.s].stack - fichasFinales[j.s]);
      if (!d) continue;
      if (divididos && d <= divididos) { aviso = 'bote_partido'; continue; }
      return { ok: false, error: 'fichas finales distintas en el asiento ' + j.s + ' (' + fin.j[j.s].stack + ' ≠ ' + fichasFinales[j.s] + ')', limitacion: bbCorta() ? 'bb_corta' : 'desconocida' };
    }
    return { ok: true, aviso };
  } catch (e) { return { ok: false, error: 'validación: ' + (e && e.message), limitacion: 'desconocida' }; }
}

// ---------- Almacén ----------
const fechaId = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-'); // 20261219-143205Z
function crearAlmacen() {
  const alm = enRender() ? almacenRender(process.env.ENTRENADOR_RENDER_VAR || 'ENTRENADOR', { maxTrozos: MAX_TROZOS })
    : almacenArchivo(process.env.ENTRENADOR_ARCHIVO || path.join(__dirname, '..', 'datos', 'entrenador.json'));
  let datos = { v: FORMATO, sesiones: {}, marcas: {} }, cerrado = null, sucio = false, guardando = null, temporizador = null;
  const listo = (async () => {
    try {
      const { datos: d, origen } = await alm.leer();
      if (d && d.sesiones) datos = { v: FORMATO, sesiones: d.sesiones, marcas: d.marcas || {} };
      console.log('[entrenador]', origen, Object.keys(datos.sesiones).length, 'sesiones');
    } catch (e) { cerrado = 'No se pudo leer lo guardado (' + e.message + ')'; console.error('[entrenador] CERRADO (no se sobrescribe lo guardado):', e.message); }
  })();
  // Si se acerca al tope: fuera las sesiones más viejas sin manos marcadas (y, si no quedan, las más viejas); nunca la que está en curso.
  function podar() {
    let n = 0;
    while (alm.tamano(datos) > alm.max() * 0.9) {
      const ids = Object.keys(datos.sesiones).sort((a, b) => datos.sesiones[a].inicio - datos.sesiones[b].inicio);
      if (ids.length <= 1) break;
      const conMarca = id => Object.keys(datos.marcas).some(k => k.startsWith(id + '|'));
      const id = ids.slice(0, -1).find(x => !conMarca(x)) || ids[0];
      delete datos.sesiones[id]; for (const k of Object.keys(datos.marcas)) if (k.startsWith(id + '|')) delete datos.marcas[k];
      n++;
    }
    if (n) console.warn('[entrenador] podadas', n, 'sesiones antiguas para caber en el almacén');
  }
  async function volcar() {
    if (guardando) return guardando;
    guardando = (async () => {
      while (sucio) {
        sucio = false;
        if (cerrado) return;
        try { podar(); await alm.guardar(datos); }
        catch (e) { sucio = true; console.error('[entrenador] guardado:', e.message); if (e.valla) { cerrado = 'otro proceso escribió'; return; } await new Promise(r => setTimeout(r, 5000)); if (!e.grande) continue; else return; }
      }
    })().finally(() => { guardando = null; });
    return guardando;
  }
  // Guardado diferido (agrupa manos seguidas en una sola escritura); flush() lo fuerza (apagado ordenado, tests).
  function marcar() { sucio = true; if (temporizador) return; temporizador = setTimeout(() => { temporizador = null; volcar().catch(() => {}); }, Number(process.env.ENTRENADOR_RETARDO_MS) || 4000); if (temporizador.unref) temporizador.unref(); }
  async function flush() { if (temporizador) { clearTimeout(temporizador); temporizador = null; } await volcar(); }
  return { listo, cerrado: () => cerrado, marcar, flush, get datos() { return datos; } };
}

// ---------- Registro de manos ----------
const CTX = new WeakMap(); // estado de la mano → { sala, sesion, asientos }
function crearRegistro(A) {
  async function guardarMano(sesion, mano) {
    await A.listo;
    const d = A.datos;
    const s = d.sesiones[sesion.id] || (d.sesiones[sesion.id] = { id: sesion.id, sala: sesion.sala, inicio: sesion.inicio, fin: sesion.inicio, usuarios: [], manos: [] });
    s.manos.push(mano); s.fin = mano.creada;
    for (const j of mano.jugadores) if (j.usuario && !s.usuarios.includes(j.usuario)) s.usuarios.push(j.usuario);
    A.marcar();
  }
  // Llamar justo DESPUÉS de texas.initGame(room.state, n) (asientos ya compactados): fija quién está en cada asiento.
  function empezarMano(room) {
    try {
      const st = room.state, log = texas.handLog(st); if (!log) return;
      const asientos = {};
      for (const info of room.players.values()) asientos[info.index] = { nombre: info.name, usuario: info.u || (info.cash && info.cash.u) || null, bot: false };
      for (const [i, b] of room.bots || []) asientos[i] = { nombre: b.name, usuario: null, bot: true };
      if (!room._entrSesion) { const t = Date.now(); room._entrSesion = { id: String(room._roomId).replace(/[^\w-]/g, '') + '_' + fechaId(t), sala: room._roomId, inicio: t, n: 0 }; }
      CTX.set(st, { sesion: room._entrSesion, asientos });
      if (st.winner !== null && !log.terminada) { log.terminada = true; finalizar(st, log); } // mano resuelta en el reparto (todos all-in con las ciegas)
    } catch (e) { console.error('[entrenador] empezarMano:', e && e.message); }
  }
  function nuevaSesion(room) { room._entrSesion = null; }
  function finalizar(st, log) {
    const ctx = CTX.get(st); if (!ctx) return;
    const { sesion, asientos } = ctx;
    const n = st.chips.length, vivos = [];
    for (let i = 0; i < n; i++) if (!st.out[i]) vivos.push(i);
    const cash = !!st.cash;
    const mano = {
      id: sesion.id + '#' + (sesion.n + 1), sesion: sesion.id, n: ++sesion.n, creada: Date.now(),
      titulo: 'Mano ' + sesion.n + ' · sala ' + sesion.sala,
      formato: cash ? 'cash' : 'torneo', variante: 'NLH', asientos: n, boton: log.dealer,
      sb: log.sbAmt, bb: log.bbAmt, ante: log.anteTodosAmt || log.anteAmt || 0, anteTipo: log.anteTodosAmt ? 'todos' : log.anteAmt ? 'bb' : 'no',
      straddle: log.straddleAmt || 0, nivel: log.nivel,
      jugadores: vivos.map(i => ({ s: i, nombre: (asientos[i] && asientos[i].nombre) || 'Asiento ' + (i + 1), usuario: asientos[i] ? asientos[i].usuario : null, bot: !!(asientos[i] && asientos[i].bot), stack: log.stacks[i], cartas: log.hands[i] && log.hands[i].length === 2 ? log.hands[i].slice() : null })),
      acciones: log.acciones.map(a => ({ ...a })), board: st.communityCards.map(texas.cardStr),
      ganador: null, notas: '',
    };
    const sd = (st.showdownHands || []).map(h => h.player);
    const ganancias = {}; for (const i of vivos) ganancias[i] = st.chips[i] - log.stacks[i];
    const ganadores = (st.showdownWinners && st.showdownWinners.length ? st.showdownWinners : [st.winner]).filter(x => Number.isInteger(x));
    mano.ganador = ganadores.length === 1 ? ganadores[0] : null;
    const bote = (st.totalBet || []).reduce((a, b) => a + b, 0) + (st.muerto || 0);
    mano.resultado = { bote, ganadores, ganancias, termina: sd.length ? 'showdown' : 'fold', mostradas: sd, posiciones: { boton: log.dealer, sb: log.sb, bb: log.bb, straddle: log.straddlePlayer }, botes: (st.sidePots || []).map(p => ({ cant: p.amount, jugadores: p.players.slice(), ganadores: (p.winners || []).slice() })) };
    const fin = {}; for (const i of vivos) fin[i] = st.chips[i];
    const divididos = (st.sidePots || []).filter(p => (p.winners || []).length > 1).length;
    validarMano(mano, fin, divididos).then(v => {
      mano.valida = v.ok; if (v.aviso) mano.aviso = v.aviso;
      if (!v.ok) { mano.errorValidacion = v.error; mano.limitacion = v.limitacion; if (v.limitacion === 'desconocida') console.warn('[entrenador] mano no reproducible', mano.id, v.error); }
      return guardarMano(sesion, mano);
    }).catch(e => console.error('[entrenador] no se pudo guardar la mano:', e && e.message));
  }
  texas.onHandEnd = finalizar;
  return { empezarMano, nuevaSesion };
}

// ---------- Vistas por jugador ----------
// Cada persona recibe solo sus cartas y las que se mostraron en el showdown; el resto, null. Sin excepciones (tampoco admins).
function vistaMano(m, u) {
  const v = JSON.parse(JSON.stringify(m));
  const publicas = new Set((m.resultado && m.resultado.mostradas) || []);
  for (const j of v.jugadores) {
    j.heroe = !!(u && j.usuario === u);
    if (!j.heroe && !publicas.has(j.s)) j.cartas = null;
  }
  return v;
}
const miAsiento = (m, u) => m.jugadores.find(j => j.usuario === u);
function resumenSesion(s, u, marcas) {
  let resultado = 0, jugadas = 0, marcadas = 0;
  for (const m of s.manos) {
    const j = miAsiento(m, u); if (!j) continue;
    jugadas++; resultado += (m.resultado.ganancias[j.s] || 0);
    if (marcas[s.id + '|' + m.n + '|' + u]) marcadas++;
  }
  const ult = s.manos[s.manos.length - 1], nombres = [...new Set(s.manos.flatMap(m => m.jugadores.map(j => j.nombre)))];
  return { id: s.id, fecha: new Date(s.inicio).toISOString(), fin: new Date(s.fin).toISOString(), sala: s.sala, manos: s.manos.length, manosMias: jugadas, resultado, marcadas,
    formato: ult && ult.formato, ciegas: ult ? ult.sb + '/' + ult.bb : null, jugadores: nombres };
}

// ---------- HTTP ----------
const PAGINA_ENTRADA = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Entrenador Nexa · entrar</title>
<style>body{font-family:system-ui,sans-serif;background:#10161c;color:#eee;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}form{background:#1b242d;padding:24px;border-radius:14px;width:min(340px,90vw);display:grid;gap:12px}
input,button{font-size:18px;padding:12px;border-radius:8px;border:0}button{background:#e0b34a;font-weight:700}#e{color:#ff8a80;min-height:1.2em}</style></head><body>
<form id="f"><h2 style="margin:0">Entrenador Nexa</h2><input id="u" placeholder="Nombre" autocomplete="username" autocapitalize="none"><input id="p" placeholder="PIN" type="password" inputmode="numeric" autocomplete="current-password"><button>Entrar</button><div id="e"></div></form>
<script>
async function cookie(ficha){const r=await fetch('/api/entrenador/cookie',{method:'POST',headers:{authorization:'Bearer '+ficha}});return r.ok}
(async()=>{try{const s=JSON.parse(localStorage.getItem('alive-juegos-sesion')||'null');if(s&&s.ficha&&await cookie(s.ficha))location.reload()}catch(e){}})();
document.getElementById('f').onsubmit=async e=>{e.preventDefault();const E=document.getElementById('e');E.textContent='';
 try{const r=await fetch('/api/alive/entrar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({usuario:u.value,pin:p.value})});const d=await r.json();
  if(!r.ok){E.textContent=d.error||'No se pudo entrar';return}
  localStorage.setItem('alive-juegos-sesion',JSON.stringify(d));
  if(await cookie(d.ficha))location.reload();else E.textContent='No se pudo abrir la sesión'}catch(x){E.textContent='Sin conexión'}};
</script></body></html>`;
const PLACEHOLDER = '<!doctype html><meta charset="utf-8"><title>Entrenador Nexa</title><p>Entrenador Nexa: aquí irá la aplicación (alive/entrenador/index.html).</p>';

function montar(app, express, { quienPorFicha, ipDe }) {
  const A = crearAlmacen();
  const R = crearRegistro(A);
  globalThis.aliveEntrenador = R;
  globalThis.aliveEntrenadorFlush = () => A.flush();
  const fs = require('fs');
  const dir = path.join(__dirname, 'entrenador');

  const fichaDe = req => {
    const h = /^Bearer (\S+)$/.exec(req.get('authorization') || ''); if (h) return h[1];
    const c = (req.get('cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='));
    return c ? decodeURIComponent(c.slice(COOKIE.length + 1)) : null;
  };
  const quien = req => { const f = fichaDe(req); return f ? quienPorFicha(f) : null; };
  const frenos = new Map();
  const frena = (k, max) => { const ahora = Date.now(), f = (frenos.get(k) || []).filter(t => ahora - t < 60e3); if (f.length >= max) return true; f.push(ahora); frenos.set(k, f); return false; };
  setInterval(() => { const a = Date.now(); for (const [k, f] of frenos) if (!f.length || a - f[f.length - 1] > 60e3) frenos.delete(k); }, 5 * 60e3).unref();
  const noCache = res => res.set('Cache-Control', 'private, no-store');

  // Abre la sesión del navegador: cookie con la misma ficha firmada de siempre (HttpOnly, SameSite=Strict).
  app.post('/api/entrenador/cookie', (req, res) => {
    noCache(res);
    const f = (/^Bearer (\S+)$/.exec(req.get('authorization') || '') || [])[1]; const p = f && quienPorFicha(f);
    if (!p) return res.status(401).json({ error: 'Sin acceso' });
    if (frena('c|' + ipDe(req), 30)) return res.status(429).json({ error: 'despacio' });
    const seguro = req.secure || String(req.get('x-forwarded-proto') || '') === 'https';
    res.set('Set-Cookie', `${COOKIE}=${encodeURIComponent(f)}; Path=/; Max-Age=${30 * 86400}; HttpOnly; ${seguro ? 'SameSite=None; Secure' : 'SameSite=Lax'}`);
    res.json({ ok: true, usuario: p.u, mostrar: p.mostrar });
  });
  app.post('/api/entrenador/salir', (req, res) => { res.set('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`); res.json({ ok: true }); });

  const auth = (req, res, next) => {
    noCache(res);
    const p = quien(req); if (!p) return res.status(401).json({ error: 'Sin acceso: entra con tu nombre y PIN' });
    if (frena('u|' + p.u, 120)) return res.status(429).json({ error: 'despacio' });
    req.persona = p;
    if (A.cerrado()) return res.status(503).json({ error: 'El entrenador está cerrado por seguridad: ' + A.cerrado() });
    A.listo.then(() => next(), () => res.status(503).json({ error: 'no disponible' }));
  };
  app.get('/api/entrenador/yo', (req, res) => { noCache(res); const p = quien(req); if (!p) return res.status(401).json({ error: 'Sin acceso' }); res.json({ usuario: p.u, mostrar: p.mostrar }); });

  app.get('/api/entrenador/sesiones', auth, (req, res) => {
    const u = req.persona.u, d = A.datos;
    const l = Object.values(d.sesiones).filter(s => s.usuarios.includes(u)).sort((a, b) => b.inicio - a.inicio).map(s => resumenSesion(s, u, d.marcas));
    res.json({ sesiones: l });
  });
  app.get('/api/entrenador/sesion/:id', auth, (req, res) => {
    const u = req.persona.u, d = A.datos, s = d.sesiones[String(req.params.id).slice(0, 80)];
    if (!s || !s.usuarios.includes(u)) return res.status(404).json({ error: 'No existe esa sesión' }); // no se distingue «no existe» de «no es tuya»
    const desde = Math.max(0, parseInt(req.query.desde, 10) || 0); // solo las manos con n > desde (lectura incremental)
    const marcas = {}; for (const m of s.manos) { const k = s.id + '|' + m.n + '|' + u; if (d.marcas[k]) marcas[m.n] = d.marcas[k]; }
    res.json({ id: s.id, sala: s.sala, fecha: new Date(s.inicio).toISOString(), fin: new Date(s.fin).toISOString(), yo: u, manos: s.manos.filter(m => m.n > desde).map(m => vistaMano(m, u)), marcas });
  });
  app.post('/api/entrenador/marcar', express.json({ limit: '8kb' }), (req, res) => {
    auth(req, res, () => {
      if (!/^application\/json/i.test(req.get('content-type') || '')) return res.status(415).json({ error: 'Solo JSON' });
      const u = req.persona.u, d = A.datos, b = req.body || {};
      const s = d.sesiones[String(b.sesion || '').slice(0, 80)];
      if (!s || !s.usuarios.includes(u)) return res.status(404).json({ error: 'No existe esa sesión' });
      const n = typeof b.mano === 'number' ? b.mano : parseInt(String(b.mano || '').split('#').pop(), 10);
      const m = s.manos.find(x => x.n === n); if (!m || !miAsiento(m, u)) return res.status(404).json({ error: 'No existe esa mano' });
      const k = s.id + '|' + n + '|' + u;
      if (b.marcada === false) delete d.marcas[k];
      else d.marcas[k] = { nota: String(b.nota || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, 1000), t: Date.now() };
      A.marcar();
      res.json({ ok: true, marca: d.marcas[k] || null });
    });
  });

  // Página y archivos del entrenador: solo con sesión; sin sesión, la página de entrada con PIN.
  const estatico = express.static(dir, { index: 'index.html', etag: true, lastModified: true, setHeaders: res => res.set('Cache-Control', 'private, no-cache') });
  app.use('/entrenador', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.sendStatus(405);
    if (!quien(req)) {
      noCache(res);
      if (req.path === '/' || req.path === '' || req.path === '/PokerALIVE.apk') return res.status(401).type('html').send(PAGINA_ENTRADA);
      return res.status(401).json({ error: 'Sin acceso' });
    }
    if (req.path === '/PokerALIVE.apk') {
      const apk = descifrar(dir, 'PokerALIVE.apk.enc');
      if (!apk) return res.sendStatus(404);
      res.set({ 'Cache-Control': 'private, no-cache', 'Content-Disposition': 'attachment; filename="PokerALIVE.apk"' });
      return res.type('application/vnd.android.package-archive').send(apk);
    }
    if (req.path.endsWith('.enc')) return res.sendStatus(404);
    if (req.path === '/' || req.path === '' || req.path === '/index.html') {
      const pag = paginaCifrada(dir);
      if (pag) { res.set('Cache-Control', 'private, no-cache'); return res.type('html').send(pag); }
      if (!fs.existsSync(path.join(dir, 'index.html'))) return res.type('html').send(PLACEHOLDER);
    }
    estatico(req, res, next);
  });
}
// El entrenador lleva datos privados de Nexa y este repo es público: se guarda cifrado
// (index.html.enc = iv 12 B + tag 16 B + AES-256-GCM) y la clave solo vive en Render (ENTRENADOR_CLAVE, 64 hex).
const cacheCif = {};
function descifrar(dir, nombre) {
  const fs = require('fs'), path = require('path');
  if (cacheCif[nombre]) return cacheCif[nombre];
  const f = path.join(dir, nombre), k = process.env.ENTRENADOR_CLAVE || '';
  if (!fs.existsSync(f) || !/^[0-9a-f]{64}$/i.test(k)) return null;
  try {
    const b = fs.readFileSync(f), d = require('crypto').createDecipheriv('aes-256-gcm', Buffer.from(k, 'hex'), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    cacheCif[nombre] = Buffer.concat([d.update(b.subarray(28)), d.final()]);
    return cacheCif[nombre];
  } catch (e) { console.error('entrenador: no se pudo descifrar ' + nombre); return null; }
}
const paginaCifrada = dir => descifrar(dir, 'index.html.enc');
module.exports = { montar, vistaMano, validarMano, crearAlmacen, crearRegistro, fechaId };
