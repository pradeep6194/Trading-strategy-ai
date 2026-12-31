// ngpaper.js tests (PAPER ONLY): generalized intra engine == emapaper.simulateIntra on the Nifty fixture with Nifty settings,
// incremental stepping (minute by minute in chunks) == one pass, bucket/roll helpers, MCX session buckets from 09:00.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as E from './emapaper.js';
import * as N from './ngpaper.js';
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const FI = JSON.parse(gunzipSync(readFileSync(new URL('./test-emapaper-intra.json.gz', import.meta.url))));
const P = { ...N.NG, fast: [8, 9], slow: [20, 21], trend: 200, bb: 21, t0: 555 };
const ref = E.simulateIntra(FI.bars);
const S = { pos: null, usedL: false, usedS: false, lastMs: 0 }, T = N.step(FI.bars, P, S);
let same = 0; for (let i = 0; i < Math.min(T.length, ref.trades.length); i++) { const a = T[i], b = ref.trades[i];
  if (a.dr === b.dr && a.et === b.et && a.xt === b.xt && Math.abs(a.exit - b.exit) < 1e-6 && Math.abs(a.ep - b.ep) < 1e-6) same++; }
ok(T.length === ref.trades.length && same === T.length, `same trades as emapaper intra ${same}/${ref.trades.length} (ng ${T.length})`);
ok(!!S.pos === !!ref.open && (!S.pos || S.pos.et === ref.open.et), 'same open position at end');
// incremental: feed growing prefixes (like the live loop), must give the same trades
{ const S2 = { pos: null, usedL: false, usedS: false, lastMs: 0 }, out = [], n = FI.bars.length, cut = Math.floor(n * 0.6);
  out.push(...N.step(FI.bars.slice(0, cut), P, S2));
  for (let k = cut + 1; k <= Math.min(n, cut + 2000); k += 97) out.push(...N.step(FI.bars.slice(0, k), P, S2));
  out.push(...N.step(FI.bars, P, S2));
  // a prefix-run can only differ from the full run if a still-forming 15-min candle is re-used; here every minute is processed once with the bars up to it
  let s = 0; for (let i = 0; i < Math.min(out.length, T.length); i++) if (out[i].et === T[i].et && out[i].xt === T[i].xt && Math.abs(out[i].exit - T[i].exit) < 1e-6) s++;
  ok(out.length === T.length && s === T.length, `incremental stepping same trades ${s}/${T.length}`); }
// MCX 15-min buckets from 09:00, evening bars too
{ const d = (h, m) => Date.parse(`2027-01-04T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`);
  const B = N.agg([[d(9, 0), 1, 2, 0.5, 1.5], [d(9, 14), 1.5, 3, 1, 2], [d(9, 15), 2, 2, 2, 2], [d(23, 54), 5, 6, 4, 5]], 540);
  ok(B.length === 3 && B[0][0] === d(9, 0) && B[0][2] === 3 && B[1][0] === d(9, 15) && B[2][0] === d(23, 45), 'MCX buckets 09:00, 09:15, 23:45'); }
// front contract: roll 3 days before expiry
{ const L = [{ key: 'a', exp: '2027-01-25' }, { key: 'b', exp: '2027-02-23' }];
  ok(N.frontOf(L, '2027-01-21').key === 'a' && N.frontOf(L, '2027-01-22').key === 'b' && N.frontOf(L, '2027-02-21') === null, 'front contract rolls 3 days before expiry'); }
// money: rolls add Rs 950 each, gross from adjusted prices
{ const m = N.money({ dr: 1, ep: 300, exit: 310, rolls: 1 }); ok(m.gross === 12500 && m.cost === 1900 && m.net === 10600, 'money 1 lot NG with one roll'); }
if (fails) { console.error(fails + ' failed'); process.exit(1); } console.log('ngpaper tests ok');
