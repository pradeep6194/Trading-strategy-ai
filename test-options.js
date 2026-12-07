// Sanity: option lab. (1) BS put-call parity (2) expiry calendar (3) random-walk data par koi option strategy stability tak pass na ho.
import { walkLegs, legsResult, exOf, HOLD_EXP } from './options.js';
import { bs, expiryCalendar, prepOpt, sample, experiment, hashO, span, stability, sim, OPT, attachReal, premium, SPACE, specAt, permuted, spaceSize } from './options.js';
import fs from 'node:fs';
import zlib from 'node:zlib';
import os from 'node:os';
import { rng } from './stats.js';
const fail = m => { console.log('FAIL:', m); process.exit(1); };
// (1) C - P = S - K e^{-rT}
const S = 25000, K = 25100, T = 3 / 252, c = bs(S, K, T, 0.14, true), p = bs(S, K, T, 0.14, false);
if (Math.abs(c - p - (S - K * Math.exp(-OPT.rate * T))) > 0.5) fail('put-call parity ' + (c - p));
if (!(c > 50 && c < 400)) fail('ATM-ish weekly premium range ' + c);
// (2) expiry: 2025-08-28 Thursday (purana rule), 2025-09-09 Tuesday (naya rule), holiday shift
const ds = []; for (let t = Date.parse('2025-08-18'); t <= Date.parse('2025-09-12'); t += 864e5) { const d = new Date(t), w = d.getUTCDay(), s = d.toISOString().slice(0, 10); if (w >= 1 && w <= 5 && s !== '2025-08-28') ds.push(s); }
const cal = expiryCalendar(ds), at = d => ds.indexOf(d);
if (cal.expOf[at('2025-08-25')] !== '2025-08-27') fail('holiday shift ' + cal.expOf[at('2025-08-25')]);
if (cal.expOf[at('2025-09-03')] !== '2025-09-09' || cal.dte[at('2025-09-08')] !== 1) fail('tuesday rule ' + cal.expOf[at('2025-09-03')]);
if (cal.expOf[at('2025-09-12')] !== '2025-09-16' || cal.dte[at('2025-09-12')] !== 2) fail('future expiry ' + cal.expOf[at('2025-09-12')] + ' ' + cal.dte[at('2025-09-12')]);
// (3) random walk 5-min
const R0 = rng(21), nb = [], vb = []; let px = 18000, vx = 15;
for (let t = Date.parse('2023-01-02'), n = 0; n < 700; t += 864e5) {
  const d = new Date(t), w = d.getUTCDay(); if (w < 1 || w > 5) continue; n++; const ds = d.toISOString().slice(0, 10);
  px *= 1 + (R0() - 0.5) * 0.006;
  for (let m = 555; m <= 925; m += 5) { const o = px; px *= 1 + (R0() - 0.5) * 0.0024; vx = Math.min(30, Math.max(9, vx * (1 + (R0() - 0.5) * 0.01)));
    nb.push({ d: ds, m, o, h: Math.max(o, px) * (1 + R0() * 4e-4), l: Math.min(o, px) * (1 - R0() * 4e-4), c: px }); vb.push({ d: ds, m, c: vx }); }
}
const D = prepOpt(nb, vb), R = rng(5), seen = new Set(), st = {}, runs = +process.env.N_EXP || 300, t0 = Date.now(); let passed = 0, trades = 0;
for (let i = 0; i < runs;) {
  const sp = sample(R), h = hashO(sp); if (seen.has(h)) continue; seen.add(h); i++;
  const r = experiment(D, sp, i, R, 1); st[r.stage] = (st[r.stage] || 0) + 1; trades += r.m.n;
  if (r.stage === 'cand') { const { a0, lb } = span(D); if (stability(D, sp, a0, lb, 1).ok) passed++; }
}
if (!trades) fail('koi trade simulate nahi hua');
const ex = sim(D, { atoms: [{ k: 'tw', v: 1 }, { k: 'ema', v: 9 }], dir: 'CE', otm: 0, exit: { sl: 25, tp: 80, hold: 12 } }, 60, 400, 1)[0];
console.log('sample trade', JSON.stringify({ why: ex?.why, e: ex?.e?.toFixed(1), ex: ex?.ex?.toFixed(1), cost: ex?.cost?.toFixed(0) }));
console.log('experiments', runs, 'ms/exp', ((Date.now() - t0) / runs).toFixed(1), JSON.stringify(st));
// (4) REAL premium path: aakhri 200 din ke liye fake expired files (model price se), phir check: real trades bane aur model se mel khayein.
const dir = fs.mkdtempSync(os.tmpdir() + '/optdata-'), D2 = prepOpt(nb, vb), wk = {};
D2.days.slice(-380).forEach(Y => { if (Y.exp) (wk[Y.exp] ??= []).push(Y); });
for (const [E, ys] of Object.entries(wk)) {
  if (!D2.days.some(Y => Y.d === E)) continue; const c = {}, lo = Math.min(...ys.map(Y => Y.low)), hi = Math.max(...ys.map(Y => Y.high));
  for (let K = Math.floor((lo - 150) / 50) * 50; K <= hi + 150; K += 50) for (const ty of ['CE', 'PE']) {
    c[ty + '|' + K] = []; for (const Y of ys) for (let i = Y.s; i < Y.e; i++) { const pr = q => premium(q, K, Y.dte, D2.m[i] + 5, D2.vix[i], ty === 'CE', 1);
      const a = pr(D2.o[i]), b = pr(D2.h[i]), d = pr(D2.l[i]), z = pr(D2.c[i]); c[ty + '|' + K].push([Y.d, D2.m[i], a, Math.max(a, b, d, z), Math.min(a, b, d, z), z, 100]); }
  }
  fs.writeFileSync(`${dir}/${E}.json.gz`, zlib.gzipSync(JSON.stringify({ E, lot: 65, from: ys[0].d, c })));
}
attachReal(D2, dir);
const spR = { atoms: [{ k: 'tw', v: 1 }], dir: 'CE', otm: 0, exit: { sl: 40, tp: 150, hold: 6 } }, sp2 = span(D2);
const TR = sim(D2, spR, D2.rStart, D2.days.length, 1), TM = sim(D, spR, D2.rStart, D2.days.length, 1);
if (!TR.length || !TR.every(t => t.real)) fail('real trades nahi bane ' + TR.length);
if (sp2.mid !== D2.rStart) fail('validation real period se shuru nahi hua ' + sp2.mid + ' ' + D2.rStart);
const avg = a => a.reduce((s, t) => s + t.netBps, 0) / a.length;
console.log('real path: trades', TR.length, 'avg bps real', avg(TR).toFixed(0), 'vs model', avg(TM).toFixed(0));
// (5) Multi-leg real path: spread (CE/PE x ATM/OTM1) + iron condor/fly, intraday + positional (expiry tak).
// Download range (week ki range ± 150) mein saare legs milne chahiye — koi signal din chhoote nahi (chhoot-te to tez move
// wale ghaate ke din gayab = nakli munafa). Positional window (to) se bahar na jaaye (lockbox leak nahi).
const multi = [];
for (const otm of [0, 1]) for (const hold of [72, HOLD_EXP]) { for (const dir of ['CE', 'PE']) multi.push({ atoms: [{ k: 'tw', v: 1 }], kind: 'cs', dir, otm, exit: { sl: 100, tp: 60, hold } }); multi.push({ atoms: [{ k: 'tw', v: 1 }], kind: 'ic', dir: 'IC', otm, exit: { sl: 100, tp: 60, hold } }); }
for (const spC of multi) {
  const fr = D2.rStart + 6, to = D2.days.length - 7, CR = sim(D2, spC, fr, to, 1), CM = sim(D, spC, fr, to, 1), pos = spC.exit.hold >= HOLD_EXP;
  const want = pos ? CM.length : TR.filter(t => t.j >= fr && t.j < to).length; // fr: fixture ka pehla (adhoora) hafta chhodo
  if (!pos && CR.length !== want) fail(`${exOf(spC)}: intraday real ${CR.length} vs buying ${want}`);
  console.log(`multi real path ${exOf(spC)}: trades real ${CR.length} vs ${pos ? 'model' : 'buying'} ${want} · avg bps real ${avg(CR).toFixed(0)} vs model ${avg(CM).toFixed(0)}`);
  // chhoota = model ne trade kiya, real mein us din koi position khuli nahi thi, phir bhi real trade nahi bana (= leg data gayab)
  const busy = j => CR.some(t => t.j <= j && j <= t.jx), base = pos ? CM : TR.filter(t => t.j >= fr && t.j < to), rj = new Set(CR.map(t => t.j));
  const lost = base.filter(t => !rj.has(t.j) && !busy(t.j));
  if (lost.length) { for (const t of lost) { const Y = D2.days[t.j]; console.log('   chhoota:', Y.d, 'real', Y.real, 'rexp', Y.rexp, 'dte', Y.dte); } fail(`${exOf(spC)}: real path par ${lost.length} trade chhoote (leg data nahi mila)`); }
  if (CR.some(t => t.jx >= to)) fail('positional trade window se bahar gaya (lockbox leak)');
  if (pos && CR.some((t, q) => q && t.j <= CR[q - 1].jx)) fail('positional: purani position khuli rehte naya entry');
  if (pos && !CR.every(t => t.why !== 'expiry' || D2.days[t.jx].dte === 0)) fail('positional expiry din par band nahi hua');
}
// (6) walkLegs: haath se bane bars par exit ka hisaab
{ const b = (o, h, l, c, m = 600) => ({ m, o, h, l, c }), spT = { kind: 'cs', dir: 'CE', otm: 0, exit: { sl: 100, tp: 50, hold: 72 } };
  const two = (s1, w1) => [{ bars: s1, sign: 1, call: true }, { bars: w1, sign: -1, call: true }];
  const flat = walkLegs(two([b(100, 100, 100, 100), b(60, 60, 40, 45)], [b(50, 50, 50, 50), b(30, 30, 25, 28)]), spT, 100); // value 50 -> 15: target
  const up = walkLegs(two([b(100, 100, 100, 100), b(150, 190, 150, 180)], [b(50, 50, 50, 50), b(80, 95, 80, 90)]), spT, 100); // value 50 -> 95+: stop
  const mixed = walkLegs(two([b(100, 100, 100, 100), b(100, 101, 70, 100)], [b(50, 50, 50, 50), b(50, 90, 45, 50)]), spT, 100); // short low + wing high alag: target NAHI
  console.log('walkLegs:', flat?.why, up?.why, mixed?.why);
  if (flat?.why !== 'target' || !(flat.credit > 45 && flat.credit < 50)) fail('walkLegs target galat');
  if (up?.why !== 'stop') fail('walkLegs stop galat');
  if (mixed?.why === 'target') fail('walkLegs: alag-alag extremes milaakar nakli target');
  const r = legsResult(flat, 65); if (!(r.net < r.gross && r.netBps > 0)) fail('legsResult galat');
  // Iron condor: market upar jaaye to CE side ka nuksaan, PE side ka munafa — stop bure (U) haalat se
  const icL = [{ bars: [b(100, 100, 100, 100), b(160, 200, 150, 190)], sign: 1, call: true }, { bars: [b(80, 80, 80, 80), b(110, 130, 105, 125)], sign: -1, call: true },
    { bars: [b(100, 100, 100, 100), b(60, 65, 40, 45)], sign: 1, call: false }, { bars: [b(80, 80, 80, 80), b(45, 50, 30, 35)], sign: -1, call: false }];
  const ic = walkLegs(icL, { kind: 'ic', otm: 0, exit: { sl: 100, tp: 60, hold: 72 } }, 100);
  console.log('iron condor (market upar):', ic?.why, 'credit', ic?.credit.toFixed(1), 'close', ic?.xv.toFixed(1));
  if (ic?.why !== 'stop') fail('iron condor: upar ki taraf stop nahi laga');
}
console.log(passed ? 'FAIL: random data par option strategy pass hui' : 'OK: random data par option sab reject');
process.exit(passed ? 1 : 0);
