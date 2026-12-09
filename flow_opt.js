// flow_opt.js — /flow-opt page: wahi PICK signal, lekin futures ki jagah OPTION BUYING ka paper record. Koi order nahi lagta.
// Niyam (pehle se tay):
//  - Jis minute stock PICK-BULLISH#1-3 / PICK-BEARISH#1-3 bane (09:30-14:45): bullish = ATM CE, bearish = ATM PE khareedo, 1 lot, ask par.
//    Expiry: sabse nazdeek wali (stock options monthly), agar usme 3 din se kam bache hon to agli. ATM = spot ke sabse paas ka strike.
//  - Exit stock ke card se (futures record jaisa): spot stop chhua = 'stop', spot t2 chhua = 'target', 15:15 = 'eod'. Option bid par becho.
//    Spot ke 1-min bar ne beech mein stop/t2 chhua to bhi exit — tab option ka us waqt ka bid (sahi us second ka bhav nahi, nazdeek ka).
//  - Kharcha: ob_lib legCost (brokerage Rs 20/order, STT 0.15% sell premium par, NSE txn, SEBI, stamp, GST).
//  - R = net / poora premium (1R = premium zero). Spread 15% se zyada (bahut illiquid) ho to trade nahi.
// Table flow_opt_trades, report lab_kv flow_opt_paper.
import { ist, legCost, fillBuy, fillSell } from './ob_lib.js';
import { P } from './flow_paper.js';

export const OPT_RULES = 'PICK-BULLISH/BEARISH #1-3 (09:30-14:45) -> ATM CE (bullish) / ATM PE (bearish), nazdeek ki expiry (3 din se kam ho to agli), 1 lot, ask par · exit: stock ka spot stop / t2 / 15:15, bid par · options kharcha (STT 0.15%) shamil · spread > 15% = trade nahi';
export const MAX_SPREAD = 0.15;
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null), iso = (t) => new Date(t).toISOString();
const dirOf = (t) => (t.side === 'long' ? 1 : -1);
// newPicks (flow_paper) isi key se 'aaj le liya' dekhta hai — dono ek hi format: SYM + L/S
export const optKeyOf = (sym, sd) => sym + (sd === 'b' || sd === 'long' ? 'L' : 'S');

