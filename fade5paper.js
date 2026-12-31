// fade5paper.js — PAPER ONLY (Pradeep 25 Dec 2026: "Paper par chalao", 1 mahina trial). Koi order nahi.
// Strategy "Aaj chalenge top 20 · 5 din ki badi chaal ka ulta":
//   - 09:30 par /movers (movers.js) list ke top 20 F&O stock.
//   - Unme se jo pichhle 5 din (kal ke close vs 6 din pehle ka close) mein 8.71%+ chale: ulti taraf. Upar gaya = SHORT, neeche = LONG.
//   - Entry 09:30 wali 5-min candle ke open par, exit 15:15 (15:10 wali candle ka close). Koi stop nahi (backtest jaisa).
//   - Har trade ~Rs 1 lakh (qty = floor(1,00,000 / entry)). Kharcha costs.js intraday (charges + 5 bps slippage har taraf).
// Backtest (edge-research/movers/dirsig.py, dirsig2.py; 15-min bars, 0.12% kharcha): 2023-24 +0.112%/trade (3073), 2025-26 +0.077%/trade (2047, t 1.36, pakka nahi).
// 52 tarike aazmaaye gaye the; yeh akela kamzor ummeedwar tha. VWAP palat trial (mvpaper.js) alag hai, chhua nahi.
import { rank } from './movers.js';
import { slots, money, summary } from './mvpaper.js';

export const FP = { id: 'mv_fade5', start: '2026-12-26', end: '2027-01-26', top: 20, thr: 8.71, inI: 3, outI: 71, cap: 100000 };
export const FP_NAME = 'Aaj chalenge top 20 · 5 din ki badi chaal ka ulta · F&O stocks';
export const FP_RULES = [
  '09:30 par "Aaj chalenge" list ke top 20 stock.',
  'Jo pichhle 5 din mein 8.71% ya zyada chale: upar gaya = SHORT, neeche gaya = LONG.',
  'Entry 09:30 par, band 15:15 par. Koi stop nahi.',
  'Har trade ~Rs 1 lakh. Kharcha: charges + 5 bps slippage har taraf. PAPER ONLY, 1 mahina (26 Dec - 26 Jan).'];
const r2 = (x) => Math.round(x * 100) / 100;
// dl: [[din,h,l,c]] d se pehle -> 5 din ki chaal % (kal ka close vs 6 trading din pehle ka close)
export function ret5(dl, d) {
  const D = (dl || []).filter((k) => k[0] < d && k[3] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)); if (D.length < 6) return null;
  return (D[D.length - 1][3] / D[D.length - 6][3] - 1) * 100;
}
// ek stock: slots + ret5 -> trade ya null
export function simFade(b, r5, P = FP) {
  if (r5 == null || Math.abs(r5) < P.thr || !b) return null;
  const x = b[P.inI]; if (!x) return null;
  let xi = null; for (let k = P.outI; k > P.inI; k--) if (b[k]) { xi = k; break; } if (xi == null) return null;
  const d = r5 > 0 ? -1 : 1, ep = x[0], xp = b[xi][3];
  return { side: d === 1 ? 'long' : 'short', d, r5: r2(r5), inAt: '09:30', outAt: '15:15', entry: ep, exit: r2(xp), pct: (xp / ep - 1) * 100 * d };
}
export function dayFade(items, d, P = FP) {
  const R = rank(items, d, 570), top = R.rows.slice(0, P.top).map((r) => r.s), by = new Map(items.map((x) => [x.s, x])), trades = [];
  for (const s of top) { const it = by.get(s); const t = simFade(slots(it.c5), ret5(it.dl, d), P); if (!t) continue; const m = money(t, P); if (m) trades.push({ s, ...t, ...m }); }
  return { top, trades, k: R.k };
}

