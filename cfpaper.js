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
import { readFileSync } from 'fs';
// stock -> sector (241 F&O stocks; jo list mein nahi unpar sector had nahi)
export const SECTOR = JSON.parse(readFileSync(new URL('./cfsector.json', import.meta.url), 'utf8'));

// 27 Dec (Pradeep "Haan, badal do"): 10 stock wale dono records % gir-awat se rank + ek sector se max 2 stock. Trial shuru hone se pehle badla.
// Research (Rs 1 lakh, ~17 bps, 9:15 exit): 2022-24 +372/trade (ATR rank +317), 2025-26 +179 (+142), pichhle 100 din +1,78,896 (+1,39,610).
export const CF = { id: 'cf_fade30', start: '2026-12-28', end: '2027-01-28', q: 0.05, sigI: 69, inI: 74, cap: 100000, slipBps: 5, mode: 'raw', secMax: 2 };
export const CF_NAME = 'Close-fade · 10 stock · % rank · sector max 2 · raat bhar · F&O stocks';
// Roz sirf 1 trade (Pradeep 26 Dec "Haan, ye bhi jodo"): aakhri 30 min mein % mein sabse zyada gira EK stock (ranking 2022-24 par chuni:
// % gir-awat +496/trade vs ATR wali +436). 2025-26: +256/trade (Rs 1 lakh, ~17 bps), 65% din plus, 22/24 mahine; lagatar ghaata 8 din tak.
export const CF1 = { ...CF, id: 'cf_fade30_one', k: 1, mode: 'raw', secMax: 0 };
// Teesra record (Pradeep 27 Dec "Haan, bana do"): 10 stock, PDC shart (din ka high kal ke close ke upar gaya ho) + agle din 09:45 exit (09:40 candle ka close).
// Research (Rs 1 lakh, ~17 bps): 2022-24 +237/trade, 2025-26 +43/trade (kamzor), pichhle 100 din +2,29,774. Haal ka pattern aage chalta hai ya nahi, ye dekhne ke liye.
// 27 Dec (Pradeep "gap doun pr 9:15 wale exit ko jod do"): gap-down khule to 09:15 open par, gap-up/barabar to 09:40 (09:35 candle ka close). Trial shuru hone se pehle badla.
export const CF2 = { ...CF, id: 'cf_fade30_pdc945', pdc: true, exitMin: 575, exitPx: 'close', gapDownOpen: true };
export const CF2_NAME = 'Close-fade · 10 stock · % rank · sector max 2 · PDC · gap-down 09:15 / gap-up 09:40 exit';
// DAX rule (27 Dec, Pradeep "Haan, likho"): SIRF LIKHA JATA HAI, trades nahi badalte. Din d par 10:00 UTC (3:30 IST) tak DAX ki 24 ghante ki
// chaal; -0.94% ya kam ho to rule kehta 'skip'. Research (Yahoo hourly, 2025 par chuna): 2026 gira daur -6.49L -> -3.68L, 10 achhe din wahi.
export const DAX_TH = -0.94;
export function daxChange(J, d) {
  const r = J?.chart?.result?.[0]; const ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [];
  const t = Date.parse(d + 'T10:00:00Z'), lastBefore = (lim) => { let v = null, at = 0; for (let i = 0; i < ts.length; i++) if (ts[i] * 1000 < lim && cl[i] != null) { v = cl[i]; at = ts[i] * 1000; } return { v, at }; };
  const a = lastBefore(t), b = lastBefore(t - 864e5);
  if (!a.v || !b.v || a.at <= t - 20 * 3600e3) return null;
  return Math.round((a.v / b.v - 1) * 10000) / 100;
}
let DAXJ;
async function daxFor(d) {
  try { if (DAXJ === undefined) DAXJ = await (await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5EGDAXI?range=1mo&interval=60m', { headers: { 'User-Agent': 'Mozilla/5.0' } })).json(); }
  catch (e) { DAXJ = null; console.log('DAX data nahi mila:', e.message); }
  const v = daxChange(DAXJ, d); return { dax: v, daxSkip: v == null ? null : v <= DAX_TH };
}
// agle din ki candles + entry -> exit { px, at }
export function exitPrice(c, entry, P, istMin) {
  const o = c.find((z) => istMin(z[0]) === 555); if (!o) return null;
  if (!P.exitMin) return { px: +o[1], at: '09:15 open' };
  if (P.gapDownOpen && +o[1] < entry) return { px: +o[1], at: '09:15 open (gap-down)' };
  const k = c.find((z) => istMin(z[0]) === P.exitMin); if (!k) return null;
  return { px: P.exitPx === 'close' ? +k[4] : +k[1], at: P.exitMin === 575 ? '09:40' : '09:45' };
}
export const CF1_NAME = 'Close-fade · roz 1 trade · aakhri 30 min mein sabse zyada gira stock · raat bhar';
export const CF_RULES = [
  'Roz 15:25 par: har F&O stock ki aakhri 30 min (15:00 se) ki % chaal.',
  'Sabse zyada % gire 5% (~10 stock) LONG, ek sector se max 2 stock, din ke aakhri bhav par.',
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
  const mv = (c / b[P.sigI][0] - 1) * 100;
  return { sig: P.mode === 'raw' ? mv : mv / a, entry: c, atr: a, pdcOk: pc > 0 ? h > pc : true };
}
// din d ke saare stocks -> sabse neeche q (kam se kam 1)
export function picks(items, P = CF) {
  const S = []; for (const it of items) { const g = signal(slots(it.c5), it.dl, P); if (g) S.push({ s: it.s, ...g }); }
  S.sort((a, b) => a.sig - b.sig); const k = P.k || Math.max(1, Math.floor(S.length * P.q));
  let E = S;
  if (P.secMax) { const c = {}; E = E.filter((x) => { const g = SECTOR[x.s]; if (!g) return true; c[g] = (c[g] || 0) + 1; return c[g] <= P.secMax; }); }
  if (P.pdc) E = E.filter((x) => x.pdcOk);   // PDC: ginti (k) sab stocks se, chunav sirf shart paas karne walon mein
  return { n: S.length, picks: E.slice(0, k).map((x) => ({ s: x.s, sig: r2(x.sig), entry: x.entry, atr: r2(x.atr) })) };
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
const C5 = new Map(), DC = new Map(); // dono records ke liye ek hi Upstox data (din, stock)
async function run(CF, NAME, RULES, BT) {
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
  const card = (sync) => ensureCard(sb, CF, NAME, RULES, BT, sync, kv);
  await card(); if (!want.length) { await card(true); return; }
  const h5 = async (key, d) => { let c = []; const hist = `https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${d}/${d}`, intra = `https://api.upstox.com/v3/historical-candle/intraday/${encodeURIComponent(key)}/minutes/5`;
    try { c = (await U.upstoxJson(d === today ? intra : hist)).data?.candles || []; } catch (e) { if (/401/.test(e.message) || d !== today) throw e; }
    if (!c.length && d === today) c = (await U.upstoxJson(hist)).data?.candles || [];
    return c.map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === d).sort((a, b) => a[0] - b[0]); };
  const dcache = DC, by = new Map(uni.map((x) => [x.s, x]));
  for (const d of want) {
    // 1) din d ke picks (pehle se bane hon to wahi)
    let P = kv.pend?.[d];
    if (!P) {
      const items = []; let miss = 0;
      for (const x of uni) {
        try {
          if (!dcache.has(x.s)) dcache.set(x.s, (await U.daily(x.eq, new Date(Date.parse(CF.start) - 60 * 864e5).toISOString().slice(0, 10), last)).map((k) => [k.d, k.h, k.l, k.c]));
          const ck = x.s + '|' + d; if (!C5.has(ck)) C5.set(ck, await h5(x.eq, d)); const c5 = C5.get(ck); if (!c5.length) { miss++; continue; }
          items.push({ s: x.s, c5, dl: dcache.get(x.s).filter((k) => k[0] < d) });
        } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
      }
      if (items.length < 100) { console.log(d, 'chhutti / data nahi (' + items.length + ' stocks)'); if (items.length === 0 && d < today) { kv.done[d] = { holiday: true }; await save(); } continue; }
      P = { ...picks(items, CF), miss, ...(await daxFor(d)) }; kv.pend = { ...(kv.pend || {}), [d]: P }; await save();
      console.log(d, 'picks', P.picks.map((p) => p.s).join(','));
    }
    // 2) agla trading din ka 09:15 open
    let e = null, opens = null, ats = {};
    for (let x = nextDay(d); x <= today; x = nextDay(x)) {
      if (!wkday(x)) continue; if (x === today && nowMin < (CF.exitMin || 555) + 10) break;
      const o = {}; let got = 0; ats = {};
      for (const p of P.picks) { try { const ck = p.s + '|' + x; if (!C5.has(ck)) C5.set(ck, await h5(by.get(p.s)?.eq, x)); const c = C5.get(ck); const k = exitPrice(c, p.entry, CF, istMin); if (k) { o[p.s] = k.px; ats[p.s] = k.at; got++; } } catch (er) { if (/401/.test(er.message)) throw er; } }
      if (got) { e = x; opens = o; break; }
      if (x === today) break; // aaj ka data abhi nahi
    }
    if (!e) { console.log(CF.id, d, 'exit ka din abhi nahi'); continue; }
    const rows = [], skips = [];
    for (const p of P.picks) {
      const t = trade(p, opens[p.s], CF); if (!t) { skips.push(p.s + ': open nahi'); continue; } if (t.skip) { skips.push(p.s + ': ' + t.skip); continue; }
      rows.push({ key: `${CF.id}|${p.s}|${d}`, strategy_id: CF.id, symbol: p.s, entry_at: d, exit_at: e, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
        reason: `long · aakhri 30 min ${p.sig}${CF.mode === 'raw' ? '%' : ' ATR'} · entry ${d} 15:29 · exit ${e} ${ats[p.s] || '09:15 open'}${CF.pdc ? ' · PDC paas' : ''}${P.dax != null ? ` · DAX ${P.dax}% (rule: ${P.daxSkip ? 'skip' : 'trade'})` : ''}`, source: 'paper' });
    }
    if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    kv.done[d] = { exit: e, n: rows.length, net: Math.round(rows.reduce((a, r) => a + r.net, 0)), picks: P.picks.map((p) => p.s), skips, nUni: P.n, miss: P.miss, dax: P.dax ?? null, daxSkip: P.daxSkip ?? null };
    if (kv.pend) delete kv.pend[d];
    console.log(d, '->', e, 'trades', rows.length, 'net', kv.done[d].net, skips.length ? 'skip ' + skips.join('; ') : '');
    await save();
  }
  await card(true);
}
export const CBT = { n: 4850, netBps: 17.9, win: 70, note: 'Research (cash 15-min, Rs 1 lakh, ~17 bps): % rank + sector max 2, 09:15 exit. 2022-24 +372/trade (ranking yahin chuni), 2025-26 +179/trade, 70% din plus; pichhle 100 din +1,78,896.' };
export const CBT1 = { n: 485, netBps: 25.6, win: 65, note: 'Research (cash 15-min, Rs 1 lakh, ~17 bps): roz 1 trade, 2022-24 +496/trade (ranking yahin chuni), 2025-26 485 trades +256/trade, 65% plus, 22/24 mahine, lagatar ghaata 8 din tak. Pichhle 100 din +14,825.' };
export const CBT2 = { n: 4848, netBps: 6.2, win: null, note: 'Research (cash 15-min, Rs 1 lakh, ~17 bps; gap-up par 09:45 se andaza): % rank + sector max 2 + PDC + gap-down 09:15 / gap-up der se exit. 2022-24 +277/trade, 2025-26 +62/trade (kamzor), pichhle 100 din +3,00,559. 09:15 exit lambe samay mein behtar tha; ye record haal ke pattern ki jaanch ke liye hai.' };
export const CF2_RULES = [
  'Roz 15:25 par: har F&O stock ki aakhri 30 min (15:00 se) ki % chaal.',
  'Sirf woh stock jinka din ka high kal ke close ke upar gaya ho (PDC shart).',
  'Sabse zyada % gire ~10 (sab stocks ka 5%) LONG, ek sector se max 2 stock, din ke aakhri bhav par.',
  'Agle din gap-down khule (open < kharid bhav) to 09:15 open par band; warna 09:40 par band (09:35 wali 5-min candle ka close). Koi stop nahi.',
  'Har trade ~Rs 1 lakh. Kharcha: stock futures charges + 5 bps slippage har taraf. PAPER ONLY, 1 mahina (28 Dec - 28 Jan).'];
export const CF1_RULES = [
  'Roz 15:25 par: har F&O stock ki aakhri 30 min (15:00 se) ki chaal %.',
  'Sabse zyada gira EK stock LONG, din ke aakhri bhav par.',
  'Agle trading din 09:15 open par band. Koi stop nahi.',
  'Trade ~Rs 1 lakh. Kharcha: stock futures charges + 5 bps slippage har taraf. PAPER ONLY, 1 mahina (28 Dec - 28 Jan).'];
export function daxLog(done) {
  const D = Object.values(done || {}).filter((x) => x && x.daxSkip != null && x.net != null);
  const sk = D.filter((x) => x.daxSkip), kp = D.filter((x) => !x.daxSkip), sum = (a) => a.reduce((t, x) => t + x.net, 0);
  return { note: 'Sirf likha jata hai: DAX 3:30 tak -0.94% ya kam ho to rule skip kehta. Trades nahi badle.', din: D.length, skipDin: sk.length, skipNet: Math.round(sum(sk)), tradeNet: Math.round(sum(kp)), ruleKeSaathNet: Math.round(sum(kp)) };
}
async function ensureCard(sb, CF, NAME, RULES, BT, sync = false, kv = null) {
  const T = sync ? ((await sb.select('lab_trades', `strategy_id=eq.${CF.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net })) : [];
  const sm = summary(T), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: CF.id, name: NAME, stage: 'paper', frozen_at: CF.start,
    hypothesis: 'Jo F&O stock din ke aakhri 30 min mein apne normal se bahut zyada girte hain, woh agle din khulte waqt us gir-awat ka hissa wapas le lete hain.',
    params: { manual: true, rules: RULES, q: CF.k ? null : CF.q, k: CF.k || null, mode: CF.mode || 'atr', secMax: CF.secMax || null, pdc: !!CF.pdc, entry: '15:29 (aakhri bhav)', exit: CF.gapDownOpen ? 'gap-down 09:15 open / gap-up 09:40' : CF.exitMin ? 'agle din 09:45' : 'agle din 09:15 open', start: CF.start, end: CF.end, ...(kv ? { daxLog: daxLog(kv.done) } : {}) },
    verdict: `PAPER ONLY · 1 mahina trial ${CF.start} se ${CF.end}${today > CF.end ? ' (KHATAM)' : ''} · ${BT.note}`,
    wf: { n: BT.n, netBps: BT.netBps, win: BT.win },
    ...(sync ? { paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: 0, curve: sm.curve } } : {}),
    updated_at: new Date().toISOString() }], 'id');
}
// Sirf dekhna (kuch likhta nahi): node cfpaper.js picks 2026-12-24 -> us din ke dono records ke picks log mein
async function showPicks(d) {
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [], items = [];
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
  for (const x of uni) { try {
    const dl = (await U.daily(x.eq, new Date(Date.parse(d) - 60 * 864e5).toISOString().slice(0, 10), d)).map((k) => [k.d, k.h, k.l, k.c]).filter((k) => k[0] < d);
    const c5 = ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(x.eq)}/minutes/5/${d}/${d}`)).data?.candles || [])
      .map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === d).sort((a, b) => a[0] - b[0]);
    if (c5.length) items.push({ s: x.s, c5, dl }); } catch (e) { if (/401/.test(e.message)) throw e; } }
  console.log(d, 'stocks', items.length); const by = new Map(items.map((x) => [x.s, x]));
  for (const [P, nm] of [[CF, '10 stock'], [CF1, 'roz 1 trade'], [CF2, '10 stock PDC']]) {
    for (const p of picks(items, P).picks) { const it = by.get(p.s), b = slots(it.c5), pc = it.dl[it.dl.length - 1]?.[3];
      console.log(`PICK ${nm} | ${p.s} | 15:00-15:30 ${r2((b[P.inI][3] / b[P.sigI][0] - 1) * 100)}% | ATR ${p.atr}% | 15:29 ${p.entry} | din ${pc ? r2((p.entry / pc - 1) * 100) : '?'}% | open ${b[0]?.[0]}`); } }
}
async function runAll() { await run(CF, CF_NAME, CF_RULES, CBT); await run(CF1, CF1_NAME, CF1_RULES, CBT1); await run(CF2, CF2_NAME, CF2_RULES, CBT2); }
if (process.argv[1]?.split('/').pop() === 'cfpaper.js') { (process.argv[2] === 'picks' ? showPicks(process.argv[3]) : runAll()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
