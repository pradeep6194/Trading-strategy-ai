// /absorb: "absorption + context" (FULL) niyam ka live PAPER record, NIFTY aur BANKNIFTY front futures. Koi asli order nahi.
// Niyam wahi jo 13 Nov - 11 Dec ke backtest (adhoc absorbed2, book FULL) mein chala; yahan kuch nahi badla:
//  LEVEL (din shuru hone se pehle): pichhle din ka POC + 3 bade volume node (front futures 1-min volume profile), pichhle din ka high/low,
//    value area (pichhle din ke volume ka 70%: VAH/VAL), options wall (pichhle din ke close par sabse zyada OI wala CE aur PE strike,
//    nazdeeki expiry, basis jod kar), aur aaj ka chalta VWAP.
//  BHAARI ORDER (proxy): 1-min candle ka volume >= 3x pichhle 30 candle ka median; close pichhle close se upar = kharida, neeche = becha.
//    Level candle ki range (+-tol) mein ho.
//  CONTEXT: (1) gamma: pichhle din ke close par net GEX (call gamma*OI - put gamma*OI) > 0 (10+ strikes) = range din, warna us din trade nahi.
//    (2) bhaari candle ka extreme value area ke andar ho to noise, trade nahi.
//  BHAV NAHI BADHA: agli 3 candle mein bhaari candle ka high (kharid) / low (bikri) nahi tuta => 3rd candle ke close par ulta trade.
//  STOP bhaari candle ke paar (+buf). TARGET: sabse nazdeek level jo >= 1R door ho, warna 3R. 15:15 par band. Entry 09:30-14:30,
//  ek instrument ka ek waqt ek trade, din mein max 6. 1 lot, slippage 0.005% (stop/EOD), kharcha futCost.
import zlib from 'node:zlib';
import { futCost } from './flow_paper.js';

export const AB_INS = [
  { s: 'NIFTY', idx: 'NSE_INDEX|Nifty 50', bin: 5, tol: 6, buf: 3, step: 100, band: 0.04 },
  { s: 'BANKNIFTY', idx: 'NSE_INDEX|Nifty Bank', bin: 10, tol: 15, buf: 8, step: 100, band: 0.05 },
];
export const AB_RULES = { heavy: 3, look: 30, minBars: 15, confirm: 3, slip: 0.00005, from: '09:30', to: '14:30', eod: '15:15', maxDay: 6, minR: 1, capR: 3, hvn: 3 };
const R = AB_RULES;
const I = (t) => new Date(t + 5.5 * 36e5).toISOString();
export const hm = (t) => I(t).slice(11, 16), dt = (t) => I(t).slice(0, 10);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;

// ── pichhle din ka volume profile: POC, bade node (HVN), value area 70%, high/low ──
export function profileOf(pbars, z) {
  const vp = new Map(); for (const b of pbars) { const lo = Math.floor(b[3] / z.bin), hi = Math.floor(b[2] / z.bin), n = hi - lo + 1; for (let k = lo; k <= hi; k++) vp.set(k, (vp.get(k) || 0) + b[5] / n); }
  const ks = [...vp.keys()].sort((a, b) => a - b), vmax = Math.max(...vp.values()), poiK = ks.find((k) => vp.get(k) === vmax), tot = [...vp.values()].reduce((s, v) => s + v, 0);
  let lo = poiK, hi = poiK, acc = vmax; while (acc < 0.7 * tot && (vp.has(lo - 1) || vp.has(hi + 1))) { const dn = vp.get(lo - 1) || 0, upv = vp.get(hi + 1) || 0; if (upv >= dn) { hi++; acc += upv; } else { lo--; acc += dn; } }
  const peaks = ks.filter((k) => k !== poiK && vp.get(k) >= 0.5 * vmax && [-3, -2, -1, 1, 2, 3].every((o) => (vp.get(k + o) || 0) <= vp.get(k))).sort((a, b) => vp.get(b) - vp.get(a));
  const hv = []; for (const k of peaks) { if (hv.length >= R.hvn) break; if ([poiK, ...hv].every((h) => Math.abs(h - k) >= 4)) hv.push(k); }
  return { poc: (poiK + 0.5) * z.bin, hvn: hv.map((k) => (k + 0.5) * z.bin), VAL: lo * z.bin, VAH: (hi + 1) * z.bin, PDH: Math.max(...pbars.map((b) => b[2])), PDL: Math.min(...pbars.map((b) => b[3])) };
}

