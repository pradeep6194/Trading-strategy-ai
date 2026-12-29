// intra.js — Intraday research agent (paper-only, bina paid AI). Order flow ke lessons ko PURANE 1-minute data par aaj hi jaanchta hai,
// June 2027 (jab paper trades untouched window se bahar aayenge) ka intezaar kiye bina.
//
// Kaise: live PICK ka wahi formula (flow.js analyze/rankAll/levelsOf, flow_paper.js openPick/scanBars/closeTrade) purane din par
// minute-minute dobara chalata hai (REPLAY). 5-min candles 1-min se bante hain, aakhri candle adhoori (jaise live mein). Entry agle minute ke
// open par, stop = card ka stop, target = t2, 15:15 par band, futures 1 lot ka kharcha. Fark: purane din ka stock OI nahi milta, isliye
// score ka OI hissa 0 (baaki mom/vwap/trend/range same). Churn group ka alag replay nahi: dono PICK replay se jaanche jaate hain.
//
// Untouched niyam: replay sirf un dino par jo untouched window (daily ka lockbox: aakhri CFG.lockboxBars din) se PEHLE ke hain.
// Paper trades (Dec 2026) usi window mein hain, unke din kabhi replay/screen nahi hote.
//   fetch   : F&O stocks + Nifty ka 1-min data (Upstox), mahine-wise cache intradata/ (resumable, budget, market hours mein nahi)
//   replay  : har mahine ka PICK replay -> intradata/picks/<mahina>.json.gz
//   lessons : (a) live lessons (+ kareeb wale) purane data par, din-wise clustered t, Bonferroni bar
//             (b) history search: pehle 60% din par haarne/jeetne wali haalat dhoondo, baaki 40% par pakka karo (Bonferroni)
//             (c) jo (b) mein pakka hua: asli paper trades (untouched) ko EK hi baar dekho, nateeja yaad (intra_state.locks)
//             report -> lab_kv intra_lessons (Research page). Koi live niyam nahi badalta.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { CFG } from './config.js';
import { ist } from './ob_lib.js';
import { mean, normInv } from './stats.js';
import { analyze, rankAll, levelsOf, parseMaster } from './flow.js';
import { openPick, scanBars, closeTrade, ctxTracker, P as FP } from './flow_paper.js';
import { normTrade, CONDS, featConds, MEM } from './memory.js';
import { dayRun, MVP } from './mvpaper.js';
import { dayFade, FP as FADE } from './fade5paper.js';

export const INTRA = { ver: 'r2', from: process.env.INTRA_FROM || '2024-01-01', half: 1e-4, screenShare: 0.6, screenBar: 2, minN: 30, minDays: 20, minGroup: 200 };
const DIR = process.env.INTRA_DIR || 'intradata', NIFTY = 'NSE_INDEX|Nifty 50', IDXS = '_NIFTY';
const enc = encodeURIComponent, fin = (x) => typeof x === 'number' && Number.isFinite(x), r2 = (x) => Math.round(x * 100) / 100;
const dayMs = (d) => Date.parse(d + 'T00:00:00+05:30');
export const msOf = (d, min) => dayMs(d) + min * 60e3;
const rd = (x, d = 2) => (fin(x) ? +x.toFixed(d) : null);
// Order flow ke wo haalatein jo sirf bhav/samay se ban sakti hain (purane din mein OI, order book, value area, gamma nahi hai)
export const TESTABLE = new Set(['early', 'late', 'vwap_far', 'vwap_wrong', 'ran', 'idx_against', 'breadth_against', 'churn', 'rank3', 'wide_stop']);
export const groupOf = (g) => { const m = /PICK-(BULLISH|BEARISH)/.exec(String(g || '')); return m ? 'PICK-' + m[1] : null; };

// ───────────── pure: ek din ka replay ─────────────
// S: { sym: [[min,o,h,l,c,v],...] } (09:15-15:29 IST, purane se naye), N: Nifty ke 1m bars, prev: { sym|_NIFTY: pichhle din ka close }, lots: { sym: lot }
function newX(s, prev) { return { s, c: [], prev, ltp: 0, vw: 0, pv: 0, vv: 0 }; }
function addBar(x, d, b) { // 1-min bar ko 5-min candle mein jodo (adhoori candle badhti hai, live jaisa)
  const [min, o, h, l, c, v] = b, slot = Math.floor((min - 555) / 5), t = msOf(d, 555 + slot * 5), last = x.c[x.c.length - 1];
  if (last && last[0] === t) { if (h > last[2]) last[2] = h; if (l < last[3]) last[3] = l; last[4] = c; last[5] += v; }
  else x.c.push([t, o, h, l, c, v]);
  x.ltp = c; x.pv += ((h + l + c) / 3) * v; x.vv += v; x.vw = x.vv > 0 ? x.pv / x.vv : c;
}
export function replayDay({ d, S, N, prev, lots, from = FP.from, to = FP.to, exitAt = FP.exitAt, half = INTRA.half }) {
  // split/bonus ya kharab data wala din (open pichhle close se 20%+ door) chhodo: warna wo stock bina wajah rank #1 banta
  const syms = Object.keys(S).filter((s) => prev[s] > 0 && S[s]?.length && lots[s] >= 1 && Math.abs(S[s][0][1] / prev[s] - 1) < 0.2), X = {}, at = {}, bm = {};
  for (const s of syms) { X[s] = newX(s, prev[s]); at[s] = 0; bm[s] = new Map(S[s].map((b) => [b[0], b])); }
  const ix = N?.length && prev[IDXS] > 0 ? newX(IDXS, prev[IDXS]) : null; let ia = 0;
  const tracker = ctxTracker(), taken = new Set(), trades = [];
  for (let m = 556; m <= exitAt; m++) { // minute m ki shuruaat: m se pehle ke saare 1m bar poore
    for (const s of syms) { const a = S[s]; while (at[s] < a.length && a[at[s]][0] < m) addBar(X[s], d, a[at[s]++]); }
    if (ix) while (ia < N.length && N[ia][0] < m) addBar(ix, d, N[ia++]);
    if (m < from || m > to) continue;
    const rows = syms.filter((s) => X[s].c.length).map((s) => ({ s, x: X[s], a: analyze(X[s]) })).filter((r) => r.a);
    if (rows.length < 20) continue;
    const { bull, bear } = rankAll(rows), now = msOf(d, m), idxA = ix?.c.length ? analyze(ix) : null, snap = { nb: bull.length, nr: bear.length, idx: idxA ? { pct: rd(idxA.pct) } : null };
    tracker.push(rows, now);
    for (const r of rows) {
      if (typeof r.rule !== 'string' || !r.rule.startsWith('PICK-')) continue;
      const k = r.s + (r.sd === 'b' ? 'L' : 'S'); if (taken.has(k)) continue;
      const nb = bm[r.s].get(m); if (!nb) continue; // agla minute trade hi nahi hua: entry nahi
      const a = r.a, lv = levelsOf(r.x.c, a, r.sd), e = nb[1];
      const row = { s: r.s, sd: r.sd, rule: r.rule, rk: r.rk, cv: r.cv, S: a.S, b: a.b, oiP: null, pct: rd(a.pct), vw: rd(a.vw), lv };
      const tr = openPick(row, { ltp: e, bid: e * (1 - half), ask: e * (1 + half) }, now, lots[r.s]); if (!tr) continue;
      taken.add(k); const dir = r.sd === 'b' ? 1 : -1, st = lv.stop;
      tr.extra.ctx = { nb: snap.nb, nr: snap.nr, ipct: snap.idx?.pct ?? null, churn: tracker.churn(r.sd, r.rk), min: m, stopPct: e > 0 && st > 0 ? r2(((dir * (e - st)) / e) * 100) : null };
      // exit: entry wale minute se 15:14 tak ke 1m bar (stop pehle, saavdhaan wala); 15:15 par close (bid/ask)
      tr.entry_at = new Date(now - 60e3).toISOString(); // scanBars entry minute ke BAAD wale bar se shuru karta hai: isse minute m ka bar bhi jaancha jaata hai
      const bars = S[r.s].filter((b) => b[0] >= m && b[0] < exitAt).map((b) => [msOf(d, b[0]), b[1], b[2], b[3], b[4]]);
      scanBars(tr, bars, msOf(d, exitAt));
      if (tr.status === 'open') { const lb = bars[bars.length - 1], px = lb ? lb[4] * (1 - dir * half) : e; closeTrade(tr, px, 'eod', msOf(d, exitAt)); }
      tr.entry_at = new Date(now).toISOString();
      trades.push(tr);
    }
  }
  return trades;
}
// "Aaj chalenge" strategies (mvpaper.js VWAP palat, fade5paper.js 5 din ka ulta) ka purane din par replay: unke APNE pure functions
// (dayRun / dayFade), 1-min se bane 5-min candles aur 1-min se bane roz ke bars (dl). Selective filter ke liye context bhi.
export function c5Of(d, rows) { const out = []; for (const b of rows) { const t = msOf(d, 555 + Math.floor((b[0] - 555) / 5) * 5), L = out[out.length - 1];
  if (L && L[0] === t) { if (b[2] > L[2]) L[2] = b[2]; if (b[3] < L[3]) L[3] = b[3]; L[4] = b[4]; L[5] += b[5]; } else out.push([t, b[1], b[2], b[3], b[4], b[5]]); } return out; }
