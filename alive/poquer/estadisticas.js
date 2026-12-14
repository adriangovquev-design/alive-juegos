// A'LIVE · Estadísticas de jugadores a partir de las manos del replayer (como Poker Bankroll: VPIP, PFR, 3bet).
// Por nombre de jugador. VPIP: pone dinero preflop por voluntad (call, bet, raise o all-in; las ciegas y el check de
// la BB no cuentan). PFR: sube preflop. 3bet: resube cuando hay exactamente una subida delante (sobre las veces que
// pudo hacerlo). Los bomb pots no cuentan (no hay preflop).
import * as M from './motor.js';
export function estadisticasJugadores(manos) {
  const est = new Map();
  const de = n => { if (!est.has(n)) est.set(n, { nombre: n, manos: 0, vpip: 0, pfr: 0, op3: 0, tres: 0 }); return est.get(n); };
  for (const m of manos) {
    if (!m || !Array.isArray(m.jugadores) || +m.bombPot > 0 || m.jugadores.length < 2) continue;
    let st; try { st = M.nuevaMesa(m); } catch { continue; }
    const nom = s => (m.jugadores.find(j => j.s === s) || {}).nombre || 'Asiento ' + (s + 1);
    const hizo = {}; let subidas = 0;
    for (const a of m.acciones || []) {
      if (st.fin || st.calle !== 'pre' || st.necesita !== 'accion') break;
      const s = st.turno; const antes = st.apuestaMax; const h = hizo[s] || (hizo[s] = { vpip: false, pfr: false, op3: false, tres: false });
      if (subidas === 1) h.op3 = true;
      if (M.aplicar(st, a)) break;
      const t = st.ultimo && st.ultimo.t;
      const sube = st.apuestaMax > antes;
      if (t === 'call' || sube) h.vpip = true;
      if (sube) { h.pfr = true; if (subidas === 1) h.tres = true; subidas++; }
    }
    for (const j of m.jugadores) {
      const x = de(j.nombre || 'Asiento ' + (j.s + 1)); const h = hizo[j.s] || {};
      x.manos++; if (h.vpip) x.vpip++; if (h.pfr) x.pfr++; if (h.op3) x.op3++; if (h.tres) x.tres++;
    }
    void nom;
  }
  return [...est.values()].map(x => ({ ...x, pVpip: x.manos ? x.vpip / x.manos : null, pPfr: x.manos ? x.pfr / x.manos : null, p3bet: x.op3 ? x.tres / x.op3 : null })).sort((a, b) => b.manos - a.manos || a.nombre.localeCompare(b.nombre));
}
