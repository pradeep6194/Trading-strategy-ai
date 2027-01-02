// cmdpaper.js — PAPER ONLY, koi asli order nahi. Do commodity paper records (2 Jan 2027 Pradeep: "Ye dono paper pr chala do"),
// research: /mnt/project-files/edge-research/commodity/strong (README.md). Kharcha Rs 250 har trade, buy+sell dono (Pradeep 2 Jan).
//
// 1) gold_trend_h1 — MCX GOLD MINI (GOLDM, 100 g, Rs 10 per Rs 1 move), 1-ghante ki EMA 50 / EMA 200, sirf long ya bahar.
//    EMA 50 > EMA 200 -> buy 1 lot; EMA 50 < EMA 200 -> bech kar bahar. 1-ghante candle 09:00 IST se (MCX session).
//    "Sab kuch turant": har band 1-min par chalti ghante wali candle ke saath EMA, cross usi minute par.
//    Raat / kai din hold. Expiry se 5 din pehle agle contract par roll (khula trade gap jod kar), Rs 250 har roll.
//    Backtest (candle band hone par, 2007-2026, spot gold x USD/INR): +Rs 9.6 lakh per lot, 202 trades, jeet 34%, max DD Rs 2.10 lakh.
// 2) crude_lon_us — MCX CRUDEOIL (100 bbl, Rs 100 per Rs 1 move), New York ghadi se:
//    04:00 ET ka bhav vs 08:00 ET ka bhav: upar -> 08:00 ET par buy, neeche -> sell; exit 12:00 ET. Din ke andar, raat hold nahi.
//    IST: US sardi (Nov-Mar) 14:30 / 18:30 / 22:30, US garmi 13:30 / 17:30 / 21:30.
//    Backtest (WTI 1h, Aug 2024-Dec 2026, Rs 250): +Rs 3.54 lakh, 590 trades, jeet 52%, max DD Rs 1.39 lakh; time 1 ghanta khiskane par ghata.
// Haal: lab_kv cmd_paper_<id>.
import zlib from 'node:zlib';
export const GOLD = { id: 'gold_trend_h1', kv: 'cmd_paper_gold_trend_h1', kind: 'trend', sym: 'GOLDM', alt: ['GOLDM', 'GOLDMINI'], start: '2027-01-04', end: '2027-03-31',
  pv: 10, flatCost: 250, fast: 50, slow: 200, t0: 540, bar: 60, rollDays: 5, histDays: 42 };
export const CRUDE = { id: 'crude_lon_us', kv: 'cmd_paper_crude_lon_us', kind: 'session', sym: 'CRUDEOIL', alt: ['CRUDEOIL'], start: '2027-01-04', end: '2027-03-31',
  pv: 100, flatCost: 250, etA: 4 * 60, etB: 8 * 60, etX: 12 * 60, rollDays: 3, histDays: 3 };
