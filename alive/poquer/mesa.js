// A'LIVE · dibujo de la mesa (común al replayer y a la mesa online).
// vista = { asientos, abajo, boton, bote, board:[], unidad:'fichas'|'bb', bb, cartel,
//           jugadores:[{ s, nombre, stack, pos, cartas:[..]|'dorso'|null, apuesta, fold, allin, turno, accion, gana, heroe, mano, ganadoras:[...], eq }] }
export const PALO = { s: '♠', h: '♥', d: '♦', c: '♣' };
const ROJO = { h: 1, d: 1 };
export const verRango = r => r === 'T' ? '10' : r;

export function htmlCarta(c, extra = '') {
  if (c === 'dorso') return `<div class="carta dorso ${extra}"></div>`;
  if (!c) return `<div class="carta vacia ${extra}"></div>`;
  const r = c[0], p = c[1];
  return `<div class="carta ${ROJO[p] ? 'roja' : ''} ${p} ${extra}"><span class="r">${verRango(r)}</span><span class="p">${PALO[p]}</span></div>`;
}
export const esc = t => String(t ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
export function cifra(x, unidad, bb) {
  if (x == null) return '';
  if (unidad === 'bb' && bb > 0) { const v = x / bb; return (Math.round(v * 10) / 10).toLocaleString('es-ES') + ' BB'; }
  return Math.round(x).toLocaleString('es-ES');
}
export const colorAv = n => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 58% 46%)`; };
const COLORES_FICHA = ['#d64545', '#2f7bff', '#1a9a4b', '#111111', '#8a5cff', '#e6a21f'];

// Coloca N asientos en una elipse con «abajo» en el centro inferior.
function sitio(i, n, abajo, vertical) {
  const ang = Math.PI / 2 + ((i - abajo) * 2 * Math.PI) / n;
  const rx = vertical ? 40 : 44, ry = vertical ? 41 : 38;
  return { x: 50 + rx * Math.cos(ang), y: 50 + ry * Math.sin(ang) };
}

let previo = new WeakMap();
export function pintarMesa(caja, v) {
  const vertical = caja.clientWidth < 560 || caja.dataset.forma === 'vertical';
  caja.classList.toggle('vertical', vertical); caja.classList.toggle('horizontal', !vertical);
  const ant = previo.get(caja) || { board: 0, bote: null, cartas: {} };
  const n = v.asientos, u = v.unidad, bb = v.bb;
  let h = '<div class="tapete"></div>';
  // Centro: bote y board
  const boardHtml = [0, 1, 2, 3, 4].map(i => { const c = v.board[i]; const gana = v.ganadoras && c && v.ganadoras.includes(c); return c ? htmlCarta(c, (i >= ant.board ? 'nueva ' : '') + (gana ? 'gana' : v.ganadoras ? 'apagada' : '')).replace('class="carta', `style="animation-delay:${(i - ant.board) * 0.12}s" class="carta`) : htmlCarta(null); }).join('');
  // Segundo board (doble board o segunda vuelta del run it twice)
  const board2Html = v.board2 && v.board2.length ? `<div class="board board2">${[0, 1, 2, 3, 4].map(i => htmlCarta(v.board2[i] || null)).join('')}</div>` : '';
  h += `<div class="centro-mesa ${board2Html ? 'dos-boards' : ''}">${v.bote != null ? `<div class="bote ${ant.bote !== null && ant.bote !== v.bote ? 'pulso' : ''}">Bote: ${cifra(v.bote, u, bb)}</div>` : ''}<div class="board">${boardHtml}</div>${board2Html}</div>`;
  const ocupados = new Set(v.jugadores.map(j => j.s));
  for (let s = 0; s < n; s++) {
    const pt = sitio(s, n, v.abajo ?? 0, vertical);
    const j = v.jugadores.find(x => x.s === s);
    if (!j) { if (v.mostrarVacios) h += `<div class="asiento vacio" data-s="${s}" style="left:${pt.x}%;top:${pt.y}%"><div class="caja"><div class="n">＋ Asiento ${s + 1}</div></div></div>`; continue; }
    const cl = ['asiento', j.heroe ? 'heroe' : '', j.turno ? 'turno' : '', j.fold ? 'fold' : '', j.gana > 0 ? 'ganador' : ''].join(' ');
    let cartas = '';
    const k = v.nCartas || 2;
    if (j.cartas === 'dorso') cartas = htmlCarta('dorso').repeat(k);
    else if (Array.isArray(j.cartas)) {
      const clave = j.cartas.join(); const nueva = ant.cartas[s] !== clave;
      cartas = j.cartas.map(c => htmlCarta(c, (nueva ? 'nueva ' : '') + (v.ganadoras && j.gana > 0 && v.ganadoras.includes(c) ? 'gana' : ''))).join('');
    }
    const acc = j.accion ? `<div class="accion ${/fold/i.test(j.accion) ? 'fold' : /all/i.test(j.accion) ? 'allin' : /raise|bet|sube|apuesta/i.test(j.accion) ? 'sube' : /^(SB|BB|STR|ante)/i.test(j.accion) ? 'ciega' : ''}">${esc(j.accion)}</div>` : '';
    const gano = j.gana > 0 ? `<div class="gano">+${cifra(j.gana, u, bb)}</div>` : '';
    const mano = j.mano ? `<div class="mano-nombre">${esc(j.mano)}</div>` : '';
    const eq = j.eq != null ? `<div class="mano-nombre" style="color:var(--ice)">${Math.round(j.eq * 100)} %</div>` : '';
    h += `<div class="${cl}" data-s="${s}" style="left:${pt.x}%;top:${pt.y}%"><div class="manos ${k > 2 ? 'omaha o' + k : ''}">${cartas}</div><div class="caja">${j.pos ? `<span class="pos">${esc(j.pos)}</span>` : ''}<span class="av ${j.avatar ? 'emoji' : ''}" style="background:${colorAv(j.nombre || s)}">${j.avatar ? esc(j.avatar) : esc((j.nombre || '?').trim()[0] || '?').toUpperCase()}</span><span class="tx"><div class="n">${esc(j.nombre || 'Asiento ' + (s + 1))}</div><div class="s">${j.allin && !j.stack ? 'All-in' : cifra(j.stack, u, bb)}</div></span></div>${acc}${gano}${mano}${eq}</div>`;
    if (j.apuesta > 0) {
      const f = vertical ? 0.62 : 0.6; const bx = 50 + (pt.x - 50) * f, by = 49 + (pt.y - 50) * f * (vertical ? .92 : .82);
      const k = Math.min(3, 1 + Math.floor(Math.log10(Math.max(1, j.apuesta / (bb || 1)))));
      const fichas = Array.from({ length: k }, (_, i) => `<span class="ficha" style="--fc:${COLORES_FICHA[(s + i) % COLORES_FICHA.length]};margin-left:${i ? '-2.4cqmin' : 0}"></span>`).join('');
      h += `<div class="apuesta" style="left:${bx}%;top:${by}%"><span style="display:flex">${fichas}</span>${cifra(j.apuesta, u, bb)}</div>`;
    }
  }
  if (v.boton != null && ocupados.has(v.boton)) { const pt = sitio(v.boton, n, v.abajo ?? 0, vertical); const dx = pt.x - 50, dy = pt.y - 50, L = Math.hypot(dx, dy) || 1; const bx = 50 + dx * 0.66 - (dy / L) * (vertical ? 9 : 7), by = 50 + dy * 0.66 + (dx / L) * (vertical ? 6 : 9); h += `<div class="boton-d" style="left:${bx}%;top:${by}%">D</div>`; }
  // Al cobrar: las fichas del bote vuelan al ganador (solo la primera vez que se pinta ese final).
  const ganadores = v.jugadores.filter(j => j.gana > 0);
  const claveCobro = ganadores.map(j => j.s + ':' + j.gana).join();
  if (claveCobro && ant.cobro !== claveCobro) for (const j of ganadores) { const pt = sitio(j.s, n, v.abajo ?? 0, vertical); for (let k = 0; k < 5; k++) h += `<span class="ficha vuela" style="--x:${pt.x}%;--y:${pt.y}%;--fc:${COLORES_FICHA[k % COLORES_FICHA.length]};animation-delay:${k * 0.06}s"></span>`; }
  if (v.cartel) h += `<div class="cartel">${v.cartel}</div>`;
  caja.innerHTML = h;
  const cs = {}; v.jugadores.forEach(j => { if (Array.isArray(j.cartas)) cs[j.s] = j.cartas.join(); });
  previo.set(caja, { board: v.board.length, bote: v.bote, cartas: cs, cobro: claveCobro });
}
export function reiniciarAnimaciones(caja) { previo.delete(caja); }

