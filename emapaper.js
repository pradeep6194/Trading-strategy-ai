// emapaper.js — PAPER ONLY (Pradeep 30 Dec 2026: "Original ko paper pr chalao"). Koi order nahi.
// Strategy "EMA 8/9 x 20/21 · 15-min Nifty" (Pradeep ke 5 screen video se, YouTube Sanket Thakar / Upsurge; niyam video ke stills se padhe, audio nahi).
//   - 15-min Nifty 50 candle. EMA 8, 9, 20, 21, 200 (close). RSI 14. Bollinger 21, EMA basis, 1 SD (population SD).
//   - LONG: EMA8 aur EMA9 dono EMA20 aur EMA21 ke upar, close EMA200 ke upar, RSI > 60. SHORT: ulta, close EMA200 ke neeche, RSI < 40.
//   - Ek alignment mein ek hi trade (8/9 aur 20/21 alag hokar phir mile tabhi naya trade).
//   - 30 Dec 2026 (Pradeep: "Sab kuch turant"): paper record har minute par chalta hai (simulateIntra, neeche). simulate() candle-close wala backtest version hai, test ke liye.
//   - Hard stop: signal candle par ulti Bollinger band (long: lower, short: upper). Target 1:6 (stop ki doori ka 6 guna).
//   - Trailing exit: (EMA8+EMA9)/2 wapas (EMA20+EMA21)/2 ke paar band ho -> agli candle ke open par. Raat bhar hold hota hai.
//   - 1 lot (65), Nifty index ke bhav par (futures ka premium nahi), kharcha Rs 950 har trade + Rs 950 har mahine ke rollover par.
// Backtest (edge-research/ema_bb_rsi_15m/bt.py, 1m se 15-min, 2022-01-17 se 2026-12-16): 629 trades, net Rs 6,65,487, 37.5% jeet, PF 1.26,
//   max DD Rs 1,16,813, har saal plus (2022 1.41L, 2023 1.25L, 2024 1.13L, 2025 2.11L, 2026 75k). Original version (VIX filter NAHI).
// Chalna: paperlive.js (market ke dauran har 15-min candle band hote hi, 30 Dec 2026 Pradeep: "Jb trade exacute hua tabhi update hana chahiye") + emapaper.yml (16:05 + 19:15 IST backup). Har run trial se 120 din pehle se aaj tak poora dobara chalta hai (sirf band din) -> idempotent.
export const EMA = { id: 'ema_nifty15', kv: 'ema_nifty15_paper', start: '2026-12-31', end: '2027-03-31', lot: 65, flatCost: 950, rr: 6, rsiHi: 60, rsiLo: 40, warmDays: 120, warmBars: 250 };
export const EMA_NAME = 'EMA 8/9 x 20/21 · 200 EMA + RSI 60/40 · BB stop · 15-min Nifty · long + short';
export const EMA_RULES = [
  '15-min Nifty candle. EMA 8, 9, 20, 21 aur 200. RSI 14. Bollinger 21 (EMA basis), 1 SD.',
  'LONG: EMA 8 aur 9 dono EMA 20/21 ke upar, close 200 EMA ke upar, RSI 60 se upar. SHORT: ulta, close 200 EMA ke neeche, RSI 40 se neeche.',
  'Ek alignment mein ek trade.',
  'Stop: signal candle par ulti Bollinger band. Target: stop ki doori ka 6 guna (1:6).',
  'Exit: 8/9 ka ausat wapas 20/21 ke ausat ke paar ho jaaye. Raat bhar hold.',
  'Turant: har minute par check. Chalti 15-min candle ka bhav close maan kar shart dekhi jaati hai; entry/exit usi minute, stop/target chhoote hi.',
  '1 lot (65), Nifty bhav par, kharcha Rs 950 har trade (+950 har rollover). PAPER ONLY, 31 Dec 2026 se 31 Mar 2027.'];
export const BT = { n: 629, win: 37.5, note: 'Backtest 2022-01-17 se 2026-12-16 (1 lot, Rs 950): 629 trades, net Rs 6,65,487, 37.5% jeet, PF 1.26, max DD Rs 1,16,813, har saal plus. Niyam video ke stills se padhe (audio nahi).' };

