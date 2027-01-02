// orderflow.js — /orderflow page: NIFTY / BANKNIFTY futures (aur kuch bade stock futures) ka order flow. Sirf dekhne/seekhne ke liye — koi trade/order nahi.
//  - footprint: har candle ke har bhav-row par kitna KHARIDA gaya (buyer ne ask maara) aur kitna BECHA gaya (seller ne bid maara)
//  - volume profile + key levels: POC (sabse zyada volume ka bhav), VAH/VAL (70% volume ki seema), HVN (aur bade volume wale bhav),
//    kal ka high/low/close (PDH/PDL/PDC), pehle ghante ka high/low (IBH/IBL)
//  - absorption: ek minute mein bahut zyada aggressive volume, par bhav us disha mein aage nahi gaya (saamne wale ne sab sokh liya)
//  - bade sauda (bubble) aur 5-level depth (ladder + chhota heatmap)
// Data: flow_paper.js ka live feed (upstox_feed.js, 'full' mode = 5 level depth + din ka kul volume vtt + tbq/tsq). Alag WebSocket nahi —
//   Upstox ek user ko ~2 connection deta hai, aur engine + PICK paper pehle se do chala rahe hain.
//   Runner (GitHub Actions) OFBook ko ticks se bharta hai aur lab_kv mein likhta hai: of_live_<SYM> (har 5 sec), of_day_<SYM> (har minute). Render page wahi padhta hai.
// Seemayein (page par bhi likhi hain):
//  - Upstox har sauda alag nahi bhejta, na batata hai ki maara kisne. Do tick ke beech ka naya volume (vtt ka badlav) us tick ke bhav par gina jaata hai:
//    bhav pichhle ask par ya upar = BUY, pichhle bid par ya neeche = SELL, beech mein = tick rule (bhav upar = buy, neeche = sell, barabar = pichhla). Footprint ANDAAZA hai.
//  - Depth sirf 5 level. Bookmap jaisa poora order book nahi — heatmap bhav ke aas-paas ki patli patti hai.
//  - Runner chalne se pehle ke minute (aur restart ka gap) REST 1-min candle se bharte hain: unka volume hai, kharid/bikri ka bantwara nahi (footprint khaali).
import { marketProfile } from './mprofile.js';
import { convLine, OFCONV } from './ofconv.js';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const median = (a) => { const s = a.filter(fin).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const istDate = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
const openOf = (t) => Date.parse(istDate(t) + 'T09:15:00+05:30');
const mFloor = (t) => t - (t % 60e3); // IST offset (5:30) minute ka gunaj hai, to UTC minute = IST minute

export const OF_NSE = ['NIFTY', 'BANKNIFTY', 'HDFCBANK', 'RELIANCE', 'ICICIBANK']; // flow_paper.js ke feed se, 09:15-15:30
export const OF_BSE = ['SENSEX']; // flow_paper.js ke feed se (BSE_FO), 09:15-15:30. Level strategy no. 2 ko asli footprint par dobara jaanchne ke liye (16 Dec se)
export const OF_MCX = ['GOLD', 'CRUDEOIL', 'NATURALGAS']; // ofmcx.js (alag run aur feed), 09:00-23:55 IST
export const OF_SYMS = [...OF_NSE, ...OF_BSE, ...OF_MCX];
// MCX: feed ka volume (vtt) aur candle volume pehle se LOT mein aata hai (NSE mein quantity), isliye book lot = 1; ulot = ek lot mein kitni unit
export const OF_EX = { NSE: { seg: 'NSE_FO', master: 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz', syms: OF_NSE },
  BSE: { seg: 'BSE_FO', master: 'https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz', syms: OF_BSE },
  MCX: { seg: 'MCX_FO', master: 'https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz', syms: OF_MCX, inLots: true } };
export const OF = { depEvery: 5e3, depKeep: 10 * 60e3, bigKeep: 30 * 60e3, absMult: 2, absDelta: 0.25, absLook: 30, absMin: 10, fwdMin: 15, bigMult: 15, bigLook: 60, bigMin: 10 };
export const OF_NOTES = [
  'Kharid/bikri ANDAAZA hai: Upstox har sauda alag nahi bhejta. Do tick ke beech ka naya volume us tick ke bhav par gina: pichhle ask par ya upar = kharid, pichhle bid par ya neeche = bikri, beech mein = bhav ki disha.',
  'Depth sirf 5 level ki hai (Upstox full mode). Heatmap poora order book nahi, bhav ke aas-paas ki patli patti hai.',
  'Jahan footprint khaali (dhundhla) hai, woh minute runner chalne se pehle ke hain: wahan sirf REST candle ka volume hai, kharid/bikri ka bantwara nahi.',
  'Absorption: minute ka volume pichhle 30 minute ke median ka 2 guna ya zyada, ek taraf ka delta 25% se zyada, range normal, aur bhav delta ki disha mein aage nahi gaya. "Aage 15 min" = us minute ke close se 15 minute baad tak signal ki disha mein kitne point chala.',
  'Yeh sirf dekhne ke liye hai. Absorption par trade ka niyam abhi parkha nahi gaya.',
];

// footprint row: bhav ka ~0.01% (NIFTY 26,000 -> 2.5, BANKNIFTY -> 5, Rs 1,000 ka stock -> 0.1)
const STEPS = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100];
// min = contract ka tick (NATURALGAS ₹0.10): row tick se chhoti ho to aadhi rows hamesha khaali rehti
export function rowStep(px, min = 0) { const w = px * 1e-4, ok = STEPS.filter((s) => s >= min - 1e-9), S = ok.length ? ok : [STEPS[STEPS.length - 1]]; let best = S[0]; for (const s of S) if (Math.abs(Math.log(s / w)) < Math.abs(Math.log(best / w))) best = s; return best; }

// ───────────────────────── collector (runner mein, feed ke har tick par) ─────────────────────────
export class OFBook {
  constructor({ s, key, lot = 1, step = null, date, prev = null, minStep = 0, ulot = null }) {
    Object.assign(this, { s, key, lot, step, date, prev, minStep, ulot }); // minStep = contract ka tick (row isse chhoti nahi)
    this.bars = []; this.dep = []; this.big = []; this.dvs = []; this.thr = 0;
    this.v0 = null; this.px = 0; this.bid = 0; this.ask = 0; this.side = 0; this.lastDep = 0; this.q = null; this.ticks = 0; this.trades = 0;
  }
  bar(t) {
    const last = this.bars[this.bars.length - 1], m = Math.max(mFloor(t), last?.t || 0);
    if (last && last.t === m) return last;
    const b = { t: m, o: null, h: -Infinity, l: Infinity, c: null, v: 0, b: 0, s: 0, fp: {} }; this.bars.push(b); return b;
  }
  // r = feed row (upstox_feed rowOf): ltp, t (ltt), vol (vtt), bid, ask, lvl [[bidP,bidQ,askP,askQ] x5], bq (tbq), aq (tsq)
  tick(r, now = Date.now()) {
    if (!(r?.ltp > 0)) return;
    this.q = r; this.ticks++;
    if (!this.step) this.step = rowStep(r.ltp, this.minStep);
    const t = fin(r.t) && Math.abs(r.t - now) < 120e3 ? r.t : now;
    if (r.lvl?.length && now - this.lastDep >= OF.depEvery) {
      this.lastDep = now; this.dep.push([now, r.lvl.map((l) => l.map((x) => r2(x))), r.bq || 0, r.aq || 0]);
      while (this.dep.length && this.dep[0][0] < now - OF.depKeep) this.dep.shift();
    }
    const v = r.vol;
    if (fin(v) && v > 0) {
      if (this.v0 == null || v < this.v0) this.v0 = v; // pehla tick (ya naya din): sirf jagah pakdo, purana volume nahi ginte
      else if (v > this.v0) { const dv = v - this.v0; this.v0 = v; this.trade(t, r.ltp, dv); }
    }
    const b = this.bars[this.bars.length - 1]; if (b && b.t === mFloor(Math.max(t, b.t)) && (r.bq > 0 || r.aq > 0)) { b.bq = r.bq || 0; b.aq = r.aq || 0; }
    if (r.bid > 0) this.bid = r.bid; if (r.ask > 0) this.ask = r.ask; this.px = r.ltp;
  }
  // naya volume: pichhle quote (is tick se pehle ka bid/ask) se kisne maara
  trade(t, px, dv) {
    const s = this.ask > 0 && px >= this.ask ? 1 : this.bid > 0 && px <= this.bid ? -1 : this.px > 0 && px > this.px ? 1 : this.px > 0 && px < this.px ? -1 : this.side;
    if (s) this.side = s;
    const b = this.bar(t); if (b.o == null) b.o = px; b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.v += dv;
    const k = Math.round(px / this.step), f = (b.fp[k] ||= [0, 0]);
    if (s > 0) { b.b += dv; f[0] += dv; } else if (s < 0) { b.s += dv; f[1] += dv; } else { b.b += dv / 2; b.s += dv / 2; f[0] += dv / 2; f[1] += dv / 2; }
    this.trades++; this.dvs.push(dv); if (this.dvs.length > 600) this.dvs.shift();
    if (this.trades % 50 === 1) this.thr = Math.max(this.lot * 5, 8 * median(this.dvs));
    if (this.dvs.length >= 50 && dv >= this.thr) { this.big.push([t, r2(px), dv, s]); while (this.big.length && this.big[0][0] < t - OF.bigKeep) this.big.shift(); }
  }
  // REST 1-min candles [t,o,h,l,c,v,oi]: jo minute live nahi gine (runner se pehle / restart ka gap). Chalta minute nahi.
  seed(c1m, now = Date.now()) {
    const have = new Set(this.bars.map((b) => b.t)), cut = mFloor(now), day = this.date;
    for (const c of c1m || []) { if (!(c[5] > 0) || c[0] >= cut || have.has(c[0]) || istDate(c[0]) !== day) continue;
      if (!this.step) this.step = rowStep(c[4], this.minStep);
      this.bars.push({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4], v: c[5], b: 0, s: 0, fp: null }); }
    this.bars.sort((a, b) => a.t - b.t);
  }
  restore(d) {
    if (!d || d.date !== this.date || d.key !== this.key || !Array.isArray(d.bars)) return false;
    this.bars = d.bars.map(unpackBar).filter(Boolean); if (d.step) this.step = d.step; if (d.prev) this.prev = d.prev; return true;
  }
  dayJSON(now = Date.now()) { return { v: 1, s: this.s, key: this.key, lot: this.lot, ulot: this.ulot, step: this.step, date: this.date, prev: this.prev, at: new Date(now).toISOString(), bars: this.bars.filter((b) => b.v > 0).map(packBar) }; }
  liveJSON(now = Date.now()) {
    const q = this.q || {};
    return { v: 1, s: this.s, key: this.key, lot: this.lot, step: this.step, date: this.date, at: new Date(now).toISOString(), qt: q.t || null,
      px: r2(this.px) || null, bid: r2(this.bid) || null, ask: r2(this.ask) || null, lvl: q.lvl || null, bq: q.bq || 0, aq: q.aq || 0, cp: q.cp || null,
      cur: this.bars.slice(-3).filter((b) => b.v > 0).map(packBar), dep: this.dep, big: this.big.filter((x) => x[0] >= now - OF.bigKeep), ticks: this.ticks, trades: this.trades };
  }
}
// bar <-> chhota array (JSON halka): [t,o,h,l,c,v,b,s, fp: [[row, buy, sell]...] | null, bq, aq]
export function packBar(b) {
  const fp = b.fp ? Object.entries(b.fp).map(([k, x]) => [+k, Math.round(x[0]), Math.round(x[1])]).sort((a, c) => a[0] - c[0]) : null;
  return [b.t, r2(b.o), r2(b.h), r2(b.l), r2(b.c), Math.round(b.v), Math.round(b.b), Math.round(b.s), fp, b.bq || 0, b.aq || 0];
}
export function unpackBar(a) {
  if (!Array.isArray(a) || !fin(a[0])) return null;
  const fp = Array.isArray(a[8]) ? Object.fromEntries(a[8].map((x) => [x[0], [x[1], x[2]]])) : null;
  return { t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] || 0, b: a[6] || 0, s: a[7] || 0, fp, bq: a[9] || 0, aq: a[10] || 0 };
}

