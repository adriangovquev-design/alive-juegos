// A'LIVE · Bankroll (como Poker Bankroll Tracker): sesiones de cash y torneos, sesión en vivo con cronómetro, pausas y
// gráfico de fichas, gastos (hotel, propinas…), monedas con cambio a €, filtros, estadísticas por lugar/ciegas/juego/día,
// tendencia de 3 meses, importar/exportar CSV, copia de seguridad y notas de jugadores. Todo en este dispositivo y por
// persona. Los cálculos viven en bankroll_datos.js (con pruebas).
import { esc, hoja, aviso } from './mesa.js';
import * as D from './bankroll_datos.js';
const $ = (s, r = document) => r.querySelector(s);
let raiz, volverA, CLAVE = 'poquer-bankroll', filtro = { tipo: 'todo', periodo: 'todo' }, pestana = 'sesiones', campoDesglose = 'lugar', relojVivo = null;

export function iniciarBankroll(el, usuario) { raiz = el; CLAVE = 'poquer-bankroll:' + usuario; }
const leerJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const leer = () => leerJ(CLAVE, []);
const guardar = l => localStorage.setItem(CLAVE, JSON.stringify(l));
const leerVivo = () => leerJ(CLAVE + ':vivo', null);
const guardarVivo = v => v ? localStorage.setItem(CLAVE + ':vivo', JSON.stringify(v)) : localStorage.removeItem(CLAVE + ':vivo');
const leerJug = () => leerJ(CLAVE + ':jugadores', []);
const guardarJug = l => localStorage.setItem(CLAVE + ':jugadores', JSON.stringify(l));
const eur = x => (x < 0 ? '−' : '') + Math.abs(Math.round(x)).toLocaleString('es-ES') + ' €';
const eurS = x => (x > 0 ? '+' : '') + eur(x);
const cls = x => (x > 0 ? 'mas' : x < 0 ? 'menos' : '');
const hoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const num = v => +String(v ?? '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') || 0;
const pct = x => x == null ? '—' : Math.round(x * 100) + ' %';
const hms = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const SIM = { EUR: '€', USD: '$', GBP: '£', USDT: '₮' };
const sim = m => SIM[m || 'EUR'] || m;
const nuevoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const bajar = (txt, nombre, tipo) => { const u = URL.createObjectURL(new Blob([txt], { type: tipo })); const x = document.createElement('a'); x.href = u; x.download = nombre; x.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
const distintos = (campo) => [...new Set(leer().map(s => s[campo]).filter(Boolean))].sort();
const nFiltros = () => ['lugar', 'variante', 'limite', 'ciegas', 'moneda', 'buyinMin', 'buyinMax'].filter(k => filtro[k]).length;

// Gráfico de línea (puntos [x, y]); base 0 discontinua.
function linea(pts, { W = 320, H = 120, color } = {}) {
  if (pts.length < 2) return '';
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), mn = Math.min(0, ...ys), mx = Math.max(0, ...ys), pad = 6;
  const X = x => pad + ((x - x0) / ((x1 - x0) || 1)) * (W - 2 * pad), Y = v => H - pad - ((v - mn) / ((mx - mn) || 1)) * (H - 2 * pad);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const ult = ys[ys.length - 1]; color = color || (ult >= 0 ? 'var(--grn)' : 'var(--red)');
  const gid = 'g' + Math.random().toString(36).slice(2, 7);
  return `<svg viewBox="0 0 ${W} ${H}" class="br-graf" preserveAspectRatio="none"><defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${ult >= 0 ? '#46c98b' : '#ef5a5a'}" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>
    <line x1="${pad}" x2="${W - pad}" y1="${Y(0)}" y2="${Y(0)}" stroke="rgba(255,255,255,.15)" stroke-dasharray="3 3"/>
    <path d="${d}L${X(x1)},${H - pad}L${X(x0)},${H - pad}Z" fill="url(#${gid})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <circle cx="${X(xs[xs.length - 1])}" cy="${Y(ult)}" r="3.5" fill="${color}"/></svg>`;
}
const graficoBankroll = l => { if (l.length < 2) return '<p class="sub" style="text-align:center">El gráfico aparece con dos sesiones o más.</p>'; let a = 0; return linea([[0, 0], ...l.map((s, i) => [i + 1, (a += D.netoDe(s))])]); };
const graficoFichas = (stacks, inicio) => stacks && stacks.length >= 2 ? linea(stacks.map(p => [p.t - (inicio || stacks[0].t), p.fichas]), { color: 'var(--gold)' }) : '';

