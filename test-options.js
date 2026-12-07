// Sanity: option lab. (1) BS put-call parity (2) expiry calendar (3) random-walk data par koi option strategy stability tak pass na ho.
import { walkCS, csResult } from './options.js';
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
// (5) Credit spread real path: download range (week ki range ± 150) mein wing hamesha mile — koi signal din chhoote nahi
// (chhoot-te to tez move wale (ghaate ke) din gayab = nakli munafa). Real aur model ka average paas ho.
for (const dir of ['CE', 'PE']) for (const otm of [0, 1]) {
  const spC = { atoms: [{ k: 'tw', v: 1 }], kind: 'cs', dir, otm, exit: { sl: 100, tp: 60, hold: 72 } };
  const CR = sim(D2, spC, D2.rStart, D2.days.length, 1), CM = sim(D, spC, D2.rStart, D2.days.length, 1);
  console.log(`spread real path SELL ${dir} ${otm ? 'OTM1' : 'ATM'}: trades real ${CR.length} vs model ${CM.length} · avg bps real ${avg(CR).toFixed(0)} vs model ${avg(CM).toFixed(0)}`);
  if (CR.length < TR.length) fail(`spread: real path par ${TR.length - CR.length} trade chhoote (wing/short data nahi mila) — buying (same signal) ${TR.length}`);
  if (!CR.every(t => t.real && t.Kw === t.K + (dir === 'CE' ? 1 : -1) * (otm ? 50 : 100))) fail('spread strikes galat');
}
// (6) walkCS: haath se bane bars par exit ka hisaab
{ const b = (o, h, l, c, m = 600) => ({ m, o, h, l, c }), spT = { kind: 'cs', dir: 'CE', otm: 0, exit: { sl: 100, tp: 50, hold: 72 } };
  const flat = walkCS([b(100, 100, 100, 100), b(60, 60, 40, 45)], [b(50, 50, 50, 50), b(30, 30, 25, 28)], spT); // value 50 -> 20: target (<=25)
  const up = walkCS([b(100, 100, 100, 100), b(150, 190, 150, 180)], [b(50, 50, 50, 50), b(80, 95, 80, 90)], spT); // value 50 -> 95+: stop (>=100 nahi, par width cap)
  const mixed = walkCS([b(100, 100, 100, 100), b(100, 101, 70, 100)], [b(50, 50, 50, 50), b(50, 90, 45, 50)], spT); // short low + wing high alag-alag: target NAHI
  console.log('walkCS:', flat?.why, up?.why, mixed?.why);
  if (flat?.why !== 'target' || !(flat.credit > 45 && flat.credit < 50)) fail('walkCS target galat');
  if (mixed?.why === 'target') fail('walkCS: alag-alag extremes milaakar nakli target');
  const r = csResult(flat, 65); if (!(r.net < r.gross && r.netBps > 0)) fail('csResult galat');
}
if (Math.abs(avg(TR) - avg(TM)) > 400) fail('real vs model alignment bahut alag');
if (SPACE !== spaceSize()) fail('SPACE ' + SPACE + ' vs ' + spaceSize());
{ const seen = new Uint8Array(SPACE), hs = new Set(); for (let c = 0; c < SPACE; c++) { const i = permuted(c); if (seen[i]) fail('perm repeat'); seen[i] = 1; }
  for (let i = 0; i < SPACE; i += 11) { const h = hashO(specAt(i)); if (hs.has(h)) fail('specAt dup'); hs.add(h); } console.log('enumeration ok:', SPACE); }
console.log(passed ? 'FAIL: random data par option strategy pass hui' : 'OK: random data par option sab reject');
process.exit(passed ? 1 : 0);