// expiry: contracts = [{expiry}] -> sabse nazdeek jisme >= 3 din bache
export function chooseExpiry(contracts, now) {
  const today = ist(now).date, dte = (e) => Math.round((Date.parse(e) - Date.parse(today)) / 864e5);
  const ex = [...new Set((contracts || []).map((c) => c.expiry))].filter((e) => e && e >= today).sort();
  return ex.find((e) => dte(e) >= 3) || null;
}
// chain = Upstox /v2/option/chain ka data (rows). Lauta: ATM CE/PE ka quote.
export function atmOf(chain, type) {
  const rows = (chain || []).filter((r) => r && +r.strike_price > 0); if (!rows.length) return null;
  const spot = +rows[0].underlying_spot_price; if (!(spot > 0)) return null;
  const r = rows.reduce((b, x) => (Math.abs(+x.strike_price - spot) < Math.abs(+b.strike_price - spot) ? x : b), rows[0]);
  const o = type === 'CE' ? r.call_options : r.put_options, md = o?.market_data || {}; if (!o?.instrument_key) return null;
  return { key: o.instrument_key, strike: +r.strike_price, type, expiry: r.expiry, spot, ltp: +md.ltp || 0, bid: +md.bid_price || 0, ask: +md.ask_price || 0, oi: +md.oi || 0, iv: +o.option_greeks?.iv || null, delta: +o.option_greeks?.delta || null };
}
const spreadOf = (q) => (q.ask > 0 && q.bid > 0 ? (q.ask - q.bid) / ((q.ask + q.bid) / 2) : 1);
const fmtExp = (e) => new Date(e + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function openOpt(row, o, now, lot) {
  const dir = row.sd === 'b' ? 1 : -1, lv = row.lv, type = dir > 0 ? 'CE' : 'PE'; if (!lv || !o || o.type !== type) return null;
  const qty = Math.round(+lot); if (!(qty >= 1)) return null;
  if (!(o.ltp > 0) || spreadOf(o) > MAX_SPREAD) return null;
  const entry = r2(fillBuy(o)); if (!(entry > 0)) return null;
  const d = ist(now).date, opt = `${o.strike} ${type} · ${fmtExp(o.expiry)}`;
  return { id: `${d}-${row.s}-${type}`, d, sym: row.s, side: dir > 0 ? 'long' : 'short', rule: row.rule, rk: row.rk, cv: row.cv, score: row.S, build: row.b || null,
    opt_key: o.key, expiry: o.expiry, strike: o.strike, opt_type: type, spot_entry: o.spot, entry_at: iso(now), entry, stop: lv.stop, t1: lv.t1, t2: lv.t2, qty, risk: entry,
    status: 'open', mfe_r: 0, mae_r: 0, t1_at: null, extra: { opt, lot: qty, ltp: o.ltp, bid: o.bid, ask: o.ask, iv: o.iv, delta: o.delta, oi: o.oi, spread: r2(spreadOf(o) * 100) } };
}
export const optCost = (tr, px) => legCost('BUY', tr.entry, tr.qty) + legCost('SELL', px, tr.qty);
export function closeOpt(tr, px, reason, now, spot) {
  const gross = (px - tr.entry) * tr.qty, cost = optCost(tr, px);
  Object.assign(tr, { status: 'closed', exit: px, exit_at: iso(now), reason, spot_exit: spot ?? null, gross: r2(gross), cost: r2(cost), net: r2(gross - cost), r: r2((px - tr.entry) / tr.entry), net_r: r2((gross - cost) / (tr.entry * tr.qty)) });
  return tr;
}
export function markOpt(tr, px, spot, now) {
  const net = (px - tr.entry) * tr.qty - optCost(tr, px), r = net / (tr.entry * tr.qty);
  tr.mfe_r = r2(Math.max(tr.mfe_r || 0, r)); tr.mae_r = r2(Math.min(tr.mae_r || 0, r));
  tr.extra = { ...(tr.extra || {}), cur: px, upnl: r2(net), cur_r: r2(r), spot_cur: spot, cur_at: iso(now) };
}
// spot = stock ka bhav (cash), oq = option quote {ltp,bid,ask}. hit = 1-min bar se mila stop/target (optional). Lauta: exit kaaran ya null.
export function manageOpt(tr, spot, oq, now, hit = null) {
  if (tr.status !== 'open' || !(spot > 0)) return null; const dir = dirOf(tr);
  const px = oq && (oq.bid > 0 || oq.ltp > 0) ? r2(fillSell(oq)) : null;
  if (!tr.t1_at && dir * (spot - tr.t1) >= 0) tr.t1_at = iso(now);
  const reason = hit || (dir * (spot - tr.stop) <= 0 ? 'stop' : dir * (spot - tr.t2) >= 0 ? 'target' : ist(now).min >= P.exitAt ? 'eod' : null);
  if (!(px > 0)) return null; // option ka bhav nahi: agli baar
  if (reason) { closeOpt(tr, px, reason, now, spot); if (hit) tr.extra = { ...(tr.extra || {}), via: '1m' }; return reason; }
  markOpt(tr, px, spot, now); return null;
}
// spot ke 1-min bar (entry ke baad ke, poore) ne stop/t2 chhua? ek bar mein dono = stop.
export function barHit(tr, bars, now) {
  const dir = dirOf(tr), e0 = Math.floor(Date.parse(tr.entry_at) / 60e3) * 60e3 + 60e3;
  for (const [t, , h, l] of bars) { if (t < e0 || t + 60e3 > now) continue; const best = dir > 0 ? h : l, worst = dir > 0 ? l : h;
    if (dir * (worst - tr.stop) <= 0) return 'stop'; if (dir * (best - tr.t2) >= 0) return 'target'; }
  return null;
}
export const OPT_COLS = ['id', 'd', 'sym', 'side', 'rule', 'rk', 'cv', 'score', 'build', 'opt_key', 'expiry', 'strike', 'opt_type', 'spot_entry', 'spot_exit', 'entry_at', 'entry', 'stop', 't1', 't2', 'qty', 'risk', 'status', 'exit_at', 'exit', 'reason', 'gross', 'cost', 'net', 'r', 'net_r', 'mfe_r', 'mae_r', 't1_at', 'extra'];
export const optRow = (t) => ({ ...Object.fromEntries(OPT_COLS.map((k) => [k, t[k] ?? null])), updated_at: new Date().toISOString() });

// Upstox se ATM option (expiry contracts se, quote chain se). get = flow.js upstoxGet.
const expCache = new Map();
export async function fetchAtm(get, eqKey, type, now) {
  let exp = expCache.get(eqKey);
  if (!exp || exp < ist(now).date) { const c = (await get(`/v2/option/contract?instrument_key=${encodeURIComponent(eqKey)}`)).data || []; exp = chooseExpiry(c, now); if (!exp) return null; expCache.set(eqKey, exp); }
  const ch = (await get(`/v2/option/chain?instrument_key=${encodeURIComponent(eqKey)}&expiry_date=${exp}`)).data || [];
  return atmOf(ch, type);
}

// nakli trades (FLOW_MOCK page ke liye)
export function mockOptTrades(now = Date.now()) {
  const out = [], d0 = ist(now).date, syms = ['FORTIS', 'ICICIGI', 'UNOMINDA', 'TATAELXSI', 'CROMPTON', 'MAXHEALTH'];
  for (let i = 0; i < 10; i++) { const d = new Date(Date.parse(d0) - Math.floor(i / 5) * 864e5).toISOString().slice(0, 10), sd = i % 2 ? 'r' : 'b', sp = 600 + i * 40, dir = sd === 'b' ? 1 : -1, type = dir > 0 ? 'CE' : 'PE';
    const o = { key: 'NSE_FO|' + i, strike: Math.round(sp / 10) * 10, type, expiry: '2026-12-29', spot: sp, ltp: 18 + i, bid: 17.9 + i, ask: 18.1 + i };
    const tr = openOpt({ s: syms[i % syms.length], sd, rule: `PICK-${dir > 0 ? 'BULLISH' : 'BEARISH'}#${(i % 3) + 1}`, rk: (i % 3) + 1, cv: 75, S: 0.5, lv: { stop: sp - dir * sp * 0.006, t1: sp + dir * sp * 0.008, t2: sp + dir * sp * 0.015 } }, o, Date.parse(d + 'T04:30:00Z') + i * 6e5, [500, 1100, 250, 375][i % 4]);
    tr.id += i; if (i < 2 && d === d0) { markOpt(tr, tr.entry * (i ? 0.85 : 1.2), sp, now); out.push(tr); continue; }
    closeOpt(tr, tr.entry * [0.7, 1.6, 1.05][i % 3], ['stop', 'target', 'eod'][i % 3], Date.parse(tr.entry_at) + 36e5, sp); out.push(tr); }
  return out;
}