// ───────────────────────── analysis (pure; Render API aur tests) ─────────────────────────
export function mergeBars(day, live) {
  const m = new Map();
  for (const a of day?.bars || []) { const b = unpackBar(a); if (b) m.set(b.t, b); }
  if (live?.date === (day?.date ?? live?.date)) for (const a of live?.cur || []) { const b = unpackBar(a); if (b) m.set(b.t, b); }
  return [...m.values()].sort((a, b) => a.t - b.t);
}
export function aggBars(bars, tf = 1) {
  if (!(tf > 1)) return bars.map((b) => ({ ...b, part: !b.fp }));
  const out = []; let cur = null;
  for (const b of bars) {
    const o = openOf(b.t), k = o + Math.floor((b.t - o) / (tf * 60e3)) * tf * 60e3;
    if (!cur || cur.t !== k) { cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: 0, b: 0, s: 0, fp: {}, part: false, bq: 0, aq: 0 }; out.push(cur); }
    cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; cur.b += b.b; cur.s += b.s; if (b.bq || b.aq) { cur.bq = b.bq; cur.aq = b.aq; }
    if (b.fp) for (const [k2, x] of Object.entries(b.fp)) { const f = (cur.fp[k2] ||= [0, 0]); f[0] += x[0]; f[1] += x[1]; } else cur.part = true;
  }
  return out;
}
// row ko rm guna bada karo (footprint/profile): naya row = floor(row/rm)
export function regroup(fp, rm = 1) {
  if (!fp || !(rm > 1)) return fp;
  const o = {}; for (const [k, x] of Object.entries(fp)) { const f = (o[Math.floor(+k / rm)] ||= [0, 0, 0]); f[0] += x[0]; f[1] += x[1]; f[2] += x[2] || 0; } return o;
}
// volume profile: row -> [kharid, bikri, bina-bantwara]. Bina footprint wali candle ka volume uski range par barabar baanta.
export function profile(bars, step) {
  const P = {};
  const add = (k, b, s, u) => { const f = (P[k] ||= [0, 0, 0]); f[0] += b; f[1] += s; f[2] += u; };
  for (const b of bars) {
    if (b.fp) { for (const [k, x] of Object.entries(b.fp)) add(+k, x[0], x[1], 0); }
    else if (b.v > 0 && step > 0) { const k0 = Math.round(b.l / step), k1 = Math.max(k0, Math.round(b.h / step)), n = k1 - k0 + 1; for (let k = k0; k <= k1; k++) add(k, 0, 0, b.v / n); }
  }
  return P;
}
// key levels (sirf diye gaye bars se — absorption ke waqt "us waqt tak" ke bars dete hain, aage ka data nahi)
export function levels(P, step, prev, bars = []) {
  const out = [], ks = Object.keys(P).map(Number).sort((a, b) => a - b), tot = (k) => (P[k] ? P[k][0] + P[k][1] + P[k][2] : 0);
  if (ks.length) {
    const lo = ks[0], hi = ks[ks.length - 1], T = ks.reduce((s, k) => s + tot(k), 0);
    let poc = lo; for (const k of ks) if (tot(k) > tot(poc)) poc = k;
    const pv = tot(poc); out.push({ k: 'POC', p: r2(poc * step), v: Math.round(pv), pct: 100 });
    let a = poc, b = poc, acc = pv, tg = 0; // value area 70%: dono taraf ki agli 2 row mein jo bhari, udhar badho (barabar ho to baari-baari)
    while (acc < 0.7 * T && (a > lo || b < hi)) {
      const up = b < hi ? tot(b + 1) + (b + 1 < hi ? tot(b + 2) : 0) : -1, dn = a > lo ? tot(a - 1) + (a - 1 > lo ? tot(a - 2) : 0) : -1;
      const goUp = up > dn || (up === dn && (tg++ % 2 === 0));
      if (goUp) { const n = Math.min(2, hi - b); for (let i = 0; i < n; i++) acc += tot(++b); } else { const n = Math.min(2, a - lo); for (let i = 0; i < n; i++) acc += tot(--a); } }
    if (b !== poc) out.push({ k: 'VAH', p: r2(b * step), v: Math.round(tot(b)), pct: Math.round((100 * tot(b)) / pv) });
    if (a !== poc) out.push({ k: 'VAL', p: r2(a * step), v: Math.round(tot(a)), pct: Math.round((100 * tot(a)) / pv) });
    const sm = (k) => (tot(k - 1) + tot(k) + tot(k + 1)) / 3, nz = ks.filter((k) => tot(k) > 0), mean = nz.length ? T / nz.length : 0, H = [];
    for (let k = lo + 1; k < hi; k++) { const s0 = sm(k); if (!(s0 >= 1.3 * mean && s0 >= sm(k - 1) && s0 >= sm(k + 1))) continue; let kk = k; for (const z of [k - 1, k + 1]) if (tot(z) > tot(kk)) kk = z; if (Math.abs(kk - poc) >= 8 && !H.some((h) => h[0] === kk)) H.push([kk, s0]); } // chhoti chhoti chotiyan chhod; asli row = sabse bhari
    H.sort((x, y) => y[1] - x[1]); const pick = [];
    for (const [k] of H) { if (pick.length >= 3) break; if (pick.every((j) => Math.abs(j - k) >= 8)) pick.push(k); }
    for (const k of pick) out.push({ k: 'HVN', p: r2(k * step), v: Math.round(tot(k)), pct: Math.round((100 * tot(k)) / pv) });
  }
  if (prev && fin(prev.h)) out.push({ k: 'PDH', p: prev.h }, { k: 'PDL', p: prev.l }, { k: 'PDC', p: prev.c });
  if (bars.length) { const o = Math.min(openOf(bars[0].t), bars[0].t), ib = bars.filter((b) => b.t < o + 60 * 60e3);
    if (bars[bars.length - 1].t >= o + 60 * 60e3 && ib.length) out.push({ k: 'IBH', p: Math.max(...ib.map((b) => b.h)) }, { k: 'IBL', p: Math.min(...ib.map((b) => b.l)) }); }
  return out;
}
// absorption: 1-min bars par. Har bar ke liye level usi waqt tak ke profile se (look-ahead nahi). fwd = 15 min baad signal ki disha mein kitna chala.
export function absorptions(bars, step, prev, o = {}) {
  const mult = o.mult ?? OF.absMult, dmin = o.delta ?? OF.absDelta, look = o.look ?? OF.absLook, fwd = o.fwd ?? OF.fwdMin, out = [], P = {};
  const addP = (b) => { const q = profile([b], step); for (const [k, x] of Object.entries(q)) { const f = (P[k] ||= [0, 0, 0]); f[0] += x[0]; f[1] += x[1]; f[2] += x[2]; } };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    try {
      if (!b.fp || !(b.v > 0)) continue;
      const pr = bars.slice(Math.max(0, i - look), i).filter((x) => x.v > 0);
      if (pr.length < OF.absMin) continue;
      const mv = median(pr.map((x) => x.v)), mr = median(pr.map((x) => x.h - x.l)), d = b.b - b.s, rg = b.h - b.l;
      if (b.v < mult * mv || Math.abs(d) < dmin * b.v || rg > 1.5 * Math.max(mr, step)) continue;
      let side = null, p = null;
      if (d < 0 && b.c - b.l >= 0.5 * rg) { side = 'buy'; p = b.l; } // bechne wale maar rahe the, bhav neeche nahi gaya -> neeche kharidar baithe (bullish)
      else if (d > 0 && b.h - b.c >= 0.5 * rg) { side = 'sell'; p = b.h; } // kharidne wale maar rahe the, bhav upar nahi gaya -> upar bechne wale (bearish)
      if (!side) continue;
      const tol = Math.max(2 * step, 0.5 * mr), lv = levels(P, step, prev, bars.slice(0, i));
      let near = null; for (const L of lv) { const dd = Math.abs(L.p - p); if (dd <= tol && (!near || dd < Math.abs(near.p - p))) near = L; }
      const j = bars.findIndex((x) => x.t >= b.t + fwd * 60e3), dir = side === 'buy' ? 1 : -1;
      let mx = null; if (j >= 0) { mx = -Infinity; for (let z = i + 1; z <= j; z++) mx = Math.max(mx, dir > 0 ? bars[z].h - b.c : b.c - bars[z].l); }
      out.push({ t: b.t, side, p: r2(p), v: Math.round(side === 'buy' ? b.s : b.b), d: Math.round(d), vol: Math.round(b.v), xv: r2(b.v / mv), lvl: near ? near.k : null, lp: near ? near.p : null,
        fwd: j >= 0 ? r2((bars[j].c - b.c) * dir) : null, mfe: j >= 0 ? r2(mx) : null });
    } finally { addP(b); }
  }
  return out;
}
// page ke liye poora hisaab: tf = candle minute (1/3/5), rm = row guna (1/2/4), n = kitni candles ka footprint
export function view(day, live, o = {}) {
  if (!day && !live) return { empty: true };
  const tf = [1, 3, 5, 15].includes(+o.tf) ? +o.tf : 1, rm = [1, 2, 4, 8].includes(+o.rm) ? +o.rm : 1, n = Math.min(900, Math.max(4, +o.n || 30)); // 900 = poora din (1-min par NSE ~375, MCX ~895 column)
  const step0 = day?.step || live?.step || 1, step = step0 * rm, bars1 = mergeBars(day, live), prev = day?.prev || null;
  if (!bars1.length) return { empty: true, date: day?.date || live?.date || null };
  const B = aggBars(bars1, tf), P0 = profile(bars1, step0), P = regroup(P0, rm);
  const px = live?.px || bars1[bars1.length - 1]?.c || null, sym = day?.s || live?.s, mcx = OF_MCX.includes(sym);
  // conviction line (ofconv.js): har candle par usi waqt tak ke profile ki levels (look-ahead nahi)
  const P1 = {}; let pj = 0;
  const lvAt = (j1) => { while (pj < j1) { for (const [k, x] of Object.entries(profile([bars1[pj]], step0))) { const f = (P1[k] ||= [0, 0, 0]); f[0] += x[0]; f[1] += x[1]; f[2] += x[2]; } pj++; } return levels(P1, step0, prev, bars1.slice(0, j1)); };
  let cv = null; try { cv = convLine(B, bars1, { tf, prev, mcx, s: sym, date: day?.date || live?.date || '', lvAt }); } catch { cv = null; }
  return {
    s: day?.s || live?.s, key: day?.key || live?.key, lot: day?.lot || live?.lot || 1, ulot: day?.ulot || null, mcx: OF_MCX.includes(day?.s || live?.s), date: day?.date || live?.date, tf, rm, step, step0, at: live?.at || day?.at || null, qt: live?.qt || null,
    px, bid: live?.bid || null, ask: live?.ask || null, cp: live?.cp || null, lvl: live?.lvl || null, bq: live?.bq || 0, aq: live?.aq || 0, prev,
    bars: B.map((b) => [b.t, r2(b.o), r2(b.h), r2(b.l), r2(b.c), Math.round(b.v), Math.round(b.b), Math.round(b.s), b.part ? 1 : 0, b.bq || 0, b.aq || 0]),
    fp: B.slice(-n).map((b) => [b.t, b.part && !Object.keys(b.fp || {}).length ? null : Object.entries(regroup(b.fp, rm) || {}).map(([k, x]) => [r2(+k * step), Math.round(x[0]), Math.round(x[1])]).sort((a, c) => c[0] - a[0])]),
    prof: Object.entries(P).map(([k, x]) => [r2(+k * step), Math.round(x[0]), Math.round(x[1]), Math.round(x[2])]).sort((a, c) => a[0] - c[0]),
    lv: levels(P0, step0, prev, bars1), mp: marketProfile(bars1, step0, { mcx: OF_MCX.includes(day?.s || live?.s), px }), abs: absorptions(bars1, step0, prev), bp: bigPrints(bars1, step0, { lot: day?.lot || live?.lot || 1 }), big: live?.big || [], dep: live?.dep || [],
    cv, cvi: { min: OFCONV.min, groups: OFCONV.groups },
    stat: { bars: bars1.length, fpBars: bars1.filter((b) => b.fp).length, ticks: live?.ticks || 0, trades: live?.trades || 0 }, notes: OF_NOTES, syms: OF_SYMS,
  };
}