// ── Black-Scholes: close bhav se IV (bisection), phir gamma. r = 6% ──
const Nd = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
function bs(t, S, K, T, v, r = 0.06) { const d1 = (Math.log(S / K) + (r + v * v / 2) * T) / (v * Math.sqrt(T)), d2 = d1 - v * Math.sqrt(T); return t === 'CE' ? S * Nd(d1) - K * Math.exp(-r * T) * Nd(d2) : K * Math.exp(-r * T) * Nd(-d2) - S * Nd(-d1); }
export function gammaOf(t, S, K, T, px) {
  const intr = Math.max(0, t === 'CE' ? S - K : K - S); if (!(px > intr + 0.05)) return null; let a = 0.01, b = 3;
  if (bs(t, S, K, T, a) > px || bs(t, S, K, T, b) < px) return null; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (bs(t, S, K, T, m) > px) b = m; else a = m; }
  const v = (a + b) / 2, d1 = (Math.log(S / K) + (0.06 + v * v / 2) * T) / (v * Math.sqrt(T)); return Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) / (S * v * Math.sqrt(T));
}
// rows: [{ t: 'CE'|'PE', st, px, oi }] pichhle din ke close par. Ty = expiry tak saal.
export function chainCtx(rows, S0, Ty) {
  let cw = null, pw = null, gex = 0, ng = 0;
  for (const r of rows) { if (!r.oi) continue; if (r.t === 'CE' && (!cw || r.oi > cw.oi)) cw = { st: r.st, oi: r.oi }; if (r.t === 'PE' && (!pw || r.oi > pw.oi)) pw = { st: r.st, oi: r.oi };
    const g = S0 ? gammaOf(r.t, S0, r.st, Ty, r.px) : null; if (g != null) { gex += (r.t === 'CE' ? 1 : -1) * g * r.oi; ng++; } }
  return { cw, pw, gex, ng, gpos: ng >= 10 && gex > 0 };
}
export const yearsTo = (exp, pd) => Math.max(0.5, (Date.parse(exp + 'T10:00:00Z') - Date.parse(pd + 'T10:00:00Z')) / 864e5) / 365;
// din ke level (VWAP simDay mein chalta jodta hai)
export function levelsOf(pf, ch, basis) {
  const L = [{ p: pf.poc, t: 'POC' }, ...pf.hvn.map((p) => ({ p, t: 'HVN' })), { p: pf.PDH, t: 'PDH' }, { p: pf.PDL, t: 'PDL' }];
  if (ch.cw) L.push({ p: ch.cw.st + basis, t: 'CALLWALL', st: ch.cw.st }); if (ch.pw) L.push({ p: ch.pw.st + basis, t: 'PUTWALL', st: ch.pw.st });
  return [...L, { p: pf.VAH, t: 'VAH' }, { p: pf.VAL, t: 'VAL' }];
}
// FULL book: saare level + VWAP; gamma + hona chahiye aur bhaari candle ka extreme value area ke bahar/kinare par.
export const insideOf = (pf, z) => (x) => x > pf.VAL + z.tol && x < pf.VAH - z.tol;
export function fullBook(pf, ch, basis, z) { const inside = insideOf(pf, z); return { L: levelsOf(pf, ch, basis), vw: true, why: (p) => (!ch.gpos ? 'gamma' : inside(p.ext) ? 'value' : null) }; }

