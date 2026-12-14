// /absorb (absorb.js) ke checks: volume profile, gamma, FULL niyam ka entry/exit, context filter, live mode, report.
import * as A from './absorb.js';
let pass = 0, fail = 0;
const T = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, info); } };
const z = A.AB_INS[0], t0 = Date.parse('2026-12-10T09:15:00+05:30');
const bar = (i, o, h, l, c, v) => [t0 + i * 60e3, o, h, l, c, v, 0];

// 1) volume profile: POC sabse zyada volume wale bhav par, value area uske aas-paas, high/low sahi
{ const pb = []; for (let i = 0; i < 375; i++) { const p = 26000 + (i % 40) - 20; pb.push(bar(i, p, p + 2, p - 2, p, i % 40 === 20 ? 5e5 : 1e5)); }
  const pf = A.profileOf(pb, z);
  T('POC heavy price par', Math.abs(pf.poc - 26002.5) <= 5, pf.poc); T('VAL <= POC <= VAH', pf.VAL <= pf.poc && pf.poc <= pf.VAH, JSON.stringify(pf));
  T('PDH/PDL', pf.PDH === 26021 && pf.PDL === 25978, pf.PDH + ' ' + pf.PDL); T('value area range ke andar', pf.VAL >= 25975 && pf.VAH <= 26025); }

// 2) gamma: ATM ke paas call OI zyada = +gamma; put OI zyada = -gamma; kam strikes = gpos nahi
{ const S0 = 26000, Ty = A.yearsTo('2026-12-16', '2026-12-10'), px = (t, k) => Math.max(t === 'CE' ? S0 - k : k - S0, 0) + 40 * Math.exp(-(((k - S0) / 300) ** 2)) + 2;
  const mk = (ce, pe) => { const r = []; for (let k = 25000; k <= 27000; k += 100) { r.push({ t: 'CE', st: k, px: px('CE', k), oi: ce }); r.push({ t: 'PE', st: k, px: px('PE', k), oi: pe }); } return r; };
  const a = A.chainCtx(mk(2e6, 1e6), S0, Ty), b = A.chainCtx(mk(1e6, 2e6), S0, Ty), c = A.chainCtx(mk(2e6, 1e6).slice(0, 6), S0, Ty);
  T('call OI zyada => gex > 0', a.gex > 0 && a.gpos, a.gex); T('put OI zyada => gex < 0', b.gex < 0 && !b.gpos, b.gex); T('10 se kam strike => gpos nahi', !c.gpos, c.ng);
  T('gammaOf intrinsic se kam bhav => null', A.gammaOf('CE', 26000, 25000, Ty, 900) === null); T('call wall', a.cw.st === 25000 || a.cw.oi === 2e6); }

// 3) FULL niyam: PDH par bhaari kharid, 3 candle tak naya high nahi => short, bhav POC tak gira => target
function day({ gpos = true, inV = false, fall = true } = {}) {
  const bars = []; let p = 26000;
  for (let i = 0; i < 20; i++) { bars.push(bar(i, p, p + 3, p - 3, p + (i % 2 ? 1 : -1), 1e5)); p += i % 2 ? 1 : -1; }
  for (let i = 20; i < 40; i++) { const o = p, c = p + 2; bars.push(bar(i, o, c + 1, o - 1, c, 1e5)); p = c; }   // ~26040 tak chadha
  const lvl = p + 1; bars.push(bar(40, p, lvl + 2, p - 1, p + 1, 6e5)); p += 1;   // bhaari kharid, high = lvl+2
  for (let i = 41; i < 44; i++) bars.push(bar(i, p, p + 1, p - 4, p - 2 * (i - 40), 1e5));   // naya high nahi
  p = bars.at(-1)[4];
  for (let i = 44; i < 120; i++) { const o = p, c = fall ? p - 3 : p + 0.5; bars.push(bar(i, o, Math.max(o, c) + 1, Math.min(o, c) - 1, c, 1e5)); p = c; }
  const pb = []; for (let i = 0; i < 375; i++) { const q = 26000 + ((i * 7) % 30) - 15; pb.push(bar(i - 375 - 600, q, q + 2, q - 2, q, 1e5)); }
  const pf = A.profileOf(pb, z); pf.PDH = lvl; if (inV) { pf.VAL = 25900; pf.VAH = 26200; }
  const ch = { cw: null, pw: null, gex: gpos ? 10 : -10, ng: 30, gpos };
  return { bars, bk: A.fullBook(pf, ch, 0, z), pf };
}
{ const { bars, bk } = day(), r = A.simDay(bars, bk, z, 65);
  T('ek short trade', r.trades.length === 1 && r.trades[0].side === 'short', JSON.stringify(r.trades));
  const t = r.trades[0] || {}; T('entry bhaari candle ke 3 candle baad', t.at === A.hm(t0 + 43 * 60e3), t.at); T('stop bhaari high + buf', Math.abs(t.stop - (t.ext + z.buf)) < 0.01, t.stop + ' ' + t.ext);
  T('level PDH', t.lvl === 'PDH', t.lvl); T('target par band', t.why === 'target' && t.net > 0, t.why + ' ' + t.net); T('kharcha juda', t.cost > 0 && t.net === t.gross - t.cost);
  T('event entry', r.ev.some((e) => e.st === 'entry' && e.lvl === 'PDH'), JSON.stringify(r.ev)); }
{ const { bars, bk } = day({ gpos: false }), r = A.simDay(bars, bk, z, 65); T('gamma - => trade nahi', r.trades.length === 0 && r.ev.some((e) => e.st === 'gamma'), JSON.stringify(r.ev)); }
{ const { bars, bk } = day({ inV: true }), r = A.simDay(bars, bk, z, 65); T('value ke andar => trade nahi', r.trades.length === 0 && r.ev.some((e) => e.st === 'value'), JSON.stringify(r.ev)); }

