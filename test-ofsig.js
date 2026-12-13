// test-ofsig.js — flow_ofsig.js: har stock ka 1-min delta, absorption / exhaustion / CVD divergence, trade side ke hisaab se ctx.of, aur runner/page wiring.
import fs from 'node:fs';
import * as S from './flow_ofsig.js';
import * as FP from './flow_paper.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const T = (hm) => Date.parse(`2026-12-11T${hm}:00+05:30`), M = 60e3;
// sidha bar: 1 min, v 100, range 1, chhota delta
const bar = (i, o = {}) => ({ t: T('10:00') + i * M, o: 100, h: 100.5, l: 99.5, c: 100, v: 100, d: 5, ...o });
const flat = (n) => [...Array(n).keys()].map((i) => bar(i));

// tick -> delta
{ const B = new S.DeltaBars(), t = T('10:00') + 5e3, q = (ltp, vol, bid, ask, dt = 0) => B.tick({ ltp, vol, bid, ask, t: t + dt }, t + dt);
  q(100, 1000, 99.9, 100.1); ok(B.bars.length === 0, 'pehla tick sirf volume ki jagah pakadta hai');
  q(100.1, 1050, 100, 100.1, 1e3); ok(B.bars[0].v === 50 && B.bars[0].d === 50, 'ask par = kharid (delta +)');
  q(100, 1080, 100, 100.1, 2e3); ok(B.bars[0].d === 20 && B.bars[0].v === 80, 'bid par = bech (delta -)');
  q(100.05, 1090, 0, 0, 3e3); ok(B.bars[0].d === 30, 'bid/ask nahi to tick rule (upar = kharid)');
  q(100.2, 1100, 100.1, 100.2, 60e3); ok(B.bars.length === 2 && B.bars[1].o === 100.2, 'naya minute = naya bar');
  ok(B.done(t + 60e3).length === 1, 'done() sirf poore bane bar');
  q(100.2, 900, 100.1, 100.2, 61e3); ok(B.bars[1].v === 10, 'volume ghata (naya din / reset) = sirf jagah, trade nahi'); }

// absorption
{ const B = [...flat(12), bar(12, { v: 300, d: -150, h: 100, l: 99.4, c: 99.9 })], A = S.absBars(B);
  ok(A.length === 1 && A[0].side === 'buy' && A[0].p === 99.4, 'bhaari bikri, bhav upar band = buy absorption (bullish)');
  const B2 = [...flat(12), bar(12, { v: 300, d: 150, h: 100.6, l: 100, c: 100.1 })];
  ok(S.absBars(B2)[0]?.side === 'sell', 'bhaari kharid, bhav neeche band = sell absorption (bearish)');
  ok(S.absBars([...flat(12), bar(12, { v: 300, d: -150, h: 100, l: 97, c: 97.2 })]).length === 0, 'bhav gir gaya (range badi) = absorption nahi');
  ok(S.absBars([...flat(12), bar(12, { v: 150, d: -100, h: 100, l: 99.4, c: 99.9 })]).length === 0, 'volume 2x se kam = nahi');
  ok(S.absBars([...flat(5), bar(5, { v: 300, d: -150, h: 100, l: 99.4, c: 99.9 })]).length === 0, '10 se kam pichhle bar = nahi'); }

// exhaustion: 3 bar neeche dhakka, phir 3 bar chhote, naya low nahi
{ const P = [bar(0, { o: 101, h: 101, l: 100, c: 100.2, v: 200, d: -120 }), bar(1, { o: 100.2, h: 100.3, l: 99.4, c: 99.5, v: 180, d: -100 }), bar(2, { o: 99.5, h: 99.6, l: 98.8, c: 98.9, v: 160, d: -90 })];
  const Q = [bar(3, { o: 98.9, h: 99, l: 98.7, c: 98.8, v: 70, d: -30 }), bar(4, { o: 98.8, h: 98.95, l: 98.75, c: 98.9, v: 50, d: -10 }), bar(5, { o: 98.9, h: 99, l: 98.8, c: 98.95, v: 40, d: 5 })];
  ok(S.exhAt([...P, ...Q], 5) === 'sell', 'bechne wale thak gaye = sell exhaustion (bullish)');
  const Q2 = [Q[0], Q[1], bar(5, { o: 98.9, h: 98.9, l: 98.2, c: 98.3, v: 40, d: 5 })];
  ok(S.exhAt([...P, ...Q2], 5) === null, 'naya low bana = exhaustion nahi');
  const Q3 = [Q[0], Q[1], bar(5, { o: 98.9, h: 99, l: 98.8, c: 98.95, v: 300, d: -200 })];
  ok(S.exhAt([...P, ...Q3], 5) === null, 'volume nahi sookha = nahi');
  const mir = (b) => ({ ...b, o: 200 - b.o, c: 200 - b.c, h: 200 - b.l, l: 200 - b.h, d: -b.d });
  ok(S.exhAt([...P, ...Q].map(mir), 5) === 'buy', 'ulta = buy exhaustion (bearish)'); }

