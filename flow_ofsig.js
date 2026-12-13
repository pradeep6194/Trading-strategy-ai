// flow_ofsig.js — har F&O stock (cash) ka 1-min buy/sell delta, aur usse teen order-flow nishaan:
//   ABSORPTION: bhaari volume aur ek taraf ka zor, lekin bhav nahi hila (koi bada khiladi saamne se le/de raha hai).
//   EXHAUSTION: dhakka chhota hota gaya: volume sookha, delta fika, aur bhav ne naya low/high nahi banaya.
//   CVD DIVERGENCE: bhav ne naya low banaya, lekin CVD (jod kar delta) ne nahi (ya ulta naye high par).
// Har PICK trade (futures, options, churn, churn options) ke ctx.of mein entry ke waqt record hota hai, trade ki side ke hisaab se:
//   W = trade ke saath (long ke liye: neeche kharidar ne absorb kiya / bechne wale thak gaye / bullish divergence), A = trade ke khilaaf.
// Sirf jaankari: PICK ke niyam isse NAHI badalte. Niyam aur seemayein data dekhne se pehle tay; badalna = naya trial.
// Seema: Upstox ka purana data buy/sell alag nahi deta, isliye iska backtest nahi ho sakta; sirf aage ka paper record.
export const OS = {
  keep: 45, // kitne 1-min bar yaad (45 min)
  minBars: 12, // isse kam bar = nishaan nahi (ok: false)
  win: 15, // entry se pichhle kitne minute ke nishaan gine
  abs: { mult: 2, delta: 0.25, range: 1.5, look: 30 }, // orderflow.js jaisa: vol >= 2x median, |delta| >= 25% vol, range <= 1.5x median range
  exh: { n: 3, vol: 0.6, delta: 0.5 }, // 3 bar dhakka, phir 3 bar: vol <= 60%, |delta| <= 50%, naya low/high nahi
  div: { recent: 10, old: 30 }, // pichhle 10 bar ka low vs usse pehle (30 tak) ka low
  lvlPct: 0.15, // absorption key level (VWAP, din ka low/high, kal ka close) se 0.15% ke andar
};
const fin = Number.isFinite, med = (a) => { const s = a.filter(fin).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const mFloor = (t) => Math.floor(t / 60e3) * 60e3;

// Ek instrument: 1-min bar { t, o, h, l, c, v, d } (d = buy - sell). Aggressor: pichhle quote ke ask par ya upar = kharid,
// bid par ya neeche = bech, warna pichhle bhav se upar/neeche (tick rule), warna pichhli disha.
export class DeltaBars {
  constructor(keep = OS.keep) { this.keep = keep; this.bars = []; this.v0 = null; this.bid = 0; this.ask = 0; this.px = 0; this.side = 0; }
  tick(r, now = Date.now()) {
    if (!(r?.ltp > 0)) return;
    const t = fin(r.t) && Math.abs(r.t - now) < 120e3 ? r.t : now, v = r.vol;
    if (fin(v) && v > 0) {
      if (this.v0 == null || v < this.v0) this.v0 = v; // pehla tick ya naya din: sirf jagah pakdo
      else if (v > this.v0) { const dv = v - this.v0; this.v0 = v; this.trade(t, r.ltp, dv); }
    }
    if (r.bid > 0) this.bid = r.bid; if (r.ask > 0) this.ask = r.ask; this.px = r.ltp;
  }
  trade(t, px, dv) {
    const s = this.ask > 0 && px >= this.ask ? 1 : this.bid > 0 && px <= this.bid ? -1 : this.px > 0 && px > this.px ? 1 : this.px > 0 && px < this.px ? -1 : this.side;
    if (s) this.side = s;
    const m = mFloor(t); let b = this.bars[this.bars.length - 1];
    if (!b || m > b.t) { b = { t: m, o: px, h: px, l: px, c: px, v: 0, d: 0 }; this.bars.push(b); while (this.bars.length > this.keep) this.bars.shift(); }
    else if (m < b.t) return; // purana tick, chhodo
    b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.v += dv; b.d += s > 0 ? dv : s < 0 ? -dv : 0;
  }
  done(now) { const m = mFloor(now); return this.bars.filter((b) => b.t < m); } // sirf poore bane bar
}

// absorption bar: 'buy' = bechne wale maar rahe the, bhav neeche nahi gaya (bullish); 'sell' = ulta (bearish)
export function absBars(B, o = OS.abs) {
  const out = [];
  for (let i = 0; i < B.length; i++) {
    const b = B[i], pr = B.slice(Math.max(0, i - o.look), i).filter((x) => x.v > 0);
    if (pr.length < 10 || !(b.v > 0)) continue;
    const mv = med(pr.map((x) => x.v)), mr = med(pr.map((x) => x.h - x.l)), rg = b.h - b.l;
    if (b.v < o.mult * mv || Math.abs(b.d) < o.delta * b.v || rg > o.range * Math.max(mr, b.c * 1e-4)) continue;
    if (b.d < 0 && b.c - b.l >= 0.5 * rg) out.push({ i, t: b.t, side: 'buy', p: b.l });
    else if (b.d > 0 && b.h - b.c >= 0.5 * rg) out.push({ i, t: b.t, side: 'sell', p: b.h });
  }
  return out;
}
// exhaustion jo bar i par poora hua: 'sell' = bechne wale thak gaye (bullish), 'buy' = kharidne wale thak gaye (bearish)
export function exhAt(B, i, o = OS.exh) {
  const n = o.n; if (i < 2 * n - 1) return null;
  const P = B.slice(i - 2 * n + 1, i - n + 1), Q = B.slice(i - n + 1, i + 1), sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const pv = sum(P, (x) => x.v), pd = sum(P, (x) => x.d), qv = sum(Q, (x) => x.v), qd = sum(Q, (x) => x.d);
  if (!(pv > 0) || qv > o.vol * pv || Math.abs(qd) > o.delta * Math.abs(pd)) return null;
  const pLo = Math.min(...P.map((x) => x.l)), pHi = Math.max(...P.map((x) => x.h)), qLo = Math.min(...Q.slice(1).map((x) => x.l)), qHi = Math.max(...Q.slice(1).map((x) => x.h));
  const lo4 = Math.min(pLo, Q[0].l), hi4 = Math.max(pHi, Q[0].h);
  if (pd < 0 && P[n - 1].c < P[0].o && qLo >= lo4) return 'sell'; // neeche dhakka tha, ab chhota aur naya low nahi
  if (pd > 0 && P[n - 1].c > P[0].o && qHi <= hi4) return 'buy';
  return null;
}
// CVD divergence (aakhri bar tak): 'bull' = pichhle 10 bar mein naya low, lekin us bar par CVD purane low wale bar se upar; 'bear' = ulta
export function divOf(B, o = OS.div) {
  if (B.length < o.recent + 5) return null;
  let c = 0; const cvd = B.map((b) => (c += b.d));
  const n = B.length, R = [...Array(o.recent).keys()].map((k) => n - o.recent + k), O = [];
  for (let j = Math.max(0, n - o.old); j < n - o.recent; j++) O.push(j);
  if (O.length < 5) return null;
  const at = (ix, f, best) => ix.reduce((a, j) => (best(f(j), f(a)) ? j : a), ix[0]);
  const rl = at(R, (j) => B[j].l, (x, y) => x < y), ol = at(O, (j) => B[j].l, (x, y) => x < y), rh = at(R, (j) => B[j].h, (x, y) => x > y), oh = at(O, (j) => B[j].h, (x, y) => x > y);
  if (B[rl].l < B[ol].l && cvd[rl] > cvd[ol]) return 'bull'; // naye low par CVD purane low wale CVD se upar
  if (B[rh].h > B[oh].h && cvd[rh] < cvd[oh]) return 'bear';
  return null;
}
// Entry ke waqt: trade side ('b' long / 'r' short) ke hisaab se W (saath) / A (khilaaf). lv = { vw, prev } key level ke liye.
export function sigOf(db, sd, now = Date.now(), lv = {}) {
  const B = db ? db.done(now) : [];
  if (B.length < OS.minBars) return { ok: false, n: B.length };
  const from = mFloor(now) - OS.win * 60e3, dir = sd === 'b' ? 1 : -1;
  const near = (p, i) => { const P = B.slice(0, i), L = [lv.vw, lv.prev, ...(P.length ? [Math.min(...P.map((x) => x.l)), Math.max(...P.map((x) => x.h))] : [])].filter((x) => x > 0); // din ka low/high: is bar se pehle tak
    return L.some((x) => (Math.abs(p - x) / x) * 100 <= OS.lvlPct); };
  const A = absBars(B).filter((a) => a.t >= from), aW = A.filter((a) => (a.side === 'buy' ? 1 : -1) === dir), aA = A.filter((a) => (a.side === 'buy' ? 1 : -1) !== dir);
  let exhW = false, exhA = false;
  for (let i = 0; i < B.length; i++) { if (B[i].t < from) continue; const e = exhAt(B, i); if (!e) continue; if ((e === 'sell' ? 1 : -1) === dir) exhW = true; else exhA = true; }
  const dv = divOf(B);
  return { ok: true, n: B.length, absW: aW.length, absA: aA.length, absLvl: aW.some((a) => near(a.p, a.i)), exhW, exhA,
    divW: dv != null && (dv === 'bull' ? 1 : -1) === dir, divA: dv != null && (dv === 'bull' ? 1 : -1) !== dir };
}
// Runner ke liye: sirf diye gaye keys (stocks ke cash keys) ke bar rakho
export function tracker() {
  const M = new Map(); let K = null;
  return {
    setKeys(keys) { K = new Set(keys); for (const k of M.keys()) if (!K.has(k)) M.delete(k); },
    onTick(feed, keys, now = Date.now()) { if (!K) return; for (const k of keys) { if (!K.has(k)) continue; const r = feed.q.get(k); if (!r) continue; let d = M.get(k); if (!d) M.set(k, (d = new DeltaBars())); d.tick(r, now); } },
    sig(key, sd, now, lv) { return sigOf(M.get(key), sd, now, lv); },
    size: () => M.size,
  };
}
// trade list ke liye chhote tag ('+' = trade ke saath, '-' = khilaaf, '–' = record hua par kuch nahi), record na ho to null
export function ofTags(o) {
  if (!o?.ok) return null; const t = [];
  if (o.absW) t.push(o.absLvl ? 'ABS+@LVL' : 'ABS+'); if (o.exhW) t.push('EXH+'); if (o.divW) t.push('DIV+');
  if (o.absA) t.push('ABS-'); if (o.exhA) t.push('EXH-'); if (o.divA) t.push('DIV-');
  return t.join(' ') || '–';
}
