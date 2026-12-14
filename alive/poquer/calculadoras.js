// A'LIVE · Calculadoras: equity entre manos (con board) e ICM para mesas finales de torneo.
import * as M from './motor.js';
import { num, mejorLibre, mejorOmaha } from './evaluador.js';
import { htmlCarta, esc, aviso, elegirCartas } from './mesa.js';
const $ = (s, r = document) => r.querySelector(s);
let raiz, volverA, pestana = 'equity';
const eq = { manos: [[], []], board: [] };
const icm = { stacks: '30000, 22000, 15000, 9000, 4000', premios: '500, 300, 200' };

export function iniciarCalculadoras(el) { raiz = el; }

// Equity de Hold'em u Omaha (4, 5 o 6 cartas). Exacta si quedan pocas cartas por salir; si no, Monte Carlo.
// null en una mano = mano al azar. cartasMano: 2 (Hold'em) o 4/5/6 (Omaha: exactamente 2 propias + 3 del board).
export function equityAvanzada(manos, board, veces = 20000, cartasMano = 2) {
  const omaha = cartasMano > 2, k = cartasMano;
  const completa = m => m && m.length === k;
  const fijas = manos.filter(completa);
  const usadas = new Set([...board, ...fijas.flat()]);
  const resto = M.MAZO.filter(c => !usadas.has(c)).map(num);
  const faltan = 5 - board.length, azar = manos.some(m => !completa(m));
  const bN = board.map(num), mN = manos.map(m => completa(m) ? m.map(num) : null);
  const gana = manos.map(() => 0), empate = manos.map(() => 0), parte = manos.map(() => 0); let total = 0;
  const v = new Array(manos.length);
  const evalua = (hs, b) => {
    let top = -1, q = 0;
    for (let i = 0; i < hs.length; i++) { v[i] = omaha ? mejorOmaha(hs[i], b) : mejorLibre(hs[i].concat(b)); if (v[i] > top) { top = v[i]; q = 1; } else if (v[i] === top) q++; }
    for (let i = 0; i < hs.length; i++) if (v[i] === top) { if (q === 1) gana[i]++; else { empate[i]++; parte[i] += 1 / q; } }
    total++;
  };
  const res = exacta => ({ gana: gana.map(x => x / total), empate: empate.map(x => x / total), equity: gana.map((x, i) => (x + parte[i]) / total), exacta, n: total });
  if (!azar && faltan <= 2) {
    if (faltan === 0) evalua(mN, bN);
    else if (faltan === 1) for (const c of resto) evalua(mN, bN.concat(c));
    else for (let a = 0; a < resto.length; a++) for (let b = a + 1; b < resto.length; b++) evalua(mN, bN.concat(resto[a], resto[b]));
    return res(true);
  }
  const r = resto.slice();
  for (let t = 0; t < veces; t++) {
    let i = 0; const saca = () => { const j = i + Math.floor(Math.random() * (r.length - i)); const x = r[j]; r[j] = r[i]; r[i] = x; return r[i++]; };
    const hs = mN.map(m => m || Array.from({ length: k }, saca));
    const b = bN.slice(); while (b.length < 5) b.push(saca());
    evalua(hs, b);
  }
  return res(false);
}

// ICM (Malmuth-Harville): valor en premios de cada stack.
export function calcularICM(stacks, premios) {
  const n = stacks.length; if (n > 10) throw new Error('Máximo 10 jugadores');
  const memo = new Map();
  const E = mask => {
    if (memo.has(mask)) return memo.get(mask);
    const vivos = []; for (let i = 0; i < n; i++) if (mask & (1 << i)) vivos.push(i);
    const puesto = n - vivos.length, res = new Array(n).fill(0);
    if (puesto >= premios.length || !vivos.length) { memo.set(mask, res); return res; }
    const S = vivos.reduce((a, i) => a + stacks[i], 0);
    for (const j of vivos) {
      const p = S ? stacks[j] / S : 1 / vivos.length; if (!p) continue;
      res[j] += p * premios[puesto];
      const sub = E(mask & ~(1 << j)); for (let i = 0; i < n; i++) res[i] += p * sub[i];
    }
    memo.set(mask, res); return res;
  };
  return E((1 << n) - 1);
}

