// A'LIVE · Cartera de yuanes (¥) ficticios (póker online) y panel del administrador.
// Los datos viven en el servidor de A'LIVE; este módulo pide a la app (marco padre) que haga la llamada con la sesión.
import { esc, hoja, aviso } from './mesa.js';
import { SUELTO, api, sesion } from './suelto.js';
const $ = (s, r = document) => r.querySelector(s);
let raiz, volverA, esAdmin = false, pestanaAdmin = 'peticiones';
const usd = x => (x < 0 ? '−' : '') + Math.abs(Math.round(x)).toLocaleString('es-ES') + ' ¥';
const fecha = t => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const num = v => Math.round(+String(v ?? '').replace(/\./g, '').replace(',', '.'));

let n = 0; const pendientes = new Map();
addEventListener('message', e => { if (e.origin !== location.origin || !e.data || e.data.alive !== 'cartera-respuesta') return; const p = pendientes.get(e.data.id); if (!p) return; pendientes.delete(e.data.id); esAdmin = !!e.data.admin; e.data.error ? p.mal(new Error(e.data.error)) : p.ok(e.data.r); });
import { registrar } from './registro.js';
export function llamar(ruta, datos) {
  registrar('cartera', { ruta, nivel: datos && datos.nivel, importe: datos && datos.importe, accion: datos && datos.accion });
  if (SUELTO) return api(ruta, datos).then(r => { esAdmin = !!(sesion() || {}).admin; return r; });
  return new Promise((ok, mal) => { const id = ++n; pendientes.set(id, { ok, mal }); parent.postMessage({ alive: 'cartera', id, ruta, datos }, location.origin); setTimeout(() => { if (pendientes.delete(id)) mal(new Error('Sin respuesta del servidor')); }, 15000); });
}
export const admin = () => esAdmin;
export function iniciarCartera(el) { raiz = el; }

