// bbpaper.js — PAPER ONLY (Pradeep 28 Dec 2026: "Haan, paper par chalao"). Koi order nahi.
// Strategy "Bollinger 60-min breakout" (edge-research/bb60/opt30.py pick #1, chuna sirf 2022-25 par, 2026 ek baar test):
//   - 60-min candle (9:15, 10:15 ... 14:15, aakhri 15:15-15:30), 15-min candles se banti hai.
//   - Bollinger 14 period, 2.5 SD (population SD). Signal: close upper band ke upar, us ghante ka volume pichhle 20 din ki usi ghante ki candle ke ausat ka
//     1.5 guna se zyada, Nifty 60-min close apni 200 EMA ke upar, stock ka close apni 60-min 200 EMA ke upar.
//   - LONG agli 60-min candle ke open par. Ek saath max 5 (zyada signal: zyada volume ratio pehle).
//   - Exit: 60-min close apni 20 EMA ke neeche -> agli candle ke open par. Koi fixed stop nahi. Max 70 candle (~10 din).
//   - 1 lot (cash bhav, futures lot), kharcha flat Rs 950.
// Backtest (218 F&O stocks, PIT, Rs950 = 0.18%, max 5, 5,184 versions mein se 2022-25 par chuna): 2022-24 +23.7%/saal DD -9.7%, 2025 +35.6% DD -9.5%;
//   2026 (alag rakha, ek baar) +21.6% DD -8.2%, 198 trades, 37% jeet. Family khud 2026 dekhne ke baad mili thi -> asli test yahi paper hai.
// 30 Dec 2026 (Pradeep: "Paper par chalao"): saath mein alag record "BB60 + delta" (id bb60_delta) — wahi niyam + signal wale ghante ka candle delta/volume > 0.2
//   (15-min candle: volume x (2*close - high - low)/(high - low), ghante ke 4 candle ka jod). Data ek hi baar aata hai, dono record ek run mein.
// Chalna: bbpaper.yml (15:50 IST + 19:05 backup). Har run trial se ~150 din pehle se aaj tak poora dobara chalta hai (sirf band candles) -> idempotent.
export const BB = { id: 'bb60_breakout', kv: 'bb60_paper', start: '2026-12-28', end: '2027-03-31', N: 14, k: 2.5, vol: 1.5, look: 20, emaLong: 200, emaExit: 20, maxH: 70, maxPos: 5, flatCost: 950, warmDays: 150, dmin: null };
export const BB_NAME = 'Bollinger 60-min breakout · volume + Nifty 200 EMA · F&O stocks · sirf long';
export const BB_RULES = [
  '60-min candle. Bollinger 14 period, 2.5 SD. Close upper band ke upar ho.',
  'Us ghante ka volume, pichhle 20 din ki usi ghante ki candle ke ausat ka 1.5 guna se zyada ho.',
  'Nifty ka 60-min close apni 200 EMA ke upar, aur stock ka close bhi apni 60-min 200 EMA ke upar ho.',
  'LONG agli 60-min candle ke open par. Ek saath max 5 (zyada volume wala pehle).',
  'Exit: 60-min close 20 EMA ke neeche aaye to agli candle ke open par. Koi fixed stop nahi, max 70 candle (~10 din).',
  '1 lot (cash bhav), kharcha Rs 950 har trade. PAPER ONLY, 28 Dec 2026 - 31 Mar 2027.'];
export const BBD = { ...BB, id: 'bb60_delta', kv: 'bb60d_paper', start: '2026-12-30', dmin: 0.2 };
export const BBD_NAME = 'Bollinger 60-min breakout + candle delta · volume + Nifty 200 EMA · F&O stocks · sirf long';
export const BBD_RULES = [...BB_RULES.slice(0, 3),
  'Signal wale ghante ka candle delta / volume 0.2 se zyada ho (15-min candle: volume x (2 x close - high - low) / (high - low), 4 candle ka jod) — yaani ghante mein khareedne wale aage rahe.',
  ...BB_RULES.slice(3, 5), '1 lot (cash bhav), kharcha Rs 950 har trade. PAPER ONLY, 30 Dec 2026 - 31 Mar 2027. BB60 ke saath alag record.'];
