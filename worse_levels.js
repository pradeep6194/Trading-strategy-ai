// BACKTEST ONLY, sirf branch claude/level-stocks-test. Pradeep (18 Dec): "To us se bhi bura create karo".
// No. 1 ke versions jo aur zyada baar haarein (stop paas, target door), NIFTY/BANKNIFTY/SENSEX pichhle N din, 1 lot, wahi kharche.
// Har version ulta (rev) bhi. Kuch bhi Supabase mein nahi likhta; nateeja log mein "RESULT {json}".
import { LV_INS, masters, simDay, _int, _lv } from './levels.js';
const { mine, futsOf, idxDays, dt, addD } = _int, { dayCtx, dayBars } = _lv;
export const GRID = [];
for (const bufX of [1, 0.3, 0.01]) for (const tgtR of [0, 3, 5, 8]) GRID.push({ bufX, tgtR });
export const key = (v) => `buf${v.bufX}_t${v.tgtR || 'lvl'}`;
export function agg(X) { const n = X.length, r = (k) => Math.round(X.reduce((a, t) => a + t[k], 0));
  return { n, lossNet: n ? Math.round((100 * X.filter((t) => t.net <= 0).length) / n) : null, lossGross: n ? Math.round((100 * X.filter((t) => t.gross <= 0).length) / n) : null, gross: r('gross'), cost: r('cost'), net: r('net'),
    bySym: Object.fromEntries([...new Set(X.map((t) => t.s))].map((s) => { const Y = X.filter((t) => t.s === s); return [s, [Y.length, Math.round(Y.reduce((a, t) => a + t.gross, 0)), Math.round(Y.reduce((a, t) => a + t.net, 0))]]; })) }; }
export async function run(nDays = 20) {
  const today = dt(Date.now()), M = await masters(), out = {}, T = {};
  for (const v of GRID) for (const rev of [false, true]) T[key(v) + (rev ? '_rev' : '')] = [];
  let from = null, to = null;
  for (const z of LV_INS) { const F = mine(M, z), fut = futsOf(F).find((x) => x.exp >= today); if (!fut) { console.log(z.s, 'no fut'); continue; }
    const days = (await idxDays(z, addD(today, -1), 50)).filter((x) => dt(x[0]) < today), D = days.map((x) => dt(x[0])), use = D.slice(-nDays), cache = new Map(), range = [D[Math.max(0, D.length - nDays - 1)], D.at(-1)];
    for (const d of use) { const j = D.indexOf(d), pd = D[j - 1]; if (!pd) continue;
      try { const c = await dayCtx(z, F, fut, pd, days[j - 1][4], cache, range), bars = await dayBars(fut.key, d); if (bars.length < 300) continue;
        from = !from || d < from ? d : from; to = !to || d > to ? d : to;
        for (const v of GRID) for (const rev of [false, true]) T[key(v) + (rev ? '_rev' : '')].push(...simDay(bars, c.L, z, fut.lot, { vr: { bufX: v.bufX, tgtR: v.tgtR, rev } }).trades.map((t) => ({ ...t, d, s: z.s })));
      } catch (e) { if (/401/.test(e.message)) throw e; console.log(z.s, d, e.message.slice(0, 80)); } }
    console.log(z.s, 'done'); }
  for (const [k, X] of Object.entries(T)) out[k] = agg(X);
  console.log('RESULT ' + JSON.stringify({ from, to, out })); return out;
}
if (process.argv[1]?.endsWith('worse_levels.js')) run(+process.argv[2] || 20).catch((e) => { console.error(e); process.exit(1); });
