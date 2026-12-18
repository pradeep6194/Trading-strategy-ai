// PAPER/BACKTEST ONLY, sirf branch claude/level-stocks-test. Pradeep (18 Dec): "Ye stocks me kesha performance degi" (no. 1 aur 1R).
// 10 stock futures (front contract, 1 lot), pichhle N din, wahi simDay. Index ke level/buffer bhav ke anupaat mein (NIFTY ke hisaab se).
// Kuch bhi Supabase mein nahi likhta; nateeja log mein "RESULT {json}".
import { stats, LV_STRATS, masters, simDay, _int, _lv } from './levels.js';
import { GRID, key } from './worse_levels.js';
import { eqCost } from './flow_paper.js';
const { futsOf, idxDays, dt, addD } = _int, { dayCtx, dayBars } = _lv;
export const STOCKS = ['RELIANCE', 'HDFCBANK', 'ICICIBANK', 'INFY', 'TCS', 'SBIN', 'AXISBANK', 'KOTAKBANK', 'LT', 'BHARTIARTL'];
const NIFTY = { px: 25900, bin: 5, tol: 6, buf: 3 };
export function zOf(s, F, px) {
  const fut = F.find((x) => x.instrument_type === 'FUT'), tk = +fut?.tick_size > 1 ? +fut.tick_size / 100 : +fut?.tick_size || 0.05; // tick paise ya rupee
  const tick = tk >= 1 ? 0.05 : tk, rnd = (x) => +Math.max(tick, Math.round(x / tick) * tick).toFixed(2), k = px / NIFTY.px;
  const ks = [...new Set(F.filter((x) => (x.instrument_type === 'CE') && Math.abs(+x.strike_price / px - 1) < 0.1).map((x) => +x.strike_price))].sort((a, b) => a - b);
  let step = Infinity; for (let i = 1; i < ks.length; i++) { const g = +(ks[i] - ks[i - 1]).toFixed(2); if (g > 0 && g < step) step = g; }
  return { s, idx: fut?.underlying_key, seg: 'NSE_FO', mst: 'NSE', us: s, bin: rnd(NIFTY.bin * k), tol: rnd(NIFTY.tol * k), buf: rnd(NIFTY.buf * k), step: Number.isFinite(step) ? step : 10, band: 0.08 };
}

// ₹1,00,000 capital (Pradeep, 18 Dec). Itne mein stock futures ka 1 lot nahi aata, isliye stock ka intraday cash (MIS) maana:
// qty = floor(capital x leverage / entry bhav), ek waqt mein ek hi position (sab 10 stock mila kar), kharcha eqCost (intraday equity).
export const CAP = 100000;
// Pradeep ke kharche (18 Dec): brokerage ₹10 har order (flat), STT intraday 0.025% sirf bechne par. Baaki pehle jaise: NSE txn 0.00297% dono taraf,
// SEBI ₹10/crore, stamp duty 0.003% kharid par, GST 18% (brokerage + txn + SEBI par).
// Kharche ke hisse alag: brokerage, STT, exchange (NSE txn + SEBI), stamp, GST.
export function userCostParts(buy, sell, orders = 2) { const brk = 10 * orders, txn = 0.0000297 * (buy + sell), sebi = 1e-6 * (buy + sell), stt = 0.00025 * sell, stamp = 0.00003 * buy, gst = 0.18 * (brk + txn + sebi);
  return { brk, stt, exch: txn + sebi, stamp, gst, total: brk + stt + txn + sebi + stamp + gst }; }