// 30 Dec 2026 (Pradeep "Sab kuch turant"): 09:30 entry turant dikhe -> entry mode (paperlive.js 09:31 / 09:36 par): aaj ke picks + entry bhav, card par khuli position.
// Exit 15:15 par: paperlive 15:16 par normal run chalata hai (din ka hisaab wahi purana).
export function liveEntries(items, d, P = FP) {
  const R = rank(items, d, 570), top = R.rows.slice(0, P.top).map((r) => r.s), by = new Map(items.map((x) => [x.s, x])), pos = [];
  for (const s of top) { const it = by.get(s), r5 = ret5(it.dl, d), x = slots(it.c5)[P.inI]; if (r5 == null || Math.abs(r5) < P.thr || !x) continue;
    pos.push({ s, side: r5 > 0 ? 'short' : 'long', r5: r2(r5), entry: x[0], at: '09:30' }); }
  return { top, pos };
}
// ───────── runner (GitHub Actions mvpaper.yml, mvpaper.js ke baad): node fade5paper.js ─────────
async function run(entryMode = false) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10), istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const kv = (await sb.select('lab_kv', 'select=v&k=eq.mv_fade5').catch(() => []))?.[0]?.v || { done: {} };
  const last = today < FP.end ? today : FP.end;
  const want = []; for (let d = FP.start; d <= last; d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) {
    const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w === 0 || w === 6) continue; if (d === today && nowMin < 916) continue; if (!kv.done[d]) want.push(d); }   // 15:15 band candle ke baad turant (30 Dec)
  if (entryMode) { if (want.length || kv.done[today] || nowMin < 571) { console.log('entry mode: abhi nahi'); return; } want.push(today); }
  console.log('baaki din:', want.join(',') || 'koi nahi');
  await ensureCard(sb, false, kv); if (!want.length) { await ensureCard(sb, true, kv); return; }
  const hist = (key, d) => `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`;
  const h5 = async (key, d) => { let c = []; const intra = `https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5`;
    try { c = (await U.upstoxJson(d === today ? intra : hist(key, d))).data?.candles || []; } catch (e) { if (/401/.test(e.message) || d !== today) throw e; }
    if (!c.length && d === today) c = (await U.upstoxJson(hist(key, d))).data?.candles || [];
    return c.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === d).sort((a, b) => a[0] - b[0]); };
  const dcache = new Map();
  for (const d of want) {
    const items = []; let miss = 0;
    for (const x of uni) {
      try {
        if (!dcache.has(x.s)) dcache.set(x.s, (await U.daily(x.eq, new Date(Date.parse(FP.start) - 80 * 864e5).toISOString().slice(0, 10), last)).map((k) => [k.d, k.h, k.l, k.c]));
        const c5 = await h5(x.eq, d); if (!c5.length) { miss++; continue; }
        items.push({ s: x.s, c5, dl: dcache.get(x.s).filter((k) => k[0] < d) });
      } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
    }
    if (items.length < 100) { console.log(d, 'chhutti / data nahi (' + items.length + ' stocks)'); if (items.length === 0 && d < today) kv.done[d] = { holiday: true }; continue; }
    if (entryMode) { const L = liveEntries(items, d); kv.live = { d, ...L, at: new Date().toISOString() };
      await sb.upsert('lab_kv', [{ k: 'mv_fade5', v: { ...kv, at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
      console.log(d, 'entry', L.pos.map((p) => p.s + ' ' + p.side + ' @' + p.entry).join(', ') || '-'); await ensureCard(sb, true, kv); return; }
    const R = dayFade(items, d);
    // selective filter (intra.js selpaper) ke liye 09:30 ka context: breadth (09:25 candle close > kal ka close) aur Nifty. Purane trial par koi asar nahi.
    let ctx = null; try { const pc = (it) => it.dl[it.dl.length - 1]?.[3], c925 = (it) => it.c5.find((k) => istMin(k[0]) === 565)?.[4];
      const ok = items.filter((it) => pc(it) > 0 && c925(it) > 0), up = ok.filter((it) => c925(it) > pc(it)).length;
      const n5 = await h5('NSE_INDEX|Nifty 50', d), nd = (await U.daily('NSE_INDEX|Nifty 50', new Date(Date.parse(d) - 12 * 864e5).toISOString().slice(0, 10), d)).filter((k) => k.d < d);
      ctx = { up, n0: ok.length, ni: n5.find((k) => istMin(k[0]) === 565)?.[4] ?? null, np: nd[nd.length - 1]?.c ?? null }; } catch (e) { console.log('ctx nahi:', e.message); }
    const rows = R.trades.map((t) => ({ key: `${FP.id}|${t.s}|${d}`, strategy_id: FP.id, symbol: t.s, entry_at: d, exit_at: d, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
      reason: `${t.side} · 5 din ${t.r5 > 0 ? '+' : ''}${t.r5}% · entry 09:30 · 15:15 band`, source: 'paper' }));
    if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    kv.done[d] = { top: R.top, n: rows.length, net: Math.round(rows.reduce((a, r) => a + r.net, 0)), miss, ctx }; if (kv.live?.d === d) delete kv.live;
    console.log(d, 'trades', rows.length, 'net', kv.done[d].net);
    await sb.upsert('lab_kv', [{ k: 'mv_fade5', v: { ...kv, at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
  }
  await ensureCard(sb, true, kv);
}
export const FBT = { n: 2047, netBps: 7.7, win: 53.7, note: 'Backtest 15-min (0.12% kharcha): 2023-24 3073 trades +0.112%/trade, 2025-26 2047 trades +0.077%/trade (pakka nahi; 2026 pehli chhamahi minus).' };
async function ensureCard(sb, sync = false, kv = null) {
  const T = sync ? ((await sb.select('lab_trades', `strategy_id=eq.${FP.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net })) : [];
  const sm = summary(T), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: FP.id, name: FP_NAME, stage: 'paper', frozen_at: FP.start,
    hypothesis: 'Subah sabse zyada chalne wale (Aaj chalenge top 20) jo stock pichhle 5 din mein bahut chal chuke hain, woh din bhar thoda palat-te hain.',
    params: { manual: true, rules: FP_RULES, top: FP.top, thr: FP.thr, entry: '09:30', exit: '15:15', start: FP.start, end: FP.end },
    verdict: `PAPER ONLY · 1 mahina trial ${FP.start} se ${FP.end}${today > FP.end ? ' (KHATAM)' : ''} · discovery engine ke tests paas NAHI kiye (aapke kehne par) · ${FBT.note}`,
    wf: { n: FBT.n, netBps: FBT.netBps, win: FBT.win },
    ...(sync ? { paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: kv?.live?.d === today ? kv.live.pos.length : 0, openList: kv?.live?.d === today ? kv.live.pos.map((o) => ({ s: o.s, side: o.side, entry: o.entry, at: today + ' ' + o.at, qty: Math.floor(FP.cap / o.entry) })) : [], ...(kv?.live?.d === today ? { live: kv.live.pos } : {}), curve: sm.curve } } : {}),
    updated_at: new Date().toISOString() }], 'id');
}
if (process.argv[1]?.split('/').pop() === 'fade5paper.js') { run(process.argv[2] === 'entry').then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
