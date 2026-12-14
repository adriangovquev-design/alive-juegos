// A'LIVE: modo torneo (stack, ciegas que suben, BB ante). Sin opciones, todo igual que antes.
const test = require('node:test');
const assert = require('node:assert');
const texas = require('../games/texas');
const total = s => s.chips.reduce((a, b) => a + b, 0) + s.pot;
function partida(n, opciones, prev) {
  const s = texas.createState(); s._options = opciones || {};
  if (prev) texas.carryOver(prev, s, n);
  texas.initGame(s, n); return s;
}
function act(s, data) { const e = texas.handleMove(data, s, s.currentPlayer); assert.strictEqual(e, null, JSON.stringify(data)); }
function jugarHastaFin(s) { for (let k = 0; k < 200 && s.winner == null; k++) { const pide = s.currentBet - s.bets[s.currentPlayer]; act(s, { action: pide > 0 ? 'call' : 'check' }); } }

test('torneo: sin opciones se juega como siempre (1000 fichas, 10/20)', () => {
  const s = partida(3); assert.strictEqual(total(s), 3000); assert.strictEqual(s.pot, 30); assert.strictEqual(s.bbAmt, 20);
});

test('torneo: stack, ciega inicial y BB ante', () => {
  const s = partida(4, { stack: 20000, bb: 200, ante: true });
  assert.strictEqual(total(s), 80000);
  assert.strictEqual(s.sbAmt, 100); assert.strictEqual(s.bbAmt, 200); assert.strictEqual(s.pot, 100 + 200 + 200);
  assert.strictEqual(s.currentBet, 200); assert.strictEqual(s.chips[s.bigBlind], 20000 - 400);
  assert.strictEqual(texas.playerView(s, 0).bbAmt, 200);
});

test('torneo: las ciegas suben cada N manos y el mínimo de subida sigue a la BB', () => {
  let s = partida(3, { stack: 10000, bb: 100, subida: 2 });
  const vistos = [];
  for (let mano = 1; mano <= 7; mano++) {
    vistos.push(s.bbAmt);
    jugarHastaFin(s); assert.strictEqual(total(s), 30000);
    const n = texas.createState(); n._options = s._options; assert.ok(texas.carryOver(s, n, 3)); texas.initGame(n, 3); s = n;
  }
  assert.deepStrictEqual(vistos, [100, 100, 150, 150, 200, 200, 300]);
  assert.strictEqual(s.lastRaise, s.bbAmt);
});

test('torneo: el ante es dinero muerto y va al ganador del bote principal (no se devuelve a la BB)', () => {
  const s = partida(3, { stack: 1000, bb: 100, ante: true });
  // Botón/UTG sube, SB se retira, BB iguala; luego check hasta showdown
  act(s, { action: 'raise', amount: 300 }); act(s, { action: 'fold' }); act(s, { action: 'call' });
  jugarHastaFin(s);
  assert.strictEqual(total(s), 3000);
  const ganador = s.showdownWinners;
  const repartido = (s.sidePots || []).reduce((a, p) => a + p.amount, 0);
  assert.strictEqual(repartido, 300 + 300 + 50 + 100, 'bote = dos subidas + SB + ante');
  assert.ok(ganador.length >= 1);
});

test('torneo: opciones raras se ignoran (no rompen la mesa)', () => {
  const s = partida(2, { stack: -5, bb: 'x', subida: 9999, ante: 'quizá' });
  assert.strictEqual(total(s), 2000); assert.strictEqual(s.bbAmt, 20); assert.strictEqual(s.anteAmt, 0);
});

test('torneo: 300 manos al azar con ante y subidas conservan las fichas', () => {
  for (let k = 0; k < 300; k++) {
    const n = 2 + (k % 7); const s = partida(n, { stack: 500 + (k % 5) * 700, bb: 20 + (k % 3) * 40, subida: 1 + (k % 4), ante: k % 2 === 0 });
    const ini = total(s);
    for (let g = 0; g < 300 && s.winner == null; g++) {
      const i = s.currentPlayer, pide = s.currentBet - s.bets[i], x = Math.random();
      let d = x < 0.15 ? { action: 'fold' } : x < 0.6 ? { action: pide > 0 ? 'call' : 'check' } : x < 0.85 ? { action: 'raise', amount: s.currentBet + s.lastRaise + Math.floor(Math.random() * 200) } : { action: 'all_in' };
      let e = texas.handleMove(d, s, i); if (e) e = texas.handleMove({ action: pide > 0 ? 'call' : 'check' }, s, i); if (e) e = texas.handleMove({ action: 'all_in' }, s, i);
      assert.strictEqual(e, null); assert.strictEqual(total(s), ini);
    }
    assert.notStrictEqual(s.winner, null);
  }
});
