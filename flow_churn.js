// /flow-churn: Market Flow ke rank #3 ke har badlav ka record (stock ke naam ke saath) + uspar ek alag paper formula.
// Formula (user ka, 12-10 ke baad; 2 din ke data se bana — isliye forward paper hi asli test hai):
//   - 09:30 se kisi bhi 45 min mein long #3 par 10 se zyada alag stock (>= 11)  -> us din aage sirf SHORT
//   - short #3 par 10 se zyada                                                  -> us din aage sirf LONG
//   - side ek baar tay = din bhar usi side; uske khilaaf koi trade nahi (baad mein doosri side bhi tez badle to bhi wahi side)
//   - kuch nahi                                                                  -> PICK jaisa (dono side)
//   - naya trade sirf 10:15 se 14:00 tak; 14:00 par saare khule trade band. Baaki PICK paper jaisa (futures 1 lot, card stop / t2).
// Mode din bhar ke liye tik jaata hai (ek baar short-only hua to din khatam tak).
import { ist } from './ob_lib.js';

export const CH = { from: 570, tradeFrom: 615, to: 840, win: 45 * 60e3, max: 10 }; // 09:30 ginti, 10:15 se trade, 14:00 ke baad naya trade nahi
export const CH_RULES = 'CHURN: 09:30 se kisi 45 min mein long #3 par 10 se zyada alag stock = din bhar sirf SHORT; short #3 par 10 se zyada = sirf LONG; side ek baar tay to din bhar usi side, uske khilaaf koi trade nahi; warna PICK jaisa. Naya trade sirf 10:15 se 14:00 tak, 14:00 par saare khule trade band. Baaki PICK paper jaisa: futures 1 lot, card stop / t2, 15:15 band, kharcha shamil. Paper only.';
export const MODE_TXT = { both: 'Dono side (PICK jaisa)', short_only: 'Sirf SHORT', long_only: 'Sirf LONG', none: 'Aaj koi naya trade nahi' };

const top3 = (rows, sd) => rows.find((r) => r.sd === sd && r.rk === 3)?.s || null;

// state = { d, ev: [{ t, sd, from, to }], cur: { b, r }, mode, modeAt, modeWhy, maxB, maxR, hist: { [d]: summary } }
export function churnLog(saved, now = Date.now()) {
  const d = ist(now).date, hist = saved?.hist || {};
  const S = saved?.d === d ? { ...saved, hist } : { d, ev: [], cur: { b: null, r: null }, mode: 'both', modeAt: null, modeWhy: null, maxB: 0, maxR: 0, hist };
  // 45 min ki khidki mein us side ke #3 par kitne alag stock: khidki shuru hone par jo tha + khidki mein jo aaye
  // 45 min ki khidki mein us side ke #3 par kitne alag stock: khidki shuru hone par jo tha + khidki mein jo aaye
  const count = (sd, t) => { const from = t - CH.win, set = new Set(); let before = null;
    for (const e of S.ev) { if (e.sd !== sd) continue; if (e.t < from) before = e.to; else if (e.t <= t) set.add(e.to); }
    if (before) set.add(before); return set.size; };
  const api = {
    S, count,
    // har scan: #3 badla to event. Lauta: { changed, modeChanged }
    push(rows, t = Date.now()) {
      if (ist(t).min < CH.from) return { changed: false, modeChanged: false };
      let changed = false, modeChanged = false;
      for (const sd of ['b', 'r']) { const s = top3(rows, sd); if (!s) continue;
        if (S.cur[sd] == null) { S.cur[sd] = s; S.ev.push({ t, sd, from: null, to: s }); changed = true; continue; }
        if (s !== S.cur[sd]) { S.ev.push({ t, sd, from: S.cur[sd], to: s }); S.cur[sd] = s; changed = true; } }
      const cb = count('b', t), cr = count('r', t); S.maxB = Math.max(S.maxB, cb); S.maxR = Math.max(S.maxR, cr);
      const set = (m, why) => { if (S.mode !== m) { S.mode = m; S.modeAt = new Date(t).toISOString(); S.modeWhy = why; modeChanged = true; } };
      if (S.mode === 'both') { if (cb > CH.max) set('short_only', `long #3: 45 min mein ${cb} stock`); else if (cr > CH.max) set('long_only', `short #3: 45 min mein ${cr} stock`); }
      if (changed || modeChanged) S.hist[S.d] = api.summary(t);
      return { changed, modeChanged };
    },
    allow(sd) { return S.mode === 'both' || (S.mode === 'short_only' && sd === 'r') || (S.mode === 'long_only' && sd === 'b'); },
    summary(t = Date.now()) { return { mode: S.mode, modeAt: S.modeAt, modeWhy: S.modeWhy, maxB: S.maxB, maxR: S.maxR,
      nB: S.ev.filter((e) => e.sd === 'b' && e.from).length, nR: S.ev.filter((e) => e.sd === 'r' && e.from).length, nowB: count('b', t), nowR: count('r', t) }; },
    toJSON() { const h = Object.fromEntries(Object.entries(S.hist).sort().slice(-60)); return { ...S, hist: h }; },
  };
  return api;
}
// page ke liye: log ka chhota roop (aaj ke events, naye pehle)
export const CH_OPT_RULES = 'CHURN OPTIONS: wahi churn niyam (09:30 se kisi 45 min mein long #3 par 10 se zyada alag stock = din bhar sirf SHORT, short #3 par = sirf LONG, side ek baar tay to din bhar wahi; warna dono side). Naya trade 10:15 se 14:00 tak: LONG = ATM CE, SHORT = ATM PE, nazdeek ki expiry (3 din se kam ho to agli), 1 lot, ask par; spread 15% se zyada = trade nahi. Exit: stock ka spot stop / t2 chhuye, ya 14:00 par saare band; option bid par becha. Options ka poora kharcha shamil. Paper only.';
export const churnView = (L, t = Date.now()) => ({ d: L.S.d, ...L.summary(t), max: CH.max, rules: CH_RULES, modeTxt: MODE_TXT[L.S.mode],
  ev: L.S.ev.slice(-400).reverse().map((e) => ({ t: e.t, sd: e.sd, from: e.from, to: e.to })), hist: Object.entries(L.S.hist).sort().reverse().map(([d, x]) => ({ d, ...x, modeTxt: MODE_TXT[x.mode] })) });

// nakli log (FLOW_MOCK)
export function mockChurn(now = Date.now()) {
  const d = ist(now).date, t0 = Date.parse(d + 'T09:30:00+05:30'), L = churnLog(null, t0), S1 = ['GRASIM', 'BDL', 'NBCC', 'RVNL', 'MAZDOCK', 'HAL', 'ATHERENERG', 'RADICO', 'BHARATFORG', 'MOTHERSON', 'MARUTI', 'PHOENIXLTD', 'ETERNAL'], S2 = ['POWERGRID', 'KPITTECH', 'MPHASIS', 'COFORGE'];
  for (let i = 0; i < 40; i++) { const t = t0 + i * 70e3; L.push([{ s: S1[i % S1.length], sd: 'b', rk: 3 }, { s: S2[Math.floor(i / 9) % S2.length], sd: 'r', rk: 3 }], t); }
  L.S.hist['2026-12-09'] = { mode: 'both', modeAt: null, modeWhy: null, maxB: 6, maxR: 9, nB: 5, nR: 8 };
  return churnView(L, t0 + 40 * 70e3);
}
