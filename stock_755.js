// Pradeep (18 Dec): "755 ko stocks pr try karo". PAPER ONLY, koi order nahi. Sirf test branch par; main, Render aur Active nahi chhute.
// Strategy Lab ka 755 wala variant (jaisa hai waisa) 10 liquid NSE F&O stocks ke front futures par, 1-min, 1 lot, wahi futCost + slippage.
// Ulta: har trade ki disha ulti (gross ka chinh ulta, kharcha wahi). Din ke hisse daily_search.js SPLIT jaise.
import * as V from './levels.js';
import * as L from './strat_lab.js';
import { partOf } from './daily_search.js';
const { up, C, sess, enc, addD, dt, futsOf, idxDays } = V._int;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const SYMS = ['RELIANCE', 'HDFCBANK', 'ICICIBANK', 'INFY', 'TCS', 'SBIN', 'AXISBANK', 'KOTAKBANK', 'LT', 'BHARTIARTL'];
export const V755 = { 'e.k': 10, eod: '14:50', 'f.m': 0.25, win: ['09:45', '13:30'], cool: 0, side: 0, 'x.sk': 1.5, 'x.tR': 5, 'e.buf': 0, 'e.vol': 0, riskX: 6, maxDay: 1 };

async function getFutures(z, F, from, today) {
  const Lf = futsOf(F).filter((x) => x.exp >= today).map((x) => ({ ...x, live: true }));
  let E = []; try { E = ((await up(`/v2/expired-instruments/expiries?instrument_key=${enc(z.idx)}`))?.data || []).filter((e) => e < today && e >= from).sort(); }
  catch (e) { if (/401/.test(e.message)) throw e; log(z.s, 'expired expiries nahi mile', e.message.slice(0, 100)); }
  for (const e of E) { try { const c = (await up(`/v2/expired-instruments/future/contract?instrument_key=${enc(z.idx)}&expiry_date=${e}`))?.data || [];
    if (c.length) Lf.push({ exp: e, key: c[0].instrument_key, lot: +c[0].lot_size, sym: c[0].trading_symbol, live: false }); } catch (err) { if (/401/.test(err.message)) throw err; } }
  return Lf.sort((a, b) => (a.exp < b.exp ? -1 : 1)); }
async function futBars(f, from, to) { const out = [];
  for (let a = from; a <= to; a = addD(a, 25)) { const b = addD(a, 24) < to ? addD(a, 24) : to;
    const p = f.live ? `/v3/historical-candle/${enc(f.key)}/minutes/1/${b}/${a}` : `/v2/expired-instruments/historical-candle/${enc(f.key)}/1minute/${b}/${a}`;
    try { out.push(...C(await up(p))); } catch (e) { if (/401/.test(e.message)) throw e; log(f.sym, a, b, e.message.slice(0, 100)); } }
  const by = new Map(); for (const x of sess(out)) { const d = dt(x[0]); if (!by.has(d)) by.set(d, []); by.get(d).push(x); } return by; }

