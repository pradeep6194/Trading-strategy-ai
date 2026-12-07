// Baskets: (1) random data par kuch validate na ho, (2) planted momentum edge pakda jaaye, (3) regime gate kaam kare.
import { rng, normInv } from './stats.js';
import { allSpecs, devPass, validate, span, basket, stats, regCheck } from './factors.js';
import { regimes, regimeCheck } from './regime.js';
const fail = m => { console.log('FAIL:', m); process.exit(1); };

// regimeCheck unit: teji mein +, mandi mein saaf -  => fail
{ const reg = Array(600).fill(null).map((_, i) => i < 300 ? 'bull' : 'bear'), R = rng(1);
  const items = reg.map((_, i) => ({ i, r: i < 300 ? 20 + (R() - 0.5) * 40 : -15 + (R() - 0.5) * 40 }));
  const c = regimeCheck(items, reg, 60); if (c.ok) fail('regime: mandi mein nuksaan ke bawajood pass');
  const c2 = regimeCheck(items.slice(0, 300), reg, 60); if (c2.ok) fail('regime: sirf ek regime dekha, phir bhi pass');
  const c3 = regimeCheck(items.map(x => ({ ...x, r: Math.abs(x.r) })), reg, 60); if (!c3.ok) fail('regime: dono mein positive, phir bhi fail');
  console.log('regime gate ok:', c.why); }
// regimes(): upar jaata market = bull, neeche = bear
{ const up = Array.from({ length: 400 }, (_, i) => 100 * 1.002 ** i), dn = Array.from({ length: 400 }, (_, i) => 100 * 0.998 ** i);
  if (regimes(up).at(-1) !== 'bull' || regimes(dn).at(-1) !== 'bear') fail('regimes() galat'); }

// Synthetic market: 10 saal, Nifty mein teji/mandi blocks, 120 stocks = beta*Nifty + idio + (edge>0 ho to) dheere badalta alpha.
function market(edge, seed, clus = 1) {
  const R = rng(seed), n = 2600, nst = 120, N = [10000], c = [];
  // clus > 1: mandi wale block mein volatility clus guna (asli market jaisa volatility clustering)
  const nr = []; for (let i = 1; i < n; i++) { const blk = Math.floor(i / 350) % 3, dr = [0.0009, -0.0007, 0.0001][blk]; nr.push(dr + (R() - 0.5) * 0.03 * (blk === 1 ? clus : 1)); N.push(N[i - 1] * (1 + nr[i - 1])); }
  for (let s = 0; s < nst; s++) {
    const a = [100], b = 0.7 + R() * 0.6; let alpha = 0;
    for (let i = 1; i < n; i++) { if (i % 120 === 1) alpha = (R() - 0.5) * 2 * edge / 252; a.push(a[i - 1] * (1 + b * nr[i - 1] + alpha + (R() - 0.5) * 0.05)); }
    c.push(a);
  }
  const cal = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2016, 0, 1) + i * 864e5).toISOString().slice(0, 10));
  return { cal, N, STK: { names: c.map((_, i) => 'S' + i), c, elig: null }, SEC: { names: [], c: [], elig: null } };
}
const specs = allSpecs().filter(s => s.type !== 'sector'), Z = Math.max(2, normInv(0.05 / 3));
function runAll(edge, seed) {
  const D = market(edge, seed), best = {};
  for (const sp of specs) { const r = devPass(D, sp); if (r.pass && (!best[sp.type] || r.S.t > best[sp.type].S.t)) best[sp.type] = { sp, S: r.S }; }
  const out = {}; for (const f in best) out[f] = validate(D, best[f].sp, Z, rng(5));
  return { D, best, out };
}
console.log(`Baskets: ${specs.length} stock specs, validation bar t ≥ ${Z.toFixed(1)}`);
for (const seed of [3, 4]) {
  const { out } = runAll(0, seed); const st = Object.fromEntries(Object.entries(out).map(([f, r]) => [f, r.stage]));
  console.log('  no edge, seed', seed, '->', JSON.stringify(st));
  if (Object.values(out).some(r => r.stage === 'cand')) fail('baskets: bina edge ke candidate bana');
}
{ const { out, D, best } = runAll(0.8, 9), r = out.mom;
  console.log('  momentum edge (alpha spread 80%/saal) ->', r ? `${r.stage} t ${r.S.t} excess ${r.S.annEx}%/saal DD ${r.S.dd}% ${r.reg ? 'regime ' + r.reg.value : ''}` : 'dev mein hi fail');
  if (!r || r.stage !== 'cand') fail('baskets: saaf momentum edge nahi pakda');
  for (const f of ['rmom', 'hi52']) { const q = out[f]; console.log(`  ${f} (same momentum edge) ->`, q ? `${q.stage} t ${q.S.t} excess ${q.S.annEx}%/saal DD ${q.S.dd}%` : 'dev mein fail'); }
  if (!out.rmom || out.rmom.stage !== 'cand') fail('baskets: risk-adjusted momentum ne saaf momentum edge nahi pakda');
  const { a0, lb } = span(D), S = stats(basket(D, best.mom.sp, a0, lb)); if (!(S.entries > 0)) fail('baskets: koi trade nahi'); }
