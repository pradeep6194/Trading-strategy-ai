// cfpaper.js — PAPER ONLY (Pradeep 26 Dec 2026: "Paper shuru karo"). Koi order nahi.
// Strategy "Close-fade · raat bhar": aakhri 30 min mein sabse zyada gire F&O stock, close par kharido, agle din open par becho.
//   - Roz F&O universe (flow_universe) ke har stock ke liye: last30 = (15:25 wali 5-min candle ka close / 15:00 wali candle ka open - 1) / ATR20%.
//   - Sabse neeche 5% (~10 stock) = LONG. Entry 15:25 wali candle ka close (din ka aakhri bhav), exit agle trading din 09:15 candle ka open.
//   - Har trade ~Rs 1 lakh notional (qty = floor(1,00,000 / entry)). Kharcha: stock FUTURES charges (STT 0.02% sell, stamp, exchange, SEBI, GST,
//     brokerage Rs 20/order) + 5 bps slippage har taraf = Rs 1 lakh par ~17 bps (research mein 9 bps maana tha; yahan sakht).
// Research (edge-research/costcheck/, cf*.py, cfc.py, rob.py; cash 15-min bars): rule 2022-24 par tay (+40 bps/trade kharche ke baad, 34/34 mahine);
// 2025-26 par ek baar test: 4850 trades, gross +31.6 bps, 9 bps kharche ke baad +22.6 bps, t 6.5, 24/24 mahine plus. 588 tarike aazmaaye.
// Chalna: mvpaper.yml (15:45 IST) — din d ka trade tab likha jaata hai jab agle trading din ki 09:15 candle aa jaye (yaani agle din ki run mein).
// Data galti / corporate action: agar exit/entry ka farak 20% se zyada ho to trade nahi gina jaata (reason ke saath kv mein).
import { slots, summary } from './mvpaper.js';

export const CF = { id: 'cf_fade30', start: '2026-12-28', end: '2027-01-28', q: 0.05, sigI: 69, inI: 74, cap: 100000, slipBps: 5 };
export const CF_NAME = 'Close-fade · aakhri 30 min ke sabse bade girne wale · raat bhar · F&O stocks';
export const CF_RULES = [
  'Roz 15:25 par: har F&O stock ki aakhri 30 min (15:00 se) ki chaal, uske 20 din ke ATR se bhaag.',
  'Sabse zyada gire 5% (~10 stock) LONG, din ke aakhri bhav par.',
  'Agle trading din 09:15 open par band. Koi stop nahi.',
  'Har trade ~Rs 1 lakh. Kharcha: stock futures charges + 5 bps slippage har taraf. PAPER ONLY, 1 mahina (28 Dec - 28 Jan).'];
const r2 = (x) => Math.round(x * 100) / 100;