// ---------------- Cartera del jugador ----------------
export async function pintarCartera(volver) {
  if (volver) volverA = volver;
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista"><div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Mi cartera</h1><span style="width:42px"></span></div><p class="sub" style="text-align:center">Cargando…</p></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => volverA();
  let c; try { c = await llamar('cartera'); } catch (e) { $('.sub', raiz).textContent = e.message; return; }
  const est = { pendiente: '⏳ Pendiente', aprobada: '✅ Aprobada', rechazada: '❌ Rechazada' };
  raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Mi cartera</h1>${esAdmin ? '<button class="ico b-plano" data-a="admin" title="Administrador">🛠</button>' : '<span style="width:42px"></span>'}</div>
    <div class="panel cart-saldo"><span class="sub">Saldo (yuanes de juego, sin valor real)</span><div class="cart-cifra">${usd(c.saldo)}</div>
      ${c.enMesa ? `<small class="sub">Además tienes ${usd(c.enMesa)} sentados en mesas</small>` : ''}${c.congelada ? '<small class="menos">Cuenta congelada por el administrador</small>' : ''}
      <small class="sub">Cada día, si tienes menos de ${usd(c.diario)}, se te rellena hasta ${usd(c.diario)}.</small></div>
    <button class="b-oro" data-a="pedir" style="padding:15px;font-size:16px">🙋 Pedir fondos al administrador</button>
    <div class="panel"><b>Mesas de dinero</b><div class="cart-niveles">${Object.entries(c.niveles).map(([k, v]) => `<div><b>${esc(v.nombre)}</b><small>${v.straddle ? 'straddle ' + v.straddle + ' · ante ' + v.ante + ' · ' : ''}entrada ${usd(v.min)} – ${usd(v.max)}</small></div>`).join('')}</div>
      <small class="sub">Mesas de 8, cash (te sientas y te levantas cuando quieras). Se abren desde «Póker online».</small></div>
    ${c.peticiones.length ? `<div class="panel"><b>Mis peticiones</b>${c.peticiones.map(p => `<div class="cart-mov"><span>${est[p.estado]}<small>${fecha(p.en)}${p.motivo ? ' · ' + esc(p.motivo) : ''}${p.nota ? ' · admin: ' + esc(p.nota) : ''}</small></span><b>${usd(p.concedido ?? p.cantidad)}</b></div>`).join('')}</div>` : ''}
    <div class="panel"><b>Movimientos</b>${c.movimientos.length ? c.movimientos.map(m => `<div class="cart-mov"><span>${esc(m.detalle)}<small>${fecha(m.en)}${m.por && m.por !== m.u ? ' · ' + esc(m.por) : ''}</small></span><b class="${m.importe > 0 ? 'mas' : m.importe < 0 ? 'menos' : ''}">${m.importe ? (m.importe > 0 ? '+' : '') + usd(m.importe) : ''}</b></div>`).join('') : '<p class="sub">Sin movimientos todavía.</p>'}</div></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => volverA();
  const ad = raiz.querySelector('[data-a=admin]'); if (ad) ad.onclick = () => pintarAdmin();
  raiz.querySelector('[data-a=pedir]').onclick = () => {
    const h = hoja(`<h3>Pedir fondos</h3><label>¿Cuánto? (¥ de juego)<input id="pf-c" inputmode="numeric" placeholder="p. ej. 5000"></label><label>¿Para qué? (opcional)<input id="pf-m" maxlength="140" placeholder="Mesa de 50/100, me he quedado corto…"></label><button class="b-oro" id="pf-ok">Enviar petición</button><small class="sub">El administrador la verá y te dirá sí o no.</small>`);
    $('#pf-ok', h).onclick = async () => { const cantidad = num($('#pf-c', h).value); if (!(cantidad > 0)) return aviso('Pon la cantidad');
      try { await llamar('cartera/pedir', { cantidad, motivo: $('#pf-m', h).value.trim() }); h.cerrar(); aviso('Petición enviada'); pintarCartera(); } catch (e) { aviso(e.message); } };
  };
}

