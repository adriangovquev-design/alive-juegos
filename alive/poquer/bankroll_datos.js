// A'LIVE · Bankroll: cálculos (sin pantalla, con pruebas en pruebas/prueba_bankroll_poquer.mjs).
// Sesión: { id, creada, fecha 'AAAA-MM-DD', tipo 'cash'|'torneo', lugar, variante, limite, ciegas, moneda, cambio (a €),
//           invertido, cobro, horas, puesto, inscritos, notas, gastos:[{tipo, importe}], stacks:[{t, fichas}] }
// Todo importe de la sesión va en su moneda; los totales se dan en € multiplicando por «cambio».

export const VARIANTES = ['NLH', 'PLO', 'PLO5', 'PLO6', 'Otro'];
export const LIMITES = ['NL', 'PL', 'FL'];
export const TIPOS_GASTO = { hotel: '🏨 Hotel', propina: '💶 Propinas', comida: '🍽 Comida', viaje: '🚕 Viaje', otro: '🧾 Otro' };
export const MONEDAS = ['EUR', 'USD', 'GBP', 'MAD', 'CHF', 'CZK', 'MXN', 'ARS', 'COP', 'BRL', 'CAD', 'AUD', 'JPY', 'USDT', 'BTC'];
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const n = v => { const x = typeof v === 'number' ? v : +String(v ?? '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return Number.isFinite(x) ? x : 0; };
export const cambioDe = s => (s.moneda && s.moneda !== 'EUR' ? (n(s.cambio) > 0 ? n(s.cambio) : 1) : 1);
export const gastosDe = s => (Array.isArray(s.gastos) ? s.gastos.reduce((a, g) => a + n(g.importe), 0) : 0);
export const brutoDe = s => (n(s.cobro) - n(s.invertido)) * cambioDe(s);           // resultado en la mesa, en €
export const netoDe = s => brutoDe(s) - gastosDe(s) * cambioDe(s);                  // después de gastos, en €
export const horasDe = s => Math.max(0, n(s.horas));

export function filtrar(lista, f = {}, hoy = new Date()) {
  const y = String(hoy.getFullYear()), ym = hoy.toISOString().slice(0, 7);
  const hace = d => new Date(hoy.getTime() - d * 864e5).toISOString().slice(0, 10);
  return lista.filter(s =>
    (!f.tipo || f.tipo === 'todo' || s.tipo === f.tipo) &&
    (!f.periodo || f.periodo === 'todo' || (f.periodo === 'mes' ? s.fecha.startsWith(ym) : f.periodo === 'ano' ? s.fecha.startsWith(y) : f.periodo === '3m' ? s.fecha >= hace(91) : true)) &&
    (!f.lugar || s.lugar === f.lugar) && (!f.variante || s.variante === f.variante) && (!f.limite || s.limite === f.limite) &&
    (!f.ciegas || s.ciegas === f.ciegas) && (!f.moneda || (s.moneda || 'EUR') === f.moneda) &&
    (!(n(f.buyinMin) > 0) || (s.tipo === 'torneo' && n(s.invertido) * cambioDe(s) >= n(f.buyinMin))) &&
    (!(n(f.buyinMax) > 0) || (s.tipo === 'torneo' && n(s.invertido) * cambioDe(s) <= n(f.buyinMax))))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creada || 0) - (b.creada || 0));
}

export function resumen(l) {
  const total = l.reduce((a, s) => a + netoDe(s), 0), bruto = l.reduce((a, s) => a + brutoDe(s), 0);
  const horas = l.reduce((a, s) => a + horasDe(s), 0);
  const t = l.filter(s => s.tipo === 'torneo');
  const inv = t.reduce((a, s) => a + n(s.invertido) * cambioDe(s), 0), cob = t.reduce((a, s) => a + n(s.cobro) * cambioDe(s), 0);
  const c = l.filter(s => s.tipo === 'cash');
  return {
    n: l.length, total, bruto, gastos: bruto - total, horas, porHora: horas ? total / horas : null,
    positivas: l.length ? l.filter(s => netoDe(s) > 0).length / l.length : null,
    mejor: l.length ? Math.max(...l.map(netoDe)) : 0, peor: l.length ? Math.min(...l.map(netoDe)) : 0,
    cash: { n: c.length, neto: c.reduce((a, s) => a + netoDe(s), 0), horas: c.reduce((a, s) => a + horasDe(s), 0) },
    torneos: { n: t.length, invertido: inv, cobrado: cob, roi: inv ? (cob - inv) / inv : null, itm: t.length ? t.filter(s => n(s.cobro) > 0).length / t.length : null, mediaEntrada: t.length ? inv / t.length : null },
  };
}