// ── ek din: backtest wala simDay, wahi kram. live = true: din ke beech, khula trade band nahi karte. ev = level par dikhe bhaari candle aur unka kya hua ──
export function simDay(bars, bk, z, lot, { live = false } = {}) {
  const out = [], ev = []; let open = null, nDay = 0, pv = 0, vv = 0, vw = null; const pend = [];
  const close = (o, px, why, b) => { const dir = o.dir, q = lot, buy = (dir > 0 ? o.entry : px) * q, sell = (dir > 0 ? px : o.entry) * q, gross = dir * (px - o.entry) * q, cost = futCost(buy, sell);
    out.push({ side: dir > 0 ? 'long' : 'short', at: hm(o.at), atMs: o.at, entry: r2(o.entry), stop: r2(o.stop), tgt: r2(o.tgt), tgtT: o.tgtT, lvl: o.lvl.t, lvlP: r1(o.lvl.p), ext: o.ext, hv: r1(o.hv), hvAt: hm(o.hvAt),
      x: hm(b[0]), xMs: b[0], exit: r2(px), why, R: r2(dir * (px - o.entry) / o.risk), riskPts: r1(o.risk), lot: q, gross: Math.round(gross), cost: Math.round(cost), net: Math.round(gross - cost) }); };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], t = hm(b[0]); pv += ((b[2] + b[3] + b[4]) / 3) * b[5]; vv += b[5]; vw = vv ? pv / vv : b[4];
    const LV = bk.vw ? [...bk.L, { p: vw, t: 'VWAP' }] : bk.L;
    if (open) { const o = open, dir = o.dir; let px = null, why = null;
      if (dir < 0) { if (b[2] >= o.stop) { px = o.stop * (1 + R.slip); why = 'stop'; } else if (b[3] <= o.tgt) { px = o.tgt; why = 'target'; } }
      else { if (b[3] <= o.stop) { px = o.stop * (1 - R.slip); why = 'stop'; } else if (b[2] >= o.tgt) { px = o.tgt; why = 'target'; } }
      if (!why && t >= R.eod) { px = b[4] * (1 - dir * R.slip); why = 'eod'; }
      if (why) { close(o, px, why, b); open = null; }
      if (open) continue; }
    for (let k = pend.length - 1; k >= 0; k--) { const p = pend[k]; if (i <= p.i) continue;
      if (p.dir < 0 ? b[2] > p.ext : b[3] < p.ext) { pend.splice(k, 1); p.e.st = 'tuta'; continue; }
      if (i - p.i === R.confirm) { pend.splice(k, 1); if (open || nDay >= R.maxDay || t > R.to) { p.e.st = nDay >= R.maxDay ? 'max6' : 'der'; continue; }
        const dir = p.dir, entry = b[4] * (1 + dir * R.slip), stop = dir < 0 ? p.ext + z.buf : p.ext - z.buf, risk = dir * (entry - stop); if (!(risk > 0)) { p.e.st = 'risk'; continue; }
        const tg = LV.filter((l) => dir * (l.p - entry) >= R.minR * risk).sort((a, c) => Math.abs(a.p - entry) - Math.abs(c.p - entry))[0];
        open = { dir, entry, stop, risk, tgt: tg ? tg.p : entry + dir * R.capR * risk, tgtT: tg ? tg.t : R.capR + 'R', lvl: p.lvl, ext: p.ext, hv: p.hv, hvAt: p.at, at: b[0] }; nDay++; p.e.st = 'entry';
        for (const q of pend) q.e.st = 'chhoda'; pend.length = 0; break; } }
    if (open) continue;
    if (i >= R.minBars && t >= '09:26' && t <= R.to) { const med = median(bars.slice(Math.max(0, i - R.look), i).map((x) => x[5])), pc = bars[i - 1][4];
      if (med > 0 && b[5] >= R.heavy * med && b[4] !== pc) { const bought = b[4] > pc, dir = bought ? -1 : 1, ext = bought ? b[2] : b[3];
        const hit = LV.filter((l) => l.p >= b[3] - z.tol && l.p <= b[2] + z.tol && (bought ? l.p >= b[1] - z.tol : l.p <= b[1] + z.tol)).sort((a, c) => Math.abs(a.p - ext) - Math.abs(c.p - ext))[0];
        if (hit) { const why = bk.why ? bk.why({ dir, ext }) : null, e = { at: hm(b[0]), dir, lvl: hit.t, lvlP: r1(hit.p), ext, hv: r1(b[5] / med), st: why || 'wait' }; ev.push(e);
          if (!why) pend.push({ i, dir, ext, lvl: hit, hv: b[5] / med, at: b[0], e }); } } }
  }
  if (open && !live) { const b = bars.at(-1); close(open, b[4] * (1 - open.dir * R.slip), 'eod', b); open = null; }
  let o2 = null;
  if (open) { const b = bars.at(-1), px = b[4], q = lot, dir = open.dir, gross = dir * (px - open.entry) * q, cost = futCost((dir > 0 ? open.entry : px) * q, (dir > 0 ? px : open.entry) * q);
    o2 = { side: dir > 0 ? 'long' : 'short', at: hm(open.at), atMs: open.at, entry: r2(open.entry), stop: r2(open.stop), tgt: r2(open.tgt), tgtT: open.tgtT, lvl: open.lvl.t, lvlP: r1(open.lvl.p), ext: open.ext, hv: r1(open.hv), hvAt: hm(open.hvAt),
      ltp: px, R: r2(dir * (px - open.entry) / open.risk), riskPts: r1(open.risk), lot: q, gross: Math.round(gross), cost: Math.round(cost), net: Math.round(gross - cost) }; }
  return { trades: out, open: o2, ev, vwap: vw == null ? null : r1(vw) };
}

