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
  const { a0, lb } = span(D), S = stats(basket(D, best.mom.sp, a0, lb)); if (!(S.entries > 0)) fail('baskets: koi trade nahi'); }
// Volatility target: same momentum basket, vt=15 ka drawdown vt=0 se kam, aur vt=0 purane jaisa (exposure 100%)
{ const D = market(0.8, 9, 2.5), { a0, lb } = span(D), base = { type: 'mom', L: 126, skip: 0, K: 10, reb: 21, filt: 0 };
  const s0 = stats(basket(D, { ...base, vt: 0 }, a0, lb)), s15 = stats(basket(D, { ...base, vt: 15 }, a0, lb)), s0b = stats(basket(D, base, a0, lb));
  console.log(`  vol target: DD ${s0.dd}% (vt 0) -> ${s15.dd}% (vt 15, avg exposure ${s15.exposure}%) · return ${s0.ann}% -> ${s15.ann}%`);
  if (!(s15.dd < s0.dd)) fail('vol target ne DD kam nahi kiya');
  if (s0.ann !== s0b.ann || s0.exposure !== 100) fail('vt=0 purane basket jaisa nahi');
}
console.log('OK: baskets test');