const r2 = (x) => Math.round(x * 100) / 100;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (ms) => { const m = istMin(ms); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

function ema(c, n) { const a = 2 / (n + 1), e = new Array(c.length); e[0] = c[0]; for (let i = 1; i < c.length; i++) e[i] = a * c[i] + (1 - a) * e[i - 1]; return e; }
// pandas ewm(alpha=1/n, adjust=False) on diff (pehla NaN)
function rsi(c, n = 14) {
  const a = 1 / n, r = new Array(c.length).fill(NaN); let au = NaN, ad = NaN;
  for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0);
    if (i === 1) { au = u; ad = w; } else { au = a * u + (1 - a) * au; ad = a * w + (1 - a) * ad; }
    r[i] = 100 - 100 / (1 + au / ad); }
  return r;
}
function sdev(c, n) { const s = new Array(c.length).fill(NaN); for (let i = n - 1; i < c.length; i++) { let m = 0; for (let j = i - n + 1; j <= i; j++) m += c[j]; m /= n; let v = 0; for (let j = i - n + 1; j <= i; j++) v += (c[j] - m) ** 2; s[i] = Math.sqrt(v / n); } return s; }

// bars: [[ms, o, h, l, c]] 15-min (09:15 ... 15:15), sorted. -> { trades, open }
export function simulate(bars, P = EMA) {
  const n = bars.length, O = bars.map((b) => +b[1]), H = bars.map((b) => +b[2]), L = bars.map((b) => +b[3]), C = bars.map((b) => +b[4]), T = bars.map((b) => b[0]);
  const e8 = ema(C, 8), e9 = ema(C, 9), e20 = ema(C, 20), e21 = ema(C, 21), e200 = ema(C, 200), R = rsi(C), sd = sdev(C, 21);
  const BU = e21.map((m, i) => m + sd[i]), BL = e21.map((m, i) => m - sd[i]);
  const aL = [], aS = [], fm = [], sm = [];
  for (let i = 0; i < n; i++) { aL.push(Math.min(e8[i], e9[i]) > Math.max(e20[i], e21[i])); aS.push(Math.max(e8[i], e9[i]) < Math.min(e20[i], e21[i])); fm.push((e8[i] + e9[i]) / 2); sm.push((e20[i] + e21[i]) / 2); }
  const trades = []; let open = null, usedL = false, usedS = false, i = P.warmBars;
  outer: while (i < n - 1) {
    if (!aL[i]) usedL = false; if (!aS[i]) usedS = false;
    let dr = 0;
    if (aL[i] && C[i] > e200[i] && R[i] > P.rsiHi && !usedL) dr = 1;
    else if (aS[i] && C[i] < e200[i] && R[i] < P.rsiLo && !usedS) dr = -1;
    if (dr) {
      const j = i + 1, ep = O[j], st = dr > 0 ? BL[i] : BU[i], risk = (ep - st) * dr;
      if (dr > 0) usedL = true; else usedS = true;
      if (!(risk > 0)) { i++; continue; }
      const tg = ep + dr * P.rr * risk;
      for (let k = j; k < n; k++) {
        if (!aL[k]) usedL = false; if (!aS[k]) usedS = false;
        let hit = null;
        if (dr > 0) { if (O[k] <= st) hit = [O[k], 'SL']; else if (O[k] >= tg) hit = [O[k], 'TGT']; else if (L[k] <= st) hit = [st, 'SL']; else if (H[k] >= tg) hit = [tg, 'TGT']; }
        else { if (O[k] >= st) hit = [O[k], 'SL']; else if (O[k] <= tg) hit = [O[k], 'TGT']; else if (H[k] >= st) hit = [st, 'SL']; else if (L[k] <= tg) hit = [tg, 'TGT']; }
        let xi = k;
        if (!hit && k < n - 1 && ((dr > 0 && fm[k] < sm[k]) || (dr < 0 && fm[k] > sm[k]))) { hit = [O[k + 1], 'TRAIL']; xi = k + 1; }
        if (hit) { trades.push({ dr, et: T[j], xt: T[xi], ep, st, tg, exit: hit[0], why: hit[1], sigT: T[i], rsi: R[i] }); i = xi + 1; continue outer; }
        if (k === n - 1) { open = { dr, et: T[j], ep, st, tg, sigT: T[i], last: C[k], exitNext: (dr > 0 && fm[k] < sm[k]) || (dr < 0 && fm[k] > sm[k]) }; break outer; }
      }
      break;   // j === n (nahi hota, i < n-1)
    }
    i++;
  }
  return { trades, open };
}
export function money(t, P = EMA) {
  const d0 = istDay(t.et), d1 = istDay(t.xt), rolls = (+d1.slice(0, 4) * 12 + +d1.slice(5, 7)) - (+d0.slice(0, 4) * 12 + +d0.slice(5, 7));
  const gross = t.dr * (t.exit - t.ep) * P.lot, cost = P.flatCost * (1 + rolls);
  return { q: P.lot, gross: r2(gross), cost, net: r2(gross - cost) };
}
export function summary(T) {
  let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve };
}
// sirf trial ke andar entry wale trade (pehle wale trade bhi simulate hote hain taaki backtest jaisa hi chale)
export function inTrial(sim, P = EMA) {
  const ok = (ms) => istDay(ms) >= P.start && istDay(ms) <= P.end;
  return { trades: sim.trades.filter((t) => ok(t.et)), open: sim.open && ok(sim.open.et) ? sim.open : null };
}

