// A'LIVE · Cartera de yuanes (¥) FICTICIOS para el póker online (sin dinero real; no se puede comprar ni cobrar nada).
// Un Durable Object único («global») atiende las operaciones de una en una: ningún saldo se puede duplicar.
// Reglas (Adrián 14-dic 10:44-10:49):
//  - Cada día (hora de Madrid), quien tenga menos del diario (10.000 $ por defecto) se rellena hasta el diario.
//    Cuenta también lo que tenga sentado en mesas, para que no se pueda «esconder» dinero y cobrar el relleno.
//  - Más fondos solo los da el administrador: el jugador los pide y el administrador aprueba o rechaza.
//  - El administrador tiene el control total: dar/quitar, congelar, cambiar el diario, cerrar mesas colgadas, historial.
//  - Sentarse descuenta la entrada y da un ticket firmado (HMAC) que el servidor de juegos verifica; al levantarse,
//    el servidor de juegos devuelve lo que quede con su firma y se abona una sola vez.
const MAX = 1e9;
export const hoyMadrid = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const entero = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const texto = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const nuevoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Niveles de mesa (ciegas en $). straddle y ante como en Nexa (straddle 2 BB en UTG, ante 0,5 BB por jugador).
export const NIVELES = { // en yuanes (¥) de juego (Adrián 14-dic 10:55: todo en moneda china, mesas de 8, cash)
  'c5': { nombre: '5/10', sb: 5, bb: 10, straddle: 0, ante: 0, min: 200, max: 1000 },
  'c10': { nombre: '10/20', sb: 10, bb: 20, straddle: 0, ante: 0, min: 400, max: 2000 },
  'c25': { nombre: '25/50', sb: 25, bb: 50, straddle: 0, ante: 0, min: 1000, max: 5000 },
  'c50': { nombre: '50/100', sb: 50, bb: 100, straddle: 0, ante: 0, min: 2000, max: 10000 },
  'n10': { nombre: '10-20-40 (Nexa)', sb: 10, bb: 20, straddle: 40, ante: 10, min: 800, max: 4000 },
  'n25': { nombre: '25-50-100 (Nexa)', sb: 25, bb: 50, straddle: 100, ante: 25, min: 2000, max: 10000 },
};
export const MAX_ASIENTOS = 8;