// ───────────────────────── search kiya stock (fixed list ke bahar): REST se ─────────────────────────
// Live runner sirf OF_SYMS record karta hai. Baaki NSE F&O stock ke liye Render page khulne par Upstox REST se laata hai:
// near-month future ki 1-min candles (aaj, ya bazaar band ho to aakhri session), pichhle din ka H/L/C, aur ek full quote (5 level depth).
// Kharid/bikri ka bantwara nahi milta (footprint, delta, absorption khaali); chart, profile, levels, TPO, depth, gamma chalte hain.
export const OF_REST_NOTE = 'Yeh stock live record nahi hota (footprint sirf upar ke fixed buttons ka). Yahan Upstox REST se 1-min candles + depth hai: kharid/bikri ka bantwara nahi, isliye footprint, delta aur absorption khaali hain. Chart, key levels, volume profile, TPO, depth aur gamma chalte hain.';
// q = Upstox /v2/market-quote/quotes ka ek item (full). Lauta: page ke live jaisa chhota hissa.
export function restQuote(q) {
  if (!q || !(q.last_price > 0)) return null;
  const B = q.depth?.buy || [], S = q.depth?.sell || [], lvl = [0, 1, 2, 3, 4].map((i) => [r2(B[i]?.price) || 0, B[i]?.quantity || 0, r2(S[i]?.price) || 0, S[i]?.quantity || 0]);
  const cp = fin(q.net_change) ? r2(q.last_price - q.net_change) : r2(q.ohlc?.close) || null, t = Date.parse(q.timestamp || '') || null;
  return { px: r2(q.last_price), bid: lvl[0][0] || null, ask: lvl[0][2] || null, lvl: lvl.some((l) => l[1] || l[3]) ? lvl : null, bq: q.total_buy_quantity || 0, aq: q.total_sell_quantity || 0, cp, qt: t };
}
// c1m = flow.js candles [t,o,h,l,c,v,oi] (koi bhi din), daily = roz ki candles (pichla din). Lauta { day, live } jo view() samajhta hai.
export function restBook({ s, key, lot = 1, c1m = [], daily = [], q = null, now = Date.now() }) {
  const today = istDate(now), dates = [...new Set(c1m.map((c) => istDate(c[0])))].sort(), date = dates.includes(today) ? today : dates[dates.length - 1] || today;
  const bars = c1m.filter((c) => istDate(c[0]) === date && c[5] > 0).map((c) => [c[0], r2(c[1]), r2(c[2]), r2(c[3]), r2(c[4]), Math.round(c[5]), 0, 0, null, 0, 0]);
  const pd = daily.filter((c) => istDate(c[0]) < date).sort((a, b) => a[0] - b[0]).pop(), prev = pd ? { h: r2(pd[2]), l: r2(pd[3]), c: r2(pd[4]) } : null;
  const Q = restQuote(q), px = Q?.px || (bars.length ? bars[bars.length - 1][4] : null), step = px ? rowStep(px) : 1, at = new Date(now).toISOString();
  const day = { v: 1, s, key, lot, step, date, prev, at, bars, rest: true };
  const live = date === today && Q ? { v: 1, s, key, lot, step, date, at, qt: Q.qt, px: Q.px, bid: Q.bid, ask: Q.ask, lvl: Q.lvl, bq: Q.bq, aq: Q.aq, cp: Q.cp || prev?.c || null,
    cur: [], dep: Q.lvl ? [[now, Q.lvl, Q.bq, Q.aq]] : [], big: [], ticks: 0, trades: 0 } : null;
  return { day, live, past: date !== today };
}