// ───────── intra-candle (30 Dec 2026 Pradeep: "Sab kuch turant") ─────────
// Har band 1-min candle par check: chalti 15-min candle ka close = us minute ka close maan kar EMA/RSI/BB (pichhli band 15-min candles se).
// Entry aur crossover exit usi minute ke close par; stop/target jis minute ka high/low chhue usi waqt. Python: edge-research/ema_bb_rsi_15m/bt_intra.py.
// Backtest (1 lot, Rs 950, 2022-01-03 se 2026-12-16): 781 trades, net Rs 3,16,642, 33.2% jeet, PF 1.10, max DD Rs 1,68,053 (candle close wale 6.65L se kam).
export const BT_INTRA = { n: 781, win: 33.2, note: 'Live niyam: har minute par turant (aapka chuna hua). Is tareeke ka backtest 2022-01-03 se 2026-12-16 (1 lot, Rs 950): 781 trades, net Rs 3,16,642, 33.2% jeet, PF 1.10, max DD Rs 1,68,053. Candle band hone par chalne wala backtest Rs 6,65,487 tha.' };
export function agg15(mins) {
  const out = []; let cur = null;
  for (const b of mins) { const k = Math.floor((istMin(b[0]) - 555) / 15), st = Date.parse(istDay(b[0]) + 'T09:15:00+05:30') + k * 900e3;
    if (!cur || cur[0] !== st) { cur = [st, b[1], b[2], b[3], b[4]]; out.push(cur); } else { cur[2] = Math.max(cur[2], b[2]); cur[3] = Math.min(cur[3], b[3]); cur[4] = b[4]; } }
  return out;
}
// mins: [[ms,o,h,l,c]] 1-min, sorted, 09:15..15:29 -> { trades, open }
export function simulateIntra(mins, P = EMA) {
  const B = agg15(mins), C = B.map((b) => b[4]), n15 = B.length, E = {}; for (const n of [8, 9, 20, 21, 200]) E[n] = ema(C, n);
  const au = new Array(n15).fill(NaN), ad = new Array(n15).fill(NaN), a14 = 1 / 14;
  for (let i = 1; i < n15; i++) { const d = C[i] - C[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i === 1) { au[i] = u; ad[i] = w; } else { au[i] = a14 * u + (1 - a14) * au[i - 1]; ad[i] = a14 * w + (1 - a14) * ad[i - 1]; } }
  const S1 = new Array(n15).fill(NaN), S2 = new Array(n15).fill(NaN);
  for (let i = 19; i < n15; i++) { let s = 0, q = 0; for (let j = i - 19; j <= i; j++) { s += C[j]; q += C[j] * C[j]; } S1[i] = s; S2[i] = q; }
  const idx = new Map(B.map((b, i) => [b[0], i]));
  const trades = []; let pos = 0, ep, st, tg, e, sig, e2, usedL = false, usedS = false;
  for (let k = 0; k < mins.length; k++) {
    const [t, O, H, L, X] = mins[k], kk = Math.floor((istMin(t) - 555) / 15), bi = idx.get(Date.parse(istDay(t) + 'T09:15:00+05:30') + kk * 900e3), p = bi - 1;
    if (!(p >= 21)) continue;
    const pv = {}; for (const n of [8, 9, 20, 21, 200]) { const a = 2 / (n + 1); pv[n] = a * X + (1 - a) * E[n][p]; }
    const d = X - C[p], aup = a14 * Math.max(d, 0) + (1 - a14) * au[p], adp = a14 * Math.max(-d, 0) + (1 - a14) * ad[p], R = 100 - 100 / (1 + aup / adp);
    const s1 = S1[p] + X, s2 = S2[p] + X * X, sd = Math.sqrt(Math.max(s2 / 21 - (s1 / 21) ** 2, 0)), BU = pv[21] + sd, BL = pv[21] - sd;
    const aL = Math.min(pv[8], pv[9]) > Math.max(pv[20], pv[21]), aS = Math.max(pv[8], pv[9]) < Math.min(pv[20], pv[21]), fm = (pv[8] + pv[9]) / 2, sm = (pv[20] + pv[21]) / 2;
    if (pos) {
      let hit = null;
      if (pos > 0) { if (O <= st) hit = [O, 'SL']; else if (O >= tg) hit = [O, 'TGT']; else if (L <= st) hit = [st, 'SL']; else if (H >= tg) hit = [tg, 'TGT']; }
      else { if (O >= st) hit = [O, 'SL']; else if (O <= tg) hit = [O, 'TGT']; else if (H >= st) hit = [st, 'SL']; else if (L <= tg) hit = [tg, 'TGT']; }
      if (!hit && ((pos > 0 && fm < sm) || (pos < 0 && fm > sm))) hit = [X, 'TRAIL'];
      if (!aL) usedL = false; if (!aS) usedS = false;
      if (hit) { trades.push({ dr: pos, et: e, xt: t, ep, st, tg, exit: hit[0], why: hit[1], sigT: e, rsi: sig, e200: e2 }); pos = 0; }
      continue;
    }
    if (!aL) usedL = false; if (!aS) usedS = false;
    let dr = 0;
    if (aL && X > pv[200] && R > P.rsiHi && !usedL) dr = 1; else if (aS && X < pv[200] && R < P.rsiLo && !usedS) dr = -1;
    if (dr) { if (dr > 0) usedL = true; else usedS = true;
      const s0 = dr > 0 ? BL : BU, risk = (X - s0) * dr; if (!(risk > 0)) continue;
      pos = dr; ep = X; st = s0; tg = X + dr * P.rr * risk; e = t; sig = R; e2 = pv[200]; }
  }
  const last = mins[mins.length - 1];
  return { trades, open: pos ? { dr: pos, et: e, ep, st, tg, sigT: e, last: last?.[4], exitNext: false, rsi: sig, e200: e2 } : null };
}