export class Cartera {
  constructor(state, opciones = {}) { this.s = state.storage; this.caducaEntrada = opciones.caducaEntrada || 10 * 60e3; }
  // Entradas pedidas y nunca usadas (la conexión se cortó antes de sentarse): pasados 10 min se devuelven solas.
  // Va en la misma cola que «marcar_ticket»: si se devuelve antes, marcar dice «no válida» y nadie se sienta con ella.
  async caducarEntradas(u) {
    const lim = Date.now() - this.caducaEntrada;
    for (const t of (await this.s.list({ prefix: 't:' })).values()) if (!t.cerrado && !t.sentado && t.en < lim && (!u || t.u === u))
      await this.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify({ op: 'cobro', ticket: t.id, importe: t.importe, por: 'devolución automática: entrada sin usar' }) }));
  }
  async ajustes() { return (await this.s.get('ajustes')) || { diario: 10000 }; }
  async cuenta(u) { return (await this.s.get('c:' + u)) || { saldo: 0, relleno: null, congelada: false, enMesa: 0 }; }
  async mov(u, tipo, importe, saldo, detalle, por) {
    const en = Date.now(); await this.s.put('m:' + String(en).padStart(14, '0') + ':' + Math.random().toString(36).slice(2, 7), { u, tipo, importe, saldo, detalle: texto(detalle, 140), por: por || u, en });
  }
  // Relleno diario hasta el diario (contando lo que tiene sentado en mesas).
  async rellenar(u) {
    const c = await this.cuenta(u), a = await this.ajustes(), hoy = hoyMadrid();
    if (c.relleno === hoy) return c;
    c.relleno = hoy;
    const falta = a.diario - (c.saldo + (c.enMesa || 0));
    if (falta > 0 && !c.congelada) { c.saldo += falta; await this.s.put('c:' + u, c); await this.mov(u, 'relleno', falta, c.saldo, 'Relleno diario hasta ' + a.diario + ' ¥', 'sistema'); }
    else await this.s.put('c:' + u, c);
    return c;
  }
  async fetch(req) {
    const b = await req.json().catch(() => ({})); const R = (d, s = 200) => Response.json(d, { status: s });
    const u = typeof b.usuario === 'string' && /^[\w.-]{1,40}$/.test(b.usuario) ? b.usuario : null;
    switch (b.op) {
      case 'ver': {
        if (u) await this.caducarEntradas(u);
        if (!u) return R({ error: 'usuario' }, 400);
        const c = await this.rellenar(u), a = await this.ajustes();
        const peticiones = [...(await this.s.list({ prefix: 'p:' })).values()].filter(p => p.u === u).sort((x, y) => y.en - x.en).slice(0, 10);
        const movs = [...(await this.s.list({ prefix: 'm:', reverse: true, limit: 400 })).values()].filter(m => m.u === u).slice(0, 30);
        return R({ saldo: c.saldo, enMesa: c.enMesa || 0, congelada: !!c.congelada, diario: a.diario, peticiones, movimientos: movs, niveles: NIVELES });
      }
      case 'pedir': {
        if (!u) return R({ error: 'usuario' }, 400);
        const cantidad = entero(b.cantidad, 1, 1e7); if (cantidad === null) return R({ error: 'Cantidad no válida (1 a 10.000.000 ¥)' }, 400);
        const abiertas = [...(await this.s.list({ prefix: 'p:' })).values()].filter(p => p.u === u && p.estado === 'pendiente');
        if (abiertas.length >= 3) return R({ error: 'Ya tienes 3 peticiones pendientes: espera a que el administrador las mire' }, 429);
        const p = { id: nuevoId('p'), u, cantidad, motivo: texto(b.motivo, 140), estado: 'pendiente', en: Date.now() };
        await this.s.put('p:' + p.id, p); return R({ ok: true, peticion: p });
      }
      case 'sentarse': {
        if (!u) return R({ error: 'usuario' }, 400);
        await this.caducarEntradas(u);
        const n = NIVELES[b.nivel]; if (!n) return R({ error: 'Mesa no válida' }, 400);
        const imp = entero(b.importe, n.min, n.max); if (imp === null) return R({ error: `La entrada en ${n.nombre} es de ${n.min} a ${n.max} ¥` }, 400);
        const c = await this.rellenar(u);
        if (c.congelada) return R({ error: 'Tu cuenta está congelada por el administrador' }, 403);
        if (c.saldo < imp) return R({ error: `No tienes saldo: te quedan ${c.saldo} ¥`, saldo: c.saldo }, 402);
        c.saldo -= imp; c.enMesa = (c.enMesa || 0) + imp;
        const t = { id: nuevoId('t'), u, nivel: b.nivel, importe: imp, en: Date.now(), cerrado: false };
        await this.s.put({ ['c:' + u]: c, ['t:' + t.id]: t }); await this.mov(u, 'entrada', -imp, c.saldo, 'Entrada en mesa ' + n.nombre);
        return R({ ok: true, ticket: t, saldo: c.saldo });
      }
      case 'marcar_ticket': { // el servidor de juegos marca la entrada como usada al sentar al jugador (una sola vez, también tras reinicios)
        const t = await this.s.get('t:' + b.ticket); if (!t || t.cerrado) return R({ error: 'Ticket no válido' }, 404);
        if (t.sentado) return R({ error: 'Ticket ya usado' }, 409);
        t.sentado = true; t.sentadoEn = Date.now(); t.ultimo = t.importe; // cifra exacta conocida: lo que trae al sentarse
        const cambios = { ['t:' + t.id]: t };
        if (typeof b.principal === 'string' && b.principal !== t.id) { // recompra: se suma a la cifra de la entrada principal
          const pr = await this.s.get('t:' + b.principal);
          if (!pr || pr.cerrado || !pr.sentado || pr.u !== t.u) return R({ error: 'Recompra sin mesa abierta' }, 409);
          t.principal = pr.id; t.ultimo = 0; pr.recompras = [...(pr.recompras || []), t.id]; pr.ultimo = (pr.ultimo ?? pr.importe) + t.importe; pr.ultimoEn = Date.now(); cambios['t:' + pr.id] = pr;
        }
        await this.s.put(cambios); return R({ ok: true });
      }
      case 'alerta': { // el servidor de juegos deja constancia durable de algo que el administrador debe resolver (p. ej. cobro rechazado)
        const al = { id: nuevoId('al'), tipo: texto(b.tipo, 30) || 'aviso', ticket: texto(b.ticket, 40), importe: entero(b.importe, 0, MAX), detalle: texto(b.detalle, 140), en: Date.now(), vista: false };
        await this.s.put('al:' + al.id, al); return R({ ok: true, alerta: al.id });
      }
      case 'mesa_estado': { // el servidor de juegos apunta, al acabar CADA mano, las fichas de cada entrada sentada (cifra exacta para reconciliar tras una caída)
        const f = b.fichas && typeof b.fichas === 'object' ? Object.entries(b.fichas).slice(0, 200) : [];
        const cambios = {}; const ahora = Date.now();
        for (const [id, v] of f) { const t = await this.s.get('t:' + id); const n = entero(v, 0, MAX); if (t && t.sentado && !t.cerrado && n !== null && t.ultimo !== n) cambios['t:' + id] = { ...t, ultimo: n, ultimoEn: ahora }; }
        if (Object.keys(cambios).length) await this.s.put(cambios);
        return R({ ok: true, n: Object.keys(cambios).length });
      }
      case 'cobro': { // lo pide el servidor de juegos (firma comprobada por el Worker) al levantarse el jugador
        const t = await this.s.get('t:' + b.ticket); if (!t) return R({ error: 'Ticket desconocido' }, 404);
        if (t.cerrado) { // ya cobrado: el mismo pago es un reintento; otro importe es una anomalía y se avisa al administrador
          const otro = entero(b.importe, 0, MAX);
          if (otro !== null && otro !== t.cobro) { const al = { id: nuevoId('al'), tipo: 'cobro_distinto', ticket: t.id, u: t.u, cobrado: t.cobro, pedido: otro, por: texto(b.por, 60) || 'servidor de juegos', en: Date.now(), vista: false };
            await this.s.put('al:' + al.id, al); return R({ error: 'Esa entrada ya se cobró con otro importe: aviso al administrador', alerta: al.id, importe: t.cobro }, 409); }
          return R({ ok: true, repetido: true, importe: t.cobro });
        }
        const imp = entero(b.importe, 0, MAX); if (imp === null) return R({ error: 'Importe no válido' }, 400);
        const c = await this.cuenta(t.u); c.saldo += imp; c.enMesa = Math.max(0, (c.enMesa || 0) - t.importe);
        t.cerrado = true; t.cobro = imp; t.cerradoEn = Date.now(); t.por = b.por || 'servidor de juegos';
        const extra = {};
        if (t.principal && imp > 0) { const pr = await this.s.get('t:' + t.principal); if (pr && !pr.cerrado) { pr.ultimo = Math.max(0, (pr.ultimo ?? pr.importe) - t.importe); extra['t:' + pr.id] = pr; } } // recompra devuelta: ya no está en la mesa
        await this.s.put({ ['c:' + t.u]: c, ['t:' + t.id]: t, ...extra });
        await this.mov(t.u, 'salida', imp, c.saldo, `Se levanta de ${NIVELES[t.nivel]?.nombre || t.nivel} (entró con ${t.importe} ¥, ${imp - t.importe >= 0 ? '+' : ''}${imp - t.importe} ¥)`, t.por);
        return R({ ok: true, saldo: c.saldo });
      }
      // ----- Administrador (el Worker comprueba que quien llama es administrador) -----
      case 'admin_ver': {
        await this.caducarEntradas(null);
        const a = await this.ajustes();
        const cuentas = [...(await this.s.list({ prefix: 'c:' })).entries()].map(([k, v]) => ({ u: k.slice(2), ...v })).sort((x, y) => x.u.localeCompare(y.u));
        const peticiones = [...(await this.s.list({ prefix: 'p:' })).values()].sort((x, y) => (x.estado === 'pendiente' ? 0 : 1) - (y.estado === 'pendiente' ? 0 : 1) || y.en - x.en).slice(0, 60);
        const mesas = [...(await this.s.list({ prefix: 't:' })).values()].filter(t => !t.cerrado).sort((x, y) => y.en - x.en);
        const movimientos = [...(await this.s.list({ prefix: 'm:', reverse: true, limit: 80 })).values()];
        const alertas = [...(await this.s.list({ prefix: 'al:', reverse: true, limit: 50 })).values()];
        return R({ ajustes: a, cuentas, peticiones, mesas, movimientos, alertas, niveles: NIVELES });
      }
      case 'admin': {
        const por = texto(b.por, 40) || 'admin';
        if (b.accion === 'aprobar' || b.accion === 'rechazar') {
          const p = await this.s.get('p:' + b.id); if (!p) return R({ error: 'Petición no encontrada' }, 404);
          if (p.estado !== 'pendiente') return R({ error: 'Esa petición ya está ' + p.estado }, 409);
          p.estado = b.accion === 'aprobar' ? 'aprobada' : 'rechazada'; p.resuelta = Date.now(); p.por = por; p.nota = texto(b.nota, 140);
          if (b.accion === 'aprobar') { const cant = entero(b.cantidad ?? p.cantidad, 1, 1e7); if (cant === null) return R({ error: 'Cantidad no válida' }, 400); p.concedido = cant; const c = await this.rellenar(p.u); c.saldo += cant; await this.s.put('c:' + p.u, c); await this.mov(p.u, 'admin', cant, c.saldo, 'Petición aprobada' + (p.motivo ? ': ' + p.motivo : ''), por); }
          await this.s.put('p:' + p.id, p); return R({ ok: true, peticion: p });
        }
        const v = typeof b.usuario === 'string' && /^[\w.-]{1,40}$/.test(b.usuario) ? b.usuario : null;
        if (b.accion === 'ajustar') {
          if (!v) return R({ error: 'usuario' }, 400);
          const imp = entero(b.importe, -1e9, 1e9); if (!imp) return R({ error: 'Importe no válido' }, 400);
          const c = await this.rellenar(v); if (c.saldo + imp < 0) return R({ error: `No puede quedar en negativo (tiene ${c.saldo} ¥)` }, 400);
          c.saldo += imp; await this.s.put('c:' + v, c); await this.mov(v, 'admin', imp, c.saldo, texto(b.motivo, 140) || (imp > 0 ? 'Recarga del administrador' : 'Retirada del administrador'), por);
          return R({ ok: true, saldo: c.saldo });
        }
        if (b.accion === 'congelar') {
          if (!v) return R({ error: 'usuario' }, 400);
          const c = await this.cuenta(v); c.congelada = !!b.congelada; await this.s.put('c:' + v, c); await this.mov(v, 'admin', 0, c.saldo, c.congelada ? 'Cuenta congelada' : 'Cuenta descongelada', por);
          return R({ ok: true, congelada: c.congelada });
        }
        if (b.accion === 'diario') {
          const d = entero(b.diario, 0, 1e7); if (d === null) return R({ error: 'Diario no válido' }, 400);
          await this.s.put('ajustes', { ...(await this.ajustes()), diario: d }); return R({ ok: true, diario: d });
        }
        if (b.accion === 'alerta_vista') { const al = await this.s.get('al:' + b.id); if (!al) return R({ error: 'Alerta no encontrada' }, 404); al.vista = true; al.vistaPor = por; await this.s.put('al:' + al.id, al); return R({ ok: true }); }
        if (b.accion === 'cerrar_mesa_ultimo') { // mesa perdida: se cierra con la última cifra exacta guardada (recompras incluidas)
          const t = await this.s.get('t:' + b.ticket); if (!t || t.cerrado || t.principal) return R({ error: 'Mesa no abierta' }, 404);
          for (const id of t.recompras || []) { const x = await this.s.get('t:' + id); if (x && !x.cerrado) await this.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify({ op: 'cobro', ticket: id, importe: 0, por: por + ' (cierre con última cifra)' }) })); }
          return this.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify({ op: 'cobro', ticket: t.id, importe: t.ultimo ?? t.importe, por: por + ' (cierre con última cifra)' }) }));
        }
        if (b.accion === 'cerrar_mesa') { // mesa colgada (servidor caído): el admin decide cuánto devolver
          const t = await this.s.get('t:' + b.ticket); if (!t || t.cerrado) return R({ error: 'Mesa no abierta' }, 404);
          return this.fetch(new Request('https://cartera/', { method: 'POST', body: JSON.stringify({ op: 'cobro', ticket: t.id, importe: b.importe, por: por + ' (cierre manual)' }) }));
        }
        return R({ error: 'Acción no válida' }, 400);
      }
    }
    return R({ error: 'op' }, 400);
  }
}