export function mvDay({ d, S, N, prev, dl }) {
  const items = Object.keys(S).filter((s) => dl[s]?.length >= 22 && S[s]?.length).map((s) => ({ s, sec: '', c5: c5Of(d, S[s]), dl: dl[s] }));
  if (items.length < 50) return [];
  const at = (rows, m) => { let c = null; for (const b of rows || []) { if (b[0] > m) break; c = b[4]; } return c; };
  const up = items.filter((x) => prev[x.s] > 0 && at(S[x.s], 569) > prev[x.s]).length, n0 = items.filter((x) => prev[x.s] > 0 && at(S[x.s], 569) != null).length;
  const out = [];
  for (const [g, R] of [['mv_vwaprev', dayRun(items, d, MVP)], ['mv_fade5', dayFade(items, d, FADE)]]) for (const t of R.trades) {
    const m = +t.inAt.slice(0, 2) * 60 + +t.inAt.slice(3), pc = prev[t.s], n = at(N, m - 1), np = prev[IDXS], dir = t.d;
    out.push({ d, sym: t.s, side: dir, g, out: r2((t.net / (t.entry * t.q)) * 1e4), why: t.why || 'eod', c: { min: m, day: pc > 0 ? r2((t.entry / pc - 1) * 100 * dir) : null,
      ipct: n && np > 0 ? r2((n / np - 1) * 100 * dir) : null, br: n0 ? r2(((dir > 0 ? up : n0 - up) / n0) * 100) : null, rk: R.top.indexOf(t.s) + 1, vwap: null, churn: null, stopPct: t.stop ? r2(Math.abs(t.entry - t.stop) / t.entry * 100) : null } });
  }
  return out;
}
// replay trade -> memory.js normTrade jaisa record (wahi CONDS us par chalte hain). g = 'PICK-BULLISH' / 'PICK-BEARISH'.
export function recOf(tr) {
  const n = normTrade('flow', { id: tr.id, d: tr.d, sym: tr.sym, side: tr.side, rule: tr.rule, rk: tr.rk, build: null, entry: tr.entry, entry_at: tr.entry_at, net_r: tr.net_r, extra: tr.extra });
  return { d: n.d, sym: n.sym, side: n.side, g: groupOf(tr.rule), out: n.out, why: tr.reason, c: n.c };
}

// ───────────── pure: statistics ─────────────
// Do groups ke average ka fark, din-wise clustered (ek hi din ke trades ek hi market event: independent nahi).
export function clusterDiff(yes, no) {
  const ny = yes.length, nn = no.length; if (ny < 2 || nn < 2) return { t: 0, diff: 0 };
  const my = mean(yes.map((t) => t.out)), mn = mean(no.map((t) => t.out)), D = new Map();
  const add = (t, w) => { const c = D.get(t.d) || [0, 0]; c[w] += t.out - (w ? mn : my); D.set(t.d, c); };
  for (const t of yes) add(t, 0); for (const t of no) add(t, 1);
  let vy = 0, vn = 0, cv = 0; for (const [a, b] of D.values()) { vy += a * a; vn += b * b; cv += a * b; }
  const v = vy / ny ** 2 + vn / nn ** 2 - (2 * cv) / (ny * nn), diff = my - mn;
  return { t: v > 0 ? diff / Math.sqrt(v) : 0, diff };
}
// Nifty PCR (put OI / call OI, pichhle trading din ke band par, sabse paas wali expiry, ATM ±500 ke strikes): sirf Oct 2024 se (Upstox expired options).
// Na ho to null (ginti se bahar).
export const PCR_CONDS = [
  { id: 'pcr_hi', d: 'Nifty PCR (kal) 1.2 se upar', f: (t) => (t.c?.pcr == null ? null : t.c.pcr > 1.2) },
  { id: 'pcr_lo', d: 'Nifty PCR (kal) 0.8 se neeche', f: (t) => (t.c?.pcr == null ? null : t.c.pcr < 0.8) },
];
export function condsFor(FEAT) { return [...CONDS.filter((c) => TESTABLE.has(c.id)), ...PCR_CONDS, ...(FEAT ? featConds(FEAT) : [])]; }
// files: [{ E, c: { 'CE|strike': [[t,o,h,l,c,v,oi],...] } }] (ob_hist.js obdata/opt) -> { din: pcr }. Har din ke liye wo expiry jo us din ke BAAD ki sabse paas wali.
export function pcrDaily(files) {
  const byDay = {};
  for (const F of files) for (const [k, rows] of Object.entries(F.c || {})) {
    const pe = k.startsWith('PE'), last = {};
    for (const r of rows) { const d = ist(r[0]).date; if (d < F.E) last[d] = r[6]; }
    for (const [d, oi] of Object.entries(last)) { const x = ((byDay[d] ??= {})[F.E] ??= { ce: 0, pe: 0 }); if (fin(oi)) x[pe ? 'pe' : 'ce'] += oi; }
  }
  const out = {};
  for (const [d, ex] of Object.entries(byDay)) { const E = Object.keys(ex).sort()[0], x = ex[E]; if (x.ce > 0 && x.pe > 0) out[d] = r2(x.pe / x.ce); }
  return out;
}
// trade ke din se PEHLE wala (5 din ke andar) PCR
export function pcrBefore(P, days, d) { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] < d) lo = m + 1; else hi = m; }
  const k = days[lo - 1]; return k && Date.parse(d) - Date.parse(k) <= 5 * 864e5 ? P[k] : null; }