// ---------------- Panel del administrador ----------------
export async function pintarAdmin(volver) {
  if (volver) volverA = volver;
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista"><div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Administrador</h1><span style="width:42px"></span></div><p class="sub" style="text-align:center">Cargando…</p></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => pintarCartera();
  let d; try { d = await llamar('cartera/admin'); } catch (e) { $('.sub', raiz).textContent = e.message; return; }
  const pend = d.peticiones.filter(p => p.estado === 'pendiente');
  raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Administrador</h1><button class="ico b-plano" data-a="recargar" title="Actualizar">↻</button></div>
    <div class="seg adm-tabs"><button data-t="peticiones">Peticiones${pend.length ? ` (${pend.length})` : ''}</button><button data-t="jugadores">Jugadores</button><button data-t="mesas">Mesas${d.mesas.length ? ` (${d.mesas.length})` : ''}</button><button data-t="historial">Historial</button></div>
    <div id="adm"></div></div>`;
  raiz.querySelector('[data-a=volver]').onclick = () => pintarCartera();
  raiz.querySelector('[data-a=recargar]').onclick = () => pintarAdmin();
  raiz.querySelectorAll('[data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === pestanaAdmin); b.onclick = () => { pestanaAdmin = b.dataset.t; pintarAdmin(); }; });
  const c = $('#adm', raiz);
  const accion = async (datos, ok) => { try { await llamar('cartera/admin', datos); aviso(ok); pintarAdmin(); } catch (e) { aviso(e.message); } };
  if (pestanaAdmin === 'peticiones') {
    c.innerHTML = d.peticiones.length ? d.peticiones.map(p => `<div class="panel adm-pet ${p.estado}"><div class="fila" style="align-items:center"><span class="av-chico">${esc(p.u[0].toUpperCase())}</span><div style="flex:1"><b>${esc(p.u)}</b> pide <b>${usd(p.cantidad)}</b><small class="sub" style="display:block">${fecha(p.en)}${p.motivo ? ' · «' + esc(p.motivo) + '»' : ''}</small></div></div>
      ${p.estado === 'pendiente' ? `<div class="fila"><input data-cant="${p.id}" inputmode="numeric" value="${p.cantidad}" aria-label="Cantidad a dar"><button class="b-rojo" data-no="${p.id}" style="flex:0 0 auto">No</button><button class="b-verde" data-si="${p.id}" style="flex:0 0 auto">Sí, dar</button></div>` : `<small class="sub">${p.estado === 'aprobada' ? '✅ Aprobada: ' + usd(p.concedido) : '❌ Rechazada'} · ${esc(p.por || '')} · ${fecha(p.resuelta)}</small>`}</div>`).join('') : '<p class="vacio-txt">No hay peticiones.</p>';
    c.querySelectorAll('[data-si]').forEach(b => b.onclick = () => accion({ accion: 'aprobar', id: b.dataset.si, cantidad: num($(`[data-cant="${b.dataset.si}"]`, c).value) }, 'Aprobada'));
    c.querySelectorAll('[data-no]').forEach(b => b.onclick = () => { const nota = prompt('Motivo (opcional), lo verá el jugador:') || ''; accion({ accion: 'rechazar', id: b.dataset.no, nota }, 'Rechazada'); });
  } else if (pestanaAdmin === 'jugadores') {
    c.innerHTML = `<div class="panel"><b>Relleno diario</b><div class="fila"><input id="adm-d" inputmode="numeric" value="${d.ajustes.diario}"><button class="b-oro" id="adm-dok" style="flex:0 0 auto">Guardar</button></div><small class="sub">Cada día, quien tenga menos (contando lo que tiene en mesas) se rellena hasta esta cantidad. 0 = sin relleno.</small></div>
      ${d.cuentas.length ? d.cuentas.map(u => `<div class="panel adm-jug"><div class="fila" style="align-items:center"><span class="av-chico">${esc(u.u[0].toUpperCase())}</span><div style="flex:1"><b>${esc(u.u)}</b>${u.congelada ? ' <small class="menos">congelada</small>' : ''}<small class="sub" style="display:block">${usd(u.saldo)}${u.enMesa ? ' · ' + usd(u.enMesa) + ' en mesa' : ''}</small></div></div>
        <div class="fila"><button class="b-plano" data-dar="${esc(u.u)}">＋ Dar</button><button class="b-plano" data-quitar="${esc(u.u)}">− Quitar</button><button class="b-plano" data-cong="${esc(u.u)}" data-v="${u.congelada ? '0' : '1'}">${u.congelada ? 'Descongelar' : 'Congelar'}</button></div></div>`).join('') : '<p class="vacio-txt">Aún no ha entrado nadie en su cartera.</p>'}`;
    $('#adm-dok', c).onclick = () => accion({ accion: 'diario', diario: num($('#adm-d', c).value) }, 'Relleno diario guardado');
    const mover = (u, signo) => { const h = hoja(`<h3>${signo > 0 ? 'Dar a' : 'Quitar a'} ${esc(u)}</h3><label>Cantidad (¥)<input id="m-c" inputmode="numeric"></label><label>Motivo (lo verá en sus movimientos)<input id="m-m" maxlength="140"></label><button class="b-oro" id="m-ok">${signo > 0 ? 'Dar' : 'Quitar'}</button>`);
      $('#m-ok', h).onclick = () => { const x = num($('#m-c', h).value); if (!(x > 0)) return aviso('Pon la cantidad'); h.cerrar(); accion({ accion: 'ajustar', usuario: u, importe: signo * x, motivo: $('#m-m', h).value.trim() }, 'Hecho'); }; };
    c.querySelectorAll('[data-dar]').forEach(b => b.onclick = () => mover(b.dataset.dar, 1));
    c.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => mover(b.dataset.quitar, -1));
    c.querySelectorAll('[data-cong]').forEach(b => b.onclick = () => accion({ accion: 'congelar', usuario: b.dataset.cong, congelada: b.dataset.v === '1' }, b.dataset.v === '1' ? 'Cuenta congelada' : 'Cuenta descongelada'));
  } else if (pestanaAdmin === 'mesas') {
    const al = (d.alertas || []).filter(a => !a.vista), pc = (d.cobrosPendientes || []);
    const avisos = al.map(a => `<div class="panel"><b>Aviso</b> · ${esc(a.tipo)}<small class="sub" style="display:block">${esc(a.detalle || '')}${a.pedido != null ? ' · pedido ' + usd(a.pedido) + ', cobrado ' + usd(a.cobrado) : ''} · ${fecha(a.en)}</small><button class="b-plano" data-alv="${a.id}">Visto</button></div>`).join('')
      + pc.map(x => `<div class="panel"><b>Cobro ${x.estado === 'rechazado' ? 'rechazado' : 'pendiente'}</b><small class="sub" style="display:block">${usd(x.importe)} · ${x.estado === 'rechazado' ? esc(x.error || '') : x.intentos + ' intentos'}</small></div>`).join('');
    const mesas = d.mesas.filter(t => !t.principal);
    c.innerHTML = avisos + (mesas.length ? mesas.map(t => `<div class="panel"><b>${esc(t.u)}</b> en ${esc(d.niveles[t.nivel]?.nombre || t.nivel)}${t.activa === false ? ' · <span class="menos">mesa perdida</span>' : ''}<small class="sub" style="display:block">Entró con ${usd(t.importe)} · ${fecha(t.en)}${t.ultimo != null ? ' · última cifra guardada ' + usd(t.ultimo) : ''}</small>
      ${t.activa === false && t.ultimo != null ? `<button class="b-oro" data-ultimo="${t.id}">Cerrar con la última cifra (${usd(t.ultimo)})</button>` : ''}
      <div class="fila"><input data-cm="${t.id}" inputmode="numeric" placeholder="Devolver (p. ej. ${t.ultimo ?? t.importe})"><button class="b-plano" data-cerrar="${t.id}" style="flex:0 0 auto">Cerrar y devolver</button></div></div>`).join('') + '<small class="sub">Si una mesa se queda colgada (se cayó el servidor), ciérrala aquí y decide cuánto se le devuelve.</small>' : '<p class="vacio-txt">Nadie sentado en mesas de dinero ahora.</p>');
    c.querySelectorAll('[data-ultimo]').forEach(b => b.onclick = () => accion({ accion: 'cerrar_mesa_ultimo', ticket: b.dataset.ultimo }, 'Mesa cerrada'));
    c.querySelectorAll('[data-alv]').forEach(b => b.onclick = () => accion({ accion: 'alerta_vista', id: b.dataset.alv }, 'Visto'));
    c.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => { const v = $(`[data-cm="${b.dataset.cerrar}"]`, c).value; if (v === '') return aviso('Pon cuánto devolver'); accion({ accion: 'cerrar_mesa', ticket: b.dataset.cerrar, importe: num(v) }, 'Mesa cerrada'); });
  } else {
    c.innerHTML = `<div class="panel">${d.movimientos.length ? d.movimientos.map(m => `<div class="cart-mov"><span><b>${esc(m.u)}</b> · ${esc(m.detalle)}<small>${fecha(m.en)} · ${esc(m.por || '')}</small></span><b class="${m.importe > 0 ? 'mas' : m.importe < 0 ? 'menos' : ''}">${m.importe ? (m.importe > 0 ? '+' : '') + usd(m.importe) : ''}</b></div>`).join('') : '<p class="sub">Sin movimientos.</p>'}</div>`;
  }
}
