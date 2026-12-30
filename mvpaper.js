// mvpaper.js — PAPER ONLY (Pradeep 21 Dec 2026: "Paper par chalao", 1 mahina trial). Koi order nahi.
// Strategy "Aaj chalenge top 5 · VWAP palat":
//   - 09:30 par /movers (movers.js) ki list ke top 5 F&O stock (sirf 09:15-09:30 tak ka data, wahi jo page subah dikhata hai).
//   - Pehli 15 min (09:15-09:30) green: koi band 5-min candle VWAP ke neeche AUR 09:30 ke bhav ke neeche close -> SHORT. Red: ulta -> LONG.
//   - Signal candle 11:00 tak band honi chahiye. Entry agli 5-min candle ke open par. Ek stock, ek trade.
//   - Stop entry se 1.5% (gap se stop ke paar khula to us candle ka open). Baaki 15:15 par band (15:10 wali candle ka close).
//   - Har trade ~Rs 1 lakh (qty = floor(1,00,000 / entry)). Kharcha costs.js intraday (charges + 5 bps slippage har taraf).
// Backtest (research, edge-research/movers/strat.py, 0.10% kharcha): Dec 2025-Jun 2026 -0.004%/trade (506), Jul-Dec 2026 +0.12%/trade (391).
// Chalna: din band hone ke baad (mvpaper.yml) Upstox se us din ki 5-min candles + roz ki candles; jo din reh gaye (cron late / fail) woh agli
// baar khud bhar jaate hain (START se). Niyam mechanical hain aur sirf us samay tak ka data dekhte hain, isliye din ke baad chalana = live paper.
import { rank } from './movers.js';
import { cost } from './costs.js';

export const MVP = { id: 'mv_vwaprev', start: '2026-12-22', end: '2027-01-22', top: 5, stop: 1.5, cut: 660, exit: 915, cap: 100000 };
export const MVP_NAME = 'Aaj chalenge top 5 · VWAP palat · F&O stocks';
export const MVP_RULES = [
  '09:30 par "Aaj chalenge" list ke top 5 stock.',
  'Pehli 15 min green: 5-min candle VWAP aur 09:30 bhav dono ke neeche band = SHORT. Red: dono ke upar band = LONG.',
  'Signal candle 11:00 tak. Entry agli 5-min candle ke open par. Stop 1.5%. Baaki 15:15 par band.',
  'Har trade ~Rs 1 lakh. Kharcha: charges + 5 bps slippage har taraf. PAPER ONLY, 1 mahina (22 Dec - 22 Jan).'];