// ── report (page ke liye) ──
export function dayStats(T) { const n = T.length, w = T.filter((t) => t.net > 0).length, net = T.reduce((s, t) => s + t.net, 0), gross = T.reduce((s, t) => s + t.gross, 0), cost = T.reduce((s, t) => s + t.cost, 0);
  return { n, w, net: Math.round(net), gross: Math.round(gross), cost: Math.round(cost), R: r2(T.reduce((s, t) => s + (+t.R || 0), 0)) }; }
// hist: pichhle dinon ke band (replay nahi) trades [{d, s, net, gross, cost, R}]
export function histView(hist) {
  const by = new Map(); for (const t of hist) { if (!by.has(t.d)) by.set(t.d, []); by.get(t.d).push(t); }
  let cum = 0; const days = [...by.keys()].sort().map((d) => { const st = dayStats(by.get(d)); cum += st.net; return { d, ...st, cum: Math.round(cum), N: dayStats(by.get(d).filter((t) => t.s === 'NIFTY')).net, B: dayStats(by.get(d).filter((t) => t.s === 'BANKNIFTY')).net }; });
  return { days, all: dayStats(hist), pos: days.filter((x) => x.net > 0).length };
}

// ── mock (FLOW_MOCK=1 page test): nakli bars par wahi engine ──
function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function mockBars(seed, p0, n, t0) { const R0 = rnd(seed), out = []; let p = p0; for (let i = 0; i < n; i++) { const o = p, c = o * (1 + (R0() - 0.5) * 0.0016), h = Math.max(o, c) * (1 + R0() * 0.0006), l = Math.min(o, c) * (1 - R0() * 0.0006);
  const heavy = R0() < 0.05; out.push([t0 + i * 60e3, r1(o), r1(h), r1(l), r1(c), Math.round((heavy ? 4 + R0() * 3 : 0.6 + R0()) * 1e5), 0]); p = c; } return out; }
export function mockAbsorb(now = Date.now()) {
  const d = dt(now), t0 = Date.parse(d + 'T09:15:00+05:30'), n = Math.max(20, Math.min(375, Math.floor((now - t0) / 60e3))), ins = [];
  for (const [k, z] of AB_INS.entries()) {
    const p0 = k ? 59800 : 26100, pb = mockBars(7 + k, p0, 375, t0 - 864e5), pf = profileOf(pb, z);
    const ch = { cw: { st: Math.round(p0 * 1.004 / 100) * 100, oi: 9e6 }, pw: { st: Math.round(p0 * 0.996 / 100) * 100, oi: 8e6 }, gex: k ? -120 : 5400, ng: 40 - k * 5, gpos: !k };
    const bk = fullBook(pf, ch, 20, z); let bars, r; // NIFTY: aisa nakli din chuno jisme din bhar mein 2+ trade bane (page ke sab hisse dikhen)
    for (let sd = 11 + k; sd < 400; sd += 2) { const all = mockBars(sd, pb.at(-1)[4], 375, t0); bars = all.slice(0, n); r = simDay(bars, bk, z, k ? 30 : 65, { live: true }); if (k || simDay(all, bk, z, 65).trades.length >= 3) break; }
    ins.push({ s: z.s, fut: z.s + ' FUT', exp: '2026-12-29', lot: k ? 30 : 65, pd: dt(t0 - 864e5), S0: p0, basis: 20, pf, ch: { ...ch, gex: ch.gex }, L: bk.L, vwap: r.vwap, ltp: bars.at(-1)[4],
      bars: bars.map((b) => [b[0], b[1], b[2], b[3], b[4], b[5]]), trades: r.trades.map((t) => ({ ...t, replay: false })), open: r.open, ev: r.ev });
  }
  const T = ins.flatMap((x) => x.trades), hist = [];
  for (let j = 6; j >= 1; j--) { const R0 = rnd(j * 31); for (let q = 0; q < 3; q++) { const net = Math.round((R0() - 0.55) * 6000); hist.push({ d: dt(now - j * 864e5), s: q % 2 ? 'BANKNIFTY' : 'NIFTY', net, gross: net + 1050, cost: 1050, R: r2(net / 1800) }); } }
  return { at: now, d, live: true, liveFrom: t0, phase: 'live', rules: AB_RULES, ins, today: dayStats(T), hist: histView(hist), mock: true };
}

