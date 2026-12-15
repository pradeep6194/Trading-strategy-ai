// convhist.js — option-buying engine ki CONVICTION pichhle din ke liye dobara banana (reel strategies ke gate ke liye).
// Wahi ob_replay.replay() (features -> factors -> composite) chalta hai, har 5-min bar band hone par, look-ahead nahi.
// Data: Upstox ke ABHI chalu contracts (index 1m, VIX 1m, futures 1m+OI, options 5m+OI) + NSE FII CSV.
// History mein nahi milta (live engine mein hota hai): order-book imbalance, Yahoo global cues, news, FII cash, breadth (shares) —
// engine unhe "missing" maanta hai (coverage kam), nakli data nahi. Expire ho chuke weekly options yahan nahi milte:
// us din agla chalu expiry use hota hai (SENSEX ke shuru ke din isse thoda alag).
import { ist } from './ob_lib.js';
import { cleanWeights } from './ob_brain.js';
import { replay, T0 } from './ob_replay.js';
import { parseParticipant, fiiDerived } from './ob_feeds.js';

export const CONV = { min: 0.35, groups: 3, maxAgeMin: 11 }; // ob_lib CFG.minConviction / minGroupsAgree; snapshot 11 min se purana = data nahi

// series: [{ t (ms, snapshot ka waqt), D, conv, ga }] waqt ke kram mein -> gate(dir, atMs) = { ok, why, c }
export function convGate(series, cfg = CONV) {
  const S = [...(series || [])].sort((a, b) => a.t - b.t);
  return (dir, atMs) => {
    let c = null; for (const x of S) { if (x.t > atMs) break; c = x; }
    if (!c || atMs - c.t > cfg.maxAgeMin * 60e3) return { ok: false, why: 'conviction data nahi', c: null };
    const why = []; if (!(dir * c.D > 0)) why.push(`conviction ulta (${c.D > 0 ? 'BULL' : c.D < 0 ? 'BEAR' : '0'})`);
    if (!(c.conv >= cfg.min)) why.push(`conv ${(+c.conv).toFixed(2)}<${cfg.min}`); if (!(c.ga >= cfg.groups)) why.push(`groups ${c.ga}<${cfg.groups}`);
    return { ok: !why.length, why: why.join(', '), c };
  };
}
// live engine ka lab_kv ob_state.symbols[sym] -> ek snapshot (groupsAgree wahi niyam: group s ka sign = D ka sign aur |s| >= 0.15)
export function snapOf(sym, at) {
  if (!sym || !(typeof sym.D === 'number') || !(typeof sym.conv === 'number') || sym.pre) return null; const dir = Math.sign(sym.D);
  const ga = dir ? Object.values(sym.groups || {}).filter((s) => Math.sign(s) === dir && Math.abs(s) >= 0.15).length : 0;
  return { t: at, D: sym.D, conv: sym.conv, ga };
}

// ── Upstox se D (ob_replay ka data shape) ──
const bar1 = (x) => ({ t: x[0], m: ist(x[0]).min, o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] || 0, oi: x[6] || 0 });
const byDay = (arr) => { const M = new Map(); for (const x of arr) { const b = bar1(x), d = ist(x[0]).date; if (!M.has(d)) M.set(d, []); M.get(d).push(b); } return M; };
const inSess = (x) => { const m = ist(x[0]).min; return m >= 555 && m <= 929; };