// futures round trip kharcha (rupees). Buy notional B, sell notional S.
export function futCost(buy, sell, qty, slipBps = CF.slipBps) {
  const B = buy * qty, S = sell * qty, T = B + S, br = Math.min(20, B * 0.0003) + Math.min(20, S * 0.0003), ex = T * 1.73e-5, sebi = T * 1e-6;
  return br + ex + sebi + 0.18 * (br + ex + sebi) + S * 0.0002 + B * 0.00002 + T * slipBps / 1e4;
}
// ATR20 % (din d shamil): dl = [[din,h,l,c]] d se pehle (purane se naye), today = [h,l,c] din d ka
export function atr20(dl, today) {
  const D = [...(dl || []).filter((k) => k[3] > 0), [null, ...today]]; if (D.length < 21) return null;
  let s = 0; for (let i = D.length - 20; i < D.length; i++) { const [, h, l, c] = D[i], pc = D[i - 1][3]; s += (Math.max(h, pc) - Math.min(l, pc)) / c * 100; }
  return s / 20;
}
// ek stock ka din: slots (09:15 = 0, 15:25 = 74) + daily -> { sig, entry, atr } ya null
export function signal(b, dl, P = CF) {
  if (!b || !b[P.inI] || !b[P.sigI]) return null;
  let h = -Infinity, l = Infinity; for (const x of b) if (x) { h = Math.max(h, x[1]); l = Math.min(l, x[2]); }
  const c = b[P.inI][3], a = atr20(dl, [h, l, c]); if (!a || !(c > 0)) return null;
  const pc = dl[dl.length - 1]?.[3]; if (pc > 0 && Math.abs(c / pc - 1) > 0.25) return null;
  return { sig: (c / b[P.sigI][0] - 1) * 100 / a, entry: c, atr: a };
}
// din d ke saare stocks -> sabse neeche q (kam se kam 1)
export function picks(items, P = CF) {
  const S = []; for (const it of items) { const g = signal(slots(it.c5), it.dl, P); if (g) S.push({ s: it.s, ...g }); }
  S.sort((a, b) => a.sig - b.sig); const k = Math.max(1, Math.floor(S.length * P.q));
  return { n: S.length, picks: S.slice(0, k).map((x) => ({ s: x.s, sig: r2(x.sig), entry: x.entry, atr: r2(x.atr) })) };
}
// pick + agle din ka 09:15 open -> trade (rupees) ya null
export function trade(p, exitOpen, P = CF) {
  if (!(exitOpen > 0) || !(p.entry > 0)) return null;
  if (Math.abs(exitOpen / p.entry - 1) > 0.2) return { skip: 'data/corporate action' };
  const q = Math.floor(P.cap / p.entry); if (q < 1) return null;
  const gross = (exitOpen - p.entry) * q, c = futCost(p.entry, exitOpen, q, P.slipBps);
  return { q, entry: p.entry, exit: exitOpen, gross: r2(gross), cost: r2(c), net: r2(gross - c), pct: (exitOpen / p.entry - 1) * 100 };
}

