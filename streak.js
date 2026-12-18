// streak.js — /streak page: 09:15 se kaun se F&O stock (cash) LAGAATAR chadh rahe hain (koi laal candle nahi) ya gir rahe hain (koi hari nahi).
// 5-min aur 10-min dono candle par. 09:50 par pehla check, phir har 5 minute 10:25 tak: jiski pehli ulti candle aayi woh "toota".
// 10:25 ke baad list pakki; uske baad sirf bhav ka hisaab (10:25 ke bhav se abhi / high / low). Sirf jaankari, koi trade nahi.
// Data: PICK runner (flow_paper.js) 09:50 par Upstox se sab stocks ki asli 5-min candles laata hai, phir har check par sirf bache hue stocks ki;
// 10:25 ke baad live feed ki candles. Har din lab_kv stk_<din> mein. Page (Render) sirf padhta hai.
import { ist } from './ob_lib.js';

export const STK = { open: 555, from: 590, to: 625, at2: 840, end: 930, tfs: [5, 10] }; // 09:15, 09:50 (pehla check), 10:25 (aakhri check), 14:00 (dopahar ka bhav), 15:30
export const STK_NOTE = 'Pichhle 3 mahine (17 Sep-17 Dec 2026, 218 F&O stocks, 5-min): 09:50 tak saari candle hari wale 109 baar aaye; 09:50 ke baad sirf 48% aage upar band hue (average +0.14%). 4% se badi chaal wale 15 mein se 5 (33%) 2% se zyada palte. Saari candle laal wale 104 baar; 63% aur neeche band hue (average -0.61%), par yeh 30 dinon mein simta hai. Sirf jaankari, trade signal nahi.';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
export const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const pct = (a, b) => (a > 0 && b > 0 ? r2((a / b - 1) * 100) : null);

// 5-min candles [t, o, h, l, c, v] (t = ms) -> tf-minute bars 09:15 se: [{ m (shuru, din ke minute), o, h, l, c, v }]
export function barsOf(c5, tf = 5) {
  const out = new Map();
  for (const k of c5 || []) { const t = +k[0], o = +k[1], h = +k[2], l = +k[3], c = +k[4]; if (!(o > 0 && c > 0)) continue;
    const mm = ist(t).min; if (mm < STK.open || mm >= STK.end) continue;
    const m = STK.open + Math.floor((mm - STK.open) / tf) * tf, b = out.get(m);
    if (!b) out.set(m, { m, t0: t, o, h, l, c, v: +k[5] || 0 }); else if (t >= b.t0) { b.h = Math.max(b.h, h); b.l = Math.min(b.l, l); b.c = c; b.v += +k[5] || 0; b.t0 = t; } }
  return [...out.values()].sort((a, b) => a.m - b.m).map(({ t0, ...b }) => b);
}
export const col = (b) => (b.c > b.o ? 'G' : b.c < b.o ? 'R' : 'D');

// upto (din ka minute) tak jo bars poori ho chuki: lagaatar hai ya nahi
export function runAt(bs, tf, upto) {
  const done = bs.filter((b) => b.m + tf <= upto); if (!done.length || done[0].m !== STK.open) return { n: done.length, dir: null };
  const mv = pct(done[done.length - 1].c, done[0].o), nR = done.filter((b) => b.c < b.o).length, nG = done.filter((b) => b.c > b.o).length;
  return { n: done.length, nR, nG, mv, last: done[done.length - 1].c, dir: nR === 0 && mv > 0 ? 'up' : nG === 0 && mv < 0 ? 'down' : null };
}