export function splitOf(c, a) { const yes = [], no = []; for (const t of a) { const r = c.f(t); if (r === true) yes.push(t); else if (r === false) no.push(t); } return { yes, no }; }
export function statOf(c, a, g) {
  const { yes, no } = splitOf(c, a), ct = clusterDiff(yes, no);
  return { g, id: c.id, d: c.d, nIn: yes.length, nOut: no.length, days: new Set(yes.map((t) => t.d)).size, avgIn: r2(mean(yes.map((t) => t.out))), avgOut: r2(mean(no.map((t) => t.out))),
    winIn: yes.length ? Math.round((yes.filter((t) => t.out > 0).length / yes.length) * 100) : null, winOut: no.length ? Math.round((no.filter((t) => t.out > 0).length / no.length) * 100) : null, t: r2(ct.t) };
}
const okN = (x) => x.nIn >= INTRA.minN && x.nOut >= INTRA.minN && x.days >= INTRA.minDays;
// (a) live lessons purane data par. Lesson ka matlab "haalat wale trades baaki se bure": pakka = t <= -bar (aur avgIn < 0).
export function checkLessons(hist, lessons, FEAT, U) {
  const H = hist.filter((t) => t.d < U && fin(t.out)), conds = condsFor(FEAT), k = Math.max(1, lessons.length), bar = r2(Math.max(2.5, normInv(0.05 / k)));
  const out = lessons.map((L) => {
    const base = { id: L.id, lesson: L.d, from: L.g, proxy: /^Churn/.test(L.g), live: { nIn: L.nIn, avgIn: L.avgIn, avgOut: L.avgOut, t: L.t, days: L.days, u: L.u } };
    const c = conds.find((x) => x.id === L.id), g = groupOf(L.g);
    if (!c || !g) return { ...base, status: 'cant', why: !g ? 'is group ka purana replay nahi (sirf PICK)' : 'purane data mein ye cheez nahi hai (OI / order book / value area / gamma)' };
    const s = statOf(c, H.filter((t) => t.g === g), g);
    if (!okN(s)) return { ...base, hist: s, status: 'thin', why: `purane data mein kaafi trades nahi (${s.nIn}/${s.nOut}, ${s.days} din)` };
    const status = s.avgIn < s.avgOut && s.avgIn < 0 && s.t <= -bar ? 'confirmed' : s.avgIn > s.avgOut && s.t >= bar ? 'opposite' : 'not_confirmed';
    return { ...base, hist: s, status };
  });
  return { bar, k, items: out };
}
// (b) history search: screen = pehle 60% din (purane), validate = baaki (U se pehle). Dono par ek hi disha. Validate bar = Bonferroni (jitne screen se aage gaye).
export function searchHistory(hist, FEAT, U) {
  const H = hist.filter((t) => t.d < U && fin(t.out) && t.g), days = [...new Set(H.map((t) => t.d))].sort(), cut = days[Math.floor(days.length * INTRA.screenShare)];
  if (!cut) return { cut: null, screened: 0, passed: [], bar: null };
  const conds = condsFor(FEAT), G = {}; for (const t of H) (G[t.g] ??= []).push(t);
  const cands = [];
  let screened = 0;
  for (const g in G) {
    const A = G[g].filter((t) => t.d < cut), B = G[g].filter((t) => t.d >= cut); if (A.length < INTRA.minGroup) continue;
    for (const c of conds) {
      const s = statOf(c, A, g); screened++; if (!okN(s)) continue;
      const kind = s.avgIn < s.avgOut && s.avgIn < 0 && s.t <= -INTRA.screenBar ? 'avoid' : s.avgIn > s.avgOut && s.avgIn > 0 && s.t >= INTRA.screenBar ? 'prefer' : null;
      if (kind) cands.push({ g, c, kind, screen: s, B });
    }
  }
  const bar = r2(Math.max(2.5, normInv(0.05 / Math.max(1, cands.length))));
  const passed = [];
  for (const x of cands) {
    const v = statOf(x.c, x.B, x.g), ok = okN(v) && (x.kind === 'avoid' ? v.avgIn < v.avgOut && v.avgIn < 0 && v.t <= -bar : v.avgIn > v.avgOut && v.avgIn > 0 && v.t >= bar);
    if (ok) passed.push({ key: `${x.g}|${x.c.id}|${x.kind}`, g: x.g, id: x.c.id, d: x.c.d, kind: x.kind, screen: x.screen, val: v });
  }
  passed.sort((a, b) => Math.abs(b.val.t) - Math.abs(a.val.t));
  return { cut, from: days[0], to: days[days.length - 1], screened, tested: cands.length, bar, passed, near: cands.length - passed.length };
}
// (c) pakki history haalat ko asli paper trades (untouched) par EK baar dekho. locks = pichhle nateeje (dobara nahi dekhte).
export function heldOutLook(passed, paper, FEAT, locks = {}, now = new Date().toISOString()) {
  const conds = condsFor(FEAT), P = paper.filter((t) => fin(t.out) && groupOf(t.g)).map((t) => ({ ...t, g: groupOf(t.g) })), L = { ...locks }, opened = [];
  for (const x of passed) {
    if (L[x.key]) continue;
    const c = conds.find((y) => y.id === x.id), a = P.filter((t) => t.g === x.g), s = statOf(c, a, x.g);
    if (s.nIn < MEM.minN || s.nOut < MEM.minN || s.days < MEM.minDays) continue; // abhi kaafi paper trades nahi: lock nahi khola, baad mein
    const holds = x.kind === 'avoid' ? s.avgIn < s.avgOut : s.avgIn > s.avgOut;
    L[x.key] = { at: now, holds, paper: s }; opened.push(x.key);
  }
  return { locks: L, opened };
}

// ───────────── Kadi 2: pakki haalat -> PICK ka filter wala variant -> Stocks > Active mein paper trial ─────────────
// Variant = PICK paper record ke wahi trades jinme filter laagu (avoid: haalat NAHI thi; prefer: haalat thi). Koi naya order/engine nahi.
// Pass ke do raste, dono mein paper (untouched) din par validation NAHI hota:
//  history: 60% par mili, 40% par pakki, uske baad untouched paper ek baar dekha (lock) aur wahan bhi saath diya.
//  lesson : paper ka lesson (paper din se aaya) purane data par confirmed; isliye paper din par dobara nahi jaancha.
// Dono ke liye variant ka apna average purane data par > 0 aur din-wise t >= 2 (kam se kam 100 trades). Paper trial freeze din ke BAAD ke trades se.
export const PROMO = { minN: 100, minT: 2 };
export const keepOf = (c, kind) => (t) => { const r = c.f(t); return r == null ? null : kind === 'prefer' ? r === true : r === false; };
export function meanT(a) { const n = a.length; if (n < 2) return { n, mean: n ? a[0].out : 0, t: 0 }; const m = mean(a.map((t) => t.out)), D = new Map();
  for (const t of a) D.set(t.d, (D.get(t.d) || 0) + t.out - m); let v = 0; for (const x of D.values()) v += x * x; return { n, mean: r2(m), t: r2(v > 0 ? (m * n) / Math.sqrt(v) : 0), days: D.size }; }
