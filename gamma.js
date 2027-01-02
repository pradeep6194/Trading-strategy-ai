// gamma.js — /orderflow page ke sabse upar GAMMA box: market CHOPPY (positive gamma) hai ya TRENDING (negative gamma).
// Sirf jaankari, trade signal nahi. Koi order nahi.
//
// Hisaab (aam "naive GEX" convention, SpotGamma jaisa):
//  - Maana: dealers (market makers) CALLS LONG aur PUTS SHORT hain (public calls bechta hai, puts kharidta hai).
//    India mein dealers ki asli position public nahi, isliye yeh ANDAAZA hai.
//  - Har strike, har expiry (nazdeek ki 2): GEX = gamma × OI × S² × 1%  (₹: 1% move par dealer ka delta kitne ₹ badlega).
//    Call ka + , put ka −. Gamma Black-Scholes se, us strike ki IV se (Upstox greeks; na ho to LTP se IV).
//  - Net GEX = saare strikes ka jod, abhi ke spot par.
//  - Zero gamma (gamma flip): spot ko ±6% khiska kar har bhav par net GEX dobara nikalo (IV har strike par wahi);
//    jahan net GEX ka sign badalta hai (spot ke sabse paas), woh level.
//  - Spot zero gamma ke upar (net GEX > 0) = dealers girne par kharidte, badhne par bechte -> bhav ek range mein (CHOPPY).
//    Spot neeche (net GEX < 0) = dealers move ke saath kharidte/bechte -> move badhta hai (TRENDING).
// OI: Upstox chain ka OI quantity (units) mein maana hai; ₹ wala number usi par.
import { parseChain, bs } from './ob_lib.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const GEX_UND = {
  NIFTY: { key: 'NSE_INDEX|Nifty 50', nm: 'NIFTY 50' },
  BANKNIFTY: { key: 'NSE_INDEX|Nifty Bank', nm: 'NIFTY BANK' },
  SENSEX: { key: 'BSE_INDEX|SENSEX', nm: 'SENSEX' }, // 2 Jan 2027: option zones ke liye (BSE option chain, Upstox)
  HDFCBANK: { key: 'NSE_EQ|INE040A01034', nm: 'HDFCBANK' },
  RELIANCE: { key: 'NSE_EQ|INE002A01018', nm: 'RELIANCE' },
  ICICIBANK: { key: 'NSE_EQ|INE090A01021', nm: 'ICICIBANK' },
};
export const GEX = { nExp: 2, band: 0.06, pts: 241, near: 0.003, cacheMs: 120e3 };
export const GEX_NOTE = 'Andaaza: India mein dealers ki position public nahi. Maana hai ki dealers calls long aur puts short hain (aam convention). Option OI aur IV Upstox se, nazdeek ki 2 expiry. Sirf jaankari, trade signal nahi.';