// ---------- Hoja inferior genérica ----------
export function hoja(html, alCerrar) {
  const velo = document.createElement('div'); velo.className = 'velo';
  const h = document.createElement('div'); h.className = 'hoja'; h.innerHTML = html;
  const cerrar = () => { velo.remove(); h.remove(); alCerrar && alCerrar(); };
  velo.onclick = cerrar; document.body.append(velo, h);
  h.cerrar = () => { velo.remove(); h.remove(); };
  return h;
}
export function aviso(txt, ms = 2200) { const a = document.createElement('div'); a.className = 'aviso'; a.textContent = txt; document.body.append(a); setTimeout(() => a.remove(), ms); }

// Selector de cartas: devuelve una promesa con las cartas elegidas (o null si se cancela).
export function elegirCartas({ titulo, cuantas, usadas = [], actuales = [], permitirVacio = false, validos = null }) {
  return new Promise(ok => {
    let sel = actuales.filter(Boolean).slice(0, cuantas);
    const rangos = 'AKQJT98765432', palos = 'shdc';
    const h = hoja(`<h3>${esc(titulo)}</h3><div class="elegidas"></div><div class="selector">${[...palos].map(p => [...rangos].map(r => `<button data-c="${r + p}" class="${ROJO[p] ? 'roja' : ''} ${p}"><span>${verRango(r)}</span><span>${PALO[p]}</span></button>`).join('')).join('')}</div>
      <div class="fila"><button class="b-plano" data-x="borrar">Borrar</button>${permitirVacio ? '<button class="b-plano" data-x="nose">No se sabe</button>' : ''}<button class="b-oro" data-x="ok">Listo</button></div>`, () => ok(null));
    const pinta = () => {
      h.querySelector('.elegidas').innerHTML = Array.from({ length: cuantas }, (_, i) => htmlCarta(sel[i] || null)).join('');
      h.querySelectorAll('.selector button').forEach(b => { const c = b.dataset.c; b.classList.toggle('usada', usadas.includes(c) && !sel.includes(c)); b.classList.toggle('elegida', sel.includes(c)); });
      h.querySelector('[data-x=ok]').disabled = !(validos ? validos.includes(sel.length) : sel.length === cuantas);
    };
    h.querySelector('.selector').onclick = e => {
      const b = e.target.closest('button'); if (!b) return; const c = b.dataset.c;
      if (usadas.includes(c) && !sel.includes(c)) return;
      if (sel.includes(c)) sel = sel.filter(x => x !== c); else if (sel.length < cuantas) sel.push(c);
      pinta();
      if (sel.length === cuantas && cuantas <= 2) setTimeout(() => { if (sel.length === cuantas) { h.cerrar(); ok(sel); } }, 220);
    };
    h.querySelector('[data-x=borrar]').onclick = () => { sel = []; pinta(); };
    const nose = h.querySelector('[data-x=nose]'); if (nose) nose.onclick = () => { h.cerrar(); ok([]); };
    h.querySelector('[data-x=ok]').onclick = () => { h.cerrar(); ok(sel); };
    pinta();
  });
}