// ---------------- Pantalla principal ----------------
export function pintarBankroll(volver) {
  if (volver) volverA = volver; pararReloj();
  const todas = leer(), l = D.filtrar(todas, filtro), r = D.resumen(l), vivo = leerVivo();
  const titulo = { mes: 'Este mes', '3m': 'Últimos 3 meses', ano: 'Este año', todo: 'Total' }[filtro.periodo] + (filtro.tipo !== 'todo' ? ' · ' + (filtro.tipo === 'cash' ? 'cash' : 'torneos') : '') + (nFiltros() ? ' · con filtros' : '');
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Bankroll</h1><button class="ico b-plano" data-a="menu">⋯</button></div>
    ${vivo ? `<button class="br-vivo-banner" data-a="vivo"><span class="punto ${D.enPausa(vivo) ? 'pausa' : ''}"></span><b>${D.enPausa(vivo) ? 'Sesión en pausa' : 'Sesión en vivo'}</b><span id="bv-t">${hms(D.tiempoJugado(vivo))}</span><small>${esc(vivo.lugar || (vivo.tipo === 'torneo' ? 'Torneo' : 'Cash'))}</small></button>` : ''}
    <div class="panel br-total"><span class="sub">${titulo}</span>
      <div class="br-cifra ${cls(r.total)}">${eurS(r.total)}</div>${r.gastos > 0.5 ? `<small class="sub">En la mesa ${eurS(r.bruto)} · gastos ${eur(r.gastos)}</small>` : ''}${graficoBankroll(l)}</div>
    <div class="br-filtros"><div class="seg"><button data-t="todo">Todo</button><button data-t="cash">Cash</button><button data-t="torneo">Torneos</button></div>
      <div class="seg"><button data-p="mes">Mes</button><button data-p="3m">3 meses</button><button data-p="ano">Año</button><button data-p="todo">Siempre</button></div>
      <button class="b-plano b-chico br-masf" data-a="filtros">⚙︎ Filtros${nFiltros() ? ` (${nFiltros()})` : ''}: lugar, ciegas, juego, moneda, buy-in</button></div>
    <div class="br-stats">
      <div><span>Sesiones</span><b>${r.n}</b><small>${r.n ? pct(r.positivas) + ' en positivo' : ''}</small></div>
      <div><span>Horas</span><b>${(Math.round(r.horas * 10) / 10).toLocaleString('es-ES')}</b><small>${r.porHora != null ? eurS(r.porHora) + '/h' : ''}</small></div>
      <div><span>Torneos</span><b>${r.torneos.n}</b><small>${r.torneos.n ? 'ROI ' + pct(r.torneos.roi) + ' · ITM ' + pct(r.torneos.itm) : ''}</small></div>
      <div><span>Cash</span><b class="${cls(r.cash.neto)}">${r.cash.n ? eurS(r.cash.neto) : '0'}</b><small>${r.cash.horas ? eurS(r.cash.neto / r.cash.horas) + '/h' : ''}</small></div>
      <div><span>Mejor / peor</span><b class="br-mp"><i class="mas">${eurS(r.mejor)}</i> <i class="menos">${eurS(r.peor)}</i></b></div>
      <div><span>Gastos</span><b>${eur(r.gastos)}</b><small>${r.n ? 'hotel, propinas…' : ''}</small></div>
    </div>
    <div class="fila br-botones">${vivo ? '' : '<button class="b-verde" data-a="empezar">▶ Sesión en vivo</button>'}<button class="b-oro" data-a="nueva">＋ Apuntar sesión</button></div>
    <div class="seg br-tabs"><button data-pe="sesiones">Sesiones</button><button data-pe="stats">Estadísticas</button><button data-pe="jugadores">Jugadores</button></div>
    <div id="br-cont"></div></div>`;
  raiz.querySelectorAll('[data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === filtro.tipo); b.onclick = () => { filtro.tipo = b.dataset.t; pintarBankroll(); }; });
  raiz.querySelectorAll('[data-p]').forEach(b => { b.classList.toggle('on', b.dataset.p === filtro.periodo); b.onclick = () => { filtro.periodo = b.dataset.p; pintarBankroll(); }; });
  raiz.querySelectorAll('[data-pe]').forEach(b => { b.classList.toggle('on', b.dataset.pe === pestana); b.onclick = () => { pestana = b.dataset.pe; pintarBankroll(); }; });
  raiz.querySelector('[data-a=volver]').onclick = () => { pararReloj(); volverA(); };
  raiz.querySelector('[data-a=nueva]').onclick = () => editar(null);
  raiz.querySelector('[data-a=filtros]').onclick = hojaFiltros;
  raiz.querySelector('[data-a=menu]').onclick = menu;
  const em = raiz.querySelector('[data-a=empezar]'); if (em) em.onclick = () => empezarVivo();
  const bv = raiz.querySelector('[data-a=vivo]'); if (bv) { bv.onclick = pintarVivo; relojVivo = setInterval(() => { const t = $('#bv-t', raiz); if (t) t.textContent = hms(D.tiempoJugado(leerVivo())); }, 1000); }
  const c = $('#br-cont', raiz);
  if (pestana === 'sesiones') pintaSesiones(c, l, todas); else if (pestana === 'stats') pintaStats(c, l, todas); else pintaJugadores(c);
}
const pararReloj = () => { if (relojVivo) clearInterval(relojVivo); relojVivo = null; };

function pintaSesiones(c, l, todas) {
  const porMes = {}; [...l].reverse().forEach(s => (porMes[s.fecha.slice(0, 7)] = porMes[s.fecha.slice(0, 7)] || []).push(s));
  c.innerHTML = `<div class="br-lista">${Object.keys(porMes).length ? Object.entries(porMes).map(([m, ss]) => { const t = ss.reduce((a, s) => a + D.netoDe(s), 0); return `<div class="br-mes"><span>${MESES[+m.slice(5) - 1]} ${m.slice(0, 4)}</span><b class="${cls(t)}">${eurS(t)}</b></div>` + ss.map(s => `<button class="br-ses" data-id="${s.id}"><span class="br-ico">${s.tipo === 'torneo' ? '🏆' : '💵'}</span><span class="txt"><b>${esc(s.lugar || (s.tipo === 'torneo' ? 'Torneo' : 'Cash'))}</b><small>${new Date(s.fecha + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}${[s.variante && s.variante !== 'NLH' ? s.variante : '', s.ciegas, s.juego].filter(Boolean).map(x => ' · ' + esc(x)).join('')}${D.horasDe(s) ? ' · ' + D.horasDe(s).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h' : ''}${s.tipo === 'torneo' && s.puesto ? ' · ' + esc(s.puesto) + '.º' : ''}${s.moneda && s.moneda !== 'EUR' ? ' · ' + esc(s.moneda) : ''}${D.gastosDe(s) ? ' · 🧾' : ''}${s.stacks && s.stacks.length > 1 ? ' · 📈' : ''}</small></span><b class="${cls(D.netoDe(s))}">${eurS(D.netoDe(s))}</b></button>`).join(''); }).join('')
    : `<p class="vacio-txt">${todas.length ? 'Ninguna sesión con estos filtros.' : 'Apunta tu primera sesión, o empieza una «Sesión en vivo» y la app cuenta el tiempo por ti.'}</p>`}</div>`;
  c.querySelectorAll('.br-ses').forEach(b => b.onclick = () => editar(todas.find(s => s.id === b.dataset.id)));
}

function pintaStats(c, l) {
  const t = D.tendencia(l.length ? D.filtrar(leer(), { ...filtro, periodo: 'todo' }) : []);
  const flecha = (a, b, mejorSube = true) => a == null || b == null || a === b ? '' : `<i class="${(a > b) === mejorSube ? 'mas' : 'menos'}">${a > b ? '▲' : '▼'}</i>`;
  const fila = (nombre, a, b, f) => `<div><span>${nombre}</span><b>${f(a)} ${flecha(a, b)}</b><small>antes ${f(b)}</small></div>`;
  const ds = D.desglose(l, campoDesglose);
  c.innerHTML = `<div class="panel"><b>Últimos 3 meses</b><small class="sub">Comparado con los 3 meses anteriores (con los filtros de tipo y extra)</small>
      <div class="br-stats br-trend">${fila('Beneficio', t.ahora.beneficio, t.antes.beneficio, eurS)}${fila('Horas', t.ahora.horas, t.antes.horas, x => (Math.round(x * 10) / 10).toLocaleString('es-ES'))}
      ${fila('€ / hora', t.ahora.porHora, t.antes.porHora, x => x == null ? '—' : eurS(x))}${fila('ROI torneos', t.ahora.roi, t.antes.roi, pct)}</div></div>
    <div class="panel"><b>Desglose</b><div class="seg br-campos">${[['lugar', 'Lugar'], ['ciegas', 'Ciegas'], ['variante', 'Juego'], ['dia', 'Día'], ['mes', 'Mes'], ['moneda', 'Moneda']].map(([k, n]) => `<button data-c="${k}" class="${k === campoDesglose ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${ds.length ? `<div class="br-tabla"><span>${{ lugar: 'Lugar', ciegas: 'Ciegas', variante: 'Juego', dia: 'Día', mes: 'Mes', moneda: 'Moneda' }[campoDesglose]}</span><span>Ses.</span><span>Horas</span><span>€/h</span><span>Neto</span>
        ${ds.map(x => `<b>${esc(campoDesglose === 'mes' ? MESES[+x.clave.slice(5) - 1].slice(0, 3) + ' ' + x.clave.slice(2, 4) : x.clave)}</b><span>${x.n}</span><span>${(Math.round(x.horas * 10) / 10).toLocaleString('es-ES')}</span><span class="${cls(x.porHora)}">${x.porHora == null ? '—' : eurS(x.porHora)}</span><b class="${cls(x.neto)}">${eurS(x.neto)}</b>`).join('')}</div>` : '<p class="sub">Sin sesiones.</p>'}</div>`;
  c.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { campoDesglose = b.dataset.c; pintaStats(c, l); });
}

// ---------------- Notas de jugadores ----------------
const ETIQ = { fish: '🐟 Fish', reg: '🎯 Reg', roca: '🪨 Roca', maniaco: '🔥 Maníaco', calling: '📞 Calling station', otro: '❔ Sin etiquetar' };
function pintaJugadores(c, busca = '') {
  const l = leerJug().filter(j => !busca || (j.nombre + ' ' + j.nota + ' ' + (j.lugar || '')).toLowerCase().includes(busca.toLowerCase())).sort((a, b) => b.actualizada - a.actualizada);
  c.innerHTML = `<div class="fila"><input id="bj-busca" placeholder="Buscar jugador o nota…" value="${esc(busca)}"><button class="b-oro" data-a="nuevo" style="flex:0 0 auto">＋ Jugador</button></div>
    <div class="br-lista">${l.length ? l.map(j => `<button class="br-ses" data-j="${j.id}"><span class="br-ico">${(ETIQ[j.etiqueta] || ETIQ.otro).split(' ')[0]}</span><span class="txt"><b translate="no">${esc(j.nombre)}</b><small>${esc((ETIQ[j.etiqueta] || ETIQ.otro).split(' ').slice(1).join(' '))}<span translate="no">${j.lugar ? ' · ' + esc(j.lugar) : ''}${j.nota ? ' · ' + esc(j.nota.slice(0, 60)) : ''}</span></small></span></button>`).join('') : '<p class="vacio-txt">Apunta a los rivales que te encuentras: cómo juegan, sus tells y dónde los ves.</p>'}</div>`;
  const bu = $('#bj-busca', c); bu.oninput = () => { const v = bu.value, pos = bu.selectionStart; pintaJugadores(c, v); const n = $('#bj-busca', c); n.focus(); n.setSelectionRange(pos, pos); };
  c.querySelector('[data-a=nuevo]').onclick = () => editarJugador(null, () => pintaJugadores(c, busca));
  c.querySelectorAll('[data-j]').forEach(b => b.onclick = () => editarJugador(leerJug().find(j => j.id === b.dataset.j), () => pintaJugadores(c, busca)));
}
function editarJugador(j, luego) {
  const nuevo = !j; j = j || { id: nuevoId('j'), nombre: '', etiqueta: 'otro', lugar: '', nota: '' };
  const h = hoja(`<h3>${nuevo ? 'Nuevo jugador' : esc(j.nombre)}</h3>
    <label>Nombre o nick<input id="j-n" maxlength="40" value="${esc(j.nombre)}"></label>
    <div class="chips-sel" id="j-e">${Object.entries(ETIQ).map(([k, v]) => `<button data-v="${k}" class="${k === j.etiqueta ? 'on' : ''}">${v}</button>`).join('')}</div>
    <label>Dónde juega<input id="j-l" maxlength="40" list="dl-lugares" value="${esc(j.lugar || '')}"></label><datalist id="dl-lugares">${distintos('lugar').map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <label>Notas (cómo juega, tells, manos vistas)<textarea id="j-t" rows="5" maxlength="2000">${esc(j.nota || '')}</textarea></label>
    <div class="fila">${nuevo ? '' : '<button class="b-rojo" id="j-b">Borrar</button>'}<button class="b-oro" id="j-ok">Guardar</button></div>`);
  h.querySelectorAll('#j-e button').forEach(b => b.onclick = () => h.querySelectorAll('#j-e button').forEach(x => x.classList.toggle('on', x === b)));
  $('#j-ok', h).onclick = () => {
    const d = { ...j, nombre: $('#j-n', h).value.trim(), etiqueta: h.querySelector('#j-e .on')?.dataset.v || 'otro', lugar: $('#j-l', h).value.trim(), nota: $('#j-t', h).value.trim(), actualizada: Date.now() };
    if (!d.nombre) return aviso('Pon el nombre');
    guardarJug([...leerJug().filter(x => x.id !== d.id), d]); h.cerrar(); aviso('Jugador guardado'); luego();
  };
  const b = $('#j-b', h); if (b) b.onclick = () => { if (confirm('¿Borrar a ' + j.nombre + '?')) { guardarJug(leerJug().filter(x => x.id !== j.id)); h.cerrar(); luego(); } };
}

// ---------------- Filtros extra ----------------
function hojaFiltros() {
  const sel = (id, campo, nombre, opciones) => `<label>${nombre}<select id="${id}"><option value="">Todos</option>${opciones.map(o => `<option ${filtro[campo] === o ? 'selected' : ''} value="${esc(o)}">${esc(o)}</option>`).join('')}</select></label>`;
  const h = hoja(`<h3>Filtros</h3>
    ${sel('f-l', 'lugar', 'Lugar', distintos('lugar'))}
    <div class="fila">${sel('f-c', 'ciegas', 'Ciegas', distintos('ciegas'))}${sel('f-v', 'variante', 'Juego', distintos('variante'))}</div>
    <div class="fila">${sel('f-li', 'limite', 'Límite', distintos('limite'))}${sel('f-m', 'moneda', 'Moneda', [...new Set(leer().map(s => s.moneda || 'EUR'))].sort())}</div>
    <div class="fila"><label>Buy-in desde (€)<input id="f-b1" inputmode="decimal" value="${esc(filtro.buyinMin || '')}"></label><label>hasta (€)<input id="f-b2" inputmode="decimal" value="${esc(filtro.buyinMax || '')}"></label></div>
    <small class="sub">El buy-in filtra torneos por su entrada en €.</small>
    <div class="fila"><button class="b-plano" id="f-x">Quitar filtros</button><button class="b-oro" id="f-ok">Aplicar</button></div>`);
  $('#f-ok', h).onclick = () => { Object.assign(filtro, { lugar: $('#f-l', h).value, ciegas: $('#f-c', h).value, variante: $('#f-v', h).value, limite: $('#f-li', h).value, moneda: $('#f-m', h).value, buyinMin: num($('#f-b1', h).value) || '', buyinMax: num($('#f-b2', h).value) || '' }); h.cerrar(); pintarBankroll(); };
  $('#f-x', h).onclick = () => { filtro = { tipo: filtro.tipo, periodo: filtro.periodo }; h.cerrar(); pintarBankroll(); };
}

// ---------------- Menú: CSV, copia, restaurar ----------------
function menu() {
  const h = hoja(`<h3>Bankroll</h3><button class="b-plano" data-m="csv">⇪ Exportar a Excel (CSV)</button><button class="b-plano" data-m="impcsv">⇩ Importar CSV de otra app</button><button class="b-plano" data-m="json">⧉ Copia de seguridad</button><button class="b-plano" data-m="imp">⇩ Restaurar copia</button>
    <small class="sub">El CSV se lee de Poker Bankroll Tracker, Poker Analytics y otras apps si tienen columnas de fecha e importes (buy-in, cash-out o profit). No se duplican sesiones ya apuntadas.</small><input type="file" id="br-f" hidden>`);
  h.onclick = async e => { const a = e.target.closest('[data-m]')?.dataset.m; if (!a) return;
    if (a === 'csv') { bajar(D.exportarCSV(leer()), 'bankroll.csv', 'text/csv'); h.cerrar(); }
    if (a === 'json') { bajar(JSON.stringify({ sesiones: leer(), jugadores: leerJug() }, null, 1), 'bankroll-copia.json', 'application/json'); h.cerrar(); }
    if (a === 'imp' || a === 'impcsv') {
      const f = $('#br-f', h); f.accept = a === 'imp' ? '.json,application/json' : '.csv,text/csv,text/plain'; f.click();
      f.onchange = async ev => { try {
        const txt = await ev.target.files[0].text(); const ya = new Set(leer().map(D.huella)); let nuevas, avisos = [];
        if (a === 'imp') { const d = JSON.parse(txt); const ses = Array.isArray(d) ? d : d.sesiones; if (!Array.isArray(ses) || !ses.every(s => s && s.fecha && s.tipo)) throw 0; nuevas = ses; if (Array.isArray(d.jugadores)) { const ids = new Set(leerJug().map(j => j.id)); guardarJug([...leerJug(), ...d.jugadores.filter(j => j && j.id && !ids.has(j.id))]); } }
        else { const r = D.importarCSV(txt); nuevas = r.sesiones; avisos = r.avisos; }
        const ids = new Set(leer().map(s => s.id)); nuevas = nuevas.filter(s => !ids.has(s.id) && !ya.has(D.huella(s)));
        guardar([...leer(), ...nuevas]); h.cerrar(); aviso(nuevas.length + ' sesiones añadidas' + (avisos.length ? ' · ' + avisos.join(' · ') : ''), 5000); pintarBankroll();
      } catch { aviso('Archivo no válido'); } };
    }
  };
}

// ---------------- Formulario de sesión ----------------
function camposComunes(s) {
  const chips = (id, lista, val) => `<div class="chips-sel chips-chico" id="${id}">${lista.map(v => `<button data-v="${v}" class="${v === val ? 'on' : ''}">${v}</button>`).join('')}</div>`;
  return `<label>Lugar<input id="bs-lugar" maxlength="40" list="dl-l" placeholder="Casino, club, online…" value="${esc(s.lugar)}"></label><datalist id="dl-l">${distintos('lugar').map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <span class="etq">Juego</span>${chips('bs-var', D.VARIANTES, s.variante || 'NLH')}
    <div class="fila"><label>Ciegas<input id="bs-ciegas" maxlength="20" list="dl-c" placeholder="1/2, 2/5…" value="${esc(s.ciegas || '')}"></label><datalist id="dl-c">${distintos('ciegas').map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <div><span class="etq">Límite</span>${chips('bs-lim', D.LIMITES, s.limite || 'NL')}</div></div>
    <div class="fila"><label>Moneda<select id="bs-mon">${D.MONEDAS.map(m => `<option ${m === (s.moneda || 'EUR') ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label id="bs-l-cam">1 <span id="bs-mon-n">${esc(s.moneda || 'EUR')}</span> = … €<input id="bs-cam" inputmode="decimal" placeholder="p. ej. 0,092" value="${s.moneda && s.moneda !== 'EUR' ? esc(s.cambio || '') : ''}"></label></div>`;
}
function leerComunes(h) {
  const moneda = $('#bs-mon', h).value;
  return { lugar: $('#bs-lugar', h).value.trim(), variante: h.querySelector('#bs-var .on')?.dataset.v || 'NLH', limite: h.querySelector('#bs-lim .on')?.dataset.v || 'NL', ciegas: $('#bs-ciegas', h).value.trim(), moneda, cambio: moneda === 'EUR' ? 1 : num($('#bs-cam', h).value) };
}
function enlazarComunes(h, pinta) {
  h.querySelectorAll('#bs-var button, #bs-lim button').forEach(b => b.onclick = () => { b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); pinta && pinta(); });
  const mon = $('#bs-mon', h); const cam = () => { const m = mon.value; $('#bs-l-cam', h).hidden = m === 'EUR'; $('#bs-mon-n', h).textContent = m; if (m !== 'EUR' && !$('#bs-cam', h).value) $('#bs-cam', h).value = localStorage.getItem('poquer-br-cambio:' + m) || ''; pinta && pinta(); };
  mon.onchange = cam; cam();
}

function editar(s) {
  const nueva = !s;
  s = s || { id: nuevoId('b'), creada: Date.now(), fecha: hoy(), tipo: localStorage.getItem('poquer-br-tipo') || 'cash', lugar: localStorage.getItem('poquer-br-lugar') || '', variante: 'NLH', limite: 'NL', ciegas: '', moneda: 'EUR', cambio: 1, invertido: '', cobro: '', horas: '', puesto: '', inscritos: '', notas: '', gastos: [] };
  let gastos = (s.gastos || []).map(g => ({ ...g }));
  const h = hoja(`<h3>${nueva ? 'Nueva sesión' : 'Editar sesión'}</h3>
    <div class="chips-sel" id="bs-tipo"><button data-v="cash">💵 Cash</button><button data-v="torneo">🏆 Torneo</button></div>
    <div class="fila"><label>Fecha<input id="bs-fecha" type="date" value="${s.fecha}"></label><label>Horas<input id="bs-horas" inputmode="decimal" placeholder="p. ej. 4,5" value="${s.horas === '' ? '' : String(s.horas).replace('.', ',')}"></label></div>
    ${camposComunes(s)}
    <div class="fila"><label id="bs-l-inv">Invertido<input id="bs-inv" inputmode="decimal" value="${s.invertido}"></label><label id="bs-l-cob">Sacado<input id="bs-cob" inputmode="decimal" value="${s.cobro}"></label></div>
    <div class="fila" id="bs-torneo"><label>Puesto final<input id="bs-puesto" inputmode="numeric" maxlength="6" value="${esc(s.puesto)}"></label><label>Inscritos<input id="bs-ins" inputmode="numeric" maxlength="6" value="${esc(s.inscritos || '')}"></label></div>
    <div class="panel br-gastos"><b>Gastos</b><div id="bs-glist"></div><div class="fila"><select id="bs-gt">${Object.entries(D.TIPOS_GASTO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input id="bs-gi" inputmode="decimal" placeholder="Importe"><button class="b-plano b-chico" id="bs-ga" style="flex:0 0 auto">＋</button></div></div>
    ${s.stacks && s.stacks.length > 1 ? `<div class="panel"><b>Fichas durante la sesión</b>${graficoFichas(s.stacks)}</div>` : ''}
    <div class="br-neto" id="bs-neto"></div>
    <label>Notas<input id="bs-notas" maxlength="200" value="${esc(s.notas)}"></label>
    <div class="fila">${nueva ? '' : '<button class="b-rojo" id="bs-borrar">Borrar</button>'}<button class="b-oro" id="bs-ok">Guardar</button></div>`);
  const tipo = () => h.querySelector('#bs-tipo .on')?.dataset.v || 'cash';
  const borrador = () => ({ ...s, ...leerComunes(h), tipo: tipo(), invertido: num($('#bs-inv', h).value), cobro: num($('#bs-cob', h).value), gastos });
  const pinta = () => {
    const t = tipo(), m = $('#bs-mon', h).value;
    $('#bs-l-inv', h).firstChild.textContent = (t === 'torneo' ? 'Entrada + recompras' : 'Invertido') + ` (${m})`; $('#bs-l-cob', h).firstChild.textContent = (t === 'torneo' ? 'Premio' : 'Sacado') + ` (${m})`;
    $('#bs-torneo', h).hidden = t !== 'torneo';
    $('#bs-glist', h).innerHTML = gastos.map((g, i) => `<div class="br-g"><span>${D.TIPOS_GASTO[g.tipo] || g.tipo}</span><b>${(+g.importe).toLocaleString('es-ES')} ${esc(sim(m))}</b><button class="b-plano b-chico" data-gx="${i}">✕</button></div>`).join('') || '<small class="sub">Hotel, propinas, comida, viaje… se restan del resultado.</small>';
    h.querySelectorAll('[data-gx]').forEach(b => b.onclick = () => { gastos.splice(+b.dataset.gx, 1); pinta(); });
    const d = borrador(); const conCambio = m !== 'EUR' && !(num($('#bs-cam', h).value) > 0);
    $('#bs-neto', h).innerHTML = `Resultado: <b class="${cls(D.netoDe(d))}">${eurS(D.netoDe(d))}</b>${D.gastosDe(d) ? ` <small>(en la mesa ${eurS(D.brutoDe(d))})</small>` : ''}${conCambio ? '<br><small class="menos">Pon el cambio a € para que cuente bien</small>' : ''}`;
  };
  h.querySelectorAll('#bs-tipo button').forEach(b => { b.classList.toggle('on', b.dataset.v === s.tipo); b.onclick = () => { h.querySelectorAll('#bs-tipo button').forEach(x => x.classList.toggle('on', x === b)); pinta(); }; });
  enlazarComunes(h, pinta);
  $('#bs-ga', h).onclick = () => { const v = num($('#bs-gi', h).value); if (!(v > 0)) return aviso('Pon el importe'); gastos.push({ tipo: $('#bs-gt', h).value, importe: v }); $('#bs-gi', h).value = ''; pinta(); };
  h.oninput = e => { if (e.target.id !== 'bs-gi') pinta(); }; pinta();
  $('#bs-ok', h).onclick = () => {
    const d = { ...borrador(), fecha: $('#bs-fecha', h).value || hoy(), horas: num($('#bs-horas', h).value) || '', puesto: tipo() === 'torneo' ? $('#bs-puesto', h).value.trim() : '', inscritos: tipo() === 'torneo' ? $('#bs-ins', h).value.trim() : '', notas: $('#bs-notas', h).value.trim() };
    if (!d.invertido && !d.cobro) return aviso('Pon lo que invertiste o lo que sacaste');
    if (d.moneda !== 'EUR' && !(d.cambio > 0)) return aviso('Pon el cambio a € de ' + d.moneda);
    localStorage.setItem('poquer-br-tipo', d.tipo); if (d.lugar) localStorage.setItem('poquer-br-lugar', d.lugar); if (d.moneda !== 'EUR') localStorage.setItem('poquer-br-cambio:' + d.moneda, String(d.cambio).replace('.', ','));
    guardar([...leer().filter(x => x.id !== d.id), d]); h.cerrar(); aviso('Sesión guardada'); pintarBankroll();
  };
  const bo = $('#bs-borrar', h); if (bo) bo.onclick = () => { if (confirm('¿Borrar esta sesión?')) { guardar(leer().filter(x => x.id !== s.id)); h.cerrar(); pintarBankroll(); } };
}

// ---------------- Sesión en vivo ----------------
function empezarVivo() {
  const s = { tipo: localStorage.getItem('poquer-br-tipo') || 'cash', lugar: localStorage.getItem('poquer-br-lugar') || '', variante: 'NLH', limite: 'NL', ciegas: localStorage.getItem('poquer-br-ciegas') || '', moneda: 'EUR' };
  const h = hoja(`<h3>Empezar sesión en vivo</h3>
    <div class="chips-sel" id="bs-tipo"><button data-v="cash" class="${s.tipo === 'cash' ? 'on' : ''}">💵 Cash</button><button data-v="torneo" class="${s.tipo === 'torneo' ? 'on' : ''}">🏆 Torneo</button></div>
    ${camposComunes(s)}
    <label id="ev-l-inv">Buy-in<input id="ev-inv" inputmode="decimal" placeholder="Lo que pones al sentarte"></label>
    <button class="b-verde" id="ev-ok" style="padding:15px">▶ Empezar</button>`);
  h.querySelectorAll('#bs-tipo button').forEach(b => b.onclick = () => h.querySelectorAll('#bs-tipo button').forEach(x => x.classList.toggle('on', x === b)));
  enlazarComunes(h);
  $('#ev-ok', h).onclick = () => {
    const c = leerComunes(h), inv = num($('#ev-inv', h).value);
    if (c.moneda !== 'EUR' && !(c.cambio > 0)) return aviso('Pon el cambio a € de ' + c.moneda);
    const v = { ...c, tipo: h.querySelector('#bs-tipo .on')?.dataset.v || 'cash', inicio: Date.now(), pausas: [], invertido: inv, recompras: inv ? [{ t: Date.now(), importe: inv }] : [], stacks: inv && (h.querySelector('#bs-tipo .on')?.dataset.v !== 'torneo') ? [{ t: Date.now(), fichas: inv }] : [], gastos: [] };
    if (c.ciegas) localStorage.setItem('poquer-br-ciegas', c.ciegas); if (c.lugar) localStorage.setItem('poquer-br-lugar', c.lugar); localStorage.setItem('poquer-br-tipo', v.tipo);
    guardarVivo(v); h.cerrar(); pintarVivo();
  };
}

function pintarVivo() {
  pararReloj(); const v = leerVivo(); if (!v) return pintarBankroll();
  const pausa = D.enPausa(v), m = v.moneda || 'EUR', ult = v.stacks.length ? v.stacks[v.stacks.length - 1].fichas : null;
  const res = ult != null && v.tipo === 'cash' ? (ult - v.invertido) : null;
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista br-vivo">
    <div class="cab"><button class="ico b-plano" data-a="atras">‹</button><h1>${esc(v.lugar || (v.tipo === 'torneo' ? 'Torneo' : 'Cash'))}</h1><span style="width:42px"></span></div>
    <div class="panel br-crono ${pausa ? 'pausa' : ''}"><span class="sub">${pausa ? 'En pausa' : 'Jugando'} · ${esc([v.variante, v.ciegas, v.tipo === 'torneo' ? 'torneo' : ''].filter(Boolean).join(' · '))}</span><div class="br-t" id="bv-t">${hms(D.tiempoJugado(v))}</div>
      <button class="${pausa ? 'b-verde' : 'b-plano'}" data-a="pausa">${pausa ? '▶ Seguir' : '⏸ Pausa'}</button></div>
    <div class="br-stats">
      <div><span>${v.tipo === 'torneo' ? 'Entrada + recompras' : 'Invertido'}</span><b>${(+v.invertido).toLocaleString('es-ES')} ${esc(sim(m))}</b><small>${v.recompras.length > 1 ? v.recompras.length + ' veces' : ''}</small></div>
      <div><span>Fichas ahora</span><b>${ult == null ? '—' : ult.toLocaleString('es-ES')}</b><small class="${cls(res)}">${res == null ? '' : (res > 0 ? '+' : '') + res.toLocaleString('es-ES') + ' ' + esc(sim(m))}</small></div>
      <div><span>Gastos</span><b>${D.gastosDe(v).toLocaleString('es-ES')} ${esc(sim(m))}</b></div>
      <div><span>Apuntes de fichas</span><b>${v.stacks.length}</b></div>
    </div>
    <div class="panel"><b>Fichas</b>${graficoFichas(v.stacks, v.inicio) || '<p class="sub">Apunta tus fichas de vez en cuando y aquí verás cómo va la sesión.</p>'}</div>
    <div class="fila"><input id="bv-f" inputmode="numeric" placeholder="Fichas que tienes ahora"><button class="b-oro" data-a="stack" style="flex:0 0 auto">Apuntar</button></div>
    <div class="fila"><button class="b-plano" data-a="recompra">＋ ${v.tipo === 'torneo' ? 'Recompra' : 'Añadir fichas'}</button><button class="b-plano" data-a="gasto">🧾 Gasto</button></div>
    <button class="b-oro" data-a="fin" style="padding:15px;font-size:17px">■ Terminar sesión</button>
    <button class="b-plano b-chico" data-a="descartar">Descartar esta sesión</button></div>`;
  relojVivo = setInterval(() => { const t = $('#bv-t', raiz); if (t) t.textContent = hms(D.tiempoJugado(leerVivo())); }, 1000);
  const guarda = f => { const x = leerVivo(); f(x); guardarVivo(x); pintarVivo(); };
  raiz.querySelector('[data-a=atras]').onclick = () => pintarBankroll();
  raiz.querySelector('[data-a=pausa]').onclick = () => guarda(x => { if (D.enPausa(x)) x.pausas[x.pausas.length - 1].hasta = Date.now(); else x.pausas.push({ desde: Date.now() }); });
  raiz.querySelector('[data-a=stack]').onclick = () => { const f = num($('#bv-f', raiz).value); if (!(f >= 0) || $('#bv-f', raiz).value === '') return aviso('Pon tus fichas'); guarda(x => x.stacks.push({ t: Date.now(), fichas: f })); };
  raiz.querySelector('[data-a=recompra]').onclick = () => { const h = hoja(`<h3>${v.tipo === 'torneo' ? 'Recompra' : 'Añadir fichas'}</h3><label>Importe (${esc(sim(m))})<input id="r-i" inputmode="decimal"></label><button class="b-oro" id="r-ok">Añadir</button>`);
    $('#r-ok', h).onclick = () => { const i = num($('#r-i', h).value); if (!(i > 0)) return aviso('Pon el importe'); h.cerrar(); guarda(x => { x.invertido = (+x.invertido || 0) + i; x.recompras.push({ t: Date.now(), importe: i }); if (x.tipo === 'cash' && x.stacks.length) x.stacks.push({ t: Date.now(), fichas: x.stacks[x.stacks.length - 1].fichas + i }); }); }; };
  raiz.querySelector('[data-a=gasto]').onclick = () => { const h = hoja(`<h3>Gasto</h3><select id="g-t">${Object.entries(D.TIPOS_GASTO).map(([k, x]) => `<option value="${k}">${x}</option>`).join('')}</select><label>Importe (${esc(sim(m))})<input id="g-i" inputmode="decimal"></label><button class="b-oro" id="g-ok">Añadir</button>`);
    $('#g-ok', h).onclick = () => { const i = num($('#g-i', h).value); if (!(i > 0)) return aviso('Pon el importe'); h.cerrar(); guarda(x => x.gastos.push({ tipo: $('#g-t', h).value, importe: i })); }; };
  raiz.querySelector('[data-a=descartar]').onclick = () => { if (confirm('¿Descartar la sesión en vivo? No se guardará.')) { guardarVivo(null); pintarBankroll(); } };
  raiz.querySelector('[data-a=fin]').onclick = () => {
    const h = hoja(`<h3>Terminar sesión</h3><label>${v.tipo === 'torneo' ? 'Premio' : 'Te levantas con'} (${esc(sim(m))})<input id="t-c" inputmode="decimal" value="${v.tipo === 'cash' && ult != null ? ult : ''}" placeholder="${v.tipo === 'torneo' ? '0 si no cobraste' : ''}"></label>
      ${v.tipo === 'torneo' ? '<div class="fila"><label>Puesto<input id="t-p" inputmode="numeric"></label><label>Inscritos<input id="t-n" inputmode="numeric"></label></div>' : ''}
      <label>Notas<input id="t-no" maxlength="200"></label><button class="b-oro" id="t-ok">Guardar sesión</button>`);
    $('#t-ok', h).onclick = () => {
      const x = leerVivo(); const fin = Date.now(); if (D.enPausa(x)) x.pausas[x.pausas.length - 1].hasta = fin; x.fin = fin;
      const cobro = num($('#t-c', h).value);
      const st = x.stacks.slice(); if (x.tipo === 'cash' && $('#t-c', h).value !== '' && (!st.length || st[st.length - 1].fichas !== cobro)) st.push({ t: fin, fichas: cobro });
      const d = { id: nuevoId('b'), creada: Date.now(), fecha: new Date(x.inicio - new Date(x.inicio).getTimezoneOffset() * 6e4).toISOString().slice(0, 10), tipo: x.tipo, lugar: x.lugar, variante: x.variante, limite: x.limite, ciegas: x.ciegas, moneda: x.moneda, cambio: x.cambio,
        invertido: +x.invertido || 0, cobro, horas: Math.round(D.tiempoJugado(x, fin) / 36e3) / 100, puesto: x.tipo === 'torneo' ? ($('#t-p', h)?.value || '').trim() : '', inscritos: x.tipo === 'torneo' ? ($('#t-n', h)?.value || '').trim() : '',
        notas: $('#t-no', h).value.trim(), gastos: x.gastos, stacks: st, inicio: x.inicio, fin, pausas: x.pausas };
      if (!d.invertido && !d.cobro) return aviso('Pon lo que invertiste o con lo que te levantas');
      guardar([...leer(), d]); guardarVivo(null); h.cerrar(); aviso('Sesión guardada: ' + eurS(D.netoDe(d))); pintarBankroll();
    };
  };
}