// ───────────────────────── aam volume (aathon symbol, lots mein) ─────────────────────────
// Din ke bars se 5-min IST bucket mein lots. Database mein yahi SQL of_volq() karta hai (of_days.vol, of_vol_today()); yeh JS MOCK aur test ke liye.
export function volQ(day) {
  const lot = Math.max(1, +day?.lot || 1), bb = (day?.bars || []).filter((x) => +x[5] > 0).map((x) => [Math.floor(((Math.floor(x[0] / 1000) + 19800) % 86400) / 300) * 5, x[5] / lot]);
  const ls = bb.map((b) => b[1]).sort((a, b) => a - b), k = ls.length, med = !k ? 0 : k % 2 ? ls[(k - 1) / 2] : (ls[k / 2 - 1] + ls[k / 2]) / 2, q = new Map();
  for (const [m, l] of bb) { const e = q.get(m) || [m, 0, 0]; e[1] += l; e[2]++; q.set(m, e); }
  const r1 = (x) => Math.round(x * 10) / 10;
  return { n: k, lots: r1(ls.reduce((a, b) => a + b, 0)), med: r1(med), q: [...q.values()].sort((a, b) => a[0] - b[0]).map(([m, l, c]) => [m, r1(l), c]) };
}
// past: [{s,d,vol}] (of_days), today: [{s,d,vol}] (of_vol_today). Har symbol: aaj ab tak, pichhle din (max 10) isi samay tak ka aam, poore din ka aam.
export function volTable(past = [], today = [], now = Date.now(), maxDays = 10) {
  const date = istDate(now), r1 = (x) => (fin(x) ? Math.round(x * 10) / 10 : null), avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return OF_SYMS.map((s) => {
    const P = past.filter((r) => r.s === s && r.d < date && r.vol?.n > 0).sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, maxDays), T = today.find((r) => r.s === s && r.d === date && r.vol?.n > 0)?.vol || null;
    let same = null;
    if (T && P.length) { const lq = T.q[T.q.length - 1], m = lq[0], f = Math.min(1, lq[2] / 5); // aaj ka aakhri 5-min hissa kitna bhara
      same = avg(P.map((r) => r.vol.q.reduce((a, [qm, l]) => a + (qm < m ? l : qm === m ? l * f : 0), 0))); }
    return { s, mcx: OF_MCX.includes(s), days: P.length, last: P[0] ? { d: P[0].d, lots: P[0].vol.lots } : null,
      avgDay: r1(avg(P.map((r) => r.vol.lots))), avgMin: r1(avg(P.map((r) => r.vol.lots / r.vol.n))), medMin: r1(avg(P.map((r) => r.vol.med))),
      today: T ? { lots: T.lots, n: T.n, avgMin: r1(T.lots / T.n), medMin: T.med, upto: T.q[T.q.length - 1][0] + T.q[T.q.length - 1][2] - 1 } : null,
      same: r1(same), x: T && same ? Math.round((T.lots / same) * 100) / 100 : null };
  });
}