export const BTD = { n: 1108, win: 42, note: 'Backtest (60-min, 218 F&O stocks, Rs950/trade, max 5): 2022-24 +27.8%/saal DD -8.4%, 2025 +29.2% DD -7.3%; 2026 +26.7% DD -8.2%, 194 trades, 36% jeet (BB60: 21.6%). 61,440 versions ke grid mein 2022-25 par yahi parivaar sabse upar; 2022-25 ke sab BB60 signals par delta > 0.2 wale +0.26%/trade, baaki +0.02%.' };
const META = { bb60_breakout: { name: () => BB_NAME, rules: () => BB_RULES, bt: () => BT,
    hyp: 'Bhaari volume ke saath upper Bollinger band ke upar close, jab Nifty aur stock dono 200 EMA ke upar hon, to trend kuch din aur chalta hai.',
    tail: 'Breakout + Nifty filter family 2026 dekhne ke baad mili thi, isliye ye paper hi asli test hai.' },
  bb60_delta: { name: () => BBD_NAME, rules: () => BBD_RULES, bt: () => BTD,
    hyp: 'BB60 jaisa breakout, par sirf tab jab us ghante mein khareedne wale bechne walon se saaf aage rahe (candle delta).',
    tail: 'Delta filter 2026 ke rounds mein mila; BB60 ke saath asli tulna yahi paper hai.' } };
export const BT = { n: 937, win: 39, note: 'Backtest (60-min, 218 F&O stocks, Rs950/trade, max 5; 5,184 versions mein se 2022-25 par chuna): 2022-24 +23.7%/saal DD -9.7%, 2025 +35.6% DD -9.5%; 2026 (alag rakha) +21.6% DD -8.2%, 198 trades, 37% jeet.' };

const r2 = (x) => Math.round(x * 100) / 100;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const HM = ['09:15', '10:15', '11:15', '12:15', '13:15', '14:15', '15:15'];