// 4) live mode: din ke beech khula trade band nahi; poora din = 15:15/aakhri bar par eod
{ const { bars, bk } = day({ fall: false }), cut = bars.slice(0, 60), L = A.simDay(cut, bk, z, 65, { live: true }), F = A.simDay(cut, bk, z, 65);
  T('live: khula trade', L.open && L.trades.length === 0, JSON.stringify(L)); T('backtest mode: eod band', F.trades.length === 1 && F.trades[0].why === 'eod' && !F.open);
  T('live open P&L', L.open && L.open.net === L.open.gross - L.open.cost && L.open.ltp === cut.at(-1)[4]); }

// 5) causal: din ke beech ke band trades poore din ke band trades ka shuruati hissa hain (live record baad mein nahi badalta)
{ let ok = true; for (let seed = 1; seed <= 60 && ok; seed++) { const pb = A.mockBars(seed, 26100, 375, t0 - 864e5), bars = A.mockBars(seed + 99, pb.at(-1)[4], 375, t0), pf = A.profileOf(pb, z);
    const bk = A.fullBook(pf, { cw: { st: 26200, oi: 1 }, pw: { st: 26000, oi: 1 }, gex: 1, ng: 20, gpos: true }, 10, z), full = A.simDay(bars, bk, z, 65).trades;
    for (const k of [80, 150, 240, 330]) { const part = A.simDay(bars.slice(0, k), bk, z, 65, { live: true }).trades, pre = full.filter((t) => t.xMs <= bars[k - 1][0]);
      if (JSON.stringify(part) !== JSON.stringify(pre)) { ok = false; console.log('seed', seed, k, part.length, pre.length); break; } } }
  T('live record poore din se mel khaata', ok); }

// 6) report + mock
{ const m = A.mockAbsorb(Date.parse('2026-12-14T12:00:00+05:30'));
  T('mock: 2 instrument', m.ins.length === 2 && m.ins.every((x) => x.bars.length > 100 && x.L.length >= 6)); T('mock: hist din', m.hist.days.length === 6 && m.hist.days.at(-1).cum === m.hist.all.net);
  const h = A.histView([{ d: '2026-12-01', s: 'NIFTY', net: 100, gross: 200, cost: 100, R: 1 }, { d: '2026-12-01', s: 'BANKNIFTY', net: -50, gross: 50, cost: 100, R: -0.5 }, { d: '2026-12-02', s: 'NIFTY', net: 30, gross: 130, cost: 100, R: 0.2 }]);
  T('histView cum', h.days.length === 2 && h.days[0].net === 50 && h.days[1].cum === 80 && h.days[0].N === 100 && h.days[0].B === -50 && h.pos === 2, JSON.stringify(h)); }

console.log(`absorb: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