// ─────────────────────────── runner (GitHub Actions, absorbpaper.yml) ───────────────────────────
const UP = 'https://api.upstox.com', sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let lastAt = 0;
async function up(path) {
  for (let k = 0; ; k++) { const w = lastAt + 250 - Date.now(); if (w > 0) await sleep(w); lastAt = Date.now();
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000);
    try { const r = await fetch(UP + path, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN }, signal: ac.signal });
      if (r.ok) return await r.json(); if (r.status === 401) { const e = new Error('Upstox token expire/galat hai (401)'); e.fatal = true; throw e; }
      if ((r.status === 429 || r.status >= 500) && k < 4) { await sleep(1500 * 2 ** k); continue; } const e = new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 120)); e.fatal = true; throw e;
    } catch (e) { if (e.fatal || k >= 3) throw e; await sleep(1000 * 2 ** k); } finally { clearTimeout(tm); } }
}
const enc = encodeURIComponent, addD = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const C = (j) => (j?.data?.candles || []).map((r) => [Date.parse(r[0]), +r[1], +r[2], +r[3], +r[4], +r[5] || 0, +r[6] || 0]).filter((x) => x[4] > 0).sort((a, b) => a[0] - b[0]);
const sess = (bars) => bars.filter((x) => hm(x[0]) >= '09:15' && hm(x[0]) <= '15:29');
// aaj ke poore (band ho chuke) 1-min bars
export const liveBars = async (key, today, nowMs) => sess(C(await up(`/v3/historical-candle/intraday/${enc(key)}/minutes/1`))).filter((x) => dt(x[0]) === today && x[0] + 60e3 <= nowMs - 2000);
export async function masterFO() { const mr = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz'); if (!mr.ok) throw new Error('instrument master ' + mr.status);
  return JSON.parse(zlib.gunzipSync(Buffer.from(await mr.arrayBuffer())).toString()).filter((x) => x.segment === 'NSE_FO' && AB_INS.some((z) => z.idx === x.underlying_key)); }