// 15-min [[ms,o,h,l,c,v]] -> 60-min rows [{d,k,o,h,l,c,v}] sorted (k 0..6, last = 15:15-15:30)
export function to60(bars) {
  const g = new Map();
  for (const b of [...bars].sort((a, b) => a[0] - b[0])) {
    const m = istMin(b[0]) - 555; if (m < 0 || m >= 375 || !(+b[1] > 0)) continue;
    const d = istDay(b[0]), k = Math.min(Math.floor(m / 60), 6), key = d + '|' + k;
    const v = +b[5] || 0, rg = +b[2] - +b[3], dl = rg > 0 ? v * (2 * +b[4] - +b[2] - +b[3]) / rg : 0;
    const x = g.get(key); if (!x) g.set(key, { d, k, o: +b[1], h: +b[2], l: +b[3], c: +b[4], v, dl });
    else { x.h = Math.max(x.h, +b[2]); x.l = Math.min(x.l, +b[3]); x.c = +b[4]; x.v += v; x.dl += dl; }
  }
  return [...g.values()].sort((a, b) => (a.d === b.d ? a.k - b.k : a.d < b.d ? -1 : 1));
}
function ema(xs, span, minP = 0) { const a = 2 / (span + 1); let y = NaN; return xs.map((x, i) => { y = i === 0 ? x : (1 - a) * y + a * x; return i + 1 >= minP ? y : NaN; }); }
// indicators on one stock's 60-min rows (same formulas as the pandas research)
export function indic(rows, P = BB) {
  const c = rows.map((r) => r.c), n = rows.length, out = rows.map((r) => ({ ...r }));
  const e200 = ema(c, P.emaLong, P.emaLong), e20 = ema(c, P.emaExit), tr = rows.map((r, i) => (i ? Math.max(r.h - r.l, Math.abs(r.h - c[i - 1]), Math.abs(r.l - c[i - 1])) : r.h - r.l));
  const bySlot = Array.from({ length: 7 }, () => []);
  for (let i = 0; i < n; i++) {
    const o = out[i]; o.ema = e200[i]; o.e20 = e20[i];
    if (i >= P.N - 1) { let s = 0; for (let j = i - P.N + 1; j <= i; j++) s += c[j]; const m = s / P.N; let q = 0; for (let j = i - P.N + 1; j <= i; j++) q += (c[j] - m) ** 2; o.up = m + P.k * Math.sqrt(q / P.N); } else o.up = NaN;
    if (i >= 13) { let s = 0; for (let j = i - 13; j <= i; j++) s += tr[j]; o.atr = s / 14; } else o.atr = NaN;
    const L = bySlot[o.k]; if (L.length >= P.look) { let s = 0; for (let j = L.length - P.look; j < L.length; j++) s += L[j]; const mv = s / P.look; const v = mv > 0 ? o.v / mv : o.v > 0 ? Infinity : NaN; o.vr = Number.isNaN(v) ? 0 : v === Infinity ? Number.MAX_VALUE : v; } else o.vr = 0;
    L.push(o.v);
  }
  return out;
}
export function niftyUp(rows, P = BB) { const e = ema(rows.map((r) => r.c), P.emaLong); return new Map(rows.map((r, i) => [r.d + '|' + r.k, r.c > e[i]])); }
// stocks [{s, lot, rows60}], nifty rows60 -> { trades, open }. Nayi entry sirf entryFrom..entryTo (din) ke beech.
export function simulate(stocks, nifty, P = BB, entryFrom = '0000', entryTo = '9999') {
  const keySet = new Set(); const S = new Map();
  for (const x of stocks) { const rows = indic(x.rows, P); S.set(x.s, { rows, lot: x.lot, at: new Map(rows.map((r, j) => [r.d + '|' + r.k, j])) }); for (const r of rows) keySet.add(r.d + '|' + r.k); }
  const keys = [...keySet].sort((a, b) => { const [da, ka] = a.split('|'), [db, kb] = b.split('|'); return da === db ? ka - kb : da < db ? -1 : 1; });
  const nm = niftyUp(nifty, P); let last = null; const nup = keys.map((k) => { if (nm.has(k)) last = nm.get(k); return last === true; });
  const cand = new Map();
  const KI = new Map(keys.map((k, i) => [k, i]));
  for (const [s, X] of S) for (const r of X.rows) { if (!(r.c > r.up && r.vr > P.vol && r.c > r.ema && !Number.isNaN(r.atr))) continue; if (P.dmin != null && !(r.v > 0 && r.dl / r.v > P.dmin)) continue; const t = KI.get(r.d + '|' + r.k); if (!nup[t]) continue; if (!cand.has(t)) cand.set(t, []); cand.get(t).push({ s, vr: r.vr, dr: r.v > 0 ? r.dl / r.v : null, d: r.d, k: r.k }); }
  const pos = new Map(), trades = [];
  for (let t = 0; t < keys.length; t++) {
    for (const [s, p] of [...pos]) { const X = S.get(s), j = X.at.get(keys[t]); if (p.px && j != null) { const b = X.rows[j]; trades.push({ ...p, s, exit: b.o, xd: b.d, xk: b.k }); pos.delete(s); } }
    const cs = cand.get(t - 1);
    if (t > 0 && cs && pos.size < P.maxPos) for (const g of [...cs].sort((a, b) => b.vr - a.vr)) {
      if (pos.size >= P.maxPos) break; const X = S.get(g.s), j = X.at.get(keys[t]); if (pos.has(g.s) || j == null) continue;
      const b = X.rows[j]; if (b.d < entryFrom || b.d > entryTo) continue;
      pos.set(g.s, { ep: b.o, ed: b.d, ek: b.k, sigD: g.d, sigK: g.k, vr: g.vr, dr: g.dr, n: 0, px: false, lot: X.lot, why: null });
    }
    for (const [s, p] of pos) { const X = S.get(s), j = X.at.get(keys[t]); if (j == null) continue; const b = X.rows[j]; p.n++; p.last = b.c;
      if (!p.px && (p.n >= P.maxH || b.c < b.e20)) { p.px = true; p.why = b.c < b.e20 ? '20 EMA ke neeche' : '70 candle'; p.sigX = b.d + ' ' + HM[b.k]; } }
  }
  return { trades, open: [...pos].map(([s, p]) => ({ s, ...p })) };
}
export function money(t, P = BB) {
  const q = t.lot > 0 ? t.lot : null; if (!q) return null;
  if (Math.abs(t.exit / t.ep - 1) > 0.25) return { skip: 'data/corporate action' };
  const gross = (t.exit - t.ep) * q; return { q, gross: r2(gross), cost: P.flatCost, net: r2(gross - P.flatCost) };
}
export function summary(T) {
  let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve };
}