// Desglose por lugar, ciegas, variante, día de la semana, mes o moneda.
export function desglose(l, campo) {
  const clave = s => campo === 'dia' ? DIAS[new Date(s.fecha + 'T12:00').getDay()] : campo === 'mes' ? s.fecha.slice(0, 7) : campo === 'moneda' ? (s.moneda || 'EUR') : (s[campo] || '—');
  const g = new Map();
  for (const s of l) { const k = clave(s); const x = g.get(k) || { clave: k, n: 0, horas: 0, neto: 0 }; x.n++; x.horas += horasDe(s); x.neto += netoDe(s); g.set(k, x); }
  return [...g.values()].map(x => ({ ...x, porHora: x.horas ? x.neto / x.horas : null })).sort((a, b) => b.neto - a.neto);
}

// Tendencia: últimos 3 meses frente a los 3 anteriores (horas, €/h, ROI, beneficio).
export function tendencia(l, hoy = new Date()) {
  const corte = d => new Date(hoy.getTime() - d * 864e5).toISOString().slice(0, 10);
  const a = l.filter(s => s.fecha >= corte(91)), b = l.filter(s => s.fecha >= corte(182) && s.fecha < corte(91));
  const r = x => { const z = resumen(x); return { horas: z.horas, porHora: z.porHora, roi: z.torneos.roi, beneficio: z.total, n: z.n }; };
  return { ahora: r(a), antes: r(b) };
}

// Sesión en vivo: tiempo jugado sin las pausas.
export function tiempoJugado(v, ahora = Date.now()) {
  if (!v) return 0;
  const fin = v.fin || ahora;
  const pausas = (v.pausas || []).reduce((a, p) => a + ((p.hasta || fin) - p.desde), 0);
  return Math.max(0, fin - v.inicio - pausas);
}
export const enPausa = v => !!(v && v.pausas && v.pausas.length && !v.pausas[v.pausas.length - 1].hasta);