// ───────────────────────── mock (FLOW_MOCK=1, page aur tests) ─────────────────────────
export function mockBooks(now = Date.now(), syms = OF_SYMS) {
  const date = istDate(now), out = [];
  const base = { NIFTY: 26050, BANKNIFTY: 59200, SENSEX: 84600, HDFCBANK: 1005, RELIANCE: 1548, ICICIBANK: 1402, GOLD: 126000, CRUDEOIL: 7190, NATURALGAS: 359 }, lots = { NIFTY: 65, BANKNIFTY: 30, SENSEX: 20, HDFCBANK: 550, RELIANCE: 500, ICICIBANK: 700, GOLD: 1, CRUDEOIL: 1, NATURALGAS: 1 };
  const ticks = { GOLD: 1, CRUDEOIL: 1, NATURALGAS: 0.1 };
  syms.forEach((s) => {
    const mcx = OF_MCX.includes(s), o = Date.parse(date + (mcx ? 'T09:00:00+05:30' : 'T09:15:00+05:30')), end = Math.min(now, o + (mcx ? 895 : 375) * 60e3);
    const si = Math.max(0, OF_SYMS.indexOf(s)); let seed = 7 + si * 101; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const p0 = base[s] || 1000, tick = ticks[s] || (p0 > 5000 ? 0.1 : 0.05), B = new OFBook({ s, key: (mcx ? 'MCX_FO|MOCK' : 'NSE_FO|MOCK') + s, lot: lots[s] || 100, minStep: mcx ? tick : 0, ulot: mcx ? { GOLD: 1, CRUDEOIL: 100, NATURALGAS: 1250 }[s] : null, date, prev: { h: r2(p0 * 1.004), l: r2(p0 * 0.993), c: r2(p0 * 0.999) } });
    const c1m = []; let px = p0, vol = 1e5;
    for (let t = o; t < o + 20 * 60e3 && t < end; t += 60e3) { const a = px; px = Math.round((px * (1 + (rnd() - 0.5) * 0.0016)) / tick) * tick; c1m.push([t, a, Math.max(a, px) * 1.0003, Math.min(a, px) * 0.9997, px, mcx ? 20 + Math.round(rnd() * 60) : 4000 + Math.round(rnd() * 3000), 0]); vol += mcx ? 40 : 5000; }
    B.seed(c1m, o + 20 * 60e3);
    let side = 1;
    for (let t = o + 20 * 60e3; t < end; t += 1500) {
      const m = Math.floor((t - o) / 60e3), absorb = m % 47 === 30 || m % 61 === 44; // beech-beech mein: bhari bikri, bhav nahi gira (ya ulta)
      const spr = tick * (p0 > 5000 ? 5 : 2), bid = Math.round((px - spr / 2) / tick) * tick, ask = bid + spr;
      let dv, trade;
      if (absorb) { side = m % 2 ? -1 : 1; dv = Math.round((300 + rnd() * 500) * (lots[s] || 100) / 10); trade = side > 0 ? ask : bid; }
      else { side = rnd() < 0.5 ? -1 : 1; dv = Math.round((20 + rnd() * 120) * (lots[s] || 100) / 10); trade = side > 0 ? ask : bid;
        px = Math.round((px + (rnd() - 0.49) * p0 * 0.0003) / tick) * tick; }
      vol += dv;
      const lvl = [0, 1, 2, 3, 4].map((i) => [r2(bid - i * tick), Math.round((50 + rnd() * 400) * (i === 3 && m % 9 === 0 ? 8 : 1)), r2(ask + i * tick), Math.round((50 + rnd() * 400) * (i === 2 && m % 11 === 0 ? 8 : 1))]);
      B.tick({ ltp: r2(trade), t, vol, bid, ask, lvl, bq: 400000 + Math.round(rnd() * 2e5), aq: 380000 + Math.round(rnd() * 2e5), cp: B.prev.c }, t);
    }
    out.push(B);
  });
  return out;
}