// CVD divergence: purana low 95 (CVD bahut neeche), naya low 94.8 (CVD upar) = bull
{ const B = [...Array(30).keys()].map((i) => bar(i, { d: 0 }));
  B[5] = bar(5, { l: 95, d: -800 }); B[24] = bar(24, { l: 94.8, d: 300 });
  ok(S.divOf(B) === 'bull', 'bhav naya low, CVD ka low upar = bullish divergence');
  const C = B.map((b) => ({ ...b })); C[24] = bar(24, { l: 94.8, d: -900 });
  ok(S.divOf(C) === null, 'CVD bhi naya low = divergence nahi');
  const mir = (b) => ({ ...b, h: 200 - b.l, l: 200 - b.h, d: -b.d });
  ok(S.divOf(B.map(mir)) === 'bear', 'ulta = bearish divergence');
  ok(S.divOf(B.slice(0, 12)) === null, 'kam bar = null'); }

// sigOf: trade side ke hisaab se saath / khilaaf, key level, sirf pichhle 15 min
{ const db = new S.DeltaBars(); db.bars = [...flat(20), bar(20, { v: 300, d: -150, h: 99.6, l: 99.0, c: 99.5 }), ...[21, 22].map((i) => bar(i))];
  const now = T('10:23') + 10e3, L = S.sigOf(db, 'b', now, { vw: 99.05 }), R = S.sigOf(db, 'r', now, { vw: 99.05 });
  ok(L.ok && L.absW === 1 && L.absA === 0 && L.absLvl === true, 'long: buy absorption = saath, VWAP ke paas = key level');
  ok(R.ok && R.absW === 0 && R.absA === 1, 'short: wahi buy absorption = khilaaf');
  ok(S.sigOf(db, 'b', now, { vw: 120 }).absLvl === false, 'level door (din ka pichhla low 99.5 se 0.5% neeche) = absLvl nahi');
  { const d2 = new S.DeltaBars(); d2.bars = [...flat(20), bar(20, { v: 300, d: -150, h: 100, l: 99.4, c: 99.9 })]; ok(S.sigOf(d2, 'b', T('10:22'), {}).absLvl === true, 'din ke pichhle low (99.5) ke 0.15% andar = key level'); }
  ok(S.sigOf(db, 'b', T('10:50'), {}).absW === 0, '15 min se purana absorption nahi gina');
  const few = new S.DeltaBars(); few.bars = flat(8); ok(S.sigOf(few, 'b', T('10:09')).ok === false && S.sigOf(null, 'b', now).ok === false, '12 se kam bar / data nahi = ok false');
  ok(S.ofTags(L) === 'ABS+@LVL' && S.ofTags(R) === 'ABS-' && S.ofTags({ ok: false }) === null && S.ofTags({ ok: true }) === '–', 'trade list tag'); }

// tracker: sirf diye keys
{ const tr = S.tracker(), q = new Map([['A', { ltp: 10, vol: 5, bid: 9.9, ask: 10 }], ['B', { ltp: 20, vol: 5 }]]), feed = { q };
  tr.onTick(feed, ['A'], T('10:00')); ok(tr.size() === 0, 'setKeys se pehle kuch nahi');
  tr.setKeys(['A']); tr.onTick(feed, ['A', 'B'], T('10:00')); q.set('A', { ltp: 10, vol: 9, bid: 9.9, ask: 10 }); tr.onTick(feed, ['A'], T('10:00') + 1e3);
  ok(tr.size() === 1, 'sirf stock ke keys track'); ok(tr.sig('A', 'b', T('10:05')).ok === false, 'kam data = ok false'); }

// ctx aur SEEKH variants
{ const snap = { nb: 100, nr: 80, idx: { pct: 0.2 } }, row = { sd: 'b', rk: 1, ltp: 100, lv: { stop: 99 } };
  ok(FP.ctxOf(snap, row, null, T('10:00'), { ok: true, absW: 1 }).of.absW === 1 && !('of' in FP.ctxOf(snap, row, null, T('10:00'))), 'ctx.of sirf jab nishaan mile');
  const V = FP.VARIANTS, c = (of) => ({ of });
  ok(V.of_absW.f({}, c({ ok: true, absW: 1 })) && !V.of_absW.f({}, c({ ok: false, absW: 1 })) && !V.of_absW.f({}, {}), 'variant sirf record wale trades par');
  ok(V.of_clean.f({}, c({ ok: true, absW: 1 })) && !V.of_clean.f({}, c({ ok: true, exhA: true })) && V.of_against.f({}, c({ ok: true, absA: 2 })), 'khilaaf / saaf variants');
  const R = FP.reportOf(FP.mockTrades(), T('15:30'));
  ok(Object.keys(R.variants).filter((k) => k.startsWith('of_')).length === 6 && [...(R.closed || []), ...(R.open || [])].some((t) => t.of), 'report: 6 OF variants aur trade par OF tag'); }

// runner aur page wiring
{ const src = fs.readFileSync(new URL('./flow_paper.js', import.meta.url), 'utf8'), fl = fs.readFileSync(new URL('./flow.html', import.meta.url), 'utf8'), ch = fs.readFileSync(new URL('./churn.html', import.meta.url), 'utf8');
  ok(src.includes('OFT.onTick(feed, keys, t)') && src.includes('OFT.setKeys(') && (src.match(/ctxOf\(snap, row, CTX, now, ofSig\(row, now\)\)/g) || []).length === 4, 'runner: har tick delta, charon books (futures, options, churn, churn options) ke ctx mein of');
  ok(fl.includes('${ofh(t.of)}') && ch.includes('${ofh(t.of)}') && ch.includes('${seekh(P.variants)}'), 'page: trade par OF tag, churn page par SEEKH'); }

console.log(`test-ofsig: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