const istMin = (t) => { const d = new Date(+t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const r2 = (x) => Math.round(x * 100) / 100;

// 5-min candles [t, o, h, l, c, v] (ek din) -> slots[0..74] (09:15 = 0), null jahan candle nahi
export function slots(c5) {
  const S = Array(75).fill(null);
  for (const k of c5 || []) { const i = (istMin(k[0]) - 555) / 5; if (Number.isInteger(i) && i >= 0 && i < 75 && +k[1] > 0) S[i] = [+k[1], +k[2], +k[3], +k[4], +k[5] || 0]; }
  return S;
}
// ek stock ka din (slots) -> trade ya null. Sirf band candles; signal i par, entry i+1 ka open.
export function simDay(b, P = MVP) {
  if (!b || b[0] == null || b[1] == null || b[2] == null) return null;
  const o = b[0][0], c0 = b[2][3], dr = c0 > o ? 1 : c0 < o ? -1 : 0; if (!dr) return null;
  let pv = 0, vv = 0; const vw = b.map((x) => { if (x) { pv += ((x[1] + x[2] + x[3]) / 3) * x[4]; vv += x[4]; } return vv > 0 ? pv / vv : null; });
  let sig = -1;
  for (let i = 3; i < 74; i++) { const x = b[i]; if (!x) continue; if (555 + 5 * i + 5 > P.cut) break;
    if ((dr === 1 && x[3] < vw[i] && x[3] < c0) || (dr === -1 && x[3] > vw[i] && x[3] > c0)) { sig = i; break; } }
  if (sig < 0) return null;
  let j = sig + 1; while (j < 74 && !b[j]) j++; if (j >= 74) return null;
  const d = -dr, ep = b[j][0], sp = ep * (1 - (d * P.stop) / 100), endI = (P.exit - 555) / 5; // 15:15 = slot 72 -> aakhri candle 71 (15:10-15:15)
  let xp = null, xi = null, why = 'eod';
  for (let k = j; k < endI; k++) { const x = b[k]; if (!x) continue;
    if (d === 1 && x[2] <= sp) { xp = Math.min(x[0], sp); xi = k; why = 'stop'; break; }
    if (d === -1 && x[1] >= sp) { xp = Math.max(x[0], sp); xi = k; why = 'stop'; break; } }
  if (xp == null) { for (let k = endI - 1; k >= j; k--) if (b[k]) { xp = b[k][3]; xi = k; break; } }
  if (xp == null) return null;
  return { side: d === 1 ? 'long' : 'short', d, sigAt: hm(555 + 5 * sig + 5), inAt: hm(555 + 5 * j), outAt: why === 'stop' ? hm(555 + 5 * xi) : hm(P.exit), entry: ep, stop: r2(sp), exit: r2(xp), why, pct: ((xp / ep - 1) * 100 * d) };
}
// trade -> rupees (qty ~Rs 1 lakh, costs.js intraday)
export function money(t, P = MVP) {
  const q = Math.floor(P.cap / t.entry); if (q < 1) return null;
  const gross = (t.exit - t.entry) * t.d * q, c = t.d === 1 ? cost(t.entry, t.exit, q, 'intraday') : cost(t.exit, t.entry, q, 'intraday');
  return { q, gross: r2(gross), cost: r2(c), net: r2(gross - c) };
}
// din d: items [{ s, sec, c5 (us din ki 5-min), dl ([[din,h,l,c]] d se pehle) }] -> { top, trades }
export function dayRun(items, d, P = MVP) {
  const R = rank(items, d, 570), top = R.rows.slice(0, P.top).map((r) => r.s), by = new Map(items.map((x) => [x.s, x])), trades = [];
  for (const s of top) { const t = simDay(slots(by.get(s).c5), P); if (!t) continue; const m = money(t, P); if (m) trades.push({ s, ...t, ...m }); }
  return { top, trades, k: R.k };
}
export function summary(T) { // T: [{ d, net }] din ke kram mein
  let eq = 0, pk = 0, dd = 0, gw = 0, gl = 0; const curve = [];
  for (const t of T) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(Math.round(eq)); if (t.net > 0) gw += t.net; else gl -= t.net; }
  return { n: T.length, net: Math.round(eq), win: T.length ? Math.round((T.filter((t) => t.net > 0).length / T.length) * 1000) / 10 : null, pf: gl > 0 ? r2(gw / gl) : null, ddRs: Math.round(dd), curve };
}

// ───────── runner (GitHub Actions mvpaper.yml): node mvpaper.js ─────────
async function run() {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const kv = (await sb.select('lab_kv', 'select=v&k=eq.mv_paper').catch(() => []))?.[0]?.v || { done: {} };
  const last = today < MVP.end ? today : MVP.end;
  const want = []; for (let d = MVP.start; d <= last; d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) {
    const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w === 0 || w === 6) continue; if (d === today && nowMin < 916) continue; if (!kv.done[d]) want.push(d); }   // 15:15 band ke baad turant (30 Dec)
  console.log('baaki din:', want.join(',') || 'koi nahi');
  // aaj ka din historical endpoint nahi deta: aaj ke liye intraday endpoint (khaali / galti par purana tarika)
  const h5u = (key, d) => d === today ? `https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5` : `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`;
  const h5 = async (key, d) => { let c = []; try { c = (await U.upstoxJson(h5u(key, d))).data?.candles || []; } catch (e) { if (/401/.test(e.message) || d !== today) throw e; }
    if (!c.length && d === today) c = (await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`)).data?.candles || [];
    return c.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => new Date(k[0] + 19800e3).toISOString().slice(0, 10) === d).sort((a, b) => a[0] - b[0]); };
  const dcache = new Map();
  for (const d of want) {
    const items = []; let miss = 0;
    for (const x of uni) {
      try {
        if (!dcache.has(x.s)) dcache.set(x.s, (await U.daily(x.eq, new Date(Date.parse(MVP.start) - 80 * 864e5).toISOString().slice(0, 10), last)).map((k) => [k.d, k.h, k.l, k.c]));
        const c5 = await h5(x.eq, d); if (!c5.length) { miss++; continue; }
        items.push({ s: x.s, c5, dl: dcache.get(x.s).filter((k) => k[0] < d) });
      } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
    }
    if (items.length < 100) { console.log(d, 'chhutti / data nahi (' + items.length + ' stocks)'); if (items.length === 0 && d < today) kv.done[d] = { holiday: true }; continue; }
    const R = dayRun(items, d);
    const rows = R.trades.map((t) => ({ key: `${MVP.id}|${t.s}|${d}`, strategy_id: MVP.id, symbol: t.s, entry_at: d, exit_at: d, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
      reason: `${t.side} · signal ${t.sigAt} · entry ${t.inAt} · ${t.why === 'stop' ? 'stop ' + t.outAt : '15:15 band'}`, source: 'paper' }));
    await ensureCard(sb); if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    kv.done[d] = { top: R.top, n: rows.length, net: Math.round(rows.reduce((a, r) => a + r.net, 0)), miss };
    console.log(d, 'top', R.top.join(','), 'trades', rows.length, 'net', kv.done[d].net);
    await sb.upsert('lab_kv', [{ k: 'mv_paper', v: { ...kv, at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
  }
  await ensureCard(sb, true);
}
export const BT = { n: 897, netBps: 5.1, pf: null, win: 44, note: 'Backtest 5-min (Dec 2025 - Dec 2026, 0.10% kharcha): Dec-Jun 506 trades -0.004%/trade, Jul-Dec 391 trades +0.12%/trade.' };
async function ensureCard(sb, sync = false) {
  const T = sync ? ((await sb.select('lab_trades', `strategy_id=eq.${MVP.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net })) : [];
  const sm = summary(T), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: MVP.id, name: MVP_NAME, stage: 'paper', frozen_at: MVP.start,
    hypothesis: 'Subah sabse zyada chalne wale (Aaj chalenge top 5) stock agar pehli 15 min ki ulti taraf VWAP ke paar band ho, to din bhar usi palat ki taraf chalte hain.',
    params: { manual: true, rules: MVP_RULES, top: MVP.top, stop: MVP.stop, cut: '11:00', exit: '15:15', start: MVP.start, end: MVP.end },
    verdict: `PAPER ONLY · 1 mahina trial ${MVP.start} se ${MVP.end}${today > MVP.end ? ' (KHATAM)' : ''} · discovery engine ke tests paas NAHI kiye (aapke kehne par) · ${BT.note}`,
    wf: { n: BT.n, netBps: BT.netBps, win: BT.win },
    ...(sync ? { paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: 0, curve: sm.curve } } : {}),
    updated_at: new Date().toISOString() }], 'id');
}
if (process.argv[1]?.split('/').pop() === 'mvpaper.js') { run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