export const META = {
  gold_trend_h1: { name: 'Gold trend · EMA 50 / 200 (1-ghanta) · Gold Mini (MCX) · sirf long ya bahar',
    rules: ['1-ghante ki candle (09:00 IST se). EMA 50, EMA 200 ke upar -> 1 lot Gold Mini buy. EMA 50, EMA 200 ke neeche -> bech kar bahar. Short kabhi nahi.',
      'Har minute turant: chalti ghante wali candle ke bhav se EMA, cross usi minute par.',
      'Trade raat bhar / kai din hold. Expiry se 5 din pehle agle contract par roll (+Rs 250).',
      '1 lot Gold Mini (100 g), kharcha Rs 250 har trade (buy + sell). PAPER ONLY, 4 Jan 2027 se 31 Mar 2027.'],
    hyp: 'Gold rupee mein lambe daur mein badhta hai; EMA 50/200 trend mein saath rehta hai aur bade girne se bahar rakhta hai.',
    bt: { n: 202, win: 34, note: 'Backtest (ghanta band hone par) 2007-2026, spot gold x USD/INR, 1 lot Gold Mini, Rs 250: +Rs 9.6 lakh, 202 trades, jeet 34%, max DD Rs 2.10 lakh. 2007-16 +Rs 1.2 lakh, 2017-26 +Rs 8.4 lakh. Sirf hold karne par +Rs 12.1 lakh, DD Rs 5.72 lakh.' } },
  crude_lon_us: { name: 'Crude London→US · 04:00→08:00 ET disha, 08:00-12:00 ET hold · Crude (MCX) · long + short',
    rules: ['New York ghadi: 04:00 ET se 08:00 ET tak crude upar gaya to 08:00 ET par buy, neeche gaya to sell. Exit 12:00 ET.',
      'IST mein: US sardi (Nov-Mar) 14:30 / 18:30 / 22:30; US garmi 13:30 / 17:30 / 21:30. Roz ek trade, raat hold nahi.',
      '1 lot Crude (100 barrel), kharcha Rs 250 har trade. PAPER ONLY, 4 Jan 2027 se 31 Mar 2027.'],
    hyp: 'London subah ka crude ka rukh US session mein aage chalta hai (intraday momentum).',
    bt: { n: 590, win: 52, note: 'Backtest WTI 1h Aug 2024-Dec 2026 x USD/INR, 1 lot, Rs 250: +Rs 3.54 lakh, 590 trades, jeet 52%, max DD Rs 1.39 lakh, lagatar 11 ghate. Pehla aadha +Rs 88k, doosra +Rs 2.66 lakh. Time 1 ghanta khiskane par ghate mein; Brent par ~0. MCX crude Oct-Dec 2026: 57 trades +Rs 2.16 lakh.' } },
};