// ek stock ka record. nowMin = abhi ka minute (purane din ke liye 930). c5 = aaj ki 5-min candles (10:25 ke baad live candles bhi chalengi).
export function rowOf(s, c5, tf, nowMin, extra = {}) {
  const bs = barsOf(c5, tf), first = runAt(bs, tf, STK.from); if (!first.dir) return null;
  const endMin = Math.min(nowMin, STK.to), till = bs.filter((b) => b.m + tf <= endMin), bad = first.dir === 'up' ? 'R' : 'G';
  const brk = till.find((b) => col(b) === bad);
  const b5 = tf === 5 ? bs : barsOf(c5, 5), at = (m) => b5.filter((b) => b.m + 5 <= m).pop()?.c ?? null; // m tak ka aakhri close
  const o = bs[0].o, p0950 = first.last, p1025 = nowMin >= STK.to ? at(STK.to) : null, lastBar = b5[b5.length - 1];
  const r = { s, ...extra, dir: first.dir, o: r2(o), n0950: first.n, mv0950: first.mv, p0950: r2(p0950),
    strip: till.map(col).join(''), alive: !brk, brokeAt: brk ? hm(brk.m) : null, brokePx: brk ? r2(brk.c) : null,
    mvNow: pct(till[till.length - 1]?.c, o), p1025: r2(p1025) };
  if (p1025 > 0 && nowMin > STK.to) { const af = b5.filter((b) => b.m >= STK.to); const last = fin(extra.ltp) && extra.ltp > 0 && nowMin < STK.end ? extra.ltp : lastBar?.c;
    if (af.length) { const hi = af.reduce((a, b) => (b.h > a.h ? b : a)), lo = af.reduce((a, b) => (b.l < a.l ? b : a));
      r.after = { last: r2(last), pct: pct(last, p1025), hi: r2(hi.h), hiAt: hm(hi.m), hiPct: pct(hi.h, p1025), lo: r2(lo.l), loAt: hm(lo.m), loPct: pct(lo.l, p1025) };
      const p2 = nowMin >= STK.at2 ? at(STK.at2) : null; if (p2 > 0) { r.after.p1400 = r2(p2); r.after.pct1400 = pct(p2, p1025); } } } // 14:00 ka bhav = 13:55 wali candle ka close
  delete r.ltp; return r;
}
const sortRows = (a, d) => a.sort((x, y) => (x.alive === y.alive ? (d === 'up' ? y.mvNow - x.mvNow : x.mvNow - y.mvNow) : x.alive ? -1 : 1));

// stocks = [{ s, sec, c5, ltp }] -> din ka record
export function dayRecord(date, stocks, nowMin, at = Date.now()) {
  const out = { d: date, at, nowMin, phase: nowMin < STK.from ? 'wait' : nowMin < STK.to ? 'live' : 'done', n: stocks.length, tf: {} };
  if (out.phase === 'live') out.next = hm(Math.min(STK.to, STK.from + Math.ceil((nowMin + 1 - STK.from) / 5) * 5));
  for (const tf of STK.tfs) { const up = [], down = [];
    if (out.phase !== 'wait') for (const x of stocks) { const r = rowOf(x.s, x.c5, tf, nowMin, { sec: x.sec || '', ltp: x.ltp }); if (r) (r.dir === 'up' ? up : down).push(r); }
    out.tf[tf] = { up: sortRows(up, 'up'), down: sortRows(down, 'down') }; }
  return out;
}
// page ka filter (sirf dikhane ke liye, runner ka record nahi badalta): 09:15 ke open se 10:25 tak (10:25 se pehle: abhi tak) ki chaal
// 0.5% se kam ya 5% se zyada ho to stock list mein nahi aata. Chadhte / girte, tike / toote sab par. Hataye hue ki ginti out mein.
export const BAND = { lo: 0.5, hi: 5 };
export const inBand = (r) => fin(r?.mvNow) && Math.abs(r.mvNow) >= BAND.lo && Math.abs(r.mvNow) <= BAND.hi;
export function bandRec(rec) {
  if (!rec || !rec.tf) return rec;
  const tf = {}; for (const [k, t] of Object.entries(rec.tf)) { const up = (t.up || []).filter(inBand), down = (t.down || []).filter(inBand);
    tf[k] = { ...t, up, down, out: { up: (t.up || []).length - up.length, down: (t.down || []).length - down.length } }; }
  return { ...rec, tf, band: BAND };
}
// runner ko kin stocks ki candles dobara chahiye: jo kisi tf mein abhi bhi lagaatar hain (toote hue ka record pakka ho chuka)
export const aliveSyms = (rec) => [...new Set(Object.values(rec?.tf || {}).flatMap((t) => [...t.up, ...t.down].filter((r) => r.alive).map((r) => r.s)))];
export const inRec = (rec) => [...new Set(Object.values(rec?.tf || {}).flatMap((t) => [...t.up, ...t.down].map((r) => r.s)))];