// ───────── runner (GitHub Actions mvpaper.yml): node cfpaper.js ─────────
async function run() {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10), istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
  const nextDay = (d) => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10), wkday = (d) => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w > 0 && w < 6; };
  const now = Date.now(), today = istDay(now), nowMin = istMin(now);
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const kv = (await sb.select('lab_kv', `select=v&k=eq.${CF.id}`).catch(() => []))?.[0]?.v || { done: {} };
  const save = () => sb.upsert('lab_kv', [{ k: CF.id, v: { ...kv, at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
  const last = today < CF.end ? today : CF.end;
  const want = []; for (let d = CF.start; d <= last; d = nextDay(d)) { if (!wkday(d) || kv.done[d]) continue; if (d === today && nowMin < 935) continue; want.push(d); }
  console.log('baaki din:', want.join(',') || 'koi nahi');
  await ensureCard(sb); if (!want.length) { await ensureCard(sb, true); return; }
  const h5 = async (key, d) => { let c = []; const hist = `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`, intra = `https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5`;
    try { c = (await U.upstoxJson(d === today ? intra : hist)).data?.candles || []; } catch (e) { if (/401/.test(e.message) || d !== today) throw e; }
    if (!c.length && d === today) c = (await U.upstoxJson(hist)).data?.candles || [];
    return c.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === d).sort((a, b) => a[0] - b[0]); };
  const dcache = new Map(), by = new Map(uni.map((x) => [x.s, x]));
  for (const d of want) {
    // 1) din d ke picks (pehle se bane hon to wahi)
    let P = kv.pend?.[d];
    if (!P) {
      const items = []; let miss = 0;
      for (const x of uni) {
        try {
          if (!dcache.has(x.s)) dcache.set(x.s, (await U.daily(x.eq, new Date(Date.parse(CF.start) - 60 * 864e5).toISOString().slice(0, 10), last)).map((k) => [k.d, k.h, k.l, k.c]));
          const c5 = await h5(x.eq, d); if (!c5.length) { miss++; continue; }
          items.push({ s: x.s, c5, dl: dcache.get(x.s).filter((k) => k[0] < d) });
        } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
      }
      if (items.length < 100) { console.log(d, 'chhutti / data nahi (' + items.length + ' stocks)'); if (items.length === 0 && d < today) { kv.done[d] = { holiday: true }; await save(); } continue; }
      P = { ...picks(items), miss }; kv.pend = { ...(kv.pend || {}), [d]: P }; await save();
      console.log(d, 'picks', P.picks.map((p) => p.s).join(','));
    }
    // 2) agla trading din ka 09:15 open
    let e = null, opens = null;
    for (let x = nextDay(d); x <= today; x = nextDay(x)) {
      if (!wkday(x)) continue; if (x === today && nowMin < 925) break;
      const o = {}; let got = 0;
      for (const p of P.picks) { try { const c = await h5(by.get(p.s)?.eq, x); const k = c.find((z) => istMin(z[0]) === 555); if (k) { o[p.s] = +k[1]; got++; } } catch (er) { if (/401/.test(er.message)) throw er; } }
      if (got) { e = x; opens = o; break; }
      if (x === today) break; // aaj ka data abhi nahi
    }
    if (!e) { console.log(d, 'exit ka din abhi nahi'); continue; }
    const rows = [], skips = [];
    for (const p of P.picks) {
      const t = trade(p, opens[p.s]); if (!t) { skips.push(p.s + ': open nahi'); continue; } if (t.skip) { skips.push(p.s + ': ' + t.skip); continue; }
      rows.push({ key: `${CF.id}|${p.s}|${d}`, strategy_id: CF.id, symbol: p.s, entry_at: d, exit_at: e, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
        reason: `long · aakhri 30 min ${p.sig} ATR · entry ${d} 15:29 · exit ${e} 09:15 open`, source: 'paper' });
    }
    if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    kv.done[d] = { exit: e, n: rows.length, net: Math.round(rows.reduce((a, r) => a + r.net, 0)), picks: P.picks.map((p) => p.s), skips, nUni: P.n, miss: P.miss };
    if (kv.pend) delete kv.pend[d];
    console.log(d, '->', e, 'trades', rows.length, 'net', kv.done[d].net, skips.length ? 'skip ' + skips.join('; ') : '');
    await save();
  }
  await ensureCard(sb, true);
}
export const CBT = { n: 4850, netBps: 22.6, win: 67.4, note: 'Research (cash 15-min, 9 bps futures kharcha): rule 2022-24 par tay, 2025-26 par ek baar test: 4850 trades, +22.6 bps/trade, t 6.5, 24/24 mahine plus. 588 tarike aazmaaye. 2025-26 is idea family ke liye poori tarah anchhua nahi tha.' };
async function ensureCard(sb, sync = false) {
  const T = sync ? ((await sb.select('lab_trades', `strategy_id=eq.${CF.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net })) : [];
  const sm = summary(T), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: CF.id, name: CF_NAME, stage: 'paper', frozen_at: CF.start,
    hypothesis: 'Jo F&O stock din ke aakhri 30 min mein apne normal se bahut zyada girte hain, woh agle din khulte waqt us gir-awat ka hissa wapas le lete hain.',
    params: { manual: true, rules: CF_RULES, q: CF.q, entry: '15:29 (aakhri bhav)', exit: 'agle din 09:15 open', start: CF.start, end: CF.end },
    verdict: `PAPER ONLY · 1 mahina trial ${CF.start} se ${CF.end}${today > CF.end ? ' (KHATAM)' : ''} · ${CBT.note}`,
    wf: { n: CBT.n, netBps: CBT.netBps, win: CBT.win },
    ...(sync ? { paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: 0, curve: sm.curve } } : {}),
    updated_at: new Date().toISOString() }], 'id');
}
if (process.argv[1]?.split('/').pop() === 'cfpaper.js') { run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