// Pacto Chip-Chop: todos se aseguran el premio más bajo que queda; el resto del bote se reparte según las fichas.
export function chipChop(stacks, premios) {
  const n = stacks.length, p = premios.slice(0, n).concat(new Array(Math.max(0, n - premios.length)).fill(0)).sort((a, b) => b - a);
  const bote = p.reduce((a, b) => a + b, 0), minimo = p[n - 1], fichas = stacks.reduce((a, b) => a + b, 0);
  return stacks.map(s => minimo + (bote - minimo * n) * (fichas ? s / fichas : 1 / n));
}

// Premios de un torneo: bote = jugadores × entrada × (1 − comisión). Reparto con pesos 1/i^a; «a» se ajusta para que
// el primero se lleve el % pedido. Se redondea a la unidad elegida y lo que sobra va al primero. Es un modelo editable.
export function calcularPremios({ jugadores, entrada, comision = 0, pagados, primero = 25, redondeo = 1 }) {
  const bote = jugadores * entrada * (1 - comision / 100);
  pagados = Math.max(1, Math.min(Math.round(pagados), jugadores));
  if (pagados === 1) return { bote, premios: [bote] };
  const reparto = a => { const w = Array.from({ length: pagados }, (_, i) => 1 / (i + 1) ** a); const s = w.reduce((x, y) => x + y, 0); return w.map(x => x / s); };
  let lo = 0, hi = 6; const obj = Math.min(99, Math.max(100 / pagados + 0.01, primero)) / 100;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (reparto(m)[0] < obj) lo = m; else hi = m; }
  const f = reparto((lo + hi) / 2);
  const premios = f.map(x => Math.floor(bote * x / redondeo) * redondeo);
  // Lo que sobra al redondear: de unidad en unidad desde el primero hacia abajo; el pico final, al primero.
  let sobra = bote - premios.reduce((a, b) => a + b, 0);
  for (let i = 0; sobra >= redondeo - 1e-9 && i < pagados * 50; i++) { const j = i % pagados; if (j && premios[j] + redondeo > premios[j - 1]) continue; premios[j] += redondeo; sobra -= redondeo; }
  premios[0] += Math.round(sobra * 100) / 100;
  return { bote, premios };
}

// Varianza: ganancia esperada y bandas de confianza tras N manos (winrate y desviación en bb/100), probabilidad de
// ir en pérdidas y riesgo de arruinarse con un bankroll dado (fórmula clásica e^(−2·wr·B/σ²), en unidades de 100 manos).
const fi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
export function calcularVarianza({ winrate, desviacion, manos, bankroll = 0 }) {
  const u = manos / 100, media = winrate * u, sd = desviacion * Math.sqrt(u);
  return { media, sd, i70: [media - 1.036 * sd, media + 1.036 * sd], i95: [media - 1.96 * sd, media + 1.96 * sd],
    pPerder: sd ? fi(-media / sd) : media < 0 ? 1 : 0,
    ruina: bankroll > 0 ? (winrate <= 0 ? 1 : Math.exp(-2 * winrate * bankroll / (desviacion * desviacion))) : null };
}

// Rake (Adrián 14-dic 15:55): cuánto se lleva la sala. Por mano (porcentaje del bote con tope y «sin flop no hay rake»)
// y en el tiempo (manos por hora, horas al mes), en dinero y en bb/100. Sin datos inventados de ninguna sala: todo editable.
export function calcularRake({ bote, porcentaje, tope = 0, sinFlop = false, hayFlop = true }) {
  if (sinFlop && !hayFlop) return 0;
  const r = bote * porcentaje / 100;
  return tope > 0 ? Math.min(r, tope) : r;
}
export function calcularRakeTiempo({ boteMedio, porcentaje, tope = 0, pctConFlop = 100, sinFlop = true, manosHora, horasMes, bb, jugadores = 1 }) {
  const conFlop = sinFlop ? pctConFlop / 100 : 1;
  const porMano = calcularRake({ bote: boteMedio, porcentaje, tope }) * conFlop;          // media por mano jugada en la mesa
  const porHora = porMano * manosHora, porMes = porHora * horasMes;
  const tuyo = jugadores > 0 ? 1 / jugadores : 1;                                          // parte que pagas tú (a partes iguales)
  return { porMano, porHora, porMes, tuyoHora: porHora * tuyo, tuyoMes: porMes * tuyo, bb100: bb > 0 ? porMano * 100 / bb : null, bb100Tuyo: bb > 0 ? porMano * 100 / bb * tuyo : null };
}
const rk = { bote: 400, porcentaje: 5, tope: 0, sinFlop: true, hayFlop: true, boteMedio: 300, pctConFlop: 60, manosHora: 60, horasMes: 40, bb: 20, jugadores: 8, rakeback: 0 };