// din shuru se pehle: front futures, pichhle din ke bars, option chain (pichhle din ka close + OI)
export async function contextOf(z, MST, today) {
  const idx = C(await up(`/v3/historical-candle/${enc(z.idx)}/days/1/${today}/${addD(today, -15)}`)).filter((x) => dt(x[0]) < today);
  const pd = dt(idx.at(-1)[0]), S0 = idx.at(-1)[4];
  const futs = MST.filter((x) => x.underlying_key === z.idx && x.instrument_type === 'FUT').map((x) => ({ exp: dt(+x.expiry), key: x.instrument_key, lot: x.lot_size, sym: x.trading_symbol })).sort((a, b) => (a.exp < b.exp ? -1 : 1));
  const f = futs.find((x) => x.exp >= today); if (!f) throw new Error(z.s + ': front futures nahi mila');
  const pbars = sess(C(await up(`/v3/historical-candle/${enc(f.key)}/minutes/1/${pd}/${pd}`)));
  if (pbars.length < 300) throw new Error(`${z.s}: pichhle din (${pd}) ke 1-min bars kam (${pbars.length})`);
  const pf = profileOf(pbars, z), basis = pbars.at(-1)[4] - S0;
  const opts = MST.filter((x) => x.underlying_key === z.idx && (x.instrument_type === 'CE' || x.instrument_type === 'PE'));
  const exp = [...new Set(opts.map((x) => dt(+x.expiry)))].sort().find((e) => e >= today), rows = [];
  for (const o of opts.filter((x) => dt(+x.expiry) === exp && +x.strike_price >= S0 * (1 - z.band) && +x.strike_price <= S0 * (1 + z.band) && +x.strike_price % z.step === 0)) {
    try { const c = C(await up(`/v3/historical-candle/${enc(o.instrument_key)}/days/1/${pd}/${pd}`)).find((x) => dt(x[0]) === pd); if (c) rows.push({ t: o.instrument_type, st: +o.strike_price, px: c[4], oi: c[6] }); }
    catch (e) { if (e.fatal && /401/.test(e.message)) throw e; } }
  const ch = chainCtx(rows, S0, yearsTo(exp, pd));
  return { s: z.s, z, fut: f.sym, key: f.key, exp: f.exp, lot: f.lot, pd, S0, basis: r1(basis), pf, ch, optExp: exp, nOpt: rows.length, bk: fullBook(pf, ch, basis, z) };
}

