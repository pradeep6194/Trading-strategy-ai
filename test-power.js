// Power test: synthetic data mein jaan-boojh kar ek ASLI edge daalo. System ko use pakadna chahiye
// (screen -> validation -> random baseline -> stability), wahi Bonferroni trial count par jo production mein hai.
// Random-data tests sirf "jhooth reject hota hai" dikhate hain; ye test dikhata hai ki "sach pass hota hai".
import { prep } from './data.js';
import { rng } from './stats.js';
import { metrics } from './engine.js';
import { validate, screenOnly } from './discover.js';
import { normInv } from './stats.js';
import * as O from './options.js';

const FAMS = +process.env.FAMS || 1540; // validation looks = families (discover.js v3)
const Z = Math.max(2, normInv(0.05 / FAMS));
const fail = m => { console.log('FAIL:', m); process.exit(1); };

// ---------- Stocks: gap-up >= 1.5% ke baad agle 10 din mein `edge` % ka drift ----------
function stockData(edge, seed) {
  const R = rng(seed), N = 1000;
  const cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2022, 0, 1) + i * 864e5).toISOString().slice(0, 10));
  const walk = (p0, vol, plant) => {
    let p = p0; const out = [], drift = new Array(N + 12).fill(0);
    for (let i = 0; i < N; i++) {
      const base = plant ? -0.125 * edge / 100 : 0; // P(gap>=1.5%)=12.5%: average planted drift hata do, taaki edge sirf conditional rahe
      const gap = (R() - 0.5) * 0.04, o = p * (1 + gap) * (1 + drift[i] / 2 + base / 2), c = o * (1 + (R() - 0.5) * vol + drift[i] / 2 + base / 2);
      out.push({ d: cal[i], o, h: Math.max(o, c) * (1 + R() * 0.004), l: Math.min(o, c) * (1 - R() * 0.004), c, v: 1e6 * (0.5 + R()) });
      if (plant && gap >= 0.015) for (let k = 1; k <= 10; k++) drift[i + k] += edge / 100 / 10; // edge sirf signal ke BAAD
      p = c;
    }
    return out;
  };
  const S = {}; for (let i = 0; i < 60; i++) S['S' + i] = walk(500, 0.03, true);
  return prep({ cal, S, N: walk(18000, 0.012, false), V: walk(15, 0.06, false) });
}
const spS = { atoms: [{ k: 'gap', v: 0.015 }, { k: 'up', v: 0 }], exit: { stopATR: 3, targetATR: 5, hold: 10 } };
console.log(`Stocks (validation bar t ≥ ${Z.toFixed(1)}, ${FAMS} family looks): planted edge = gap>=1.5% ke baad 10 din drift`);
const resS = {};
for (const edge of [0, 1, 2, 4]) {
  const D = stockData(edge, 41), R = rng(7), sc = screenOnly(D, spS), r = sc.pass ? validate(D, spS, Z, R) : { stage: 'screen', m: sc.S };
  const ok = r.stage === 'cand'; resS[edge] = ok;
  console.log(`  edge ${String(edge).padStart(2)}% -> stage ${r.stage.padEnd(7)} t ${r.m.t.toFixed(1).padStart(5)} net ${r.m.netBps.toFixed(0).padStart(5)} bps ${r.port ? 'portfolio DD ' + r.port.dd + '%' : ''} ${r.stab ? 'stab ' + r.stab.share + '%' : ''} => ${ok ? 'PAKDA' : 'nahi'}`);
}
if (resS[0]) fail('stock: bina edge ke pass hua');
if (!resS[4]) fail('stock: 4% ka saaf edge bhi nahi pakda — gates zarurat se zyada sakht ya engine mein bug');