export function promoteCheck({ check, search }, hist, FEAT, U) {
  const conds = condsFor(FEAT), H = hist.filter((t) => t.d < U && fin(t.out) && t.g), out = [], cut = search?.cut;
  const one = (src, g, id, kind, from, extra) => {
    const c = conds.find((y) => y.id === id); if (!c || !g) return;
    const k = keepOf(c, kind), a = H.filter((t) => t.g === g && (!from || t.d >= from) && k(t) === true), st = meanT(a), ok = st.n >= PROMO.minN && st.mean > 0 && st.t >= PROMO.minT;
    out.push({ key: `${g}|${id}|${kind}`, g, id, d: c.d, kind, src, hist: st, ok, ...extra });
  };
  for (const x of search?.passed || []) { const L = x.lock, pv = L ? (x.kind === 'avoid' ? { n: L.paper.nOut, mean: L.paper.avgOut } : { n: L.paper.nIn, mean: L.paper.avgIn }) : null;
    one('history', x.g, x.id, x.kind, cut, { paperLook: L ? { at: L.at, holds: L.holds, ...pv } : null });
    const o = out[out.length - 1]; if (o && o.key === `${x.g}|${x.id}|${x.kind}`) o.ok = o.ok && !!L?.holds && pv.n >= MEM.minN && pv.mean > 0; }
  for (const x of check?.items || []) if (x.status === 'confirmed') one('lesson', groupOf(x.from), x.id, 'avoid', null, { lesson: x.lesson, from: x.from });
  const seen = new Set(); return out.filter((x) => { if (seen.has(x.key)) return false; seen.add(x.key); return true; });
}
// lessons ka pure hissa (bina network): PCR jodna, (a) lessons, (b) history search, (c) paper ek baar. test-intra.js isse seedha chalata hai.
export function lessonsCore({ hist, live = [], memT = [], locks = {}, P = {}, F = null, U, now }) {
  const pd = Object.keys(P).sort();
  for (const t of hist) t.c.pcr = pcrBefore(P, pd, t.d);
  const A = checkLessons(hist, live, F, U), B = searchHistory(hist, F, U);
  // sirf PICK paper (churn ka apna side-lock niyam hai)
  const flowT = memT.filter((t) => t.src === 'flow').map((t) => ({ ...t, c: { ...t.c, pcr: pcrBefore(P, pd, t.d) } }));
  const C = heldOutLook(B.passed, flowT, F, locks, now);
  for (const x of B.passed) x.lock = C.locks[x.key] || null;
  return { A, B, C, flowT };
}
export const sidOf = (key) => 'int_' + key.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
// forward paper: freeze din ke baad ke PICK paper trades (memory ke normTrade record), variant filter ke saath
export function forwardOf(v, trades, FEAT, frozen) { const c = condsFor(FEAT).find((y) => y.id === v.id), k = keepOf(c, v.kind);
  return trades.filter((t) => groupOf(t.g) === v.g && t.d > frozen && fin(t.out) && k(t) === true).sort((a, b) => (a.d < b.d ? -1 : 1)); }

// ───────────── Selective PICK (26 Dec): kaunse trade chhodne hain, entry ke waqt ke context se seekho ─────────────
// Har group (bullish/bearish) ka alag. Model = ridge regression (R ka andaza) standardized features par; sirf TRAIN din (pehle 60%) par fit.
// Kitne % trade rakhne hain (10/20/30/50%) wo bhi train ke andar hi chuna (train ka pehla 70% fit, baaki 30% par chuno). Phir validation (baaki 40%,
// untouched se pehle) par EK baar. Pass: rakhe trades avg R > 0 (kharcha shamil), din-wise t >= bar, 10+ trade/mahina, 40+ alag din.
// Pass ho tabhi asli paper trades (untouched) par ek baar (lock). Koi live niyam nahi badalta.
export const SEL = { keep: [0.1, 0.2, 0.3, 0.5], lambda: 5, minPerMonth: 10, minDays: 40, minT: 2 };
export const FVK = ['vix', 'vix10', 'nifty200', 'nifty5', 'rsi', 'atrp', 'volr', 'sma50', 'sma200', 'hi52', 'rngatr', 'gap', 'ret5', 'ret20', 'clv', 'rs20', 'sec20', 'sec5', 'ressea', 'evtd'];
export const FNAMES = ['samay (ghante)', 'samay 10:00 se pehle', 'samay 10-11', 'samay 11-13', 'samay 13:00 ke baad', 'VWAP se doori (trade ki taraf)', 'stock aaj chala (trade ki taraf)', 'index trade ki taraf', 'breadth trade ki taraf', 'rank churn', 'rank', 'stop doori %', 'Nifty PCR', ...FVK];
const nz = (x) => (x == null || !Number.isFinite(+x) ? NaN : +x);
export function featVec(t) { const c = t.c || {}, m = nz(c.min), f = t.fv || {};
  return [m / 60, m < 600 ? 1 : 0, m >= 600 && m < 660 ? 1 : 0, m >= 660 && m < 780 ? 1 : 0, m >= 780 ? 1 : 0, nz(c.vwap), nz(c.day), nz(c.ipct), nz(c.br), nz(c.churn), nz(c.rk), nz(c.stopPct), nz(c.pcr), ...FVK.map((k) => nz(f[k]))]; }