async function main() {
  const { sb } = await import('./sb.js'), T0 = Date.now(), MAX = +process.env.AB_MAX_MIN || 345, now = () => Date.now(), today = dt(now());
  const at = (h) => Date.parse(`${today}T${h}:00+05:30`), dow = new Date(today + 'T12:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) { log('weekend, band'); return; }
  const row = (t) => ({ id: `${t.d}|${t.s}|${t.at}`, d: t.d, s: t.s, side: t.side, lvl: t.lvl, lvl_p: t.lvlP, ext: t.ext, hv: t.hv, hv_at: t.hvAt, entry_at: new Date(t.atMs).toISOString(), entry: t.entry, stop: t.stop, tgt: t.tgt, tgt_t: t.tgtT,
    risk: t.riskPts, lot: t.lot, exit_at: t.xMs ? new Date(t.xMs).toISOString() : null, exit: t.exit ?? null, reason: t.why ?? null, r: t.R, gross: t.gross, cost: t.cost, net: t.net, status: t.status, replay: !!t.replay, ctx: t.ctx || null, updated_at: new Date().toISOString() });
  const prev = (await sb.select('lab_kv', 'select=v&k=eq.absorb_paper').catch(() => []))?.[0]?.v;
  const liveFrom = prev?.d === today && prev.liveFrom ? prev.liveFrom : Math.max(now(), at('09:15')); // handoff ke baad wahi; pehla run jab shuru hua tab se live
  const old = ((await sb.all('absorb_trades', 'select=*&order=entry_at.asc,id.asc').catch((e) => (log('absorb_trades', e.message), []))) || []);
  const stale = old.filter((t) => t.status === 'open' && t.d !== today); if (stale.length) await sb.upsert('absorb_trades', stale.map((t) => ({ ...t, status: 'void', reason: 'no_exit_data', updated_at: new Date().toISOString() })), 'id');
  const hist = old.filter((t) => t.d !== today && t.status === 'closed' && !t.replay).map((t) => ({ d: t.d, s: t.s, net: +t.net, gross: +t.gross, cost: +t.cost, R: +t.r }));
  const publish = (v) => sb.upsert('lab_kv', [{ k: 'absorb_paper', v, updated_at: new Date().toISOString() }], 'k').catch((e) => log('report fail', e.message));
  const base = { d: today, liveFrom, rules: AB_RULES, hist: histView(hist) };
  while (now() < at('09:12')) { await publish({ ...base, at: now(), phase: 'wait', ins: [] }); await sleep(Math.min(60e3, at('09:12') - now())); }
  const MST = await masterFO();
  const CTX = [], ERR = [];
  for (const z of AB_INS) { try { const c = await contextOf(z, MST, today); CTX.push(c); log(z.s, c.fut, 'lot', c.lot, 'pd', c.pd, 'VA', c.pf.VAL, c.pf.VAH, 'gex', c.ch.gex.toExponential(2), 'ng', c.ch.ng, c.ch.gpos ? 'GAMMA+' : 'gamma-', 'opts', c.nOpt); }
    catch (e) { if (/401/.test(e.message)) throw e; log(z.s, 'context fail', e.message); ERR.push({ s: z.s, err: e.message }); } }
  if (!CTX.length) { await publish({ ...base, at: now(), phase: 'error', ins: ERR }); throw new Error('kisi instrument ka context nahi bana'); }
  const seen = new Map(old.filter((t) => t.d === today).map((t) => [t.id, t])); let lastStep = 0, ended = false, sawBars = false, okSteps = 0;
  async function step() {
    const ins = [...ERR], all = [];
    for (const c of CTX) {
      const bars = await liveBars(c.key, today, now());
      if (bars.length) sawBars = true;
      if (!bars.length) { ins.push({ s: c.s, fut: c.fut, exp: c.exp, lot: c.lot, pd: c.pd, S0: c.S0, basis: c.basis, pf: c.pf, ch: c.ch, L: c.bk.L, bars: [], trades: [], open: null, ev: [] }); continue; }
      const fin = now() >= at('15:16') || ended, r = simDay(bars, c.bk, c.z, c.lot, { live: !fin });
      const ctxOf = { gex: +c.ch.gex.toExponential(3), gpos: c.ch.gpos, VAL: c.pf.VAL, VAH: c.pf.VAH };
      const tr = r.trades.map((t) => ({ ...t, d: today, s: c.s, status: 'closed', replay: t.atMs < liveFrom, ctx: ctxOf }));
      const op = r.open ? { ...r.open, d: today, s: c.s, status: 'open', replay: r.open.atMs < liveFrom, ctx: ctxOf } : null;
      all.push(...tr, ...(op ? [op] : []));
      ins.push({ s: c.s, fut: c.fut, exp: c.exp, lot: c.lot, pd: c.pd, S0: c.S0, basis: c.basis, pf: c.pf, ch: { ...c.ch, gex: +c.ch.gex.toExponential(3) }, optExp: c.optExp, nOpt: c.nOpt, L: c.bk.L, vwap: r.vwap, ltp: bars.at(-1)[4], last: hm(bars.at(-1)[0]),
        bars: bars.map((b) => [b[0], b[1], b[2], b[3], b[4], b[5]]), trades: tr, open: op, ev: r.ev });
    }
    const rows = all.map(row), ids = new Set(rows.map((x) => x.id));
    for (const [id, t] of seen) if (!ids.has(id) && t.status === 'open') rows.push({ ...t, status: 'void', reason: 'bars_badle', updated_at: new Date().toISOString() });
    if (rows.length) await sb.upsert('absorb_trades', rows, 'id').catch((e) => log('trades fail', e.message)); for (const x of rows) seen.set(x.id, x);
    const live = all.filter((t) => !t.replay);
    await publish({ ...base, at: now(), phase: ended ? 'done' : 'live', ins, today: dayStats(live), todayAll: dayStats(all) });
  }
  while (true) {
    if (now() >= at('15:31')) { ended = true; await step(); log('din khatam'); break; }
    if (now() - lastStep >= 55e3) { lastStep = now(); try { await step(); okSteps++; } catch (e) { log('step fail', e.message); if (e.fatal) throw e; } }
    if (now() > at('09:40') && !sawBars && okSteps >= 3) { log('aaj bars nahi (chhutti?) — band'); await publish({ ...base, at: now(), phase: 'closed', ins: [] }); break; }
    if ((now() - T0) / 60e3 >= MAX && now() < at('15:20')) { const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN;
      if (repo && tok) { const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/absorbpaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-absorb' }, body: JSON.stringify({ ref: 'main' }) });
        log(r.ok ? 'handoff: naya absorbpaper run' : 'handoff fail ' + r.status); if (r.ok) break; } }
    const nx = 60e3 - (now() % 60e3) + 5e3; await sleep(Math.min(nx, 65e3));
  }
}
if (process.argv[1]?.split('/').pop() === 'absorb.js') main().catch((e) => { console.error(e); process.exit(1); });