export async function loadStocks(syms, nDays) {
  const today = dt(Date.now()), M = await V.masters(), NSE = M.NSE || [], out = [], per = {};
  for (const s of syms) { const P = per[s] = { days: 0, skip: [], contracts: [] };
    try { const F = NSE.filter((x) => x.segment === 'NSE_FO' && x.underlying_symbol === s), uk = F.find((x) => x.underlying_key)?.underlying_key; if (!uk) throw new Error('master mein nahi');
      const z = { s, idx: uk }, I = (await idxDays(z, addD(today, -1), Math.ceil(nDays * 1.6) + 20)).filter((x) => dt(x[0]) < today), D = I.map((x) => dt(x[0])), use = D.slice(-(nDays + 1));
      const futs = await getFutures(z, F, use[0], today), of = (d) => futs.find((f) => f.exp >= d), need = new Map();
      for (let j = 1; j < use.length; j++) { const f = of(use[j]); if (!f) { P.skip.push(use[j] + ' contract nahi'); continue; } if (!need.has(f.key)) need.set(f.key, { f, ds: [] }); need.get(f.key).ds.push(use[j - 1], use[j]); }
      for (const { f, ds } of need.values()) { const S = [...new Set(ds)].sort(), by = await futBars(f, S[0], S.at(-1)); P.contracts.push(`${f.sym}${f.live ? '' : ' (expired)'} ${S[0]}..${S.at(-1)}`);
        for (let j = 1; j < use.length; j++) { const d = use[j], pd = use[j - 1]; if (of(d) !== f) continue; const bars = by.get(d) || [], pb = by.get(pd) || [];
          if (bars.length < 300 || pb.length < 300) { P.skip.push(`${d} bars ${bars.length}/${pb.length}`); continue; }
          const Lv = [{ t: 'PDH', p: Math.max(...pb.map((x) => x[2])) }, { t: 'PDL', p: Math.min(...pb.map((x) => x[3])) }];
          out.push({ s, d, lot: f.lot, bars, L: Lv, pc: pb.at(-1)[4], cp: V.costPtsOf(bars[0][1], f.lot) }); P.days++; } }
      log(s, 'din', P.days, 'skip', P.skip.length, P.contracts.join(' | '));
    } catch (e) { if (/401/.test(e.message)) throw e; P.err = e.message.slice(0, 160); log(s, 'load fail', e.message); } }
  return { days: out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)), per };
}

const r0 = Math.round;
export function sumUp(T) { const g = T.reduce((a, t) => a + t.gross, 0), c = T.reduce((a, t) => a + t.cost, 0), w = T.filter((t) => t.net > 0).length;
  const pos = T.filter((t) => t.net > 0).reduce((a, t) => a + t.net, 0), neg = -T.filter((t) => t.net < 0).reduce((a, t) => a + t.net, 0);
  const rv = T.map((t) => -t.gross - t.cost), rp = rv.filter((x) => x > 0).reduce((a, x) => a + x, 0), rn = -rv.filter((x) => x < 0).reduce((a, x) => a + x, 0);
  return { n: T.length, days: new Set(T.map((t) => t.d)).size, gross: r0(g), cost: r0(c), net: r0(g - c), win: T.length ? r0(w / T.length * 100) : null, pf: neg ? +(pos / neg).toFixed(2) : null,
    rev: { gross: r0(-g), net: r0(-g - c), win: T.length ? r0(rv.filter((x) => x > 0).length / T.length * 100) : null, pf: rn ? +(rp / rn).toFixed(2) : null } }; }
const PART = (d) => { const p = partOf(d); return p === 'fresh' ? (d > '2026-12-15' ? 'after' : 'before') : p; };
export function report(days) { const S = L.stratOf(755), T = L.runS(S, V755, days), parts = ['before', 'train', 'val', 'oldLock', 'after'];
  const res = { strat: S.name, desc: L.describe(S, V755), all: sumUp(T), byPart: {}, bySym: {}, nDays: new Set(days.map((x) => x.d)).size, from: days[0]?.d, to: days.at(-1)?.d };
  for (const p of parts) { const D = days.filter((x) => PART(x.d) === p); res.byPart[p] = { dates: new Set(D.map((x) => x.d)).size, ...sumUp(T.filter((t) => PART(t.d) === p)) }; }
  for (const s of [...new Set(days.map((x) => x.s))]) res.bySym[s] = sumUp(T.filter((t) => t.s === s));
  return res; }

if (process.argv[1]?.split('/').pop() === 'stock_755.js') {
  const n = +process.argv[2] || 140;
  loadStocks(SYMS, n).then(({ days, per }) => { const r = report(days);
    console.log('PER', JSON.stringify(Object.fromEntries(Object.entries(per).map(([k, p]) => [k, { days: p.days, skip: p.skip.length, err: p.err || null, contracts: p.contracts }]))));
    console.log('RESULT', JSON.stringify(r)); }).catch((e) => { console.error(e); process.exit(1); });
}