const VARIANTES = [[2, "Hold'em"], [4, 'Omaha 4'], [5, 'Omaha 5'], [6, 'Omaha 6']];
const pr = { jugadores: 50, entrada: 30, comision: 10, pagados: 7, primero: 30, redondeo: 5 };
const va = { winrate: 5, desviacion: 90, manos: 50000, bankroll: 3000 };
const pc = x => (x * 100).toFixed(1).replace('.', ',') + ' %';
const eurs = x => Math.round(x).toLocaleString('es-ES') + ' €';

export function pintarCalculadoras(volver) {
  volverA = volver;
  scrollTo(0, 0); raiz.innerHTML = `<div class="vista">
    <div class="cab"><button class="ico b-plano" data-a="volver">‹</button><h1>Calculadoras</h1><span style="width:42px"></span></div>
    <div class="seg seg-calc"><button data-p="equity">Equity</button><button data-p="icm">ICM y pacto</button><button data-p="premios">Premios</button><button data-p="varianza">Varianza</button><button data-p="rake">Rake</button></div>
    <div id="calc"></div></div>`;
  raiz.querySelectorAll('[data-p]').forEach(b => { b.classList.toggle('on', b.dataset.p === pestana); b.onclick = () => { pestana = b.dataset.p; pintarCalculadoras(volverA); }; });
  raiz.querySelector('[data-a=volver]').onclick = () => volverA();
  ({ equity: pintaEquity, icm: pintaICM, premios: pintaPremios, varianza: pintaVarianza, rake: pintaRake })[pestana]();
}