// ───────────────────────── runner (flow_paper.js ke andar; fail-soft) ─────────────────────────
// futures (sabse nazdeek expiry; expiry ke din agla). ex = NSE (NSE_FO) ya MCX (MCX_FO)
export async function futKeys(syms = OF_NSE, now = Date.now(), fetchFn = globalThis.fetch, ex = 'NSE') {
  const zlib = await import('node:zlib'), { Readable } = await import('node:stream'), E = OF_EX[ex];
  const r = await fetchFn(E.master); if (!r.ok) throw new Error('instrument master ' + r.status);
  const gz = Readable.fromWeb(r.body).pipe(zlib.createGunzip()); gz.setEncoding('utf8');
  return parseFut(gz, syms, now, ex);
}
export async function parseFut(chunks, syms = OF_NSE, now = Date.now(), ex = 'NSE') {
  const E = OF_EX[ex], want = new Set(syms), t0 = Date.parse(istDate(now) + 'T00:00:00+05:30') + 864e5, best = new Map(), isFut = /"instrument_type"\s*:\s*"FUT"/;
  const take = (s) => { if (!isFut.test(s)) return; let x; try { x = JSON.parse(s); } catch { return; }
    if (x.segment !== E.seg || !want.has(x.underlying_symbol) || !(x.expiry >= t0)) return;
    const c = best.get(x.underlying_symbol); if (c && x.expiry >= c.exp) return;
    // MCX tick_size paise mein (100 = ₹1, NATURALGAS 10 = ₹0.10); volume lot mein aata hai
    best.set(x.underlying_symbol, E.inLots ? { s: x.underlying_symbol, key: x.instrument_key, lot: 1, ulot: x.lot_size, tick: (+x.tick_size || 0) / 100, exp: x.expiry, ts: x.trading_symbol }
      : { s: x.underlying_symbol, key: x.instrument_key, lot: x.lot_size, exp: x.expiry, ts: x.trading_symbol }); };
  let buf = '';
  for await (const ch of chunks) { buf += ch; let s = 0, i; while ((i = buf.indexOf('}', s)) >= 0) { const j = buf.lastIndexOf('{', i); if (j >= s) take(buf.slice(j, i + 1)); s = i + 1; } buf = buf.slice(s); }
  return syms.map((s) => best.get(s)).filter(Boolean);
}
// ───────────────────────── bada sauda (ek bhav par ek minute mein bahut zyada) ─────────────────────────
// Footprint ki ek row (ek bhav, ek minute) mein ek taraf (aggressive kharid ya bikri) ka volume, pichhle 60 minute ke
// "har minute ki sabse badi row" ke median ka kitna guna. Jaise 14 Dec 12:06 NIFTY: 25,892.5 par 980 lot bikri = 82 guna.
// Sirf 1-min footprint wale minute (REST minute mein kharid/bikri ka bantwara nahi). Har minute ki sirf sabse badi row.
// side: buy/sell = ek taraf; both = saamne wali taraf bhi kam se kam ek-tihaai (dono taraf bada sauda).
export function bigPrints(bars, step, o = {}) {
  const look = o.look ?? OF.bigLook, minN = o.min ?? OF.bigMin, kmin = o.mult ?? OF.bigMult, lot = o.lot || 1, out = [], mc = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]; let best = null;
    if (b.fp) for (const [k, x] of Object.entries(b.fp)) { const q = Math.max(x[0], x[1]); if (!best || q > best.q) best = { k: +k, q, buy: x[0] >= x[1], o: Math.min(x[0], x[1]) }; }
    mc.push(best ? best.q : null);
    if (!best) continue;
    const pr = mc.slice(Math.max(0, i - look), i).filter((x) => x != null); if (pr.length < minN) continue;
    const m = Math.max(median(pr), lot), x = best.q / m; if (x < kmin) continue;
    out.push({ t: b.t, side: best.o * 3 >= best.q ? 'both' : best.buy ? 'buy' : 'sell', p: r2(best.k * step), q: Math.round(best.q), o: Math.round(best.o), x: r2(x), med: Math.round(m), vol: Math.round(b.v), d: Math.round(b.b - b.s), c: r2(b.c) });
  }
  return out;
}
// ───────────────────────── notification: bada sauda hote hi ─────────────────────────
// Sirf poore ho chuke minute, pichhle 5 minute ke, jo pehle na bheje hon. Wahi bigPrints() jo page ki "aaj ke bade saude" list banata hai.
export function alertsOf(B, now, sent = new Set()) {
  const bars = mergeBars(B.dayJSON(now), null);
  return bigPrints(bars, B.step, { lot: B.lot }).map((a) => ({ id: B.s + '|' + a.t + '|big', s: B.s, lot: B.lot, a }))
    .filter((x) => x.a.t + 60e3 <= now && x.a.t >= now - 5 * 60e3 && !sent.has(x.id));
}
const hm = (t) => new Date(t + 19800e3).toISOString().slice(11, 16);
const lotsOf = (q, lot) => { const l = q / (lot || 1); return l >= 10 ? Math.round(l) : +l.toFixed(1); };
const inr = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export function alertText(x) {
  const a = x.a, L = (q) => inr(lotsOf(q, x.lot)), sg = (v) => (v >= 0 ? '+' : '−') + L(Math.abs(v));
  const [em, nm] = a.side === 'buy' ? ['🟢', 'kharid'] : a.side === 'sell' ? ['🔴', 'bikri'] : ['🟡', 'dono taraf'];
  return { title: `${em} ${x.s} FUT · BADA SAUDA (${nm}) · ${hm(a.t)}`,
    body: `${L(a.q)} lot ek hi bhav ${inr(a.p)} par ${a.side === 'both' ? 'aggressive sauda (saamne bhi ' + L(a.o) + ')' : 'aggressive ' + nm + ' (saamne ' + L(a.o) + ')'} · aam se ${Math.round(a.x)} guna (pichhle 60 min ka median ${L(a.med)} lot) · minute volume ${L(a.vol)} lot, delta ${sg(a.d)}, close ${inr(a.c)}. Sirf jaankari, trade signal nahi.`,
    tag: x.id, url: '/orderflow?s=' + x.s };
}
// subscription (push_subs) har minute, VAPID key (lab_kv push_vapid) har 10 min. Fail-soft: notification na jaaye to bhi runner chalta rahe.
export function pusher({ sb, books, date, log = console.log, W, sentKey = 'of_alert_sent' }) {
  const S = { keys: null, kAt: 0, subs: [], sAt: 0, sent: new Set(), ready: false };
  const load = sb.select('lab_kv', 'select=v&k=eq.' + sentKey).then((r) => { const v = r?.[0]?.v; if (v?.date === date) for (const id of v.ids || []) S.sent.add(id); }).catch(() => {}).finally(() => { S.ready = true; });
  async function tick(now = Date.now()) {
    if (!S.ready) await load;
    if (now - S.sAt > 60e3) { S.subs = (await sb.select('push_subs', 'select=endpoint,p256dh,auth,syms,mult&fails=lt.5')) || []; S.sAt = now; }
    if (!S.subs.length) return [];
    if (!S.keys || now - S.kAt > 600e3) { S.keys = (await sb.select('lab_kv', 'select=v&k=eq.push_vapid'))?.[0]?.v || null; S.kAt = now; }
    if (!S.keys?.pub) return [];
    const al = books.flatMap((B) => { try { return alertsOf(B, now, S.sent); } catch (e) { log('[of] alert', B.s, e.message); return []; } });
    if (!al.length) return [];
    for (const x of al) S.sent.add(x.id); // pehle hi mark: dobara na jaaye (restart par bhi)
    sb.upsert('lab_kv', [{ k: sentKey, v: { date, ids: [...S.sent].slice(-500) }, updated_at: new Date().toISOString() }], 'k').catch(() => {});
    let n = 0;
    for (const x of al) { const msg = alertText(x);
      for (const s of S.subs) { if (s.dead || x.a.x < (s.mult || OF.bigMult)) continue; // saare symbol sabko; sirf guna ki seema apni
        try { const st = await W.sendPush(s, msg, S.keys); if (st === 404 || st === 410) { s.dead = true; await sb.patch('push_subs', 'endpoint=eq.' + encodeURIComponent(s.endpoint), { fails: 99 }).catch(() => {}); } else if (st >= 400) log('[of] push', st); else n++; }
        catch (e) { log('[of] push fail', e.message); } } }
    S.subs = S.subs.filter((s) => !s.dead);
    log('[of] notification:', al.map((x) => x.id).join(', '), '·', n, 'bheje');
    return al;
  }
  return { tick, S };
}
// ───────────────────────── purane din (of_days: har symbol ka har din) ─────────────────────────
// lab_kv of_day_<SYM> mein sirf aaj ka din rehta hai. Runner shuru hote hi pichhle din ka (naya din likhne se pehle) aur
// band hote waqt aaj ka of_days mein copy karta hai. /orderflow?d=YYYY-MM-DD wahi padhta hai.
export const archiveDay = (sb, v) => (v?.s && /^\d{4}-\d{2}-\d{2}$/.test(v.date || '') && v.bars?.length
  ? sb.upsert('of_days', [{ s: v.s, d: v.date, v, updated_at: new Date().toISOString() }], 's,d') : Promise.resolve());