// ridge: standardize (train ka mean/sd), khaali = 0 (yaani train ka average)
export function fitRidge(X, y, lambda = SEL.lambda) {
  const p = X[0].length, mu = Array(p).fill(0), sdv = Array(p).fill(0), cnt = Array(p).fill(0);
  for (const r of X) r.forEach((v, j) => { if (Number.isFinite(v)) { mu[j] += v; cnt[j]++; } });
  for (let j = 0; j < p; j++) mu[j] = cnt[j] ? mu[j] / cnt[j] : 0;
  for (const r of X) r.forEach((v, j) => { if (Number.isFinite(v)) sdv[j] += (v - mu[j]) ** 2; });
  for (let j = 0; j < p; j++) sdv[j] = cnt[j] > 1 ? Math.sqrt(sdv[j] / (cnt[j] - 1)) : 0;
  const Z = (r) => r.map((v, j) => (Number.isFinite(v) && sdv[j] > 0 ? (v - mu[j]) / sdv[j] : 0)), ym = mean(y);
  const A = Array.from({ length: p }, () => Array(p).fill(0)), b = Array(p).fill(0);
  X.forEach((r, i) => { const z = Z(r), e = y[i] - ym; for (let j = 0; j < p; j++) { b[j] += z[j] * e; for (let k = j; k < p; k++) A[j][k] += z[j] * z[k]; } });
  for (let j = 0; j < p; j++) { for (let k = 0; k < j; k++) A[j][k] = A[k][j]; A[j][j] += lambda * X.length / 100; }
  // Gaussian elimination
  const M = A.map((r, j) => [...r, b[j]]);
  for (let c = 0; c < p; c++) { let pv = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r; [M[c], M[pv]] = [M[pv], M[c]];
    const d = M[c][c] || 1e-12; for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k]; } }
  const beta = M.map((r, j) => r[p] / (r[j] || 1e-12));
  return { mu, sdv, beta, ym, predict: (r) => { const z = Z(r); let s = ym; for (let j = 0; j < p; j++) s += beta[j] * z[j]; return s; } };
}
export function predictWith(m, r) { let y = m.ym; for (let j = 0; j < m.beta.length; j++) { const v = r[j]; y += m.beta[j] * (Number.isFinite(v) && m.sdv[j] > 0 ? (v - m.mu[j]) / m.sdv[j] : 0); } return y; }
const qtl = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))] : NaN; };
export function selectGroup(T, paper = [], lock = null, now = new Date().toISOString()) {
  const days = [...new Set(T.map((t) => t.d))].sort(), cut = days[Math.floor(days.length * INTRA.screenShare)];
  const tr = T.filter((t) => t.d < cut), va = T.filter((t) => t.d >= cut), trDays = days.filter((d) => d < cut), icut = trDays[Math.floor(trDays.length * 0.7)];
  if (tr.length < 500 || va.length < 300) return { ok: false, why: 'kaafi trades nahi', n: T.length };
  const A = tr.filter((t) => t.d < icut), B = tr.filter((t) => t.d >= icut), mA = fitRidge(A.map(featVec), A.map((t) => t.out)), pB = B.map((t) => mA.predict(featVec(t)));
  const inner = SEL.keep.map((k) => { const th = qtl(pB, 1 - k), kept = B.filter((_, i) => pB[i] >= th); return { k, ...meanT(kept) }; });
  const pick = inner.filter((x) => x.n >= 100).sort((a, b) => b.t - a.t)[0] || inner[inner.length - 1];
  const M = fitRidge(tr.map(featVec), tr.map((t) => t.out)), pTr = tr.map((t) => M.predict(featVec(t))), th = qtl(pTr, 1 - pick.k);
  const keep = (t) => M.predict(featVec(t)) >= th, kv = va.filter(keep), base = meanT(va), kept = meanT(kv), vMonths = Math.max(1, (Date.parse(days[days.length - 1]) - Date.parse(cut)) / 864e5 / 30.44);
  const perMonth = r2(kv.length / vMonths), win = kv.length ? Math.round((kv.filter((t) => t.out > 0).length / kv.length) * 100) : null;
  const ok = kept.mean > 0 && kept.t >= SEL.minT && perMonth >= SEL.minPerMonth && (kept.days || 0) >= SEL.minDays;
  const top = M.beta.map((b, j) => ({ f: FNAMES[j], b: r2(b) })).filter((x) => Math.abs(x.b) >= 0.005).sort((a, b) => Math.abs(b.b) - Math.abs(a.b)).slice(0, 6);
  let L = lock;
  if (ok && !L) { const P = paper.filter(keep), pm = meanT(P), pb = meanT(paper); if (P.length >= MEM.minN) L = { at: now, n: pm.n, mean: pm.mean, base: pb.mean, baseN: pb.n, holds: pm.mean > 0 && pm.mean > pb.mean }; }
  return { ok, model: { mu: M.mu, sdv: M.sdv, beta: M.beta, ym: M.ym, th }, cut, trainFrom: days[0], valFrom: cut, valTo: days[days.length - 1], keepPct: Math.round(pick.k * 100), inner, base: { ...base, perMonth: r2(va.length / vMonths) }, kept: { ...kept, perMonth, win }, top, lock: L };
}
// Har strategy jiska purana replay hai. Level strategies (lvl_*) ka nahi: unke niyam bhaari order / option flow par hain jo purane din ke nahi milte.
export const SEL_GROUPS = ['PICK-BULLISH', 'PICK-BEARISH', 'mv_vwaprev', 'mv_fade5'];
// Paper trial sirf Pradeep ki haan par (26 Dec: "Haan, shuru karo" filter wale 5 din ulta ke liye). Purana trial (mv_fade5) waisa hi.
export const SEL_PAPER = { mv_fade5: { id: 'mv_fade5_sel', start: '2026-12-26', end: '2027-01-26', name: 'Aaj chalenge top 20 · 5 din ka ulta + selective filter · F&O stocks' } };
export function selectCore(hist, flowT, locks = {}, U, now) {
  const out = {}, L = { ...locks };
  for (const g of SEL_GROUPS) {
    const r = selectGroup(hist.filter((t) => t.g === g && t.d < U && Number.isFinite(t.out)), flowT.filter((t) => (groupOf(t.g) || t.g) === g && Number.isFinite(t.out)), L[g] || null, now);
    if (r.lock) L[g] = r.lock; out[g] = r;
  }
  return { groups: out, locks: L };
}

