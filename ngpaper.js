// ngpaper.js — PAPER ONLY, koi asli order nahi. MCX NATURALGAS futures, 15-min, video wali strategy ki EMA badli hui (31 Dec 2026 Pradeep:
// "Commodity trading me ema ki value change kr ke try karo", "Trend ke sath hi trade hone chahiye", "Ok is natural gas wali ko paper pr chala do").
// Niyam: EMA 13/15 dono EMA 34/40 dono ke upar (long) / neeche (short); close 200 EMA ke upar sirf long, neeche sirf short; RSI(14) > 60 / < 40;
// stop = Bollinger(21, EMA21 basis, 1 SD) ki ulti band; target 1:6; exit jab (13+15)/2, (34+40)/2 ke wapas paar. Ek alignment mein ek trade.
// "Sab kuch turant" (30 Dec Pradeep): har band 1-min candle par chalti 15-min candle ke saath indicator, entry/exit usi minute (emapaper.js simulateIntra jaisa).
// MCX session 09:00-23:30 (Nov-Mar 23:55); 15-min candles 09:00 se. Raat bhar / agle din hold. 1 lot = 1250 mmBtu (Rs 1250 per Rs 1 move).
// Contract: sabse paas wala NATURALGAS FUT, expiry se 3 din pehle agle par roll. Khula trade roll par agle contract mein (price gap jod kar), Rs 950 har roll.
// Kharcha Rs 950 har trade. Data: Upstox 1-min (purane MCX contract Upstox nahi deta, isliye har tick par sirf chalu contract ke pichhle 12 din).
// Backtest (candle band hone par, 2026 Sep-Dec, NATURALGAS JAN-27 contract, edge-research/ema_bb_rsi_15m/mcx/mcx_grid.py): 74 trades, net Rs 57,240, PF 1.30, max DD Rs 32,915.
// Sirf 4 mahine ka data, isliye bharosa kam. Haal: lab_kv ng_ema_paper (khula trade, used flags, aakhri minute).
import zlib from 'node:zlib';
export const NG = { id: 'ema_ng15', kv: 'ng_ema_paper', sym: 'NATURALGAS', start: '2027-01-01', end: '2027-03-31', pv: 1250, flatCost: 950, rr: 6, rsiHi: 60, rsiLo: 40,
  fast: [13, 15], slow: [34, 40], trend: 200, bb: 21, t0: 540, rollDays: 3, histDays: 12 };
export const NG_NAME = 'EMA 13/15 x 34/40 · 200 EMA trend + RSI 60/40 · BB stop · 15-min Natural Gas (MCX) · long + short';
export const NG_RULES = [
  'Long: EMA 13 aur 15 dono EMA 34 aur 40 dono ke upar, bhav 200 EMA ke upar, RSI(14) 60 se upar. Short: ulta, bhav 200 EMA ke neeche, RSI 40 se neeche.',
  'Stop: Bollinger Band (21, 1 SD) ki ulti band. Target: stop ki doori ka 6 guna. Exit: 13/15 ka average wapas 34/40 ke average ke paar.',
  'Har minute turant: entry, crossover exit, stop aur target usi minute (candle band hone ka intezaar nahi).',
  'MCX session 09:00 se raat 11:30 (sardi mein 11:55); trade raat bhar hold ho sakta hai. Expiry se 3 din pehle agle contract par roll (+Rs 950).',
  '1 lot NATURALGAS (1250 mmBtu), kharcha Rs 950 har trade. PAPER ONLY, 1 Jan 2027 se 31 Mar 2027.'];
export const NG_BT = { n: 91, win: 29.7, note: 'Backtest (candle band hone par) Sep-Dec 2026, sirf 4 mahine, 1 lot, Rs 950: 74 trades, net Rs 57,240, PF 1.30, max DD Rs 32,915. 30 Nov tak +Rs 23,871, December +Rs 33,368. Original 8/9 x 20/21 isi data par -Rs 69,293 tha. Har minute turant wala backtest (JAN-27 contract, 24 Aug-30 Dec 2026): 91 trades, net Rs 30,430, PF 1.13, max DD Rs 51,159.' };