const r2 = (x) => Math.round(x * 100) / 100;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (ms) => { const m = istMin(ms); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const addD = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const ETF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
// New York date + minute of day for a UTC ms
export function etOf(ms) { const p = Object.fromEntries(ETF.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { d: `${p.year}-${p.month}-${p.day}`, m: +p.hour * 60 + +p.minute }; }

// ── gold: hourly buckets from t0 IST, EMA fast/slow, per-minute provisional ──
const bucketOf = (ms, t0, bar) => Date.parse(istDay(ms) + 'T00:00:00+05:30') + (t0 + Math.floor((istMin(ms) - t0) / bar) * bar) * 60e3;
export function agg(mins, t0, bar) { const out = []; let cur = null;
  for (const b of mins) { const st = bucketOf(b[0], t0, bar); if (!cur || cur[0] !== st) { cur = [st, b[1], b[2], b[3], b[4]]; out.push(cur); } else { cur[2] = Math.max(cur[2], b[2]); cur[3] = Math.min(cur[3], b[3]); cur[4] = b[4]; } }
  return out; }
function ema(c, n) { const a = 2 / (n + 1), e = new Array(c.length); e[0] = c[0]; for (let i = 1; i < c.length; i++) e[i] = a * c[i] + (1 - a) * e[i - 1]; return e; }
// mins [[ms,o,h,l,c]] sorted; S {pos, lastMs}. Lautata band trades [{dr, et, xt, ep, exit, rawEp, rolls, gapSum, why}]
export function stepTrend(mins, P, S) {
  const B = agg(mins, P.t0, P.bar), C = B.map((b) => b[4]), Ef = ema(C, P.fast), Es = ema(C, P.slow), idx = new Map(B.map((b, i) => [b[0], i])), out = [];
  const af = 2 / (P.fast + 1), as = 2 / (P.slow + 1);
  for (const [t, , , , X] of mins) {
    if (t <= S.lastMs) continue; S.lastMs = t;
    const p = idx.get(bucketOf(t, P.t0, P.bar)) - 1; if (!(p >= P.slow)) continue;   // kam se kam 200 band ghante ke baad
    const f = af * X + (1 - af) * Ef[p], s = as * X + (1 - as) * Es[p];
    if (S.pos && f < s) { out.push({ ...S.pos, xt: t, exit: X, why: 'cross' }); S.pos = null; }
    else if (!S.pos && f > s) S.pos = { dr: 1, et: t, ep: X, rawEp: X, rolls: 0, gapSum: 0, f: r2(f), s: r2(s) };
  }
  return out;
}
// ── crude: fixed New York times; entry at first minute >= etB, exit first minute >= etX, same ET day ──
export function stepSession(mins, P, S) {
  const out = [];
  for (const [t, O, , , X] of mins) {
    if (t <= S.lastMs) continue; S.lastMs = t;
    const e = etOf(t);
    if (S.pos && (e.d !== S.pos.etd || e.m >= P.etX)) { out.push({ ...S.pos, xt: t, exit: O, why: e.d === S.pos.etd ? 'time' : 'daybreak' }); S.pos = null; }
    if (S.refDay !== e.d) { S.refDay = e.d; S.ref = null; S.done = false; }
    if (S.ref == null && e.m >= P.etA && e.m < P.etB) S.ref = O;            // 04:00 ET (ya uske baad pehla minute) ka bhav
    if (!S.pos && !S.done && S.ref != null && e.m >= P.etB && e.m < P.etX) {
      S.done = true; const dr = O > S.ref ? 1 : O < S.ref ? -1 : 0;
      if (dr) S.pos = { dr, et: t, ep: O, rawEp: O, ref: r2(S.ref), etd: e.d, rolls: 0, gapSum: 0 };
    }
  }
  return out;
}
export function money(t, P) { const gross = t.dr * (t.exit - t.ep) * P.pv, cost = P.flatCost * (1 + (t.rolls || 0)); return { gross: r2(gross), cost, net: r2(gross - cost) }; }
export function frontOf(list, day, P) { return list.find((c) => addD(c.exp, -P.rollDays) > day) || null; }

// ───────── runner ─────────
const cache = { master: null, mDay: null, hist: new Map() };
async function masterAll() {
  const today = istDay(Date.now()); if (cache.master && cache.mDay === today) return cache.master;
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz');
  cache.master = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString()).filter((x) => x.segment === 'MCX_FO' && x.instrument_type === 'FUT');
  cache.mDay = today; return cache.master;
}
async function contracts(P) {
  const M = await masterAll();
  for (const s of P.alt) { const L = M.filter((x) => x.underlying_symbol === s).map((x) => ({ key: x.instrument_key, sym: x.trading_symbol, exp: istDay(+x.expiry), lot: +x.lot_size })).sort((a, b) => (a.exp < b.exp ? -1 : 1));
    if (L.length) return L; }
  throw new Error(P.sym + ': MCX master mein contract nahi mila (' + P.alt.join('/') + ')');
}
async function minsOf(U, key, from, to, withToday) {
  const enc = encodeURIComponent(key), ck = key + '|' + from + '|' + to;
  if (!cache.hist.has(ck)) { const h = []; for (let x = from; x <= to;) { const y = addD(x, 27) < to ? addD(x, 27) : to;
      h.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc}/minutes/1/${y}/${x}`)).data?.candles || [])); x = addD(y, 1); }
    for (const k of [...cache.hist.keys()]) if (k.startsWith(key + '|')) cache.hist.delete(k); cache.hist.set(ck, h); }
  const raw = [...cache.hist.get(ck)];
  if (withToday) { try { raw.push(...((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/intraday/${enc}/minutes/1`)).data?.candles || [])); } catch (e) { if (/401/.test(e.message)) throw e; } }
  const seen = new Set(), now = Date.now();
  return raw.map((k) => [Date.parse(k[0]), +k[1], +k[2], +k[3], +k[4]]).filter((k) => { if (seen.has(k[0]) || !(k[1] > 0) || k[0] + 60e3 > now - 2e3) return false; seen.add(k[0]); return true; })
    .sort((a, b) => a[0] - b[0]);
}
export async function run(P, sbIn) {
  let sb = sbIn || (await import('./sb.js')).sb; const U = await import('./upstox.js');
  const now = Date.now(), today = istDay(now), dry = !!process.env.CMD_DRY;
  if (dry) { P = { ...P, start: addD(today, -7) }; sb = { select: async () => [], upsert: async (t, rows) => console.log('DRY', P.id, t, rows.length, JSON.stringify(rows).slice(0, 900)) }; }
  const kv = ((await sb.select('lab_kv', `k=eq.${P.kv}&select=v`).catch(() => [])) || [])[0]?.v || {};
  const S = { pos: kv.pos || null, lastMs: kv.lastMs || Date.parse(P.start + 'T09:00:00+05:30') - 1, key: kv.key || null, refDay: kv.refDay || null, ref: kv.ref ?? null, done: !!kv.done };
  if (today < P.start) { await ensureCard(sb, P, []); console.log(P.id, 'trial ' + P.start + ' se'); return; }
  const list = await contracts(P), f = frontOf(list, today, P); if (!f) throw new Error(P.sym + ' front contract nahi mila');
  if (S.key && S.key !== f.key && S.pos) {   // roll: khula trade naye contract mein, gap jod kar
    const old = list.find((c) => c.key === S.key), d0 = addD(today, -5);
    const a = old ? await minsOf(U, old.key, d0, today, true) : [], b = await minsOf(U, f.key, d0, today, true), bm = new Map(b.map((x) => [x[0], x[4]]));
    const both = a.filter((x) => bm.has(x[0]) && x[0] <= S.lastMs).at(-1) || a.filter((x) => bm.has(x[0])).at(-1);
    const gap = both ? bm.get(both[0]) - both[4] : 0;
    S.pos = { ...S.pos, ep: S.pos.ep + gap, rolls: (S.pos.rolls || 0) + 1, gapSum: (S.pos.gapSum || 0) + gap };
    console.log(P.id, 'roll', old?.sym, '->', f.sym, 'gap', r2(gap));
  }
  S.key = f.key;
  const mins = (await minsOf(U, f.key, addD(today, -P.histDays), addD(today, -1), true)).filter((k) => istDay(k[0]) <= today);
  if (mins.length < (P.kind === 'trend' ? 8000 : 300)) throw new Error(P.sym + ' 1-min data kam (' + mins.length + ')');
  const closed = (P.kind === 'trend' ? stepTrend : stepSession)(mins, P, S).filter((t) => istDay(t.et) <= P.end);
  if (S.pos && istDay(S.pos.et) > P.end) S.pos = null;
  const rows = closed.map((t) => { const m = money(t, P), side = t.dr > 0 ? 'long' : 'short';
    const why = P.kind === 'trend' ? `entry ${istDay(t.et)} ${hm(t.et)} (EMA${P.fast} ${t.f} > EMA${P.slow} ${t.s}) · exit ${istDay(t.xt)} ${hm(t.xt)} EMA${P.fast} neeche`
      : `04:00 ET bhav ${t.ref} · entry ${istDay(t.et)} ${hm(t.et)} IST (08:00 ET) · exit ${istDay(t.xt)} ${hm(t.xt)} IST (12:00 ET)`;
    return { key: `${P.id}|${P.sym}|${istDay(t.et)} ${hm(t.et)}`, strategy_id: P.id, symbol: P.sym, entry_at: istDay(t.et), exit_at: istDay(t.xt), entry: r2(t.rawEp), exit: r2(t.exit), qty: P.pv,
      gross: m.gross, cost: m.cost, net: m.net, reason: `${side} · ${f.sym} · ${why}${t.rolls ? ` · ${t.rolls} roll (gap ${r2(t.gapSum)})` : ''}`, source: 'paper' }; });
  if (rows.length) await sb.upsert('lab_trades', rows, 'key');
  const o = S.pos, last = mins.at(-1);
  const open = o ? [{ s: P.sym, key: f.key, contract: f.sym, side: o.dr > 0 ? 'long' : 'short', entry: r2(o.rawEp), at: istDay(o.et) + ' ' + hm(o.et), last: r2(last[4]), qty: P.pv }] : [];
  await sb.upsert('lab_kv', [{ k: P.kv, v: { at: new Date().toISOString(), key: S.key, contract: f.sym, pos: S.pos, lastMs: S.lastMs, refDay: S.refDay, ref: S.ref, done: S.done,
    lastMin: istDay(last[0]) + ' ' + hm(last[0]), closedNow: rows.length, open }, updated_at: new Date().toISOString() }], 'k');
  console.log(new Date(now + 19800e3).toISOString().slice(11, 19), P.id, f.sym, 'mins', mins.length, 'aakhri', hm(last[0]), 'band', rows.length, 'khule', open.length);
  await ensureCard(sb, P, open);
}
function summary(T) { let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve }; }
async function ensureCard(sb, P, open) {
  const M = META[P.id], T = ((await sb.select('lab_trades', `strategy_id=eq.${P.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net }));
  const sm = summary(T), today = istDay(Date.now());
  await sb.upsert('lab_strategies', [{ id: P.id, name: M.name, stage: 'paper', frozen_at: P.start, hypothesis: M.hyp,
    params: { manual: true, rules: M.rules, lot: 1, qty: P.pv, cost: P.flatCost, start: P.start, end: P.end, open: open || [] },
    verdict: `PAPER ONLY · trial ${P.start} se ${P.end}${today > P.end ? ' (nayi entry band)' : ''} · ${M.bt.note} · Live niyam har minute turant hai, backtest candle band hone par tha, isliye nateeja alag ho sakta hai.`,
    wf: { n: M.bt.n, win: M.bt.win },
    paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: (open || []).length,
      openList: (open || []).map((o) => ({ s: o.contract || P.sym, key: o.key, side: o.side, entry: o.entry, at: o.at, qty: P.pv })), curve: sm.curve },
    updated_at: new Date().toISOString() }], 'id');
}
// live loop: har minute band hone ke ~5 sec baad, 09:01 se 23:56 IST; ~340 min par agla run dispatch (6 ghante ki job limit)
async function liveLoop() {
  const t0 = Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (;;) {
    const now = Date.now(), m = istMin(now);
    if (m >= 23 * 60 + 57 || m < 8 * 60) break;
    if (now - t0 > 340 * 60e3) { const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GH_TOKEN;
      if (repo && tok) { const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/cmdpaper.yml/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trading-lab-cmdpaper' }, body: JSON.stringify({ ref: 'main', inputs: { mode: 'live' } }) });
        console.log(r.ok ? 'handoff: naya cmdpaper run' : 'handoff fail ' + r.status); if (r.ok) break; } }
    const next = Math.max(9 * 60 + 1, m + 1), at = now - ((m * 60 + new Date(now).getUTCSeconds()) * 1000 + (now % 1000)) + next * 60e3 + 5e3;
    await wait(Math.max(0, at - now));
    for (const P of [GOLD, CRUDE]) { try { await run(P); } catch (e) { console.error(new Date().toISOString(), P.id, e.message); if (/401/.test(e.message)) throw e; } }
  }
}
async function backtest() {   // haath se: chalu contract ke saare 1-min par isi engine ka nateeja (kuch likhta nahi)
  const U = await import('./upstox.js'), today = istDay(Date.now());
  for (const P of [GOLD, CRUDE]) { const list = await contracts(P);
    for (const c of list.slice(0, 2)) { const mins = await minsOf(U, c.key, '2026-07-01', addD(today, -1), false), S = { pos: null, lastMs: 0 };
      const T = (P.kind === 'trend' ? stepTrend : stepSession)(mins, P, S).map((t) => ({ ...t, ...money(t, P) })), sm = summary(T);
      console.log(`BT ${P.id} ${c.sym}: mins ${mins.length} (${mins[0] ? istDay(mins[0][0]) : '-'}..${mins.at(-1) ? istDay(mins.at(-1)[0]) : '-'}) | ${sm.n} trades, net ${sm.net}, win ${sm.win}%, PF ${sm.pf}, DD ${sm.ddRs}`); } }
}
if (process.argv[1]?.split('/').pop() === 'cmdpaper.js') {
  const m = process.argv[2]; (m === 'live' ? liveLoop() : m === 'bt' ? backtest() : run(GOLD).then(() => run(CRUDE))).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