// ───────────── cache / network (GitHub Actions) ─────────────
const rdz = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f))), wrz = (f, o) => { fs.writeFileSync(f + '.tmp', zlib.gzipSync(JSON.stringify(o))); fs.renameSync(f + '.tmp', f); };
let flagged = false; const markNew = () => { if (!flagged && process.env.GITHUB_OUTPUT) { fs.appendFileSync(process.env.GITHUB_OUTPUT, 'new=1\n'); flagged = true; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url) { // Upstox ~0.9 req/s: 2000/30 min ki hadd mein baaki jobs ke liye jagah
  for (let k = 0; k < 8; k++) {
    const w = last + 1100 - Date.now(); if (w > 0) await sleep(w); last = Date.now();
    try { const r = await fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${process.env.UPSTOX_ANALYTICS_TOKEN}` } });
      if (r.ok) return r.json(); if (r.status === 429 || r.status >= 500) { await sleep(2000 * 2 ** k); continue; } if (r.status === 404) return null;
      throw new Error(`upstox ${r.status} ${(await r.text()).slice(0, 160)}`);
    } catch (e) { if (/^upstox 4/.test(e.message)) throw e; await sleep(2000 * 2 ** k); }
  }
  throw new Error('retries khatam: ' + url.slice(0, 90));
}
// Cache chhota rakhne ko: har din ke columns, bhav paise mein, pichhle se fark (delta). pack/unpack ek dusre ke ulte (test-intra.js).
export function packDay(rows) { const o = { t: [], o: [], h: [], l: [], c: [], v: [] }, lp = { t: 0, o: 0, h: 0, l: 0, c: 0 };
  for (const r of rows) { const x = { t: r[0], o: Math.round(r[1] * 100), h: Math.round(r[2] * 100), l: Math.round(r[3] * 100), c: Math.round(r[4] * 100) };
    for (const k in lp) { o[k].push(x[k] - lp[k]); lp[k] = x[k]; } o.v.push(r[5]); }
  return o; }
export function unpackDay(p) { const out = [], lp = { t: 0, o: 0, h: 0, l: 0, c: 0 };
  for (let i = 0; i < p.t.length; i++) { for (const k in lp) lp[k] += p[k][i]; out.push([lp.t, lp.o / 100, lp.h / 100, lp.l / 100, lp.c / 100, p.v[i]]); }
  return out; }
const m1rows = (j) => { const by = {}; for (const c of j?.data?.candles || []) { const t = Date.parse(c[0]), z = ist(t); if (z.min < 555 || z.min > 929) continue; (by[z.date] ??= []).push([z.min, +c[1], +c[2], +c[3], +c[4], +c[5] || 0]); }
  for (const d in by) by[d].sort((a, b) => a[0] - b[0]); return by; };
const monthsOf = (from, toEx) => { const out = []; let [y, m] = from.slice(0, 7).split('-').map(Number); for (;;) { const k = `${y}-${String(m).padStart(2, '0')}`; if (k + '-01' >= toEx) break; out.push(k); if (++m > 12) { m = 1; y++; } } return out; };
const monthEnd = (k) => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const prevDay = (d) => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
// U = untouched window ki shuruaat: daily Nifty calendar ke aakhri CFG.lockboxBars din (discover.js span() jaisa)
async function untouchedFrom() {
  const to = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - 2 * 365 * 864e5).toISOString().slice(0, 10);
  const j = await get(`https://api.upstox.com/v3/historical-candle/${enc(NIFTY)}/days/1/${to}/${from}`), cal = (j?.data?.candles || []).map((c) => c[0].slice(0, 10)).sort();
  if (cal.length < CFG.lockboxBars + 50) throw new Error('daily calendar chhota: ' + cal.length);
  return cal[cal.length - CFG.lockboxBars];
}
async function universe() {
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz'); if (!r.ok) throw new Error('instrument master ' + r.status);
  const gz = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString(), u = await parseMaster([gz]);
  return u.list.map((x) => ({ s: x.s, eq: x.eq, lot: x.lot }));
}
async function fetchAll() {
  const START = Date.now(), BUDGET = (+process.env.INTRA_MIN || 150) * 6e4;
  const timeLeft = () => { const n = new Date(), u = n.getUTCHours() * 60 + n.getUTCMinutes(), wk = n.getUTCDay() >= 1 && n.getUTCDay() <= 5; return Date.now() - START < BUDGET && !(wk && u >= 195 && u < 600); };
  const U = await untouchedFrom(), U1 = prevDay(U), univ = await universe(); fs.mkdirSync(`${DIR}/m1`, { recursive: true });
  wrz(`${DIR}/meta.json.gz`, { at: new Date().toISOString(), U, univ });
  const months = monthsOf(INTRA.from, U).reverse(), items = [{ s: IDXS, eq: NIFTY }, ...univ]; let got = 0, left = 0;
  console.log('intra fetch: untouched window', U, 'se (usse pehle tak hi data);', univ.length, 'F&O stocks,', months.length, 'mahine');
  for (const k of months) {
    const to = monthEnd(k) < U1 ? monthEnd(k) : U1, dir = `${DIR}/m1/${k}`; fs.mkdirSync(dir, { recursive: true });
    for (const x of items) {
      const f = `${dir}/${enc(x.s)}.json.gz`, old = fs.existsSync(f) ? rdz(f) : null; if (old && old.to >= to) continue;
      if (!timeLeft()) { left++; continue; }
      const a = old ? old.to : `${k}-01`, j = await get(`https://api.upstox.com/v3/historical-candle/${enc(x.eq)}/minutes/1/${to}/${a}`), by = m1rows(j);
      const pk = Object.fromEntries(Object.entries(by).map(([d, r]) => [d, packDay(r)]));
      wrz(f, { s: x.s, to, d: { ...(old?.d || {}), ...pk } }); markNew(); got++;
    }
    if (got && got % 200 === 0) console.log('intra fetch:', got, 'files');
  }
  console.log('intra fetch:', got, 'nayi files,', left, 'baaki (agle run mein)');
}
const monthDirs = () => (fs.existsSync(`${DIR}/m1`) ? fs.readdirSync(`${DIR}/m1`).filter((k) => /^\d{4}-\d\d$/.test(k)).sort() : []);
function loadMonth(k) {
  const dir = `${DIR}/m1/${k}`, M = {}; let to = null, n = 0;
  for (const f of fs.readdirSync(dir)) { if (!f.endsWith('.json.gz')) continue; const o = rdz(`${dir}/${f}`); M[o.s] = Object.fromEntries(Object.entries(o.d).map(([d, p]) => [d, unpackDay(p)])); n++; if (to == null || o.to < to) to = o.to; }
  return { M, to, n };
}
async function replayAll() {
  const meta = rdz(`${DIR}/meta.json.gz`), U = meta.U, lots = Object.fromEntries(meta.univ.map((x) => [x.s, x.lot])); fs.mkdirSync(`${DIR}/picks`, { recursive: true });
  let prev = {}, prevAt = null, nT = 0, nD = 0, dl = {};
  for (const k of monthDirs()) {
    const want = monthEnd(k) < prevDay(U) ? monthEnd(k) : prevDay(U), { M, to, n } = loadMonth(k), f = `${DIR}/picks/${k}.json.gz`;
    // adhoora mahina (download baaki) abhi nahi: warna kam stocks par rank banta. Uske baad wale mahine ka pehla din bhi (pichhla close nahi).
    if (n < 0.9 * (meta.univ.length + 1) || !(to >= want)) { console.log('replay', k, 'abhi adhoora (', n, 'files)'); prev = {}; prevAt = null; dl = {}; continue; }
    const days = [...new Set(Object.values(M).flatMap((d) => Object.keys(d)))].filter((d) => d < U).sort();
    const old = fs.existsSync(f) ? rdz(f) : null, upto = days[days.length - 1] || null;
    if (old && old.ver === INTRA.ver && old.upto === upto && old.n === n && old.after === prevAt) { prev = old.prevOut; prevAt = old.upto; dl = old.dlOut || {}; nT += old.trades.length; nD += old.days; continue; }
    const trades = [], mv = [], after = prevAt; let nd = 0;
    for (const d of days) {
      const S = {}; for (const s in M) if (s !== IDXS && M[s][d]?.length) S[s] = M[s][d];
      const fresh = prevAt && Date.parse(d) - Date.parse(prevAt) <= 6 * 864e5; // pichhla close pichhle trading din ka ho
      if (fresh && Object.keys(S).length >= 50 && M[IDXS]?.[d]?.length) { for (const tr of replayDay({ d, S, N: M[IDXS][d], prev, lots })) trades.push(recOf(tr)); mv.push(...mvDay({ d, S, N: M[IDXS][d], prev, dl })); nd++; }
      for (const s in M) { const b = M[s][d]; if (b?.length) { prev[s] = b[b.length - 1][4]; let h = -Infinity, l = Infinity; for (const x of b) { if (x[2] > h) h = x[2]; if (x[3] < l) l = x[3]; } (dl[s] ??= []).push([d, h, l, b[b.length - 1][4]]); if (dl[s].length > 60) dl[s].shift(); } }
      prevAt = d;
    }
    wrz(f, { ver: INTRA.ver, U, upto, n, after, days: nd, prevOut: { ...prev }, dlOut: JSON.parse(JSON.stringify(dl)), trades, mv }); markNew(); nT += trades.length; nD += nd;
    console.log('replay', k, nd, 'din,', trades.length, 'PICK trades,', mv.filter((t) => t.g === 'mv_vwaprev').length, 'VWAP palat,', mv.filter((t) => t.g === 'mv_fade5').length, '5 din ulta');
  }
  console.log('replay: kul', nD, 'din,', nT, 'trades (sab', U, 'se pehle)');
}
const kvGet = async (sb, k) => (await sb.select('lab_kv', 'k=eq.' + k))[0]?.v, kvSet = (sb, k, v) => sb.upsert('lab_kv', [{ k, v }], 'k');
async function lessons() {
  const { sb } = await import('./sb.js'), { FEAT, tradeFeatures } = await import('./agent.js'), { load } = await import('./data.js'), { DISC_YEARS } = await import('./discover.js');
  const meta = rdz(`${DIR}/meta.json.gz`), U = meta.U, hist = [];
  const mvh = [];
  for (const k of monthDirs()) { const f = `${DIR}/picks/${k}.json.gz`; if (!fs.existsSync(f)) continue; const o = rdz(f); for (const t of o.trades) if (t.d < U) hist.push(t); for (const t of o.mv || []) if (t.d < U) mvh.push(t); }
  if (!hist.length) { console.log('intra lessons: abhi replay trades nahi'); return; }
  let D = null; try { D = await load({ years: DISC_YEARS }); for (const t of hist) t.fv = tradeFeatures(D, t); for (const t of mvh) t.fv = tradeFeatures(D, t); } catch (e) { console.log('daily features nahi (sirf intraday haalatein):', e.message); }
  const F = D ? FEAT : null, L = (await kvGet(sb, 'agent_lessons')) || {}, live = [...(L.trades?.lessons || []), ...(L.trades?.near || [])];
  const OB = process.env.OBH_DIR || 'obdata', P = fs.existsSync(`${OB}/opt`) ? pcrDaily(fs.readdirSync(`${OB}/opt`).filter((f) => f.endsWith('.json.gz')).map((f) => rdz(`${OB}/opt/${f}`))) : {}, pd = Object.keys(P).sort();
  console.log('Nifty PCR:', pd.length, 'din', pd[0] || '', '-', pd[pd.length - 1] || '');
  const memT = (await kvGet(sb, 'agent_mem_t'))?.trades || [], st = (await kvGet(sb, 'intra_state')) || {};
  const { A, B, C, flowT } = lessonsCore({ hist, live, memT, locks: st.locks || {}, P, F, U });
  const G = {}; for (const t of hist) { const g = (G[t.g] ??= { g: t.g, n: 0, sum: 0, win: 0 }); g.n++; g.sum += t.out; g.win += t.out > 0 ? 1 : 0; }
  const days = [...new Set(hist.map((t) => t.d))].sort();
  const labT = memT.filter((t) => t.src === 'lab' && /^Paper · mv_/.test(t.g)).map((t) => ({ ...t, g: t.g.replace('Paper · ', '') }));
  let S = null; try { S = selectCore([...hist, ...mvh], [...flowT, ...labT], st.selLocks || {}, U); } catch (e) { console.log('selective: fail', e.message); }
  await kvSet(sb, 'intra_state', { locks: C.locks, selLocks: S?.locks || st.selLocks || {}, at: new Date().toISOString() });
  if (S) { // jahan Pradeep ne paper trial ki haan kahi (SEL_PAPER) aur pass hua: model pehli baar freeze, phir kabhi nahi badalta
    const FZ = (await kvGet(sb, 'sel_frozen')) || {}; let ch = false;
    for (const g of Object.keys(SEL_PAPER)) { const r = S.groups[g]; if (r?.ok && !FZ[g]) { FZ[g] = { at: new Date().toISOString(), model: r.model, keepPct: r.keepPct, cut: r.cut, valTo: r.valTo, val: r.kept, base: r.base, top: r.top }; ch = true; } }
    if (ch) await kvSet(sb, 'sel_frozen', FZ);
    for (const r of Object.values(S.groups)) delete r.model; }
  if (S) { await kvSet(sb, 'intra_select', { at: new Date().toISOString(), U, groups: S.groups }); for (const [g, r] of Object.entries(S.groups)) console.log('selective', g, r.ok ? 'PASS' : 'fail', r.keepPct + '% rakhe; validation base', r.base?.mean, 'R ->', r.kept?.mean, 'R t', r.kept?.t, r.kept?.perMonth, '/mahina', r.lock ? 'paper ' + r.lock.mean + 'R' : ''); }
  const promo = await promote(sb, promoteCheck({ check: A, search: B }, hist, F, U), flowT, F);
  await kvSet(sb, 'intra_lessons', { at: new Date().toISOString(), ver: INTRA.ver, U, from: days[0], to: days[days.length - 1], days: days.length, trades: hist.length,
    groups: Object.values(G).map((g) => ({ g: g.g, n: g.n, avg: r2(g.sum / g.n), win: Math.round((g.win / g.n) * 100) })), daily: !!D, pcrDays: pd.length, pcrFrom: pd[0] || null,
    note: 'Live PICK formula ka replay, 1-min data, OI hissa 0 (purana stock OI nahi). Entry agle minute ke open par, 15:15 band, futures 1 lot kharcha.',
    check: A, search: { ...B, passed: B.passed.slice(0, 20) }, opened: C.opened, promo });
  console.log('intra lessons:', hist.length, 'trades,', days.length, 'din; live lessons', A.items.map((x) => `${x.from}/${x.lesson}: ${x.status}${x.hist ? ' t ' + x.hist.t : ''}`).join(' · '));
  console.log('history search:', B.screened, 'jaanch,', B.tested, 'screen se aage,', B.passed.length, 'pakki (bar', B.bar + ');', C.opened.length, 'ne untouched paper dekha');
}
// pass hue variant -> lab_strategies (stage paper, Stocks > Active), forward paper har run par; liveCheck fail = paused (wapas nahi aata)
export async function promote(sb, cands, flowT, FEAT) {
  const { liveCheck } = await import('./live.js'), now = new Date().toISOString(), today = now.slice(0, 10), res = [];
  const old = Object.fromEntries((await sb.select('lab_strategies', 'id=like.int_*&select=id,stage,frozen_at,wf')).map((r) => [r.id, r]));
  for (const v of cands) {
    const sid = sidOf(v.key), o = old[sid];
    if (!v.ok && !o) { res.push({ sid, key: v.key, ok: false, src: v.src, hist: v.hist, paperLook: v.paperLook || null }); continue; }
    const frozen = o?.frozen_at || today, F = forwardOf(v, flowT, FEAT, frozen), m = meanT(F), wins = F.filter((t) => t.out > 0).length;
    const lc = liveCheck(F.map((t) => t.out), { mean: v.hist.mean, dd: 0 }, 0), stage = o?.stage === 'paused' || lc.pause ? 'paused' : 'paper';
    const ck = (id, label, ok, value) => ({ id, label, ok, value });
    const row = { id: sid, name: `Intraday: ${v.g} + ${v.kind === 'avoid' ? 'chhodo jab' : 'sirf jab'} "${v.d}"`, stage, frozen_at: frozen, params: { kind: 'intra_pick_variant', g: v.g, cond: v.id, mode: v.kind },
      hypothesis: `Market Flow ka ${v.g} paper record, sirf wo trades jinme ${v.kind === 'avoid' ? 'ye haalat NAHI thi' : 'ye haalat thi'}: "${v.d}". Naya order/engine nahi; paper trial ${frozen} ke baad ke trades se. Units: R (risk ke hisse).`,
      verdict: stage === 'paused' ? 'Paper fail: ' + lc.why : v.src === 'lesson' ? 'Paper ka lesson purane 1-min data par confirmed; ab aage ke paper trades par trial.' : 'Purane data par 60/40 pass + untouched paper par ek baar saath diya; ab aage ke paper trades par trial.',
      checks: [ck('hist', `Purana data (${v.src === 'history' ? 'baad wala 40%' : 'poora, untouched se pehle'}): avg R > 0, din-wise t ≥ ${PROMO.minT}, ${PROMO.minN}+ trades`, v.ok || !!o, `${v.hist.n} trades · avg ${v.hist.mean}R · t ${v.hist.t}`),
        ...(v.paperLook ? [ck('lock', 'Untouched paper (ek hi baar): variant avg > 0 aur haalat ka asar wahi', !!v.paperLook.holds && v.paperLook.mean > 0, `${v.paperLook.n} trades · avg ${v.paperLook.mean}R`)] : [])],
      wf: { n: v.hist.n, t: v.hist.t, avgR: v.hist.mean, curve: [] },
      paper: { n: m.n, avgR: m.mean, t: m.t, win: m.n ? Math.round((wins / m.n) * 100) : null, live: lc, unit: 'R' }, updated_at: now };
    await sb.upsert('lab_strategies', [row], 'id');
    // trades detail page ke liye (source 'intra': roz ke paper P&L / memory mein dobara nahi gine jaate)
    const ids = F.map((t) => String(t.id).replace(/^flow:/, '')).filter(Boolean);
    for (let i = 0; i < ids.length; i += 100) {
      const rows = await sb.select('flow_trades', `id=in.(${ids.slice(i, i + 100).map((x) => '"' + x + '"').join(',')})&select=id,d,sym,side,entry,exit,qty,net,reason,exit_at`);
      if (rows.length) await sb.upsert('lab_trades', rows.map((x) => ({ key: `${sid}|${x.id}`, strategy_id: sid, symbol: x.sym, entry_at: x.d, exit_at: String(x.exit_at || x.d).slice(0, 10), entry: x.entry, exit: x.exit, qty: x.qty, gross: null, cost: null, net: x.net, reason: `${x.side} · ${x.reason}`, source: 'intra' })), 'key');
    }
    res.push({ sid, key: v.key, ok: true, stage, src: v.src, frozen, hist: v.hist, paper: { n: m.n, avgR: m.mean } });
  }
  return res;
}
// Filter wala paper record: base trial (mv_fade5) ke apne paper trades + us din ka context (fade5paper.js kv.done[d].ctx),
// frozen model (sel_frozen) se jo rakhne layak wahi. Naya order/engine nahi, sirf PAPER.
export function selKeep(m, rec) { return predictWith(m, featVec(rec)) >= m.th; }
export function fadeRec(row, ctx, dlPrev, top, fv) {
  const side = /^short/.test(row.reason || '') ? -1 : 1, pc = dlPrev, e = +row.entry, rk = top ? top.indexOf(row.symbol) + 1 : 0;
  return { d: row.entry_at, sym: row.symbol, side, g: 'mv_fade5', fv, c: { min: 570, day: pc > 0 ? r2((e / pc - 1) * 100 * side) : null, ipct: ctx?.np > 0 && ctx?.ni ? r2((ctx.ni / ctx.np - 1) * 100 * side) : null,
    br: ctx?.n0 ? r2(((side > 0 ? ctx.up : ctx.n0 - ctx.up) / ctx.n0) * 100) : null, rk: rk || null, vwap: null, churn: null, stopPct: null, pcr: null } };
}
async function selpaper() {
  const { sb } = await import('./sb.js'), { FEAT, tradeFeatures } = await import('./agent.js'), { load } = await import('./data.js'), { summary } = await import('./mvpaper.js'), { liveCheck } = await import('./live.js');
  const FZ = (await kvGet(sb, 'sel_frozen')) || {}, P = SEL_PAPER.mv_fade5, F = FZ.mv_fade5;
  if (!F) return console.log('selpaper: mv_fade5 ka frozen model nahi (pehle intra lessons chalna chahiye)');
  const kv = (await kvGet(sb, 'mv_fade5')) || { done: {} }, rows = await sb.select('lab_trades', `strategy_id=eq.mv_fade5&source=eq.paper&entry_at=gte.${P.start}&select=*&order=entry_at.asc`);
  const D = rows.length ? await load({ years: 2 }) : null, keep = [];
  for (const r of rows) {
    const x = D.S[r.symbol]; let i = D.cal.findIndex((d) => d >= r.entry_at); if (i < 0) i = D.cal.length; const pc = x && i > 0 ? x.c[i - 1] : null;
    const rec = fadeRec(r, kv.done?.[r.entry_at]?.ctx, pc, kv.done?.[r.entry_at]?.top, tradeFeatures(D, { d: r.entry_at, sym: r.symbol }));
    if (selKeep(F.model, rec)) keep.push(r);
  }
  if (keep.length) await sb.upsert('lab_trades', keep.map((r) => ({ ...r, key: `${P.id}|${r.symbol}|${r.entry_at}`, strategy_id: P.id, reason: r.reason + ' · filter: rakha' })), 'key');
  const sm = summary(keep.map((r) => ({ d: r.entry_at, net: +r.net }))), bps = keep.map((r) => (+r.net / (+r.entry * +r.qty)) * 1e4), lc = liveCheck(bps, { mean: F.val.mean, dd: 0 }, 0);
  const today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: P.id, name: P.name, stage: lc.pause ? 'paused' : 'paper', frozen_at: P.start,
    hypothesis: `"5 din ka ulta" (mv_fade5) ke wahi paper trades, par sirf wo jo selective filter rakhta (entry ke waqt ke context se; ${F.keepPct}% rakhne wala, ${F.cut} se pehle ke din par seekha, model ${String(F.at).slice(0, 10)} ko freeze).`,
    params: { manual: true, base: 'mv_fade5', filter: 'ridge', keepPct: F.keepPct, top: F.top, start: P.start, end: P.end, rules: ['Base: mv_fade5 ke saare niyam (09:30 entry, 15:15 band, top 20, 5 din 8.71%+).', `Filter: entry ke waqt ke 33 context (VIX, sector, range, volume, breadth, ...) se model; sirf top ${F.keepPct}% andaze wale trade.`, 'PAPER ONLY. Koi asli order nahi.'] },
    verdict: `PAPER ONLY · ${P.start} se ${P.end}${today > P.end ? ' (KHATAM)' : ''} · purane data par (${F.cut} - ${F.valTo}) ${F.val.n} trades avg +${F.val.mean} bps kharche ke baad, t ${F.val.t}; base ke saare trades ${F.base.mean} bps.${lc.pause ? ' Paper fail: ' + lc.why : ''}`,
    checks: [{ id: 'val', label: 'Purana data (filter train ke baad wale din, ek baar): avg > 0 kharche ke baad, t ≥ 2, 10+/mahina', ok: true, value: `${F.val.n} trades · ${F.val.mean} bps · t ${F.val.t} · ${F.val.perMonth}/mahina` }],
    wf: { n: F.val.n, netBps: F.val.mean, win: F.val.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, ddRs: sm.ddRs, curve: sm.curve, live: lc, of: rows.length }, updated_at: new Date().toISOString() }], 'id');
  console.log('selpaper:', rows.length, 'base trades,', keep.length, 'filter ne rakhe, net', sm.net);
}
if (process.argv[1]?.split('/').pop() === 'intra.js') {
  // Top-level await nahi: selpaper/lessons agent.js import karte hain, agent.js intra.js ko — top-level await par dono ek doosre ka
  // intezaar karte (exit 13, 26 Dec se selpaper roz turant band). Module pehle poora load ho, phir kaam.
  (async () => {
    const { tracked } = await import('./health.js'), cmd = process.argv[2], F = { fetch: fetchAll, replay: replayAll, lessons, selpaper }[cmd];
    if (!F) console.log('usage: node intra.js fetch|replay|lessons|selpaper'); else { await tracked('intra_' + cmd, F); process.exit(0); }
  })().catch((e) => { console.error(e); process.exit(1); });
}