// 09:50 par live feed ki candles se chhaant: jinme 5-min par zyada se zyada ek ulti candle ho, ya 10-min par ek bhi nahi. Sirf unki asli candles
// Upstox se aati hain (sab 218 ki nahi, taaki runner ki baaki calls na rukein). Feed ki candle ka open thoda alag ho sakta hai, isliye ek ki chhoot.
export function candidates(st, upto = STK.from) {
  const out = [];
  for (const [s, x] of st) { const c = (x?.c || []); if (!c.length) continue; const a = runAt(barsOf(c, 5), 5, upto), b = runAt(barsOf(c, 10), 10, upto);
    if ((a.n && (a.nR <= 1 || a.nG <= 1)) || (b.n && (b.nR === 0 || b.nG === 0))) out.push(s); }
  return out;
}
// runner (flow_paper.js) ke liye: 09:50 par chhaante hue stocks ki asli 5-min candles, har 5 min par bache hue stocks ki, 10:25 ke baad live candles.
// get(eq) = Upstox intraday 5-min candles [t,o,h,l,c,v]; st = flow state (s -> { eq, c (live candles), ltp }); sector(s) -> naam.
export function tracker({ get, save, log = () => {}, sector = () => '', saved = null }) {
  const C = new Map(); let rec = saved || null, lastFetch = -1, lastSave = 0, busy = false;
  const checkMin = (nowMin) => (nowMin < STK.from ? -1 : Math.min(STK.to, STK.from + Math.floor((nowMin - STK.from) / 5) * 5));
  async function fetch(syms, st) { let ok = 0; for (const s of syms) { const x = st.get(s); if (!x?.eq) continue; try { C.set(s, await get(x.eq)); ok++; } catch (e) { if (/401/.test(e.message)) throw e; } } return ok; }
  return {
    get rec() { return rec; },
    async tick(st, now) {
      if (busy) return null; const p = ist(now); if (p.min < STK.from || p.dow === 0 || p.dow === 6) return null;
      if (rec && rec.d !== p.date) { rec = null; C.clear(); lastFetch = -1; }
      busy = true; try {
        const ck = checkMin(p.min), due = ck > lastFetch && now - (Date.parse(p.date + 'T00:00:00+05:30') + ck * 60e3) >= 20e3; // check ke 20 sec baad (candle pakki)
        if (due) { const syms = (!C.size ? (rec ? inRec(rec) : p.min < STK.to + 5 ? candidates(st) : [...st.keys()]) : ck >= STK.to ? inRec(rec) : aliveSyms(rec)).filter((s) => st.has(s)); // restart par aaj ka record; 10:30 ke baad shuru = sab; 10:25 par list ke sab (toote hue ka bhi 10:25 ka bhav chahiye)
          const t0 = Date.now(), ok = await fetch(syms, st); lastFetch = ck; log(`[streak] ${hm(ck)} check: ${ok}/${syms.length} stocks ki candles (${((Date.now() - t0) / 1000).toFixed(0)}s)`); }
        if (!C.size) return null;
        const stocks = [...C.entries()].map(([s, c5]) => { const x = st.get(s), lim = Date.parse(p.date + 'T00:00:00+05:30') + STK.to * 60e3; // 10:25 tak asli, uske baad live candles
          const live = p.min >= STK.to ? (x?.c || []).filter((k) => k[0] >= lim) : []; return { s, sec: sector(s), ltp: x?.ltp, c5: [...c5.filter((k) => k[0] < lim || !live.length), ...live] }; });
        const eff = lastFetch >= STK.to ? p.min : Math.min(p.min, lastFetch); // check ke beech: aadhi bani candle mat gino
        rec = dayRecord(p.date, stocks, eff, now); rec.n = st.size;
        if (due || now - lastSave >= 60e3) { lastSave = now; await save(rec); }
        return rec;
      } finally { busy = false; }
    },
  };
}

// page (FLOW_MOCK=1) ke liye nakli din: flow.js mockDay ki candles, kuch stocks ko jaan-boojh kar lagaatar banao
export function mockStreak(now = Date.now(), mockDay, sector = {}) {
  const m = mockDay(now), p = ist(now), D = m.date, nowMin = p.min >= STK.open && p.min < STK.end ? p.min : 900; let i = 0;
  const stocks = [...m.st.values()].map((x) => { i++; let c = x.c.map((k) => k.slice(0, 6));
    if (i % 23 === 0 || i % 31 === 0) { const up = i % 23 === 0, n = i % 3 === 0 ? 11 : 17; c = c.map((k, j) => { if (j >= n) return k; const o = k[1], cl = o * (1 + (up ? 1 : -1) * (0.002 + (j % 3) * 0.001)); return [k[0], o, Math.max(o, cl) * 1.001, Math.min(o, cl) * 0.999, +cl.toFixed(2), k[5]]; });
      for (let j = 1; j < c.length; j++) { const d = c[j - 1][4] / c[j][1]; c[j] = [c[j][0], +(c[j][1] * d).toFixed(2), +(c[j][2] * d).toFixed(2), +(c[j][3] * d).toFixed(2), +(c[j][4] * d).toFixed(2), c[j][5]]; } }
    const c5 = c.filter((k) => ist(k[0]).min < nowMin); return { s: x.s, sec: sector[x.s] || '', c5, ltp: c5[c5.length - 1]?.[4] }; });
  return dayRecord(D, stocks, nowMin, now);
}