// Importar CSV de otras apps o de la propia exportación. Reconoce columnas por nombre (es/en) y separador ; , o tab.
const COL = {
  fecha: /^(fecha|date|start|inicio|day|dia|día)/i, tipo: /^(tipo|type|game ?type|format)/i, lugar: /^(lugar|location|venue|casino|site|room|sala)/i,
  variante: /^(variante|variant|game$|juego|game ?name)/i, ciegas: /^(ciegas|blinds|stakes?|limit ?size)/i, limite: /^(l[ií]mite|limit$|bet ?type)/i,
  invertido: /^(invertido|buy.?in|buyin|cost|coste|entrada|inversi[oó]n)/i, cobro: /^(cobro|sacado|cash.?out|cashout|won|winnings?|premio|prize)/i,
  neto: /^(neto|profit|result|resultado|net|beneficio)/i, horas: /^(horas|hours|duration|duraci[oó]n|time)/i, puesto: /^(puesto|position|place|finish)/i,
  moneda: /^(moneda|currency)/i, notas: /^(notas|notes?|comment)/i, gastos: /^(gastos|expenses?)/i,
};
function partirCSV(txt) {
  txt = txt.replace(/^﻿/, '');
  const prim = txt.split(/\r?\n/)[0] || '';
  const sep = [';', '\t', ','].sort((a, b) => prim.split(b).length - prim.split(a).length)[0];
  const filas = []; let f = [''], q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"' && txt[i + 1] === '"') { f[f.length - 1] += '"'; i++; } else if (c === '"') q = false; else f[f.length - 1] += c; }
    else if (c === '"') q = true; else if (c === sep) f.push(''); else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; filas.push(f); f = ['']; } else f[f.length - 1] += c;
  }
  if (f.length > 1 || f[0] !== '') filas.push(f);
  return filas.filter(r => r.some(x => x.trim()));
}
const fechaISO = v => {
  v = String(v || '').trim(); let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const d = new Date(v); return isNaN(d) ? null : d.toISOString().slice(0, 10);
};
const horasCSV = v => { v = String(v || '').trim(); const m = v.match(/^(\d+):(\d{1,2})/); if (m) return +m[1] + +m[2] / 60; const x = n(v); return /min/i.test(v) ? x / 60 : x; };
export function importarCSV(txt) {
  const filas = partirCSV(txt); if (filas.length < 2) return { sesiones: [], avisos: ['El archivo no tiene filas'] };
  const cab = filas[0].map(h => h.trim()); const idx = {};
  for (const [k, re] of Object.entries(COL)) { const i = cab.findIndex(h => re.test(h)); if (i >= 0) idx[k] = i; }
  const avisos = [];
  if (idx.fecha === undefined) return { sesiones: [], avisos: ['No encuentro la columna de fecha'] };
  if (idx.invertido === undefined && idx.cobro === undefined && idx.neto === undefined) return { sesiones: [], avisos: ['No encuentro importes (invertido, cobro o neto)'] };
  const sesiones = []; let malas = 0;
  filas.slice(1).forEach((r, k) => {
    const v = c => (idx[c] !== undefined ? String(r[idx[c]] ?? '').trim() : '');
    const fecha = fechaISO(v('fecha')); if (!fecha) { malas++; return; }
    let invertido = n(v('invertido')), cobro = n(v('cobro'));
    if (idx.neto !== undefined && idx.cobro === undefined) { const ne = n(v('neto')); if (idx.invertido === undefined) { invertido = ne < 0 ? -ne : 0; cobro = ne > 0 ? ne : 0; } else cobro = invertido + ne; }
    const t = v('tipo').toLowerCase();
    const tipo = /torn|tour|mtt|sng|sit|spin/.test(t) ? 'torneo' : 'cash';
    const moneda = (v('moneda') || 'EUR').toUpperCase().slice(0, 4);
    sesiones.push({ id: 'i' + Date.now().toString(36) + k.toString(36) + Math.random().toString(36).slice(2, 5), creada: Date.now() + k, fecha, tipo,
      lugar: v('lugar').slice(0, 40), variante: v('variante').slice(0, 20), limite: v('limite').slice(0, 4), ciegas: v('ciegas').slice(0, 20),
      moneda, cambio: moneda === 'EUR' ? 1 : '', invertido, cobro, horas: horasCSV(v('horas')) || '', puesto: v('puesto').slice(0, 6), notas: v('notas').slice(0, 200),
      gastos: n(v('gastos')) ? [{ tipo: 'otro', importe: n(v('gastos')) }] : [], importada: true });
  });
  if (malas) avisos.push(malas + ' filas sin fecha válida se han saltado');
  const sinCambio = sesiones.filter(s => s.moneda !== 'EUR').length; if (sinCambio) avisos.push(sinCambio + ' sesiones en otra moneda: pon su cambio a € al revisarlas (mientras tanto cuentan 1:1)');
  return { sesiones, avisos };
}
// Huella para no importar dos veces la misma sesión.
export const huella = s => [s.fecha, s.tipo, s.lugar || '', Math.round(n(s.invertido) * 100), Math.round(n(s.cobro) * 100), Math.round(horasDe(s) * 60)].join('|');

export function exportarCSV(lista) {
  const cab = ['fecha', 'tipo', 'lugar', 'variante', 'limite', 'ciegas', 'moneda', 'cambio', 'invertido', 'cobro', 'gastos', 'neto_eur', 'horas', 'puesto', 'notas'];
  const filas = lista.slice().sort((p, q) => p.fecha.localeCompare(q.fecha)).map(s => [s.fecha, s.tipo, s.lugar, s.variante, s.limite, s.ciegas, s.moneda || 'EUR', cambioDe(s), n(s.invertido), n(s.cobro), gastosDe(s), Math.round(netoDe(s) * 100) / 100, horasDe(s) || '', s.puesto, s.notas]);
  return '﻿' + [cab, ...filas].map(f => f.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';')).join('\n');
}