// ───────── runner: paperlive.js (har minute, market ke dauran) + emapaper.yml (shaam backup) ─────────
const cache = { hist: null, histDay: null };
async function run(P = EMA, live = false) {
  let { sb } = await import('./sb.js'); const U = await import('./upstox.js');
  if (process.env.EMA_CHECK) sb = { select: async () => [], upsert: async (t, rows) => console.log('CHECK', t, JSON.stringify(rows).slice(0, 900)) };
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  if (today < P.start || (!live && today === P.start && nowMin < 935)) { await ensureCard(sb, P, null); console.log('trial ' + P.start + ' se'); return; }
  const lastDay = live || nowMin >= 935 ? today : new Date(now + 19800e3 - 864e5).toISOString().slice(0, 10);
  const key = encodeURIComponent('NSE_INDEX|Nifty 50');
  if (!cache.hist || cache.histDay !== today) {   // purane din ka 1-min data din mein ek baar
    const from = new Date(Date.parse(P.start + 'T12:00:00Z') - P.warmDays * 864e5).toISOString().slice(0, 10);
    const endPlus = new Date(Date.parse(P.end + 'T12:00:00Z') + 40 * 864e5).toISOString().slice(0, 10), to = lastDay < endPlus ? lastDay : endPlus;
    const chunks = []; for (let x = from; x <= to;) { const b0 = new Date(Date.parse(x + 'T12:00:00Z') + 27 * 864e5).toISOString().slice(0, 10), y = b0 < to ? b0 : to; chunks.push([x, y]); x = new Date(Date.parse(y + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); }
    const h = []; for (const [x, y] of chunks) h.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${key}/minutes/1/${y}/${x}`)).data?.candles || []));
    cache.hist = h; cache.histDay = today;
  }
  let raw = [...cache.hist];
  if (lastDay === today) { try { raw.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${key}/minutes/1`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } }
  const seen = new Set();
  const mins = raw.map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4]])
    .filter((k) => { const m = istMin(k[0]); if (istDay(k[0]) > lastDay || seen.has(k[0]) || m < 555 || m > 929 || !(k[1] > 0)) return false;
      if (k[0] + 60e3 > now - 2e3) return false;   // sirf band minute
      seen.add(k[0]); return true; })
    .sort((a, b) => a[0] - b[0]);
  if (mins.length < 20000) throw new Error('Nifty 1-min data kam (' + mins.length + ')');
  const sim = inTrial(simulateIntra(mins, P), P);
  const rows = sim.trades.map((t) => { const m = money(t, P), side = t.dr > 0 ? 'long' : 'short';
    return { key: `${P.id}|NIFTY|${istDay(t.et)} ${hm(t.et)}`, strategy_id: P.id, symbol: 'NIFTY', entry_at: istDay(t.et), exit_at: istDay(t.xt), entry: r2(t.ep), exit: r2(t.exit), qty: m.q, gross: m.gross, cost: m.cost, net: m.net,
      reason: `${side} · entry ${istDay(t.et)} ${hm(t.et)} (1-min close, RSI ${r2(t.rsi)}${t.e200 ? `, 200 EMA ${r2(t.e200)}` : ''}) · stop ${r2(t.st)} · target ${r2(t.tg)} · exit ${istDay(t.xt)} ${hm(t.xt)} ${t.why === 'SL' ? 'stop' : t.why === 'TGT' ? 'target' : 'crossover'}`, source: 'paper' }; });
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const o = sim.open, open = o ? [{ s: 'NIFTY', side: o.dr > 0 ? 'long' : 'short', entry: r2(o.ep), at: istDay(o.et) + ' ' + hm(o.et), stop: r2(o.st), target: r2(o.tg), last: r2(o.last), lot: P.lot, ...(o.e200 ? { e200: r2(o.e200), rsi: r2(o.rsi) } : {}) }] : [];
  await sb.upsert('lab_kv', [{ k: P.kv, v: { at: new Date().toISOString(), lastDay, minutes: mins.length, lastMin: hm(mins[mins.length - 1][0]), closed: rows.length, open }, updated_at: new Date().toISOString() }], 'k');
  console.log(new Date(now + 19800e3).toISOString().slice(11, 19), 'din', lastDay, 'mins', mins.length, 'band trades', rows.length, 'khule', open.length);
  await ensureCard(sb, P, open);
}
async function ensureCard(sb, P, open) {
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now());
  await sb.upsert('lab_strategies', [{ id: P.id, name: EMA_NAME, stage: 'paper', frozen_at: P.start,
    hypothesis: 'Chhoti EMA (8/9) badi EMA (20/21) ke paar ho, 200 EMA trend ke saath ho aur RSI momentum dikhaye, to trend chalta hai; kam jeet par bade jeet (1:6) se paisa banta hai.',
    params: { manual: true, rules: EMA_RULES, rr: P.rr, rsiHi: P.rsiHi, rsiLo: P.rsiLo, lot: P.lot, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · ${BT_INTRA.note} · Original niyam, VIX filter nahi.`,
    wf: { n: BT_INTRA.n, win: BT_INTRA.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length, openList: (open || []).map((o) => ({ s: 'NIFTY', key: 'NSE_INDEX|Nifty 50', side: o.side, entry: o.entry, at: o.at, qty: P.lot, stop: o.stop, target: o.target })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
// live loop (haath se chalane ke liye): node emapaper.js live 1220 -> har minute band hone ke ~3 sec baad (9:16 ... 15:30 IST) ek run, stop time tak.
async function liveLoop(stopHHMM) {
  const stop = Math.floor(+stopHHMM / 100) * 60 + (+stopHHMM % 100), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (;;) {
    const now = Date.now(), m = istMin(now), next = Math.max(9 * 60 + 16, m + 1);
    if (next > stop || next > 15 * 60 + 30) break;
    const at = now - ((m * 60 + new Date(now).getUTCSeconds()) * 1000 + (now % 1000)) + next * 60e3 + 3e3;
    await wait(Math.max(0, at - now));
    try { await run(EMA, true); } catch (e) { console.error(new Date().toISOString(), e.message); if (/401/.test(e.message)) throw e; }
  }
}
if (process.argv[1]?.split('/').pop() === 'emapaper.js') {
  (process.argv[2] === 'live' ? liveLoop(process.argv[3] || '1535') : process.argv[2] === 'check' ? (process.env.EMA_CHECK = '1', run(EMA, true)) : run()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
export { run as emaRun };