// Volatility target: same momentum basket, vt=15 ka drawdown vt=0 se kam, aur vt=0 purane jaisa (exposure 100%)
{ const D = market(0.8, 9, 2.5), { a0, lb } = span(D), base = { type: 'mom', L: 126, skip: 0, K: 10, reb: 21, filt: 0 };
  const s0 = stats(basket(D, { ...base, vt: 0 }, a0, lb)), s15 = stats(basket(D, { ...base, vt: 15 }, a0, lb)), s0b = stats(basket(D, base, a0, lb));
  console.log(`  vol target: DD ${s0.dd}% (vt 0) -> ${s15.dd}% (vt 15, avg exposure ${s15.exposure}%) · return ${s0.ann}% -> ${s15.ann}%`);
  if (!(s15.dd < s0.dd)) fail('vol target ne DD kam nahi kiya');
  if (s0.ann !== s0b.ann || s0.exposure !== 100) fail('vt=0 purane basket jaisa nahi');
}
// Achaanak crash (COVID jaisa): shant market, phir ek quarter ke beech 25 din tez girawat + bahut volatility.
// Quarterly rebalance par bhi weekly exposure update se crash ke dauraan nuksaan kam hona chahiye (3 seeds ka average).
{ const crashLoss = (seed, vt) => {
    const R = rng(seed), n = 1400, nst = 60, N = [10000], c = [], crash = 1003; // 1003: rebalance (63) ke beech
    const nr = []; for (let i = 1; i < n; i++) { const inC = i >= crash && i < crash + 25; nr.push((inC ? -0.012 : 0.0004) + (R() - 0.5) * (inC ? 0.12 : 0.025)); N.push(N[i - 1] * (1 + nr[i - 1])); }
    for (let s2 = 0; s2 < nst; s2++) { const a = [100], b = 0.8 + R() * 0.4; for (let i = 1; i < n; i++) a.push(a[i - 1] * (1 + b * nr[i - 1] + (R() - 0.5) * 0.03)); c.push(a); }
    const cal = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2016, 0, 1) + i * 864e5).toISOString().slice(0, 10));
    const D = { cal, N, STK: { names: c.map((_, i) => 'S' + i), c, elig: null }, SEC: { names: [], c: [], elig: null } };
    const B = basket(D, { type: 'mom', L: 126, skip: 0, K: 10, reb: 63, filt: 0, vt }, 300, n); let eq = 1;
    B.idx.forEach((k, j) => { if (k >= crash && k < crash + 25) eq *= 1 + B.ret[j]; });
    return (1 - eq) * 100;
  };
  const avg = vt => [31, 7, 99].reduce((s, sd) => s + crashLoss(sd, vt), 0) / 3, l0 = avg(0), l20 = avg(20);
  console.log(`  achaanak crash (quarterly rebalance): crash ke 25 din ka loss ${l0.toFixed(1)}% (vt 0) -> ${l20.toFixed(1)}% (vt 20, weekly update)`);
  if (!(l20 < 0.75 * l0)) fail('weekly vol target ne achaanak crash ka nuksaan kaafi kam nahi kiya');
}
console.log('OK: baskets test');