// sb, F (flow.js: upGet, candles, bars1m), feed (upstox_feed Feed). Lauta: { onTick(keys), flush(), books }
// ex: NSE (flow_paper.js, default) ya MCX (ofmcx.js). Dono ke contract aur "bheja" alag key mein, taaki ek doosre ko na mitayein.
export async function runner({ sb, F, feed, log = console.log, now = Date.now(), ex = 'NSE' }) {
  const date = istDate(now), E = OF_EX[ex], kk = ex === 'NSE' ? 'of_keys' : 'of_keys_' + ex.toLowerCase();
  let keys = null;
  try { const v = (await sb.select('lab_kv', 'select=v&k=eq.' + kk))?.[0]?.v; if (v?.date === date && v.list?.length) keys = v.list; } catch {}
  if (!keys) { keys = await futKeys(E.syms, now, globalThis.fetch, ex); if (keys.length) sb.upsert('lab_kv', [{ k: kk, v: { date, list: keys }, updated_at: new Date().toISOString() }], 'k').catch(() => {}); }
  if (!keys.length) throw new Error('futures keys nahi mile');
  const books = [], byKey = new Map(), from = new Date(Date.parse(date + 'T00:00:00+05:30') - 12 * 864e5).toISOString().slice(0, 10);
  for (const k of keys) {
    const B = new OFBook({ s: k.s, key: k.key, lot: k.lot, date, minStep: k.tick || 0, ulot: k.ulot || null });
    try { const d = F.candles((await F.upGet(`/v3/historical-candle/${encodeURIComponent(k.key)}/days/1/${date}/${from}`)).data?.candles).filter((c) => istDate(c[0]) < date).sort((a, b) => a[0] - b[0]).pop();
      if (d) B.prev = { h: d[2], l: d[3], c: d[4] }; } catch (e) { log('[of] kal ka H/L', k.s, e.message); }
    try { const d0 = (await sb.select('lab_kv', 'select=v&k=eq.of_day_' + k.s))?.[0]?.v; // pichhla din ho to pehle of_days mein (aaj ka usi key par likhega)
      if (d0?.date && d0.date < date) await archiveDay(sb, d0).catch((e) => log('[of] purana din save', k.s, e.message)); B.restore(d0); } catch {}
    try { B.seed(await F.bars1m(k.key), Date.now()); } catch (e) { log('[of] 1m', k.s, e.message); }
    books.push(B); byKey.set(k.key, B);
  }
  feed.add(keys.map((k) => k.key));
  log('[of] order flow:', keys.map((k) => k.s + ' ' + k.ts).join(', '));
  const iso = () => new Date().toISOString();
  const pubLive = () => sb.upsert('lab_kv', books.map((B) => ({ k: 'of_live_' + B.s, v: B.liveJSON(Date.now()), updated_at: iso() })), 'k').catch((e) => log('[of] live fail', e.message));
  const pubDay = () => sb.upsert('lab_kv', books.map((B) => ({ k: 'of_day_' + B.s, v: B.dayJSON(Date.now()), updated_at: iso() })), 'k').catch((e) => log('[of] day fail', e.message));
  let busyL = false, busyD = false;
  const tl = setInterval(() => { if (busyL || !feed.live()) return; busyL = true; pubLive().finally(() => { busyL = false; }); }, 5e3);
  const td = setInterval(() => { if (busyD) return; busyD = true; pubDay().finally(() => { busyD = false; }); }, 60e3);
  tl.unref?.(); td.unref?.(); pubDay();
  // har minute band hone ke ~2 sec baad: naye gole par notification
  let P = null, busyA = false, lastM = 0;
  // BSE (SENSEX) sirf data record karta hai, notification nahi (16 Dec: user ne sirf record karne ko kaha)
  if (ex !== 'BSE') try { P = pusher({ sb, books, date, log, W: await import('./webpush.js'), sentKey: ex === 'NSE' ? 'of_alert_sent' : 'of_alert_sent_' + ex.toLowerCase() }); } catch (e) { log('[of] push band', e.message); }
  const ta = setInterval(() => { const t = Date.now(), m = Math.floor(t / 60e3); if (!P || busyA || m === lastM || t % 60e3 < 2000) return; lastM = m; busyA = true;
    P.tick(t).catch((e) => log('[of] push', e.message)).finally(() => { busyA = false; }); }, 1000);
  ta.unref?.();
  return {
    books,
    onTick(ks) { const t = Date.now(); for (const k of ks) { const B = byKey.get(k); if (B) B.tick(feed.q.get(k), t); } },
    async flush() { clearInterval(tl); clearInterval(td); clearInterval(ta); await pubDay(); await pubLive();
      await Promise.all(books.map((B) => archiveDay(sb, B.dayJSON(Date.now())).catch((e) => log('[of] din save', B.s, e.message)))); },
  };
}

