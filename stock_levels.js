// PAPER/BACKTEST ONLY, sirf branch claude/level-stocks-test. Pradeep (18 Dec): "Ye stocks me kesha performance degi" (no. 1 aur 1R).
// 10 stock futures (front contract, 1 lot), pichhle N din, wahi simDay. Index ke level/buffer bhav ke anupaat mein (NIFTY ke hisaab se).
// Kuch bhi Supabase mein nahi likhta; nateeja log mein "RESULT {json}".
import { stats, LV_STRATS, masters, _int, _lv } from './levels.js';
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
const strats = () => LV_STRATS.filter((S) => S.st === 's1' || S.st === 's1r');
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
  for (const S of strats()) { const X = T.filter((t) => t.st === S.st); out[S.st] = { all: sm(X), bySym: Object.fromEntries(STOCKS.map((s) => [s, sm(X.filter((t) => t.s === s))])) }; }
  console.log('RESULT ' + JSON.stringify(out)); return out;
}
if (process.argv[1]?.endsWith('stock_levels.js')) run(+process.argv[2] || 20).catch((e) => { console.error(e); process.exit(1); });
