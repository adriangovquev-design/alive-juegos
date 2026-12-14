// A'LIVE · Evaluador rápido de 5 cartas (número entero comparable) y mejor mano de Omaha (exactamente 2 propias + 3
// del board). Lo usan las calculadoras; se comprueba contra motor.mejorMano en pruebas/prueba_calculadoras_poquer.mjs.
const RANGO = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
const PALO = { s: 0, h: 1, d: 2, c: 3 };
// Carta → entero: rango*4 + palo (rango 2..14)
export const num = c => RANGO[c[0]] * 4 + PALO[c[1]];
const B = 15; // base para los desempates
export function valor5(a, b, c, d, e) {
  const r = [a >> 2, b >> 2, c >> 2, d >> 2, e >> 2];
  const color = (a & 3) === (b & 3) && (a & 3) === (c & 3) && (a & 3) === (d & 3) && (a & 3) === (e & 3);
  // ordenar rangos de mayor a menor
  for (let i = 1; i < 5; i++) { const x = r[i]; let j = i - 1; while (j >= 0 && r[j] < x) { r[j + 1] = r[j]; j--; } r[j + 1] = x; }
  const unicos = r[0] !== r[1] && r[1] !== r[2] && r[2] !== r[3] && r[3] !== r[4];
  let escalera = 0;
  if (unicos) { if (r[0] - r[4] === 4) escalera = r[0]; else if (r[0] === 14 && r[1] === 5) escalera = 5; }
  if (escalera && color) return 8 * B ** 5 + escalera;
  // grupos: (cuántas, rango) ordenados por cuántas y rango
  const g = []; for (let i = 0; i < 5;) { let j = i; while (j < 5 && r[j] === r[i]) j++; g.push([j - i, r[i]]); i = j; }
  g.sort((x, y) => y[0] - x[0] || y[1] - x[1]);
  const k = (...v) => v.reduce((s, x) => s * B + x, 0);
  if (g[0][0] === 4) return 7 * B ** 5 + k(g[0][1], g[1][1]) * B ** 3;
  if (g[0][0] === 3 && g[1][0] === 2) return 6 * B ** 5 + k(g[0][1], g[1][1]) * B ** 3;
  if (color) return 5 * B ** 5 + k(...r);
  if (escalera) return 4 * B ** 5 + escalera;
  if (g[0][0] === 3) return 3 * B ** 5 + k(g[0][1], g[1][1], g[2][1]) * B ** 2;
  if (g[0][0] === 2 && g[1][0] === 2) return 2 * B ** 5 + k(g[0][1], g[1][1], g[2][1]) * B ** 2;
  if (g[0][0] === 2) return 1 * B ** 5 + k(g[0][1], g[1][1], g[2][1], g[3][1]) * B;
  return k(...r);
}
// Mejor de 5 entre n cartas (Hold'em): cualquier combinación.
export function mejorLibre(cs) {
  let m = -1; const n = cs.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) { const v = valor5(cs[a], cs[b], cs[c], cs[d], cs[e]); if (v > m) m = v; }
  return m;
}
// Omaha: exactamente 2 de la mano y 3 del board.
export function mejorOmaha(mano, board) {
  let m = -1; const h = mano.length, n = board.length;
  for (let i = 0; i < h; i++) for (let j = i + 1; j < h; j++) for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) { const v = valor5(mano[i], mano[j], board[a], board[b], board[c]); if (v > m) m = v; }
  return m;
}