const r2 = (x) => Math.round(x * 100) / 100;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (ms) => { const m = istMin(ms); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const addD = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function ema(c, n) { const a = 2 / (n + 1), e = new Array(c.length); e[0] = c[0]; for (let i = 1; i < c.length; i++) e[i] = a * c[i] + (1 - a) * e[i - 1]; return e; }

// 15-min buckets from P.t0 (IST minute of session start)
const bucketOf = (ms, t0) => Date.parse(istDay(ms) + 'T00:00:00+05:30') + (t0 + Math.floor((istMin(ms) - t0) / 15) * 15) * 60e3;
export function agg(mins, t0) {
  const out = []; let cur = null;
  for (const b of mins) { const st = bucketOf(b[0], t0);
    if (!cur || cur[0] !== st) { cur = [st, b[1], b[2], b[3], b[4]]; out.push(cur); } else { cur[2] = Math.max(cur[2], b[2]); cur[3] = Math.min(cur[3], b[3]); cur[4] = b[4]; } }
  return out;
}
// Intra-candle step. mins: [[ms,o,h,l,c]] sorted. S: {pos, usedL, usedS, lastMs} (badalta hai). Sirf lastMs ke baad wale minute par kaam.
// Lautata: band hue trades [{dr, et, xt, ep, st, tg, exit, why, rsi, rolls, rawEp}] (ep/exit is contract ke bhav mein).
export function step(mins, P, S) {
  const B = agg(mins, P.t0), C = B.map((b) => b[4]), n15 = B.length, Ln = [...P.fast, ...P.slow, P.trend, P.bb], E = {};
  for (const n of new Set(Ln)) E[n] = ema(C, n);
  const au = new Array(n15).fill(NaN), ad = new Array(n15).fill(NaN), a14 = 1 / 14, W = P.bb - 1;
  for (let i = 1; i < n15; i++) { const d = C[i] - C[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i === 1) { au[i] = u; ad[i] = w; } else { au[i] = a14 * u + (1 - a14) * au[i - 1]; ad[i] = a14 * w + (1 - a14) * ad[i - 1]; } }
  const S1 = new Array(n15).fill(NaN), S2 = new Array(n15).fill(NaN);
  for (let i = W - 1; i < n15; i++) { let s = 0, q = 0; for (let j = i - W + 1; j <= i; j++) { s += C[j]; q += C[j] * C[j]; } S1[i] = s; S2[i] = q; }
  const idx = new Map(B.map((b, i) => [b[0], i])), out = [];
  for (let k = 0; k < mins.length; k++) {
    const [t, O, H, L, X] = mins[k]; if (t <= S.lastMs) continue;
    S.lastMs = t;
    const p = idx.get(bucketOf(t, P.t0)) - 1; if (!(p >= P.bb)) continue;
    const pv = {}; for (const n of Object.keys(E)) { const a = 2 / (+n + 1); pv[n] = a * X + (1 - a) * E[n][p]; }
    const d = X - C[p], aup = a14 * Math.max(d, 0) + (1 - a14) * au[p], adp = a14 * Math.max(-d, 0) + (1 - a14) * ad[p], R = 100 - 100 / (1 + aup / adp);
    const s1 = S1[p] + X, s2 = S2[p] + X * X, sd = Math.sqrt(Math.max(s2 / P.bb - (s1 / P.bb) ** 2, 0)), BU = pv[P.bb] + sd, BL = pv[P.bb] - sd;
    const [f1, f2] = P.fast, [s1n, s2n] = P.slow;
    const aL = Math.min(pv[f1], pv[f2]) > Math.max(pv[s1n], pv[s2n]), aS = Math.max(pv[f1], pv[f2]) < Math.min(pv[s1n], pv[s2n]);
    const fm = (pv[f1] + pv[f2]) / 2, sm = (pv[s1n] + pv[s2n]) / 2, ps = S.pos;
    if (ps) {
      let hit = null;
      if (ps.dr > 0) { if (O <= ps.st) hit = [O, 'SL']; else if (O >= ps.tg) hit = [O, 'TGT']; else if (L <= ps.st) hit = [ps.st, 'SL']; else if (H >= ps.tg) hit = [ps.tg, 'TGT']; }
      else { if (O >= ps.st) hit = [O, 'SL']; else if (O <= ps.tg) hit = [O, 'TGT']; else if (H >= ps.st) hit = [ps.st, 'SL']; else if (L <= ps.tg) hit = [ps.tg, 'TGT']; }
      if (!hit && ((ps.dr > 0 && fm < sm) || (ps.dr < 0 && fm > sm))) hit = [X, 'TRAIL'];
      if (!aL) S.usedL = false; if (!aS) S.usedS = false;
      if (hit) { out.push({ ...ps, xt: t, exit: hit[0], why: hit[1] }); S.pos = null; }
      continue;
    }
    if (!aL) S.usedL = false; if (!aS) S.usedS = false;
    let dr = 0;
    if (aL && X > pv[P.trend] && R > P.rsiHi && !S.usedL) dr = 1; else if (aS && X < pv[P.trend] && R < P.rsiLo && !S.usedS) dr = -1;
    if (dr) { if (dr > 0) S.usedL = true; else S.usedS = true;
      const s0 = dr > 0 ? BL : BU, risk = (X - s0) * dr; if (!(risk > 0)) continue;
      S.pos = { dr, et: t, ep: X, rawEp: X, st: s0, tg: X + dr * P.rr * risk, rsi: r2(R), e200: r2(pv[P.trend]), rolls: 0, gapSum: 0 }; }
  }
  return out;
}
export function money(t, P = NG) {   // ep/exit chalu contract ke bhav mein (roll gap ep mein jud chuka), isliye gross = rolled position ka asli P&L
  const gross = t.dr * (t.exit - t.ep) * P.pv, cost = P.flatCost * (1 + (t.rolls || 0));
  return { gross: r2(gross), cost, net: r2(gross - cost) };
}
export function frontOf(list, day, P = NG) { return list.find((c) => addD(c.exp, -P.rollDays) > day) || null; }   // list: expiry ke hisaab se sorted

// ───────── runner ─────────
const cache = { master: null, mDay: null, hist: new Map() };
async function contracts(P) {
  const today = istDay(Date.now());
  if (cache.master && cache.mDay === today) return cache.master;
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz');
  const M = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
  cache.master = M.filter((x) => x.segment === 'MCX_FO' && x.instrument_type === 'FUT' && x.underlying_symbol === P.sym)
    .map((x) => ({ key: x.instrument_key, sym: x.trading_symbol, exp: istDay(+x.expiry), lot: +x.lot_size })).sort((a, b) => (a.exp < b.exp ? -1 : 1));
  cache.mDay = today; return cache.master;
}
async function minsOf(U, key, from, to, withToday) {
  const enc = encodeURIComponent(key), ck = key + '|' + from + '|' + to;
  if (!cache.hist.has(ck)) { const h = []; for (let x = from; x <= to;) { const y = addD(x, 27) < to ? addD(x, 27) : to;
      h.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc}/minutes/1/${y}/${x}`)).data?.candles || [])); x = addD(y, 1); }
    cache.hist.clear(); cache.hist.set(ck, h); }
  const raw = [...cache.hist.get(ck)];
  if (withToday) { try { raw.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc}/minutes/1`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } }
  const seen = new Set(), now = Date.now();
  return raw.map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4]]).filter((k) => { if (seen.has(k[0]) || !(k[1] > 0) || k[0] + 60e3 > now - 2e3) return false; seen.add(k[0]); return true; })
    .sort((a, b) => a[0] - b[0]);
}
export async function run(P = NG) {
  let { sb } = await import('./sb.js'); const U = await import('./upstox.js');
  const now = Date.now(), today = istDay(now);
  if (process.env.NG_DRY) {   // jaanch: trial 5 din pehle se maan kar poora hisaab, Supabase mein kuch nahi likhta
    P = { ...P, start: addD(today, -5) };
    sb = { select: async () => [], upsert: async (t, rows) => console.log('DRY', t, rows.length, JSON.stringify(rows).slice(0, 700)) };
  }
  const kv = ((await sb.select('lab_kv', `k=eq.${P.kv}&select=v`).catch(() => [])) || [])[0]?.v || {};
  const S = { pos: kv.pos || null, usedL: !!kv.usedL, usedS: !!kv.usedS, lastMs: kv.lastMs || Date.parse(P.start + 'T09:00:00+05:30') - 1, key: kv.key || null };
  if (today < P.start) { await ensureCard(sb, P, null); console.log('trial ' + P.start + ' se'); return; }
  const list = await contracts(P), f = frontOf(list, today, P); if (!f) throw new Error('NATURALGAS front contract nahi mila');
  // roll: khula trade naye contract mein, gap = naya - purana (pichhle band minute par dono ka close)
  if (S.key && S.key !== f.key && S.pos) {
    const old = list.find((c) => c.key === S.key), d0 = addD(today, -5);
    const a = old ? await minsOf(U, old.key, d0, today, true) : [], b = await minsOf(U, f.key, d0, today, true), bm = new Map(b.map((x) => [x[0], x[4]]));
    const both = a.filter((x) => bm.has(x[0]) && x[0] <= S.lastMs).at(-1) || a.filter((x) => bm.has(x[0])).at(-1);
    const gap = both ? bm.get(both[0]) - both[4] : 0;
    S.pos = { ...S.pos, ep: S.pos.ep + gap, st: S.pos.st + gap, tg: S.pos.tg + gap, rolls: (S.pos.rolls || 0) + 1, gapSum: (S.pos.gapSum || 0) + gap };
    console.log('roll', old?.sym, '->', f.sym, 'gap', r2(gap));
  }
  S.key = f.key;
  const mins = (await minsOf(U, f.key, addD(today, -P.histDays), addD(today, -1), true)).filter((k) => istDay(k[0]) <= today);
  if (mins.length < 3000) throw new Error('NATURALGAS 1-min data kam (' + mins.length + ')');
  const closed = step(mins, P, S).filter((t) => istDay(t.et) <= P.end);
  if (S.pos && istDay(S.pos.et) > P.end) S.pos = null;   // trial ke baad nayi entry nahi
  const rows = closed.map((t) => { const m = money(t, P), side = t.dr > 0 ? 'long' : 'short';
    return { key: `${P.id}|${P.sym}|${istDay(t.et)} ${hm(t.et)}`, strategy_id: P.id, symbol: P.sym, entry_at: istDay(t.et), exit_at: istDay(t.xt), entry: r2(t.rawEp), exit: r2(t.exit), qty: P.pv, gross: m.gross, cost: m.cost, net: m.net,
      reason: `${side} · ${f.sym} · entry ${istDay(t.et)} ${hm(t.et)} (1-min close, RSI ${t.rsi}${t.e200 ? `, ${P.trend} EMA ${t.e200}` : ''}) · stop ${r2(t.st)} · target ${r2(t.tg)} · exit ${istDay(t.xt)} ${hm(t.xt)} ${t.why === 'SL' ? 'stop' : t.why === 'TGT' ? 'target' : 'crossover'}${t.rolls ? ` · ${t.rolls} roll (gap ${r2(t.gapSum)})` : ''}`, source: 'paper' }; });
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const o = S.pos, last = mins.at(-1), open = o ? [{ s: P.sym, key: f.key, contract: f.sym, side: o.dr > 0 ? 'long' : 'short', entry: r2(o.rawEp), at: istDay(o.et) + ' ' + hm(o.et), stop: r2(o.st), target: r2(o.tg), last: r2(last[4]), qty: P.pv, ...(o.e200 ? { e200: o.e200, rsi: o.rsi } : {}) }] : [];
  await sb.upsert('lab_kv', [{ k: P.kv, v: { at: new Date().toISOString(), key: S.key, contract: f.sym, pos: S.pos, usedL: S.usedL, usedS: S.usedS, lastMs: S.lastMs, lastMin: istDay(last[0]) + ' ' + hm(last[0]), closedNow: rows.length, open }, updated_at: new Date().toISOString() }], 'k');
  console.log(new Date(now + 19800e3).toISOString().slice(11, 19), f.sym, 'mins', mins.length, 'aakhri', hm(last[0]), 'band', rows.length, 'khule', open.length);
  await ensureCard(sb, P, open);
}
function summary(T) { let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve }; }
async function ensureCard(sb, P, open) {
  const T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now());
  await sb.upsert('lab_strategies', [{ id: P.id, name: NG_NAME, stage: 'paper', frozen_at: P.start,
    hypothesis: 'Video wali EMA strategy, Natural Gas ke liye dheemi EMA (13/15 x 34/40): trend ke saath chhoti EMA badi ke paar ho aur RSI momentum dikhaye to trend chalta hai; kam jeet par bade jeet (1:6).',
    params: { manual: true, rules: NG_RULES, fast: P.fast, slow: P.slow, trend: P.trend, rr: P.rr, rsiHi: P.rsiHi, rsiLo: P.rsiLo, lot: 1, qty: P.pv, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · ${NG_BT.note} · Live niyam har minute turant hai, backtest candle band hone par tha, isliye nateeja alag ho sakta hai.`,
    wf: { n: NG_BT.n, win: NG_BT.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length,
      openList: (open || []).map((o) => ({ s: o.contract || P.sym, key: o.key, side: o.side, entry: o.entry, at: o.at, qty: P.pv, stop: o.stop, target: o.target })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
// live loop: har minute band hone ke ~3 sec baad, 09:01 se 23:56 IST tak; ~340 min par apna agla run dispatch (6 ghante ki job limit).
async function liveLoop() {
  const t0 = Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (;;) {
    const now = Date.now(), m = istMin(now);
    if (m >= 23 * 60 + 57 || m < 8 * 60) break;
    if (now - t0 > 340 * 60e3) { const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN;
      if (repo && tok) { const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ngpaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-ngpaper' }, body: JSON.stringify({ ref: 'main', inputs: { mode: 'live' } }) });
        console.log(r.ok ? 'handoff: naya ngpaper run' : 'handoff fail ' + r.status); if (r.ok) break; } }
    const next = Math.max(9 * 60 + 1, m + 1), at = now - ((m * 60 + new Date(now).getUTCSeconds()) * 1000 + (now % 1000)) + next * 60e3 + 3e3;
    await wait(Math.max(0, at - now));
    try { await run(NG); } catch (e) { console.error(new Date().toISOString(), e.message); if (/401/.test(e.message)) throw e; }
  }
}
// backtest mode (haath se): chalu contract ke saare 1-min par isi "turant" engine ka nateeja (sirf dekhne ke liye, kuch likhta nahi)
async function backtest() {
  const U = await import('./upstox.js'), list = await contracts(NG), today = istDay(Date.now());
  for (const c of list.slice(0, 2)) {
    const mins = await minsOf(U, c.key, '2026-08-01', addD(today, -1), false), S = { pos: null, usedL: false, usedS: false, lastMs: 0 };
    const T = step(mins, NG, S).map((t) => ({ ...t, ...money(t) })), sm = summary(T), cut = Date.parse('2026-12-01T00:00:00+05:30');
    const part = (a) => { const s = summary(a); return `${s.n} trades, net ${s.net}, PF ${s.pf}, DD ${s.ddRs}`; };
    console.log(`BT ${c.sym}: mins ${mins.length} (${mins[0] ? istDay(mins[0][0]) : '-'}..${mins.at(-1) ? istDay(mins.at(-1)[0]) : '-'}) | all ${sm.n} trades, net ${sm.net}, win ${sm.win}%, PF ${sm.pf}, DD ${sm.ddRs} | to 30 Nov: ${part(T.filter((t) => t.et < cut))} | Dec: ${part(T.filter((t) => t.et >= cut))}`);
  }
}
if (process.argv[1]?.split('/').pop() === 'ngpaper.js') {
  const m = process.argv[2]; (m === 'live' ? liveLoop() : m === 'bt' ? backtest() : run()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