// ---------- Firmas con el servidor de juegos (HMAC-SHA256 con JUEGOS_SECRETO) ----------
const enc = new TextEncoder();
async function hmac(secreto, txt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(txt)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
export const firmaTicket = (secreto, t, n) => hmac(secreto, ['ticket', t.id, t.u, t.nivel, t.importe, n.sb, n.bb, n.straddle, n.ante].join('|'));
export const firmaCobro = (secreto, ticket, importe) => hmac(secreto, ['cobro', ticket, importe].join('|'));
export async function iguales(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export const carteraDe = env => env.CARTERA && env.CARTERA.get(env.CARTERA.idFromName('global'));
export async function pedirCartera(env, datos) {
  const r = await carteraDe(env).fetch('https://cartera/', { method: 'POST', body: JSON.stringify(datos) });
  return { status: r.status, d: await r.json() };
}
export function carteraDePrueba() { // misma lógica en Node para las pruebas
  const datos = new Map(); let cola = Promise.resolve();
  const storage = { async get(k) { return datos.get(k); }, async put(a, b) { if (typeof a === 'object') for (const [k, v] of Object.entries(a)) datos.set(k, v); else datos.set(a, b); }, async delete(k) { datos.delete(k); },
    async list({ prefix, reverse, limit }) { let e = [...datos].filter(([k]) => k.startsWith(prefix)).sort((x, y) => x[0] < y[0] ? -1 : 1); if (reverse) e.reverse(); if (limit) e = e.slice(0, limit); return new Map(e); } };
  const obj = new Cartera({ storage });
  return { datos, idFromName: n => n, get: () => ({ fetch: (u, init) => { const p = cola.then(() => obj.fetch(new Request(u, init))); cola = p.catch(() => {}); return p; } }) };
}