const usadas = salvo => [...eq.board, ...eq.manos.filter(m => m !== salvo).flat()].filter(Boolean);
function pintaEquity() {
  const c = $('#calc', raiz); const k = eq.k || 2;
  c.innerHTML = `<div class="seg seg-var">${VARIANTES.map(([n, t]) => `<button data-k="${n}" class="${n === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="panel"><b>Manos</b><div class="cal-manos">${eq.manos.map((m, i) => `<div class="cal-mano"><button class="cal-cartas ${k > 2 ? 'omaha' : ''}" data-m="${i}">${m.length ? m.map(x => htmlCarta(x)).join('') : '<span class="cal-azar">🎲 Al azar</span>'}</button><span class="cal-pct" id="pc-${i}"></span>${eq.manos.length > 2 ? `<button class="b-plano b-chico" data-q="${i}">✕</button>` : ''}</div>`).join('')}</div>
      ${eq.manos.length < 6 ? '<button class="b-plano b-chico" data-a="mas">＋ Añadir mano</button>' : ''}</div>
    <div class="panel"><b>Board</b><button class="cal-cartas cal-board" data-a="board" aria-label="Board">${[0, 1, 2, 3, 4].map(i => htmlCarta(eq.board[i] || null)).join('')}</button></div>
    <button class="b-oro" data-a="calc" style="padding:15px">Calcular</button><p class="sub" id="cal-nota" style="text-align:center">${k > 2 ? 'Omaha: cada mano usa exactamente 2 de sus cartas y 3 del board.' : ''}</p>`;
  c.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { if (+b.dataset.k === k) return; eq.k = +b.dataset.k; eq.manos = eq.manos.map(() => []); pintaEquity(); });
  c.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => { const i = +b.dataset.m; const r = await elegirCartas({ titulo: 'Mano ' + (i + 1) + ` (${k} cartas)`, cuantas: k, usadas: usadas(eq.manos[i]), actuales: eq.manos[i], permitirVacio: true, validos: [0, k] }); if (r) { if (r.length && r.length !== k) return aviso(`Cada mano lleva ${k} cartas`); eq.manos[i] = r; pintaEquity(); } });
  c.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { eq.manos.splice(+b.dataset.q, 1); pintaEquity(); });
  const mas = c.querySelector('[data-a=mas]'); if (mas) mas.onclick = () => { eq.manos.push([]); pintaEquity(); };
  c.querySelector('[data-a=board]').onclick = async () => { const r = await elegirCartas({ titulo: 'Board (0, 3, 4 o 5 cartas)', cuantas: 5, usadas: [...eq.manos.flat()], actuales: eq.board, permitirVacio: true, validos: [0, 3, 4, 5] }); if (r) { if (r.length && r.length < 3) return aviso('El board lleva 3, 4 o 5 cartas'); eq.board = r; pintaEquity(); } };
  c.querySelector('[data-a=calc]').onclick = () => {
    if (!eq.manos.some(m => m.length === k)) return aviso('Pon al menos una mano');
    $('#cal-nota', c).textContent = 'Calculando…';
    setTimeout(() => {
      const t0 = performance.now(); const r = equityAvanzada(eq.manos.map(m => m.length === k ? m : null), eq.board, ({ 2: 15000, 4: 12000, 5: 8000, 6: 5000 })[k], k);
      eq.manos.forEach((m, i) => { const g = r.equity[i]; $('#pc-' + i, c).innerHTML = `<b>${pc(g)}</b><small>equity · gana ${pc(r.gana[i])} · empata ${pc(r.empate[i])}</small><i style="width:${g * 100}%"></i>`; });
      $('#cal-nota', c).textContent = (r.exacta ? 'Cálculo exacto' : 'Simulación de ' + r.n.toLocaleString('es-ES') + ' manos (±' + (k > 4 ? '1' : '0,5') + ' %)') + ' · ' + Math.round(performance.now() - t0) + ' ms';
    }, 30);
  };
}

const lee = t => String(t).split(/[;,\s]+/).map(x => +x.replace(/\./g, '').replace(',', '.')).filter(x => x >= 0 && Number.isFinite(x) && String(x) !== '');
function pintaICM() {
  const c = $('#calc', raiz);
  c.innerHTML = `<div class="panel"><b>Mesa final</b>
      <label>Stacks (separados por comas)<input id="icm-s" inputmode="numeric" value="${esc(icm.stacks)}"></label>
      <label>Premios que quedan por puesto (€)<input id="icm-p" inputmode="decimal" value="${esc(icm.premios)}"></label>
      <button class="b-oro" data-a="icm">Calcular reparto</button></div>
    <div class="panel" id="icm-res" hidden></div>
    <p class="sub">ICM: valor de cada stack en premios (sirve para burbujas, mesas finales y pactos). Chip-Chop: todos se aseguran el premio más bajo y el resto se reparte según las fichas. Son modelos: no cuentan la habilidad ni las posiciones.</p>`;
  c.querySelector('[data-a=icm]').onclick = () => {
    icm.stacks = $('#icm-s', c).value; icm.premios = $('#icm-p', c).value;
    const s = lee(icm.stacks).filter(x => x > 0), p = lee(icm.premios).sort((a, b) => b - a);
    if (s.length < 2) return aviso('Pon al menos dos stacks'); if (s.length > 10) return aviso('Máximo 10 jugadores'); if (!p.length) return aviso('Pon los premios');
    const v = calcularICM(s, p), cc = chipChop(s, p), bote = p.slice(0, s.length).reduce((a, b) => a + b, 0), fichas = s.reduce((a, b) => a + b, 0);
    const r = $('#icm-res', c); r.hidden = false;
    r.innerHTML = `<div class="icm-tabla icm-5"><span>Jug.</span><span>Fichas</span><span>%</span><span>ICM</span><span>Chip-Chop</span>${s.map((x, i) => `<b>${i + 1}</b><span>${x.toLocaleString('es-ES')}</span><span>${pc(x / fichas)}</span><b class="mas">${eurs(v[i])}</b><b>${eurs(cc[i])}</b>`).join('')}</div><small class="sub">Premios en juego: ${bote.toLocaleString('es-ES')} €</small>`;
  };
}

function pintaPremios() {
  const c = $('#calc', raiz);
  c.innerHTML = `<div class="panel"><b>Torneo</b>
      <div class="fila"><label>Jugadores<input id="pr-j" inputmode="numeric" value="${pr.jugadores}"></label><label>Entrada (€)<input id="pr-e" inputmode="decimal" value="${pr.entrada}"></label></div>
      <div class="fila"><label>Comisión (%)<input id="pr-c" inputmode="decimal" value="${pr.comision}"></label><label>Cobran<input id="pr-p" inputmode="numeric" value="${pr.pagados}"></label></div>
      <div class="fila"><label>% para el 1.º<input id="pr-1" inputmode="decimal" value="${pr.primero}"></label><label>Redondear a (€)<input id="pr-r" inputmode="numeric" value="${pr.redondeo}"></label></div>
      <button class="b-oro" data-a="pr">Calcular premios</button></div>
    <div class="panel" id="pr-res" hidden></div>
    <p class="sub">Reparto decreciente: el primero se lleva el % que pongas y el resto baja de forma suave. Lo que sobra al redondear va al primero.</p>`;
  c.querySelector('[data-a=pr]').onclick = () => {
    const n = id => +String($(id, c).value).replace(',', '.');
    Object.assign(pr, { jugadores: n('#pr-j'), entrada: n('#pr-e'), comision: n('#pr-c'), pagados: n('#pr-p'), primero: n('#pr-1'), redondeo: n('#pr-r') || 1 });
    if (!(pr.jugadores >= 2 && pr.entrada > 0 && pr.pagados >= 1 && pr.comision >= 0 && pr.comision < 100)) return aviso('Revisa los datos');
    const r = calcularPremios(pr); const d = $('#pr-res', c); d.hidden = false;
    d.innerHTML = `<div class="br-neto">Bote: <b>${eurs(r.bote)}</b></div><div class="icm-tabla icm-3"><span>Puesto</span><span>Premio</span><span>% bote</span>${r.premios.map((x, i) => `<b>${i + 1}.º</b><b class="mas">${x.toLocaleString('es-ES')} €</b><span>${pc(x / r.bote)}</span>`).join('')}</div>`;
  };
}

function pintaVarianza() {
  const c = $('#calc', raiz);
  c.innerHTML = `<div class="panel"><b>Tu juego</b>
      <div class="fila"><label>Winrate (bb/100)<input id="va-w" inputmode="decimal" value="${va.winrate}"></label><label>Desviación (bb/100)<input id="va-s" inputmode="decimal" value="${va.desviacion}"></label></div>
      <div class="fila"><label>Manos<input id="va-n" inputmode="numeric" value="${va.manos}"></label><label>Bankroll (bb)<input id="va-b" inputmode="numeric" value="${va.bankroll}"></label></div>
      <button class="b-oro" data-a="va">Calcular</button></div>
    <div class="panel" id="va-res" hidden></div>
    <p class="sub">La desviación típica en cash NLH suele estar entre 70 y 110 bb/100 (más alta cuanto más agresivo y en mesas cortas); tu tracker la da. Es estadística: el futuro no tiene por qué parecerse.</p>`;
  c.querySelector('[data-a=va]').onclick = () => {
    const n = id => +String($(id, c).value).replace(/\./g, '').replace(',', '.');
    Object.assign(va, { winrate: n('#va-w'), desviacion: n('#va-s'), manos: n('#va-n'), bankroll: n('#va-b') });
    if (!(va.desviacion > 0 && va.manos > 0)) return aviso('Pon la desviación y las manos');
    const r = calcularVarianza(va); const d = $('#va-res', c); d.hidden = false;
    const bb = x => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x)).toLocaleString('es-ES') + ' bb';
    // gráfico: esperado y bandas 70 % y 95 % a lo largo de las manos, más 5 caminos simulados
    const W = 320, H = 150, P = 24, pasos = 60, xs = i => P + i / pasos * (W - P - 4);
    const banda = z => Array.from({ length: pasos + 1 }, (_, i) => { const u = va.manos * i / pasos / 100; return [va.winrate * u + z * va.desviacion * Math.sqrt(u)]; }).map(v => v[0]);
    const caminos = Array.from({ length: 5 }, () => { let a = 0; return [0, ...Array.from({ length: pasos }, () => { const u = va.manos / pasos / 100; const g = Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(2 * Math.PI * Math.random()); return (a += va.winrate * u + g * va.desviacion * Math.sqrt(u)); })]; });
    const todo = [...banda(1.96), ...banda(-1.96), ...caminos.flat(), 0]; const mn = Math.min(...todo), mx = Math.max(...todo);
    const ys = v => 4 + (mx - v) / ((mx - mn) || 1) * (H - 8);
    const linea = arr => arr.map((v, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`).join('');
    const area = (a, b) => linea(a) + b.slice().reverse().map((v, i) => `L${xs(pasos - i).toFixed(1)},${ys(v).toFixed(1)}`).join('') + 'Z';
    d.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="va-graf"><path d="${area(banda(1.96), banda(-1.96))}" fill="rgba(124,92,255,.14)"/><path d="${area(banda(1.036), banda(-1.036))}" fill="rgba(124,92,255,.22)"/>
      <line x1="${P}" x2="${W - 4}" y1="${ys(0)}" y2="${ys(0)}" stroke="rgba(255,255,255,.2)" stroke-dasharray="3 3"/>
      ${caminos.map((cm, j) => `<path d="${linea(cm)}" fill="none" stroke="hsl(${40 + j * 50} 80% 65% / .75)" stroke-width="1.2"/>`).join('')}
      <path d="${linea(banda(0))}" fill="none" stroke="var(--gold)" stroke-width="2"/></svg>
      <div class="va-datos"><div><span>Esperado</span><b class="${r.media >= 0 ? 'mas' : 'menos'}">${bb(r.media)}</b></div><div><span>70 % de las veces</span><b>${bb(r.i70[0])} a ${bb(r.i70[1])}</b></div>
      <div><span>95 % de las veces</span><b>${bb(r.i95[0])} a ${bb(r.i95[1])}</b></div><div><span>Acabar perdiendo</span><b>${pc(r.pPerder)}</b></div>
      ${r.ruina !== null ? `<div><span>Riesgo de arruinarte con ${Math.round(va.bankroll).toLocaleString('es-ES')} bb</span><b class="${r.ruina > 0.05 ? 'menos' : 'mas'}">${pc(r.ruina)}</b></div>` : ''}</div>
      <small class="sub">Líneas finas: 5 recorridos posibles al azar. Zona oscura: 70 %; clara: 95 %.</small>`;
  };
}

function pintaRake() {
  const c = $('#calc', raiz);
  const ch = (id, on) => `<label class="cal-check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> `;
  c.innerHTML = `<div class="panel"><b>Una mano</b>
      <div class="fila"><label>Bote<input id="rk-b" inputmode="decimal" value="${rk.bote}"></label><label>Rake (%)<input id="rk-p" inputmode="decimal" value="${rk.porcentaje}"></label><label>Tope (0 = sin tope)<input id="rk-t" inputmode="decimal" value="${rk.tope}"></label></div>
      <div class="fila">${ch('rk-sf', rk.sinFlop)}Sin flop no hay rake</label>${ch('rk-hf', rk.hayFlop)}Hubo flop</label></div>
      <div class="panel" id="rk-mano"></div></div>
    <div class="panel"><b>En el tiempo</b>
      <div class="fila"><label>Bote medio<input id="rk-bm" inputmode="decimal" value="${rk.boteMedio}"></label><label>Manos con flop (%)<input id="rk-cf" inputmode="decimal" value="${rk.pctConFlop}"></label></div>
      <div class="fila"><label>Manos por hora<input id="rk-mh" inputmode="numeric" value="${rk.manosHora}"></label><label>Horas al mes<input id="rk-hm" inputmode="numeric" value="${rk.horasMes}"></label></div>
      <div class="fila"><label>Ciega grande (bb)<input id="rk-bb" inputmode="decimal" value="${rk.bb}"></label><label>Jugadores en la mesa<input id="rk-j" inputmode="numeric" value="${rk.jugadores}"></label><label>Rakeback (%)<input id="rk-rb" inputmode="decimal" value="${rk.rakeback}"></label></div>
      <button class="b-oro" data-a="rk">Calcular</button></div>
    <div class="panel" id="rk-res" hidden></div>
    <p class="sub">Pon el % y el tope de tu sala (cada sala y cada nivel tiene los suyos). «Tu parte» reparte el rake a partes iguales entre los de la mesa; quien más botes gana, más paga.</p>`;
  const n = id => +String($(id, c).value).replace(/\s/g, '').replace(',', '.') || 0;
  const dinero = x => (Math.round(x * 100) / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  const mano = () => {
    Object.assign(rk, { bote: n('#rk-b'), porcentaje: n('#rk-p'), tope: n('#rk-t'), sinFlop: $('#rk-sf', c).checked, hayFlop: $('#rk-hf', c).checked });
    const r = calcularRake(rk); const conTope = rk.tope > 0 && rk.bote * rk.porcentaje / 100 > rk.tope;
    $('#rk-mano', c).innerHTML = `<div class="va-datos"><div><span>Rake de esta mano</span><b class="menos">${dinero(r)}</b></div><div><span>Se queda el ganador</span><b class="mas">${dinero(rk.bote - r)}</b></div>
      <div><span>Rake real del bote</span><b>${rk.bote > 0 ? (r / rk.bote * 100).toFixed(1).replace('.', ',') + ' %' : '—'}</b></div>${conTope ? '<div><span>Aviso</span><b>ha llegado al tope</b></div>' : ''}</div>`;
  };
  c.querySelectorAll('#rk-b, #rk-p, #rk-t, #rk-sf, #rk-hf').forEach(x => x.oninput = mano); mano();
  c.querySelector('[data-a=rk]').onclick = () => {
    Object.assign(rk, { boteMedio: n('#rk-bm'), pctConFlop: Math.min(100, n('#rk-cf')), manosHora: n('#rk-mh'), horasMes: n('#rk-hm'), bb: n('#rk-bb'), jugadores: Math.max(1, Math.round(n('#rk-j'))), rakeback: Math.min(100, n('#rk-rb')) });
    if (!(rk.boteMedio > 0 && rk.manosHora > 0)) return aviso('Pon el bote medio y las manos por hora');
    const t = calcularRakeTiempo({ ...rk, sinFlop: rk.sinFlop }); const rb = 1 - rk.rakeback / 100; const d = $('#rk-res', c); d.hidden = false;
    d.innerHTML = `<div class="va-datos"><div><span>Rake por mano (media)</span><b>${dinero(t.porMano)}</b></div><div><span>La mesa paga por hora</span><b class="menos">${dinero(t.porHora)}</b></div>
      <div><span>La mesa paga al mes</span><b class="menos">${dinero(t.porMes)}</b></div><div><span>Tu parte por hora</span><b class="menos">${dinero(t.tuyoHora * rb)}</b></div>
      <div><span>Tu parte al mes</span><b class="menos">${dinero(t.tuyoMes * rb)}</b></div>${t.bb100 != null ? `<div><span>Rake de la mesa</span><b>${t.bb100.toFixed(1).replace('.', ',')} bb/100</b></div><div><span>Tu parte</span><b>${(t.bb100Tuyo * rb).toFixed(1).replace('.', ',')} bb/100</b></div>` : ''}
      ${rk.rakeback ? `<div><span>Te devuelven al mes (rakeback)</span><b class="mas">${dinero(t.tuyoMes * rk.rakeback / 100)}</b></div>` : ''}</div>`;
  };
}