export function userCost(buy, sell, orders = 2) { return userCostParts(buy, sell, orders).total; }
const HEADS = ['brk', 'stt', 'exch', 'stamp', 'gst'];
export function sized(T, lev = 1, cap = CAP, costFn = eqCost) {
  const X = T.slice().sort((a, b) => a.atMs - b.atMs), out = []; let freeAt = 0, eq = cap, peak = cap, dd = 0;
  for (const t of X) { if (t.atMs < freeAt) continue; const qty = Math.floor((cap * lev) / t.entry); if (qty < 1) continue;
    const dir = t.side === 'long' ? 1 : -1, ex = t.pts != null ? t.entry + dir * t.pts : t.exit, orders = /^t1\+/.test(t.why || '') ? 3 : 2; // 2v2: aadha T1 par, isliye ausat exit aur 3 order
    const gross = dir * (ex - t.entry) * qty, buy = (dir > 0 ? t.entry : ex) * qty, sell = (dir > 0 ? ex : t.entry) * qty;
    const c = costFn === userCost ? userCostParts(buy, sell, orders) : { total: costFn(buy, sell) }, cost = c.total, net = gross - cost;
    eq += net; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); freeAt = t.xMs; out.push({ ...t, qty, gross, cost, net, ...Object.fromEntries(HEADS.map((h) => [h, c[h] || 0])) }); }
  const agg = (Y) => { const r = (k) => Math.round(Y.reduce((a, t) => a + t[k], 0)); return { n: Y.length, win: Y.filter((t) => t.net > 0).length, gross: r('gross'), ...Object.fromEntries(HEADS.map((h) => [h, r(h)])), cost: r('cost'), net: r('net') }; };
  const A = agg(out), net = A.net;
  return { lev, ...A, winPct: out.length ? Math.round((100 * A.win) / out.length) : null, retPct: +((100 * net) / cap).toFixed(1), costPer: out.length ? Math.round(A.cost / out.length) : null, maxDD: Math.round(dd), maxDDPct: +((100 * dd) / cap).toFixed(1), end: Math.round(eq),
    bySym: Object.fromEntries(STOCKS.map((s) => [s, agg(out.filter((t) => t.s === s))])) };
}
const ONLY = (process.env.STRATS || 's1,s1r').split(',');
// GRID=1 (18 Dec, "us se bhi bura ... stocks pr"): no. 1 ke versions, stop paas (bufX) aur target door (tgtR), har ek ulta bhi.
const strats = () => process.env.GRID ? GRID.flatMap((v) => [false, true].map((rev) => ({ st: key(v) + (rev ? '_rev' : ''), sim: (b, L, z, lot) => simDay(b, L, z, lot, { vr: { bufX: v.bufX, tgtR: v.tgtR, rev } }) })))
  : LV_STRATS.filter((S) => ONLY.includes(S.st));
export async function run(nDays = 20) {
  const today = dt(Date.now()), M = await masters(), T = [], per = {};
  for (const s of STOCKS) {
    try { const F = (M.NSE || []).filter((x) => x.segment === 'NSE_FO' && x.underlying_symbol === s), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) throw new Error('futures nahi mila');
      let z = zOf(s, F, 1000); const days = (await idxDays(z, addD(today, -1), 50)).filter((x) => dt(x[0]) < today); z = zOf(s, F, days.at(-1)[4]);
      const D = days.map((x) => dt(x[0])), use = D.slice(-nDays), cache = new Map(), range = [D[Math.max(0, D.length - nDays - 1)], D.at(-1)];
      per[s] = { fut: fut.sym, lot: fut.lot, z: { bin: z.bin, tol: z.tol, buf: z.buf, step: z.step }, days: 0, skip: [] };
      for (const d of use) { const j = D.indexOf(d), pd = D[j - 1]; if (!pd) continue;
        try { const c = await dayCtx(z, F, fut, pd, days[j - 1][4], cache, range), bars = await dayBars(fut.key, d); if (bars.length < 300) { per[s].skip.push(d + ' bars ' + bars.length); continue; }
          per[s].days++; for (const S of strats()) T.push(...S.sim(bars, c.L, z, fut.lot).trades.map((t) => ({ ...t, d, s, st: S.st })));
        } catch (e) { if (/401/.test(e.message)) throw e; per[s].skip.push(d + ' ' + e.message.slice(0, 60)); } }
      console.log(s, JSON.stringify(per[s]));
    } catch (e) { if (/401/.test(e.message)) throw e; per[s] = { err: e.message.slice(0, 160) }; console.log(s, 'fail', e.message); } }
  const sm = (X) => { const x = stats(X); return { n: x.n, win: X.filter((t) => t.net > 0).length, gross: Math.round(X.reduce((a, t) => a + t.gross, 0)), cost: Math.round(X.reduce((a, t) => a + t.cost, 0)), net: Math.round(X.reduce((a, t) => a + t.net, 0)), pf: x.pf }; };
  const ds = [...new Set(T.map((t) => t.d))].sort(), out = { from: ds[0], to: ds.at(-1), per };
  for (const S of strats()) { const X = T.filter((t) => t.st === S.st); out[S.st] = { all: sm(X), bySym: Object.fromEntries(STOCKS.map((s) => [s, sm(X.filter((t) => t.s === s))])), cap1: sized(X, 1, CAP, userCost), cap5: sized(X, 5, CAP, userCost) }; }
  console.log('RESULT ' + JSON.stringify(out)); return out;
}
if (process.argv[1]?.endsWith('stock_levels.js')) run(+process.argv[2] || 20).catch((e) => { console.error(e); process.exit(1); });