// io = { up(path) -> json, C(json) -> rows [t,o,h,l,c,v,oi], fetchText(url) -> text|null, log }
export async function buildD(io, z, F, days, prior) {
  const enc = encodeURIComponent, all = [...prior, ...days], from = all[0], to = all.at(-1);
  const rng = async (key, unit, n, a, b) => io.C(await io.up(`/v3/historical-candle/${enc(key)}/${unit}/${n}/${b}/${a}`));
  const idx1 = (await rng(z.idx, 'minutes', 1, from, to)).filter(inSess), vix1 = (await rng('NSE_INDEX|India VIX', 'minutes', 1, from, to)).filter(inSess);
  const dayFrom = new Date(T0(from) - 420 * 864e5).toISOString().slice(0, 10);
  const nd = await rng(z.idx, 'days', 1, dayFrom, to), vd = await rng('NSE_INDEX|India VIX', 'days', 1, dayFrom, to);
  const futs = F.filter((x) => x.instrument_type === 'FUT').map((x) => ({ E: ist(+x.expiry).date, key: x.instrument_key, lot: +x.lot_size })).sort((a, b) => (a.E < b.E ? -1 : 1)).filter((x) => x.E >= to);
  const fut = []; if (futs[0]) fut.push({ E: futs[0].E, by: byDay((await rng(futs[0].key, 'minutes', 1, from, to)).filter(inSess)) });
  // options: chalu expiries (pehle 2 poore, teesra sirf ATM ke paas — term structure IV)
  const opts = F.filter((x) => x.instrument_type === 'CE' || x.instrument_type === 'PE'), exps = [...new Set(opts.map((x) => ist(+x.expiry).date))].sort().filter((e) => e >= days[0]);
  const lo = Math.min(...idx1.map((x) => x[3])), hi = Math.max(...idx1.map((x) => x[2])), opt = new Map(); let nOpt = 0;
  for (const [j, E] of exps.slice(0, 3).entries()) {
    const band = j < 2 ? 0.025 : 0.008, sel = opts.filter((x) => ist(+x.expiry).date === E && +x.strike_price >= lo * (1 - band) && +x.strike_price <= hi * (1 + band) && +x.strike_price % z.step === 0);
    const by = new Map(); let lot = null;
    for (const o of sel) { let rows = []; try { rows = (await rng(o.instrument_key, 'minutes', 5, from, to)).filter(inSess); } catch (e) { if (/401/.test(e.message)) throw e; }
      if (!rows.length) continue; lot = +o.lot_size; nOpt++; const M = new Map();
      for (const x of rows) { const d = ist(x[0]).date; if (!M.has(d)) M.set(d, []); M.get(d).push({ m: ist(x[0]).min, o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] || 0, oi: x[6] || 0 }); }
      by.set(`${o.instrument_type}|${+o.strike_price}`, M); }
    if (by.size) opt.set(E, { lot, by });
  }
  // FII (NSE participant OI CSV, shaam ko aati hai — replay din d par sirf pehle ki CSV dekhta hai)
  const fii = new Map(); for (const d of all) { const dd = d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4); let row = null;
    try { const t = await io.fetchText(`https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${dd}.csv`); row = t ? parseParticipant(t)?.FII || null : null; } catch { row = null; }
    const x = row && fiiDerived(row); if (x) fii.set(d, x); }
  const D = { sym: z.s, lot: futs[0]?.lot || 1, days, n1: byDay(idx1), v1: byDay(vix1), eq: null, fut, opt, exps: [...opt.keys()].sort(), fii,
    ndaily: nd.map((x) => ({ t: T0(ist(x[0]).date), o: x[1], h: x[2], l: x[3], c: x[4], v: 0 })), vdaily: vd.map((x) => ({ t: T0(ist(x[0]).date), c: x[4] })) };
  io.log(z.s, 'conv data:', 'index 1m', idx1.length, 'vix 1m', vix1.length, 'daily', nd.length, 'fut', fut[0]?.E, 'expiries', D.exps.join(','), 'options', nOpt, 'fii', fii.size);
  return { D, info: { expiries: D.exps, options: nOpt, fii: fii.size, daily: nd.length } };
}

// D -> conviction series (har 5-min bar, entry window ke andar) ; weights = cleanWeights(ob_weights) jaise live
export async function convSeries(D, weights = null) {
  const rows = []; await replay(D, { rows, weights, quiet: true });
  return rows.map((r) => ({ t: T0(r.d) + r.t * 60e3, d: r.d, D: r.D, conv: r.conv, ga: r.ga, cov: r.cov }));
}
export { cleanWeights };