// ───────── runner (GitHub Actions bbpaper.yml): node bbpaper.js ─────────
async function run(PS = [BB, BBD]) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const started = (P) => !(today < P.start || (today === P.start && nowMin < 935));
  for (const P of PS) if (!started(P)) { await ensureCard(sb, P, null); console.log(P.id, 'trial ' + P.start + ' se'); }
  PS = PS.filter(started); if (!PS.length) return;
  const P = PS.reduce((a, b) => (a.start <= b.start ? a : b));   // data range: sabse pehle shuru wala
  const lastDay = nowMin >= 935 ? today : new Date(now + 19800e3 - 864e5).toISOString().slice(0, 10);   // sirf poore din
  const from = new Date(Date.parse(P.start + 'T12:00:00Z') - P.warmDays * 864e5).toISOString().slice(0, 10);
  const endPlus = new Date(Date.parse(PS.map((x) => x.end).sort().pop() + 'T12:00:00Z') + 20 * 864e5).toISOString().slice(0, 10), to = lastDay < endPlus ? lastDay : endPlus;
  const chunks = []; for (let a = from; a <= to;) { const b0 = new Date(Date.parse(a + 'T12:00:00Z') + 27 * 864e5).toISOString().slice(0, 10), b = b0 < to ? b0 : to; chunks.push([a, b]); a = new Date(Date.parse(b + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); }
  const get = async (key) => {
    let bars = []; for (const [a, b] of chunks) bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/15/${b}/${a}`)).data?.candles || []));
    if (to === today) { try { bars.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/15`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } }
    const seen = new Set(); return bars.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => { if (istDay(k[0]) > lastDay || seen.has(k[0])) return false; seen.add(k[0]); return true; });
  };
  const nifty = to60(await get('NSE_INDEX|Nifty 50')); if (nifty.length < 300) throw new Error('Nifty data kam (' + nifty.length + ')');
  const raw = []; let miss = 0;
  for (const x of uni) { try { const b = await get(x.eq); if (!b.length) { miss++; continue; } raw.push({ s: x.s, lot: x.lot, rows: to60(b) }); } catch (e) { if (/401/.test(e.message)) throw e; miss++; } }
  if (raw.length < 100) throw new Error('data kam mila (' + raw.length + ' stocks)');
  for (const P of PS) await record(sb, P, raw, nifty, lastDay, miss);
}
async function record(sb, P, raw, nifty, lastDay, miss) {
  const sim = simulate(raw, nifty, P, P.start, P.end);
  const rows = [], skips = [];
  for (const t of sim.trades) { const m = money(t, P); if (!m) { skips.push(t.s + ': lot nahi'); continue; } if (m.skip) { skips.push(t.s + ': ' + m.skip); continue; }
    rows.push({ key: `${P.id}|${t.s}|${t.ed} ${HM[t.ek]}`, strategy_id: P.id, symbol: t.s, entry_at: t.ed, exit_at: t.xd, entry: t.ep, exit: r2(t.exit), qty: m.q, gross: m.gross, cost: m.cost, net: m.net,
      reason: `long · signal ${t.sigD} ${HM[t.sigK]} (upper band ke upar, vol ${r2(Math.min(t.vr, 999))}x${P.dmin != null ? ', delta ' + r2(t.dr) : ''}) · entry ${t.ed} ${HM[t.ek]} · exit signal ${t.sigX} ${t.why} · exit ${t.xd} ${HM[t.xk]} open`, source: 'paper' }); }
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const open = sim.open.map((p) => ({ s: p.s, entry: p.ep, at: p.ed + ' ' + HM[p.ek], last: p.last, candles: p.n, exitNext: p.px, lot: p.lot }));
  await sb.upsert('lab_kv', [{ k: P.kv, v: { at: new Date().toISOString(), lastDay, stocks: raw.length, miss, closed: rows.length, skips, open }, updated_at: new Date().toISOString() }], 'k');
  console.log(P.id, 'din', lastDay, 'stocks', raw.length, 'miss', miss, 'band trades', rows.length, 'khule', open.length, skips.length ? 'skip ' + skips.join('; ') : '');
  await ensureCard(sb, P, open);
}
async function ensureCard(sb, P, open) {
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now()), M = META[P.id], bt = M.bt();
  await sb.upsert('lab_strategies', [{ id: P.id, name: M.name(), stage: 'paper', frozen_at: P.start,
    hypothesis: M.hyp,
    params: { manual: true, rules: M.rules(), N: P.N, k: P.k, vol: P.vol, ...(P.dmin != null ? { dmin: P.dmin } : {}), maxH: P.maxH, maxPos: P.maxPos, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · ${bt.note} · ${M.tail}`,
    wf: { n: bt.n, win: bt.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length, openList: (open || []).map((o) => ({ s: o.s, side: 'long', entry: o.entry, at: o.at, qty: o.lot })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
if (process.argv[1]?.split('/').pop() === 'bbpaper.js') { run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