// legs = [{ k, type: 'CE'|'PE', oi, iv, T }] -> net GEX (₹ per 1% move) at spot S
export function netGexAt(legs, S) {
  let g = 0;
  for (const l of legs) { const gm = bs(S, l.k, l.T, l.iv, l.type).gamma; if (fin(gm)) g += (l.type === 'CE' ? 1 : -1) * gm * l.oi * S * S * 0.01; }
  return g;
}
// parsed chains (ob_lib parseChain) -> legs (sirf OI > 0 aur IV wale)
export function legsOf(chains) {
  const out = []; let skipped = 0;
  for (const ch of chains) { if (!ch?.rows) continue;
    for (const r of ch.rows) for (const [type, o] of [['CE', r.ce], ['PE', r.pe]]) {
      if (!o || !(o.oi > 0)) continue;
      if (!(o.iv > 0.005 && o.iv < 5)) { skipped++; continue; }
      out.push({ k: r.k, type, oi: o.oi, iv: o.iv, T: ch.T });
    } }
  return { legs: out, skipped };
}
// spot ke sabse paas jahan net GEX ka sign badle (linear interpolation). Nahi mila to null.
export function zeroGamma(legs, spot, { band = GEX.band, pts = GEX.pts } = {}) {
  const xs = [], ys = [];
  for (let i = 0; i < pts; i++) { const S = spot * (1 - band + (2 * band * i) / (pts - 1)); xs.push(S); ys.push(netGexAt(legs, S)); }
  let best = null; const take = (x) => { if (best == null || Math.abs(x - spot) < Math.abs(best - spot)) best = x; };
  for (let i = 0; i < pts; i++) {
    if (ys[i] === 0) { take(xs[i]); continue; }
    if (i && ys[i - 1] !== 0 && Math.sign(ys[i - 1]) !== Math.sign(ys[i])) take(xs[i - 1] + ((xs[i] - xs[i - 1]) * ys[i - 1]) / (ys[i - 1] - ys[i]));
  }
  return { flip: best, curve: xs.map((x, i) => [Math.round(x * 100) / 100, Math.round(ys[i] / 1e5) / 100]).filter((_, i) => i % 4 === 0 || i === pts - 1) }; // curve: [bhav, ₹ Cr]
}
// ───────── OPTION ZONES (Pradeep 2 Jan 2027, dr1bex reel: "NDX 26,000 options" wali grey patti chart par) ─────────
// Reel mein NDX ke bade strike (26000) ko NQ future ke bhav par (26287) patti bana kar dikhaya, aur bhav us patti par gira -> bhaari bikri ->
// candle patti ke neeche band nahi hui, wapas upar band hui -> long. Yahan wahi patti: nazdeek ki expiry (chains[0]) ke jin strikes par sabse
// zyada OI (CE + PE) khula hai, spot ke ±ZONE.band ke andar, top ZONE.n. Future ke bhav par le jaana page karta hai (strike + future − spot).
// pct = jis taraf ka OI zyada uska hissa (PE zyada = neeche support jaisa "put wall", CE zyada = upar "call wall"). coi = aaj ka OI badlaav.
// Andaaza: reel wala trader apne levels kaise chunta hai, reel mein nahi bataya. Bade OI wale strike aam tareeka hai. Sirf jaankari, koi order nahi.
export const ZONE = { n: 5, band: 0.03, hwStep: 0.25, hwPct: 0.0003 };
export function optZones(chains, o = {}) {
  const n = o.n ?? ZONE.n, band = o.band ?? ZONE.band, ch = (chains || []).find((c) => c?.rows?.length && c.spot > 0);
  if (!ch) return null;
  const spot = ch.spot, step = fin(ch.step) && ch.step > 0 ? ch.step : null;
  const rows = ch.rows.filter((r) => Math.abs(r.k - spot) <= spot * band).map((r) => {
    const ce = r.ce?.oi || 0, pe = r.pe?.oi || 0, tot = ce + pe;
    return { k: r.k, ce: Math.round(ce), pe: Math.round(pe), tot, cv: Math.round(r.ce?.vol || 0), pv: Math.round(r.pe?.vol || 0),
      coi: Math.round(ce - (r.ce?.poi || 0)), poi: Math.round(pe - (r.pe?.poi || 0)) };
  }).filter((r) => r.tot > 0);
  if (!rows.length) return null;
  const all = rows.reduce((a, r) => a + r.tot, 0);
  const top = [...rows].sort((a, b) => b.tot - a.tot).slice(0, n).map((r, i) => {
    const dom = r.pe > r.ce ? 'PE' : 'CE', pct = Math.round((Math.max(r.ce, r.pe) / r.tot) * 100);
    return { k: r.k, rank: i + 1, dom, pct, wall: pct >= 60 ? (dom === 'PE' ? 'put' : 'call') : 'dono', share: Math.round((r.tot / all) * 1000) / 10,
      ce: r.ce, pe: r.pe, cv: r.cv, pv: r.pv, coi: r.coi, poi: r.poi };
  }).sort((a, b) => b.k - a.k);
  const hw = Math.round(Math.max((step || 0) * ZONE.hwStep, spot * ZONE.hwPct) * 100) / 100;
  return { expiry: ch.expiry, spot, step, hw, zones: top };
}
// raw = [{ expiry, data: Upstox /v2/option/chain ka data }] -> page ka box
export function gexOf(raw, now = Date.now()) {
  const chains = raw.map((x) => parseChain(x.data, now)).filter((c) => c && c.rows.length && c.spot > 0);
  if (!chains.length) return { error: 'option chain khaali mila' };
  const spot = chains[0].spot, { legs, skipped } = legsOf(chains);
  if (legs.length < 10) return { error: 'option chain mein kaafi strikes nahi (' + legs.length + ')' };
  const net = netGexAt(legs, spot), { flip, curve } = zeroGamma(legs, spot);
  // strike-wise net GEX (abhi ke spot par): sabse bade + aur − strikes
  const byK = new Map(); for (const l of legs) { const g = (l.type === 'CE' ? 1 : -1) * bs(spot, l.k, l.T, l.iv, l.type).gamma * l.oi * spot * spot * 0.01; if (fin(g)) byK.set(l.k, (byK.get(l.k) || 0) + g); }
  const ks = [...byK.entries()], top = (sgn) => ks.filter(([, g]) => sgn * g > 0).sort((a, b) => sgn * (b[1] - a[1])).slice(0, 2).map(([k, g]) => ({ k, cr: Math.round(g / 1e5) / 100 }));
  const regime = net > 0 ? 'choppy' : net < 0 ? 'trending' : 'flat';
  const dist = fin(flip) ? (spot - flip) / spot : null;
  return {
    spot, flip: fin(flip) ? Math.round(flip * 100) / 100 : null, dist, near: dist != null && Math.abs(dist) < GEX.near,
    netCr: Math.round(net / 1e5) / 100, // ₹ crore per 1% move
    regime, label: regime === 'choppy' ? 'CHOPPY (positive gamma)' : regime === 'trending' ? 'TRENDING (negative gamma)' : 'FLAT (gamma zero ke paas)',
    zones: optZones(chains), expiries: chains.map((c) => c.expiry), nLegs: legs.length, skipped, posK: top(1), negK: top(-1), curve, at: new Date(now).toISOString(), note: GEX_NOTE,
  };
}
// network: upGet = flow.js upGet (Upstox, token wala). Expiry list din mein ek baar (EXP cache).
const EXP = new Map();
export async function fetchGex(s, upGet, now = Date.now(), und = null) { // und = search kiye F&O stock ka { key: NSE_EQ|..., nm }
  const u = und || GEX_UND[s]; if (!u) return { na: true, error: s + ' ke liye gamma nahi: sirf NIFTY, BANKNIFTY, SENSEX, HDFCBANK, RELIANCE, ICICIBANK aur search kiye F&O stock. MCX ka option chain yahan nahi aata.' };
  const today = new Date(now + 19800e3).toISOString().slice(0, 10);
  let ex = EXP.get(s); if (!ex || ex.d !== today) {
    const c = (await upGet(`/v2/option/contract?instrument_key=${encodeURIComponent(u.key)}`)).data || [];
    ex = { d: today, list: [...new Set(c.map((x) => x.expiry).filter((e) => typeof e === 'string' && e.slice(0, 10) >= today).map((e) => e.slice(0, 10)))].sort() }; EXP.set(s, ex); }
  const exps = ex.list.filter((e) => Date.parse(e + 'T15:30:00+05:30') > now).slice(0, GEX.nExp);
  if (!exps.length) return { error: 'expiry nahi mili' };
  const raw = []; for (const e of exps) raw.push({ expiry: e, data: (await upGet(`/v2/option/chain?instrument_key=${encodeURIComponent(u.key)}&expiry_date=${e}`)).data || [] });
  return { s, und: u.nm, ...gexOf(raw, now) };
}
// FLOW_MOCK / tests: nakli chain (Upstox jaisa format). callHeavy = calls ka OI zyada (positive gamma).
// flipK: is strike se neeche puts bhaari, upar calls bhaari (beech mein kahin zero gamma).
export function mockChain(spot, expiry, { callHeavy = true, flipK = null, step = 50, n = 30 } = {}) {
  const atm = Math.round(spot / step) * step, rows = [];
  for (let i = -n; i <= n; i++) { const k = atm + i * step, d = Math.abs(k - spot) / (step * 6), base = Math.round(4e6 * Math.exp(-d * d));
    const ch = flipK != null ? k >= flipK : callHeavy, ce = ch ? base * 2 : Math.round(base / 2), pe = ch ? Math.round(base / 2) : base * 2;
    rows.push({ expiry, strike_price: k, underlying_spot_price: spot, pcr: 1,
      call_options: { instrument_key: 'C' + k, market_data: { ltp: 10, oi: ce, volume: 1 }, option_greeks: { iv: 14, delta: 0.5, gamma: 0.001 } },
      put_options: { instrument_key: 'P' + k, market_data: { ltp: 10, oi: pe, volume: 1 }, option_greeks: { iv: 14, delta: -0.5, gamma: 0.001 } } }); }
  return rows;
}