// ───────────────────────── SHARE (NSE cash) ka footprint: saare F&O stock ─────────────────────────
// flow_paper.js ka feed har F&O stock ka NSE_EQ (cash) key 'full' mode mein pehle se leta hai (PICK aur flow_ofsig ke liye).
// Unhi ticks se har share ki OFBook (alag connection ya REST call nahi). Volume F&O lot ke hisaab se (lot = us stock ka future lot),
// taaki future jaisa "lots" padha jaaye. Sab yaad runner mein; Supabase mein sirf:
//   - OF_EQ_FIX (HDFCBANK, RELIANCE, ICICIBANK) hamesha: of_eqlive_<SYM> har 5 sec, of_eqday_<SYM> har minute
//   - page par jo share khula (Render lab_kv of_want mein likhta hai, pichhle 3 min): wahi do key
//   - band / handoff par saare share ka of_eqday_ (agla run wahan se aage chalta hai)
// Fail-soft: koi galti trading loop ko nahi rokti.
export const OF_EQ_FIX = ['HDFCBANK', 'RELIANCE', 'ICICIBANK'];
export const OF_NOEQ = ['NIFTY', 'BANKNIFTY', 'SENSEX', ...OF_MCX]; // index / MCX: share nahi hota
export const eqNote = (x, rec) => rec
  ? `SHARE (NSE cash) ka footprint, runner ke live feed se. Volume F&O lot ke hisaab se (1 lot = ${x.lot} share), taaki future se mila sako. Jahan footprint khaali (dhundhla) hai, woh minute record shuru hone se pehle ke hain (sirf REST candle).`
  : 'Is share ka aaj ka footprint abhi nahi mila (runner chalne ke baad page khulne par ~10 sec mein aata hai). Tab tak share ki REST 1-min candle aur depth: kharid/bikri ka bantwara nahi.';
export const OF_EQ = { wantMs: 3 * 60e3, wantEvery: 10e3, liveEvery: 5e3, dayEvery: 60e3, minStep: 0.05, chunk: 15 };
export const eqWanted = (v, now = Date.now()) => Object.entries(v?.list || {}).filter(([s, at]) => /^[A-Z0-9&-]{1,20}$/.test(s) && now - Date.parse(at) < OF_EQ.wantMs).map(([s]) => s);
export async function eqRunner({ sb, F, feed, log = console.log, now = Date.now(), wait = 30e3 }) {
  const date = istDate(now), books = new Map(), byS = new Map(), iso = () => new Date().toISOString();
  let restored = false, want = new Set(), fresh = new Set();
  const ensure = async () => {
    if (F.flowState?.phase !== 'ready') return;
    for (const x of F.flowState.st.values()) {
      if (!x?.eq || !x.s || books.has(x.eq)) continue;
      const B = new OFBook({ s: x.s, key: x.eq, lot: Math.max(1, +x.lot || 1), date, minStep: OF_EQ.minStep }); B.cash = true;
      books.set(x.eq, B); byS.set(x.s, B);
    }
    if (!restored && books.size) { restored = true; // pichhla run (handoff) ka aaj ka hissa
      try { const R = (await sb.select('lab_kv', 'select=v&k=like.of_eqday_*')) || [];
        let n = 0; for (const r of R) { const B = byS.get(r?.v?.s); if (!B) continue; const cur = B.bars; if (B.restore(r.v)) { n++; const L = B.bars[B.bars.length - 1]?.t || 0; B.bars.push(...cur.filter((b) => b.t > L)); } } log('[of-eq] share books', books.size, 'restore', n); }
      catch (e) { log('[of-eq] restore', e.message); } }
  };
  const pub = (list, kind) => { const rows = []; const t = Date.now();
    for (const s of list) { const B = byS.get(s); if (!B || !B.bars.length && !B.q) continue;
      rows.push(kind === 'live' ? { k: 'of_eqlive_' + s, v: { ...B.liveJSON(t), cash: true }, updated_at: iso() } : { k: 'of_eqday_' + s, v: { ...B.dayJSON(t), cash: true }, updated_at: iso() }); }
    return rows.length ? sb.upsert('lab_kv', rows, 'k').catch((e) => log('[of-eq] ' + kind + ' fail', e.message)) : Promise.resolve(); };
  const active = () => [...new Set([...OF_EQ_FIX, ...want])];
  let busyW = false, busyL = false, busyD = false;
  const tw = setInterval(() => { if (busyW) return; busyW = true;
    (async () => { await ensure(); const v = (await sb.select('lab_kv', 'select=v&k=eq.of_want'))?.[0]?.v, w = new Set(eqWanted(v));
      for (const s of w) if (!want.has(s)) fresh.add(s); want = w;
      if (fresh.size) { const f = [...fresh]; fresh = new Set(); await pub(f, 'day'); } })().catch((e) => log('[of-eq] want', e.message)).finally(() => { busyW = false; }); }, OF_EQ.wantEvery);
  const tl = setInterval(() => { if (busyL || !feed.live()) return; busyL = true; pub(active(), 'live').finally(() => { busyL = false; }); }, OF_EQ.liveEvery);
  const td = setInterval(() => { if (busyD) return; busyD = true; pub(active(), 'day').finally(() => { busyD = false; }); }, OF_EQ.dayEvery);
  tw.unref?.(); tl.unref?.(); td.unref?.();
  await ensure().catch((e) => log('[of-eq] ensure', e.message));
  return {
    books, byS,
    onTick(ks) { const t = Date.now(); for (const k of ks) { const B = books.get(k); if (B) try { B.tick(feed.q.get(k), t); } catch {} } },
    async flush() { clearInterval(tw); clearInterval(tl); clearInterval(td); const all = [...byS.keys()];
      for (let i = 0; i < all.length; i += OF_EQ.chunk) await pub(all.slice(i, i + OF_EQ.chunk), 'day'); },
  };
}