// ---------- Options: 15-min opening range upar tootne ke baad agle 12 bars (1 ghanta) mein `edge` % upar ----------
function optData(edge, seed) {
  const R = rng(seed), nb = [], vb = []; let px = 18000, vx = 14;
  for (let t = Date.parse('2022-01-03'), n = 0; n < 900; t += 864e5) {
    const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
    px *= 1 + (R() - 0.5) * 0.006; let hi = -Infinity, lo = Infinity, push = 0, fired = false;
    for (let m = 555, b = 0; m <= 925; m += 5, b++) {
      const o = px; px *= 1 + (R() - 0.5) * 0.0024 + (push > 0 ? edge / 100 / 12 : 0); if (push > 0) push--;
      vx = Math.min(30, Math.max(9, vx * (1 + (R() - 0.5) * 0.01)));
      const h = Math.max(o, px) * (1 + R() * 4e-4), l = Math.min(o, px) * (1 - R() * 4e-4);
      nb.push({ d: ds, m, o, h, l, c: px }); vb.push({ d: ds, m, c: vx });
      if (b < 3) { hi = Math.max(hi, h); lo = Math.min(lo, l); } else if (!fired && m >= 570 && m <= 860 && px > hi) { fired = true; push = 12; }
    }
  }
  return O.prepOpt(nb, vb);
}
const spO = { atoms: [{ k: 'orb', v: 15 }, { k: 'tw', v: 1 }], dir: 'CE', otm: 0, exit: { sl: 40, tp: 80, hold: 12 } };
console.log(`Options (trials=${FAMS}): planted edge = ORB-15 upar toote to agle 1 ghante drift (MODEL premium)`);
const resO = {};
for (const edge of [0, 0.3, 0.6, 1]) {
  const D = optData(edge, 43), R = rng(7), r = O.experiment(D, spO, FAMS, R, 1), { a0, lb } = O.span(D);
  const st = r.stage === 'cand' ? O.stability(D, spO, a0, lb, 1) : null, ok = r.stage === 'cand' && st.ok;
  resO[edge] = ok;
  console.log(`  edge ${String(edge).padStart(3)}% -> stage ${r.stage.padEnd(6)} t ${r.m.t.toFixed(1).padStart(5)} (chahiye ${(r.z || 0).toFixed(1)}) net ${r.m.netBps.toFixed(0).padStart(5)} bps ${st ? 'stab ' + st.share + '%' : ''} => ${ok ? 'PAKDA' : 'nahi'}`);
}
if (resO[0]) fail('options: bina edge ke pass hua');
if (!resO[1]) fail('options: 1% ka saaf intraday edge bhi nahi pakda — gates zarurat se zyada sakht ya engine mein bug');
// Clustering: 150 trades par same average/spread. (a) sirf 6 hafton mein (crash ke baad ek saath rebound) vs (b) 150 alag hafton mein.
// (a) independent evidence nahi hai -> clustered t chhoti aur k < minWeeks; (b) asli faila hua edge -> t bada rehna chahiye.
{ const Rc = rng(9), mk = wk => Array.from({ length: 150 }, (_, j) => ({ ei: wk(j) * 5, netBps: 80 + (Rc() - 0.5) * 600, net: 1, grossBps: 180, costBps: 100 }));
  const ev = [0, 1, 2, 3, 4, 5].map(() => (Rc() - 0.5) * 1500), A = mk(j => j % 6).map(t => ({ ...t, netBps: t.netBps + ev[t.ei / 5] })), B = mk(j => j);
  const a = metrics(A), b = metrics(B);
  console.log(`Clustering: 6 hafton mein jude trades -> t ${a.t.toFixed(1)} (raw ${a.tRaw.toFixed(1)}), k ${a.k}; 150 alag hafte -> t ${b.t.toFixed(1)}, k ${b.k}`);
  if (!(a.k < 20 && a.t < a.tRaw && b.t > 2 && Math.abs(b.t - b.tRaw) < 0.01)) fail('clustered t galat');
}
// ---------- Credit spread (bull put): Nifty ek level ke aas-paas (raat mein wapas), ORB-15 upar toote to agle 1 ghante edge% upar ----------
// Bid-ask 0.3% (asli NIFTY ATM jaisa; live mein naapa hua lagta hai). Bina edge = reject, saaf directional edge = pakda.
// Nifty ~18000 ke aas-paas (raat mein 18000 ki taraf wapas), din mein random; ORB-15 upar toote to agle 12 bars mein edge% upar.
function sData(edge, seed) {
  const R = rng(seed), nb = [], vb = []; let px = 18000, vx = 14;
  for (let t = Date.parse('2022-01-03'), n = 0; n < 900; t += 864e5) {
    const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
    px = px * (18000 / px) ** 0.3 * (1 + (R() - 0.5) * 0.006); let hi = -Infinity, push = 0, fired = false;
    for (let m = 555, b = 0; m <= 925; m += 5, b++) {
      const o = px; px *= 1 + (R() - 0.5) * 0.0024 + (push > 0 ? edge / 100 / 12 : 0); if (push > 0) push--;
      vx = Math.min(30, Math.max(9, vx * (1 + (R() - 0.5) * 0.01)));
      const h = Math.max(o, px) * (1 + R() * 4e-4), l = Math.min(o, px) * (1 - R() * 4e-4);
      nb.push({ d: ds, m, o, h, l, c: px }); vb.push({ d: ds, m, c: vx });
      if (b < 3) hi = Math.max(hi, h); else if (!fired && m >= 570 && m <= 860 && px > hi) { fired = true; push = 12; }
    }
  }
  return O.prepOpt(nb, vb);
}
{ const sp0 = O.OPT.spreadPct; O.OPT.spreadPct = 0.3;
  const spC = { atoms: [{ k: 'orb', v: 15 }, { k: 'tw', v: 1 }], kind: 'cs', dir: 'PE', otm: 0, exit: { sl: 100, tp: 60, hold: 12 } }, res = {};
  console.log(`Credit spread (bull put ATM w100, bid-ask 0.3%): planted edge = ORB-15 upar toote to 1 ghante drift`);
  for (const edge of [0, 0.6]) for (const seed of [21, 22]) {
    const D = sData(edge, seed), sc = O.screenOnly(D, spC, 1), r = sc.pass ? O.validate(D, spC, Z, rng(3), 1) : { stage: 'screen', m: sc.S };
    res[edge + '|' + seed] = r.stage === 'cand';
    console.log(`  edge ${edge}% seed ${seed} -> ${r.stage.padEnd(6)} t ${r.m.t.toFixed(1).padStart(5)} net ${r.m.netBps.toFixed(0).padStart(5)} bps => ${r.stage === 'cand' ? 'PAKDA' : 'nahi'}`);
  }
  O.OPT.spreadPct = sp0;
  if (res['0|21'] || res['0|22']) fail('spread: bina edge ke pass hua');
  if (!res['0.6|21'] || !res['0.6|22']) fail('spread: saaf directional edge nahi pakda');
}
// ---------- Iron condor (expiry din) aur positional bull put (expiry tak) ----------
// volData: VIX = asli vol x vmult (vmult > 1 = option mehenge = bechne ka edge). driftData: har din drift% upar, shukravaar reset.
function volData(vmult, seed) {
  const R = rng(seed), nb = [], vb = []; let px = 18000;
  for (let t = Date.parse('2022-01-03'), n = 0; n < 900; t += 864e5) {
    const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
    px *= 1 + (R() - 0.5) * 0.006;
    for (let m = 555; m <= 925; m += 5) { const o = px; px *= 1 + (R() - 0.5) * 0.0024; const h = Math.max(o, px) * (1 + R() * 4e-4), l = Math.min(o, px) * (1 - R() * 4e-4);
      nb.push({ d: ds, m, o, h, l, c: px }); vb.push({ d: ds, m, c: 9.9 * vmult }); }
  }
  return O.prepOpt(nb, vb);
}
// Nifty level ke aas-paas; har din `drift`% upar (bull put positional ka planted edge)
function driftData(drift, seed) {
  const R = rng(seed), nb = [], vb = []; let px = 18000;
  for (let t = Date.parse('2022-01-03'), n = 0; n < 900; t += 864e5) {
    const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
    px = w === 5 ? 18000 * (1 + (R() - 0.5) * 0.006) : px * (1 + (R() - 0.5) * 0.006); // shukravaar reset (koi position khuli nahi)
    for (let m = 555; m <= 925; m += 5) { const o = px; px *= 1 + (R() - 0.5) * 0.0024 + drift / 100 / 75; const h = Math.max(o, px) * (1 + R() * 4e-4), l = Math.min(o, px) * (1 - R() * 4e-4);
      nb.push({ d: ds, m, o, h, l, c: px }); vb.push({ d: ds, m, c: 11 }); }
  }
  return O.prepOpt(nb, vb);
}
{ const sp0 = O.OPT.spreadPct; O.OPT.spreadPct = 0.3; const run = (D, sp) => { const sc = O.screenOnly(D, sp, 1); return sc.pass ? O.validate(D, sp, Z, rng(3), 1) : { stage: 'screen', m: sc.S }; };
  const icS = { atoms: [{ k: 'dtelo', v: 0 }, { k: 'tw', v: 1 }], kind: 'ic', dir: 'IC', otm: 1, exit: { sl: 100, tp: 60, hold: 72 } };
  const psS = { atoms: [{ k: 'dtehi', v: 3 }], kind: 'cs', dir: 'PE', otm: 0, exit: { sl: 200, tp: 60, hold: O.HOLD_EXP } }, past = st => !['screen', 'val'].includes(st);
  const r = { ic0: [5, 6].map(sd => run(volData(1, sd), icS)), ic1: [5, 6].map(sd => run(volData(3.5, sd), icS)), p0: [5, 6].map(sd => run(driftData(0, sd), psS)), p1: [5, 6].map(sd => run(driftData(0.3, sd), psS)) };
  for (const [k, a] of Object.entries(r)) console.log(`  ${k.startsWith('ic') ? 'iron condor OTM1 (expiry din), VIX ' + (k === 'ic0' ? '1x' : '3.5x') : 'positional bull put, drift ' + (k === 'p0' ? '0' : '0.3%/din')}: ${a.map(x => `${x.stage} t ${x.m.t.toFixed(1)}`).join(' | ')}`);
  O.OPT.spreadPct = sp0;
  if ([...r.ic0, ...r.p0].some(x => past(x.stage))) fail('condor/positional: bina edge ke validation paar');
  if (!r.ic1.some(x => past(x.stage))) fail('iron condor: saaf vol premium (3.5x) bhi nahi pakda');
  if (!r.p1.every(x => past(x.stage))) fail('positional: saaf drift edge nahi pakda');
  console.log('  (condor ki pakad kamzor: validation mein sirf ~58 expiry din — chhota edge real data par saabit karna mushkil)');
}
console.log('OK: power test — saaf edge pakda gaya, bina edge ke kuch pass nahi hua');
