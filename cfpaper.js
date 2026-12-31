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
import { features as scoreFeatures, scoreRank, SCORE_K } from './cfscore.js';
import { newsFor, newsRank, fetchNews, RULE_NOTE as NEWS_RULE } from './cfnews.js';
import { readFileSync } from 'fs';
import { OPT_COST, stockCalls, chooseCall, liveOi, nearKeys, optName, optAtClose, optAtOpen, optTrade } from './optver.js';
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
// IV log (27 Dec, Pradeep "Haan, likho"): pick ka ATM IV (bhavcopy straddle se) apne pichhle 20 din ke ausat se 40% upar -> rule 'IV skip'.
// Sirf likha jata hai. Bhavcopy files ./edgedata/bhav/day (workflow edge-data branch padhta hai).
import { existsSync as _ex, readdirSync as _rd } from 'fs';
import { gunzipSync as _gz } from 'zlib';
export function atmIv(x, s) {
  const u = x?.fo?.[s]; if (!u) return null; const dd = Date.parse(x.d);
  const fr = (u.f || []).filter((r) => (Date.parse(r[0]) - dd) / 864e5 >= 3); if (!fr.length) return null;
  const [e, fc] = fr[0]; const o = u.o?.[e]; if (!o?.length) return null; const T = (Date.parse(e) - dd) / 864e5 / 365;
  const k = o.reduce((a, r) => (Math.abs(r[0] - fc) < Math.abs(a[0] - fc) ? r : a)); const st = k[1] + k[5];
  return st > 0 ? st / fc / Math.sqrt(T) / 0.8 : null;
}
const BH = {};
function bhavDays(dir, d) {
  if (!BH[dir]) { BH[dir] = []; if (_ex(dir)) for (const y of _rd(dir)) if (/^\d{4}$/.test(y) && y >= '2026') for (const f of _rd(dir + '/' + y)) BH[dir].push([f.slice(0, 4) + '-' + f.slice(4, 6) + '-' + f.slice(6, 8), dir + '/' + y + '/' + f]); BH[dir].sort(); }
  return BH[dir].filter((z) => z[0] <= d).slice(-21);
}
const BJ = new Map(); const bj = (f) => { if (!BJ.has(f)) BJ.set(f, JSON.parse(_gz(readFileSync(f)))); return BJ.get(f); };
export function ivzFor(s, d, dir = './edgedata/bhav/day') {
  try { const L = bhavDays(dir, d); if (!L.length || L[L.length - 1][0] !== d) return null;
    const v = L.map(([, f]) => atmIv(bj(f), s)); const now = v.pop(), past = v.filter((z) => z > 0);
    return now > 0 && past.length >= 10 ? Math.round(now / (past.reduce((a, b) => a + b, 0) / past.length) * 100) / 100 : null; } catch { return null; }
}
export const IVZ_TH = 1.4, STOP930 = 0.25;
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
// Chautha record (27 Dec, Pradeep "Haan, jodo"): FUTURES ke apne bhav. Rank = near-month future ki aakhri 30 min % girawat (15:00 open -> 15:25 close),
// entry 15:25 candle close, exit agle din future ka 09:15 open, 1 lot har stock, kharcha flat Rs 900 har trade (aana-jaana).
// Research (edge-data fut5, 2 Nov - 18 Dec 2026, 32 raat): +2.51L @ Rs 900/trade, 62% din plus; cash rank wale picks futures par sirf +0.28L.
export const LOT_COST = 950;   // Pradeep 29 Dec: asli kharcha Rs 950 har trade (pehle 900)
export const CF3 = { ...CF, id: 'cf_fade30_fut', fut: true, mode: 'raw', secMax: 2, flatCost: LOT_COST };
export const CF3_NAME = 'Close-fade · FUTURES bhav · future ki apni aakhri 30 min girawat · 1 lot · Rs 950/trade';
export const CF3_RULES = [
  'Roz 15:25 par: har F&O stock ke near-month FUTURE ki aakhri 30 min (15:00 se) ki % chaal.',
  'Sabse zyada % gire 5% (~10) futures LONG, ek sector se max 2, 15:25 candle ke close par.',
  'Agle trading din future ke 09:15 open par band. Koi stop nahi.',
  'Har stock 1 lot (us din ka lot size). Kharcha flat Rs 950 har trade. PAPER ONLY, 28 Dec - 28 Jan.'];
export const CBT3 = { n: 302, netBps: null, win: 62, note: 'Research sirf 32 raat (2 Nov - 18 Dec 2026, futures 5-min): 1 lot, Rs 900/trade -> +2.51 lakh, 62% din plus, gira daur -75k. Chhota sample; lambe daur ka futures data nahi.' };
export function tradeFut(p, ex, P = CF3) {
  if (!(ex > 0) || !(p.entry > 0) || !(p.lot > 0)) return null;
  if (Math.abs(ex / p.entry - 1) > 0.2) return { skip: 'data/corporate action' };
  const q = p.lot, gross = (ex - p.entry) * q, c = P.flatCost;
  return { q, entry: p.entry, exit: ex, gross: r2(gross), cost: c, net: r2(gross - c), pct: (ex / p.entry - 1) * 100 };
}
// Paanchva record (Pradeep 27 Dec 'Haan, daalo'): swing/rally cf15 ka pick. 14:45->15:15 sabse zyada gire 5 (cash se rank, sector cap nahi),
// FUTURES par 15:15 (15:10 candle close) kharid, agle din future 09:15 open par bech, 1 lot, Rs 900. Cash bhav ka P&L saath mein.
// Vol-target sirf likha jata hai: size = 0.73 x min(2, t / pichhle 20 din ke strategy return ki std) (research ki tarah, cash return se).
export const CF4 = { ...CF, id: 'cf_fade1515_vt', k: 5, sigI: 66, inI: 71, mode: 'raw', secMax: 0, futMain: true, entryMin: 910, flatCost: LOT_COST };
export const CF4_NAME = 'Close-fade 3:15 · 5 stock · 2:45-3:15 girawat · FUTURES bhav · vol-target size';
export const CF4_RULES = [
  'Roz 15:15 par: har F&O stock ki 14:45 se 15:15 tak ki % chaal (cash bhav).',
  'Sabse zyada gire 5 stock ka near-month FUTURE LONG, 15:15 ke bhav par (15:10-15:15 candle ka close). Sector ki koi had nahi.',
  'Agle trading din future ke 09:15 open par band. Koi stop nahi.',
  'Har stock 1 lot, kharcha Rs 950 har trade. Cash bhav ka P&L bhi saath mein likha jata hai.',
  'Size ka hisaab (sirf likha jata hai): 0.73 x min(2, purane daur ki uthal-puthal / pichhle 20 din ki uthal-puthal). Shant bazaar mein zyada, tez mein kam. PAPER ONLY, 28 Dec - 28 Jan.'];
export const CBT4 = { n: null, netBps: null, win: null, note: 'Research (swing/rally cf15, cash 15-min, 0.17% kharcha, 32 tareeke mein se chuna): 2025 +23.1% DD -10%; 2026 Jan-Jun 9.7%/saal DD -9.1%; 2026 Jul-Dec 13.5%/saal DD -5.4%; 2026 poora +11.1%. Cash bhav par hai, futures par kam ho sakta hai; Jul-Dec poori tarah nayi jaanch nahi.' };
// Chhatha record (Pradeep 29 Dec 2026 "Haan, jodo"): close-fade ke 10 picks (CF wale niyam, 10 fix) mein se gap-up score (cfscore.js) ke top 3.
// Cash bhav, 1 lot har stock, kharcha flat Rs 950 (Pradeep 28 Dec: asli kharcha 950). Entry 15:25 candle close, exit agle din 09:15 open.
export const CF5 = { ...CF, id: 'cf_fade30_score3', start: '2026-12-29', end: '2027-01-29', k: 10, score: SCORE_K, lotCash: true, flatCost: 950 };
export const CF5_NAME = 'Close-fade · gap-up score top 3 (10 mein se) · 1 lot cash · Rs 950 · raat bhar';
export const CF5_RULES = [
  'Roz 15:25 par: close-fade ke 10 stock (aakhri 30 min mein sabse zyada % gire, ek sector se max 2).',
  'In 10 mein se gap-up score ke top 3 LONG, din ke aakhri bhav par. Score: aakhri 15 min ki girawat sabse bada hissa, phir stock ka pichhle 20 din ka gap record, aaj ka gap aur volume.',
  'Agle trading din 09:15 open par band. Koi stop nahi.',
  'Har stock 1 lot, kharcha Rs 950 har trade. PAPER ONLY, 29 Dec - 29 Jan.'];
export const CBT5 = { n: 711, netBps: null, win: 73, note: 'Research (edge-research/closefade_gap, cash 15-min, 1 lot, Rs 950): score 2022-25 par bana; 2026 ek baar: score top 3 72.7% gap up, avg 0.42%, +12.9L vs rank top 3 67.4%, 0.33%, +8.3L. Futures par sirf 32 raat ka check (score top 3 +52k, rank top 3 -11k); futures munafa cash se kam rehta hai.' };
// Saatva record (Pradeep 30 Dec 2026 "Close fade ke top 3 ki ranking me news ke number bhi add karo"): CF5 jaisa, par score ke baad news rule
// (cfnews.js): jis stock ki aaj board meeting (results) hai woh top 3 se neeche. Filings ki ginti har pick ke saath likhi jaati hai. CF5 waisa hi chalta hai (tulna ke liye).
export const CF6 = { ...CF5, id: 'cf_fade30_score3_news', start: '2026-12-30', end: '2027-01-29', news: true };
export const CF6_NAME = 'Close-fade · gap-up score + news top 3 (10 mein se) · 1 lot cash · Rs 950 · raat bhar';
export const CF6_RULES = [
  'Roz 15:25 par: close-fade ke 10 stock (aakhri 30 min mein sabse zyada % gire, ek sector se max 2), unka gap-up score (chhathe record jaisa).',
  'News rule: jis stock ki aaj board meeting (results) hai, woh neeche; baaki score order mein. Top 3 LONG, din ke aakhri bhav par.',
  'News number (sirf likha jata hai): pichhle din 3:30 se aaj 3:28 tak company ki NSE filings ki ginti, aur kal results hain ya nahi.',
  'Agle trading din 09:15 open par band. Koi stop nahi. Har stock 1 lot, kharcha Rs 950. PAPER ONLY, 30 Dec - 29 Jan.'];
export const CBT6 = { n: null, netBps: null, win: null, note: 'Research (edge-research/closefade_gap/news.py, NSE filings + results tareekhein, 1 lot, Rs 950): score top 3 mein aaj results wale stock 59% din hi gap up (baaki 79%). Unhe neeche karne se 2022-25 +62.2L -> +63.3L (4 mein se 3 saal behtar); 2026 ek baar +12.9L -> +13.0L (bahut chhota fark). Filings ki ginti se rank badalna nuksaan (2022-25 -5L), isliye sirf likhi jaati hai. Raat ki filing (3:30 ke baad, jaise DIXON 29 Dec) 3:28 par pata nahi hoti.' };
// Aathva record (Pradeep 31 Dec 2026 "Inke option versions bhi banao or papar pr chalao"): Rally cf15 (CF4) ke wahi 5 picks, future ki jagah
// CALL option (optver.js): ATM strike (15:15 ke cash bhav ke sabse paas), sabse nazdeek monthly expiry jisme 3+ din bache. Option ki 15:10 candle
// ka close par kharid, agle din option ki 09:15 candle ke open par bech. 1 lot, kharcha flat Rs 60 (Pradeep: option buying ka kharcha).
export const CF7 = { ...CF4, id: 'cf_fade1515_opt', start: '2026-12-31', end: '2027-01-29', futMain: false, optMain: true, flatCost: OPT_COST, optMinDays: 3 };
export const CF7_NAME = 'Rally cf15 · OPTION · ATM call (CE) · 5 stock · 2:45-3:15 girawat · 1 lot · Rs 60/trade';
export const CF7_RULES = [
  'Roz 15:15 par: Rally cf15 wale hi 5 stock (14:45 se 15:15 tak sabse zyada % gire F&O stock, cash bhav).',
  'Har stock ka CALL (CE) kharido: strike = 15:15 ke bhav ke sabse paas (ATM; us strike mein OI 0 ho to agla paas wala jisme OI ho), expiry = sabse nazdeek monthly jisme kam se kam 3 din bache.',
  'Kharid option ki 15:10-15:15 candle ke close par; agle trading din option ki 09:15 candle ke open par bech. Koi stop nahi.',
  'Option candle mein trade na hua ho to us se pehle ka aakhri bhav (reason mein likha jata hai). Bid-ask ka farak nahi joda.',
  'Har stock 1 lot, kharcha flat Rs 60 har trade (kharid + bech). PAPER ONLY, 31 Dec - 29 Jan.'];
export const CBT7 = { n: 2097, netBps: null, win: 54, note: 'Backtest ASLI option bhav par (Upstox 5-min, Oct 2024 - 17 Dec 2026, Rally cf15 ke wahi picks, ATM call, 1 lot, Rs 60): 2,097 trade jinke option bhav mile -> kul +3.1L, 54% trade plus, sabse bada gira daur -2.1L; 2025 +2.3L, 2026 Jan-Jun +0.8L, 2026 Jul-Dec -0.2L. Bid-ask 1% har taraf jodne par -5.1L. Wahi trades cash par (Rs 950) +5.6L. Model (2022 se, IV same maana) +58.7L dikhata tha; asli bhav us se kaafi kam kyunki raat mein option ki IV girti hai.' };
export const VT_T = 0.00888686592633006, VT_SIZE = 0.73;
export const VT_SEED = { till: '2026-12-17', r: [-0.004719, 0.005083, -0.007391, 0.005549, -0.001707, 0.012852, -0.00385, -0.003057, 0.006074, 0.00181, -0.000971, -0.000815, -0.001702, 0.003255, -0.003126, 0.00305, 0.006605, -0.007455, 0.001129, 0.004838] };
export function vtSize(hist) {
  const r = hist.slice(-20); if (r.length < 20) return VT_SIZE;
  const m = r.reduce((a, b) => a + b, 0) / r.length, sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
  return sd > 0 ? VT_SIZE * Math.min(2, VT_T / sd) : VT_SIZE;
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
export function picks(items, P = CF, news = null) {
  const S = []; for (const it of items) { const g = signal(slots(it.c5), it.dl, P); if (g) S.push({ s: it.s, ...g }); }
  S.sort((a, b) => a.sig - b.sig); const k = P.k || Math.max(1, Math.floor(S.length * P.q));
  let E = S;
  if (P.secMax) { const c = {}; E = E.filter((x) => { const g = SECTOR[x.s]; if (!g) return true; c[g] = (c[g] || 0) + 1; return c[g] <= P.secMax; }); }
  if (P.pdc) E = E.filter((x) => x.pdcOk);   // PDC: ginti (k) sab stocks se, chunav sirf shart paas karne walon mein
  if (P.score) { // chhatha record: top 10 mein se gap-up score ke top 3 (cfscore.js)
    const by = new Map(items.map((it) => [it.s, it]));
    const R = scoreRank(E.slice(0, k).map((x, i) => { const it = by.get(x.s);
      return { x, rk: i + 1, f: scoreFeatures(it.c5, x.entry, (it.dl || []).map((z) => [z[0], z[4], z[1], z[2], z[3], z[5]]), it.dp ?? null) }; }));
    let Z = R;
    if (P.news && news) Z = newsRank(R.map((z) => ({ ...z, news: newsFor(z.x.s, news.ann, news.bm, news.prevD, news.d, null, '15:28:00') })));
    return { n: S.length, top10: Z.map((z) => ({ s: z.x.s, rk: z.rk, srk: z.srk, score: z.score, ...(z.news ? { nrk: z.nrk, news: z.news } : {}) })),
      picks: Z.slice(0, P.score).map((z) => ({ s: z.x.s, sig: r2(z.x.sig), entry: z.x.entry, atr: r2(z.x.atr), rk: z.rk, score: z.score, ...(z.news ? { srk: z.srk, nrk: z.nrk, news: z.news } : {}) })) };
  }
  return { n: S.length, picks: E.slice(0, k).map((x) => ({ s: x.s, sig: r2(x.sig), entry: x.entry, atr: r2(x.atr) })) };
}
// kal ki delivery (bhavcopy eq: [close, qty, delivQty]) -> hissa 0-1 ya null
export function delivPrev(s, d, dir = './edgedata/bhav/day') {
  try { const L = bhavDays(dir, d).filter((z) => z[0] < d); if (!L.length) return null; const e = bj(L[L.length - 1][1])?.eq?.[s];
    return e && e[1] > 0 ? e[2] / e[1] : null; } catch { return null; }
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
  const UV = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v || {}, uni = UV.list || [];
  if (uni.length < 100) throw new Error('flow_universe nahi mila (' + uni.length + ')');
  const kv = (await sb.select('lab_kv', `select=v&k=eq.${CF.id}`).catch(() => []))?.[0]?.v || { done: {} };
  const save = () => sb.upsert('lab_kv', [{ k: CF.id, v: { ...kv, at: new Date().toISOString() }, updated_at: new Date().toISOString() }], 'k');
  // kharcha Rs 900 -> LOT_COST (29 Dec): pehle likhe paper trades / logs ek baar naye kharche se (sirf paper record)
  if (CF.optMain) { /* option record: kharcha Rs 60, purana 900->950 badlav laagu nahi */ }
  else if (kv.lotCost !== LOT_COST && Object.keys(kv.done || {}).length) {
    const old = kv.lotCost || 900, dd = LOT_COST - old, T = (await sb.select('lab_trades', `strategy_id=eq.${CF.id}&source=eq.paper&select=key,entry_at,gross,cost,net,reason`).catch(() => null)) || null;
    if (T) {
      if (CF.flatCost) { const up = T.filter((r) => +r.cost === old).map((r) => ({ key: r.key, cost: LOT_COST, net: Math.round((+r.gross - LOT_COST) * 100) / 100 }));
        for (const u of up) await sb.patch('lab_trades', 'key=eq.' + encodeURIComponent(u.key), { cost: u.cost, net: u.net });
        for (const [d, x] of Object.entries(kv.done)) { if (!x || x.holiday) continue; const R = T.filter((r) => r.entry_at === d); if (!R.length) continue;
          x.net = Math.round(R.reduce((a, r) => a + (+r.cost === old ? +r.gross - LOT_COST : +r.net), 0));
          if (x.vt) { const nc = R.filter((r) => / CASH [\d.]+ -> [\d.]+ P&L -?\d/.test(r.reason || '')).length; x.vt.cashNet -= dd * nc; x.vt.sizedFutNet = Math.round(x.net * x.vt.size); } } }
      for (const [d, x] of Object.entries(kv.done)) { if (x?.futNet == null) continue; const nf = T.filter((r) => r.entry_at === d && / FUT [\d.]+ -> /.test(r.reason || '')).length; x.futNet -= dd * nf; }
      kv.lotCost = LOT_COST; await save(); console.log(CF.id, 'kharcha', old, '->', LOT_COST, 'purane trades/log badle'); }
  } else if (kv.lotCost !== LOT_COST) kv.lotCost = LOT_COST;
  const last = today < CF.end ? today : CF.end;
  // 30 Dec 2026 (Pradeep "Sab kuch turant"): entry candle band hote hi picks (15:15 wala 15:16 par, baaki 15:31 par), exit candle aate hi (paperlive.js chalata hai)
  const entryReady = CF.entryMin ? CF.entryMin + 6 : 931, exitReady = CF.exitMin ? CF.exitMin + 6 : 556;
  const want = []; for (let d = CF.start; d <= last; d = nextDay(d)) { if (!wkday(d) || kv.done[d]) continue; if (d === today && nowMin < entryReady) continue; want.push(d); }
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
    if (!P && CF.fut && UV.exp && UV.exp <= d) { console.log(CF.id, d, 'futures list purani (expiry ' + UV.exp + '), aaj ke picks nahi'); continue; }
    if (!P) {
      const items = []; let miss = 0;
      for (const x of uni) {
        try {
          if (!dcache.has(x.s)) dcache.set(x.s, (await U.daily(x.eq, new Date(Date.parse(CF.start) - 130 * 864e5).toISOString().slice(0, 10), last)).map((k) => [k.d, k.h, k.l, k.c, k.o, k.v]));
          const KEY = CF.fut ? x.fut : x.eq; if (!KEY) { miss++; continue; } const ck = (CF.fut ? 'F|' : '') + x.s + '|' + d; if (!C5.has(ck)) C5.set(ck, await h5(KEY, d)); const c5 = C5.get(ck); if (!c5.length) { miss++; continue; }
          items.push({ s: x.s, c5, dl: dcache.get(x.s).filter((k) => k[0] < d), dp: CF.score ? delivPrev(x.s, d) : null });
        } catch (e) { if (/401/.test(e.message)) throw e; miss++; }
      }
      if (items.length < 100) { console.log(d, 'chhutti / data nahi (' + items.length + ' stocks)');
        // futures record: chhutti tabhi maano jab cash ka data bhi na ho (futures data na milna chhutti nahi)
        const hol = items.length === 0 && d < today && (!CF.fut || !(await h5(uni[0].eq, d).catch(() => [1])).length);
        if (hol) { kv.done[d] = { holiday: true }; await save(); } continue; }
      let NW = null;
      if (CF.news) { const prevD = items.map((it) => it.dl[it.dl.length - 1]?.[0]).filter(Boolean).sort().pop() || null;
        try { NW = { ...(await fetchNews(d, prevD)), prevD, d }; }
        catch (er) { console.log(CF.id, d, 'news nahi mila:', er.message); if (d >= new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10)) continue; } }   // 3 din tak dobara koshish, phir bina news
      P = { ...picks(items, CF, NW), miss, ...(await daxFor(d)), ...(CF.news ? { newsOk: !!NW } : {}) }; P.picks = P.picks.map((p) => ({ ...p, lot: by.get(p.s)?.lot, key: by.get(p.s)?.fut, eq: by.get(p.s)?.eq }));   // eq bhi: stock F&O list se nikal jaaye to bhi exit mile
      if (CF.optMain) await addOpts(P, d, CF, h5, C5, today);
      kv.pend = { ...(kv.pend || {}), [d]: P }; await save();   // futures key/lot upar (cash records ke futures log ke liye bhi)
      console.log(d, 'picks', P.picks.map((p) => p.s).join(','));
    }
    if (CF.optMain && P.picks.some((p) => !p.opt || p.opt.entry == null)) { await addOpts(P, d, CF, h5, C5, today); kv.pend = { ...(kv.pend || {}), [d]: P }; await save(); }
    // 2) agla trading din ka 09:15 open
    let e = null, opens = null, ats = {}, o930 = {};
    for (let x = nextDay(d); x <= today; x = nextDay(x)) {
      if (!wkday(x)) continue; if (x === today && nowMin < exitReady) break;
      const o = {}; let got = 0; ats = {}; o930 = {};
      for (const p of P.picks) { try { const ck = (CF.fut ? 'F|' : '') + p.s + '|' + x, KY = CF.fut ? p.key : p.eq || by.get(p.s)?.eq; if (!KY) continue; if (!C5.has(ck)) C5.set(ck, await h5(KY, x)); const c = C5.get(ck); const k = exitPrice(c, p.entry, CF, istMin); if (k) { o[p.s] = k.px; ats[p.s] = k.at; got++; const op = c.find((z) => istMin(z[0]) === 555), h = c.find((z) => istMin(z[0]) === 565); if (op && h) o930[p.s] = { open: +op[1], c930: +h[4] }; } } catch (er) { if (/401/.test(er.message)) throw er; } }
      if (got) { e = x; opens = o; break; }
      // kisi pick ka bhav nahi (jaise stock F&O list se bahar ho gaya) par bazaar khula tha: din band karo, us pick ko skip likho (warna record wahin atka rehta)
      { const rk = 'REF|' + x; if (!C5.has(rk)) C5.set(rk, await h5(uni[0].eq, x).catch(() => [])); if (C5.get(rk).length && (x < today || nowMin >= exitReady)) { e = x; opens = o; break; } }
      if (x === today) break; // aaj ka data abhi nahi
    }
    if (!e) { console.log(CF.id, d, 'exit ka din abhi nahi'); continue; }
    const rows = [], skips = [];
    for (const p of P.picks) {
      const t = (CF.fut || CF.lotCash ? tradeFut(p, opens[p.s], CF) : trade(p, opens[p.s], CF)); if (!t) { skips.push(p.s + ': open nahi'); continue; } if (t.skip) { skips.push(p.s + ': ' + t.skip); continue; }
      rows.push({ key: `${CF.id}|${p.s}|${d}`, strategy_id: CF.id, symbol: p.s, entry_at: d, exit_at: e, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
        reason: `${CF.fut ? 'FUTURE ' + (p.lot || '') + ' qty · ' : ''}${CF.score ? `CASH 1 lot · rank ${p.rk} -> score #${p.srk || P.picks.indexOf(p) + 1} (${p.score} bps) · ` : ''}${p.news ? `news #${p.nrk} · filings ${p.news.n} (${p.news.nx} khaas${p.news.cats.length ? ': ' + p.news.cats.join(', ') : ''})${p.news.res ? ' · results ' + p.news.res : ''} · ` : ''}long · aakhri 30 min ${p.sig}${CF.mode === 'raw' ? '%' : ' ATR'} · entry ${d} 15:29 · exit ${e} ${ats[p.s] || '09:15 open'}${CF.pdc ? ' · PDC paas' : ''}${P.dax != null ? ` · DAX ${P.dax}% (rule: ${P.daxSkip ? 'skip' : 'trade'})` : ''}`, source: 'paper' });
    }
    // paanchva record: asli P&L futures par (15:15 kharid -> 09:15 open), cash P&L reason mein; vol-target size log
    let vtLog = null;
    if (CF.futMain) {
      rows.length = 0; skips.length = 0; let rsum = 0, rn = 0, cashNet = 0;
      for (const p of P.picks) {
        try {
          if (!p.key || !(p.lot > 0)) { skips.push(p.s + ': future nahi'); continue; }
          const ka = 'F|' + p.s + '|' + d, kb = 'F|' + p.s + '|' + e;
          if (!C5.has(ka)) C5.set(ka, await h5(p.key, d)); if (!C5.has(kb)) C5.set(kb, await h5(p.key, e));
          const en = C5.get(ka).find((z) => istMin(z[0]) === CF.entryMin)?.[4], ex = C5.get(kb).find((z) => istMin(z[0]) === 555)?.[1];
          const t = tradeFut({ entry: en, lot: p.lot }, ex, CF); if (!t) { skips.push(p.s + ': future bhav nahi'); continue; } if (t.skip) { skips.push(p.s + ': ' + t.skip); continue; }
          const co = opens[p.s], cp = co > 0 ? Math.round(p.lot * (co - p.entry) - LOT_COST) : null; if (cp != null) { cashNet += cp; rsum += co / p.entry - 1 - 0.0017; rn++; }
          rows.push({ key: `${CF.id}|${p.s}|${d}`, strategy_id: CF.id, symbol: p.s, entry_at: d, exit_at: e, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
            reason: `FUTURE ${p.lot} qty · long · 14:45-15:15 ${p.sig}% (cash) · entry ${d} 15:15 · exit ${e} 09:15 open · CASH ${p.entry} -> ${co ?? '?'} P&L ${cp ?? '?'}`, source: 'paper' });
        } catch (er) { if (/401/.test(er.message)) throw er; skips.push(p.s + ': ' + er.message.slice(0, 40)); }
      }
      const hist = kv.vtHist || [...VT_SEED.r], size = vtSize(hist), r = rn ? rsum / 5 : 0;
      const fnet = rows.reduce((a, x) => a + x.net, 0);
      vtLog = { size: Math.round(size * 100) / 100, r: Math.round(r * 1e6) / 1e6, cashNet, sizedFutNet: Math.round(fnet * size) };
      kv.vtHist = [...hist, r].slice(-40);
    }
    // aathva record: asli P&L CALL option par (15:15 option candle close -> agle din option 09:15 open), 1 lot, Rs 60
    if (CF.optMain) {
      rows.length = 0; skips.length = 0;
      for (const p of P.picks) {
        try {
          const o = p.opt; if (!o?.key) { skips.push(p.s + ': call option nahi mila'); continue; }
          const ka = 'O|' + o.key + '|' + d, kb = 'O|' + o.key + '|' + e;
          if (!C5.has(ka)) C5.set(ka, await h5(o.key, d)); if (!C5.has(kb)) C5.set(kb, await h5(o.key, e));
          const en = optAtClose(C5.get(ka), CF.entryMin), ex = optAtOpen(C5.get(kb), 555);
          if (!en) { skips.push(p.s + ': ' + optName(o) + ' mein 15:15 tak trade nahi'); continue; }
          if (!ex) { skips.push(p.s + ': ' + optName(o) + ' ka ' + e + ' subah bhav nahi'); continue; }
          const t = optTrade(en.px, ex.px, o.lot, CF.flatCost); if (!t) { skips.push(p.s + ': option bhav galat'); continue; }
          rows.push({ key: `${CF.id}|${p.s}|${d}`, strategy_id: CF.id, symbol: p.s, entry_at: d, exit_at: e, entry: t.entry, exit: t.exit, qty: t.q, gross: t.gross, cost: t.cost, net: t.net,
            reason: `CALL ${optName(o)} · ${o.lot} qty · long · 14:45-15:15 ${p.sig}% (cash) · strike ${o.K} vs cash ${p.entry} · entry ${d} ${en.at}${en.stale ? ' (15:10 candle mein trade nahi, aakhri trade)' : ''} · exit ${e} ${ex.at} open${ex.stale ? ' (09:15 candle mein trade nahi)' : ''} · CASH ${p.entry} -> ${opens[p.s] ?? '?'}`, source: 'paper' });
        } catch (er) { if (/401/.test(er.message)) throw er; skips.push(p.s + ': ' + er.message.slice(0, 40)); }
      }
    }
    // teeno rule milakar (SIRF LOG): DAX skip -> 0; warna IV skip wale picks hatao, 9:30 par kul -0.25% ho to baaki 9:30 par
    let combo = null;
    if (!CF.optMain) try {
      const ivz = {}; for (const p of P.picks) ivz[p.s] = ivzFor(p.s, d);
      const keep = P.picks.filter((p) => !(ivz[p.s] > IVZ_TH) && opens[p.s] > 0);
      const v930 = keep.map((p) => { const z = o930[p.s]; if (!z) return null; return ((z.open < p.entry ? z.open : z.c930) / p.entry - 1) * 100; });
      const stop = !!CF.exitMin && v930.length && v930.every((z) => z != null) && v930.reduce((a, b) => a + b, 0) / v930.length < -STOP930;   // 9:15 exit wale record mein 9:30 stop ka matlab nahi
      let net = 0; for (const p of keep) { const z = o930[p.s]; const ex = stop && z && !(z.open < p.entry) ? z.c930 : opens[p.s]; const t = (CF.fut || CF.lotCash ? tradeFut(p, ex, CF) : trade(p, ex, CF)); if (t && !t.skip) net += t.net; }
      combo = { daxSkip: P.daxSkip ?? null, ivSkip: P.picks.filter((p) => ivz[p.s] > IVZ_TH).map((p) => p.s), ivz, stop930: !!stop, net: P.daxSkip ? 0 : Math.round(net) };
    } catch (er) { console.log('combo log nahi bana:', er.message); }
    // cash records: wahi picks futures ke bhav par (15:25 candle close -> record ka exit rule), 1 lot, Rs 900 (SIRF LOG)
    let futNet = null;
    if (!CF.fut && !CF.futMain && !CF.optMain) { try { futNet = 0; let n = 0;
      for (const r of rows) { const p = P.picks.find((q) => q.s === r.symbol); if (!p?.key || !(p.lot > 0)) continue;
        const ka = 'F|' + p.s + '|' + d, kb = 'F|' + p.s + '|' + e;
        if (!C5.has(ka)) C5.set(ka, await h5(p.key, d)); if (!C5.has(kb)) C5.set(kb, await h5(p.key, e));
        const en = C5.get(ka).find((z) => istMin(z[0]) === 925)?.[4]; if (!(en > 0)) continue;
        const k = exitPrice(C5.get(kb), en, CF, istMin); if (!k) continue;
        const pnl = Math.round(p.lot * (k.px - en) - (CF.flatCost || LOT_COST)); futNet += pnl; n++;
        r.reason += ` · FUT ${en} -> ${k.px} (${k.at}) lot ${p.lot} P&L ${pnl}`; }
      if (!n) futNet = null; } catch (er) { if (/401/.test(er.message)) throw er; futNet = null; console.log('futures log nahi bana:', er.message); } }
    for (const r of rows) { const z = combo?.ivz?.[r.symbol]; if (z != null) r.reason += ` · IV ${z}x${z > IVZ_TH ? ' (rule: IV skip)' : ''}`; }
    if (combo) console.log(CF.id, d, 'combo log', JSON.stringify({ ...combo, ivz: undefined }));
    if (rows.length) await sb.upsert('lab_trades', rows, 'key');
    kv.done[d] = { ...(P.top10 ? { top10: P.top10 } : {}), exit: e, n: rows.length, net: Math.round(rows.reduce((a, r) => a + r.net, 0)), picks: P.picks.map((p) => p.s), skips, nUni: P.n, miss: P.miss, dax: P.dax ?? null, daxSkip: P.daxSkip ?? null, combo, futNet, vt: vtLog };
    if (kv.pend) delete kv.pend[d];
    console.log(d, '->', e, 'trades', rows.length, 'net', kv.done[d].net, skips.length ? 'skip ' + skips.join('; ') : '');
    await save();
  }
  await card(true);
}
// option record: har pick ka call chuno (instruments file) aur 15:15 ka option bhav (mil jaye to) pend mein rakho
async function addOpts(P, d, CF, h5, C5, today) {
  let IC = null; try { IC = await stockCalls(); } catch (e) { console.log(CF.id, 'instruments file nahi mili:', e.message); }
  const U = await import('./upstox.js'), OI = IC ? await liveOi(U, P.picks.filter((p) => !p.opt).flatMap((p) => nearKeys(IC[p.s] || [], d, p.entry, CF.optMinDays))) : null;
  for (const p of P.picks) {
    try {
      if (!p.opt && IC) { const o = chooseCall(IC[p.s] || [], d, p.entry, CF.optMinDays, OI); if (o) p.opt = { key: o.key, sym: o.sym, K: o.K, exp: o.exp, lot: o.lot, oi: OI ? OI[o.key] ?? null : null }; }
      if (p.opt?.key && p.opt.entry == null) { const ka = 'O|' + p.opt.key + '|' + d; if (!C5.has(ka)) C5.set(ka, await h5(p.opt.key, d)); const en = optAtClose(C5.get(ka), CF.entryMin); if (en) { p.opt.entry = en.px; p.opt.at = en.at; p.opt.stale = en.stale; } }
    } catch (e) { if (/401/.test(e.message)) throw e; console.log(CF.id, p.s, 'option:', e.message.slice(0, 60)); }
  }
  console.log(CF.id, d, 'calls', P.picks.map((p) => p.s + ' ' + optName(p.opt) + ' @' + (p.opt?.entry ?? '?')).join(', '));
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
  const CB = Object.values(done || {}).filter((x) => x?.combo && x.net != null);
  return { note: 'Sirf likha jata hai: DAX 3:30 tak -0.94% ya kam ho to rule skip kehta. Trades nahi badle.', din: D.length, skipDin: sk.length, skipNet: Math.round(sum(sk)), tradeNet: Math.round(sum(kp)), ruleKeSaathNet: Math.round(sum(kp)),
    futuresBhav: (() => { const Fd = Object.values(done || {}).filter((x) => x?.futNet != null && x.net != null);
      return { note: 'Wahi picks futures bhav par (1 lot, Rs 950); cash P&L ke saath tulna', din: Fd.length, cashNet: Math.round(Fd.reduce((t, x) => t + x.net, 0)), futNet: Math.round(Fd.reduce((t, x) => t + x.futNet, 0)) }; })(),
    vtSize: (() => { const V = Object.values(done || {}).filter((x) => x?.vt && x.net != null); if (!V.length) return null;
      return { note: 'Futures P&L 1 lot par; sized = har din ka size (0.73 x vol-target) lagakar; cash = wahi picks cash bhav par (1 lot, Rs 950)', din: V.length, futNet: Math.round(V.reduce((t, x) => t + x.net, 0)), sizedFutNet: Math.round(V.reduce((t, x) => t + x.vt.sizedFutNet, 0)), cashNet: Math.round(V.reduce((t, x) => t + x.vt.cashNet, 0)), aajSize: V[V.length - 1].vt.size }; })(),
    teenoRule: { note: 'DAX skip + IV 40% upar wala pick hatao + 9:30 par kul -0.25% ho to baaki becho (sirf log)', din: CB.length, asliNet: Math.round(CB.reduce((t, x) => t + x.net, 0)), ruleNet: Math.round(CB.reduce((t, x) => t + x.combo.net, 0)), stopDin: CB.filter((x) => x.combo.stop930).length } };
}
async function ensureCard(sb, CF, NAME, RULES, BT, sync = false, kv = null) {
  const T = sync ? ((await sb.select('lab_trades', `strategy_id=eq.${CF.id}&source=eq.paper&select=entry_at,net&order=entry_at.asc`).catch(() => [])) || []).map((r) => ({ d: r.entry_at, net: +r.net })) : [];
  const sm = summary(T), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  await sb.upsert('lab_strategies', [{ id: CF.id, name: NAME, stage: 'paper', frozen_at: CF.start,
    hypothesis: 'Jo F&O stock din ke aakhri 30 min mein apne normal se bahut zyada girte hain, woh agle din khulte waqt us gir-awat ka hissa wapas le lete hain.',
    params: { manual: true, rules: RULES, q: CF.k ? null : CF.q, k: CF.k || null, fut: !!CF.fut, lotCost: CF.flatCost || null, score: CF.score || null, mode: CF.mode || 'atr', secMax: CF.secMax || null, pdc: !!CF.pdc, entry: CF.optMain ? '15:15 (ATM call option)' : CF.entryMin ? '15:15 (future)' : '15:29 (aakhri bhav)', ...(CF.optMain ? { option: 'ATM CE, nazdeek monthly expiry (3+ din)', cost: CF.flatCost } : {}), exit: CF.gapDownOpen ? 'gap-down 09:15 open / gap-up 09:40' : CF.exitMin ? 'agle din 09:45' : 'agle din 09:15 open', start: CF.start, end: CF.end, ...(kv ? { daxLog: daxLog(kv.done) } : {}) },
    verdict: `PAPER ONLY · 1 mahina trial ${CF.start} se ${CF.end}${today > CF.end ? ' (KHATAM)' : ''} · ${BT.note}`,
    wf: { n: BT.n, netBps: BT.netBps, win: BT.win },
    ...(sync ? { paper: { n: sm.n, net: sm.net, win: sm.win, pf: sm.pf, dd: Math.round(sm.ddRs / 1000 * 10) / 10, ddRs: sm.ddRs, open: Object.values(kv?.pend || {}).reduce((a, P) => a + (P?.picks?.length || 0), 0), openList: Object.entries(kv?.pend || {}).flatMap(([d, P]) => (P?.picks || []).map((p) => CF.optMain ? ({ s: p.s, opt: optName(p.opt), key: p.opt?.key || null, side: 'long', entry: p.opt?.entry ?? null, at: d + ' 15:15', qty: p.opt?.lot || null }) : ({ s: p.s, key: CF.fut ? p.key : p.eq, side: 'long', entry: p.entry, at: d + (CF.entryMin ? ' 15:15' : ' 15:29'), qty: CF.fut || CF.lotCash || CF.futMain ? p.lot : Math.floor(CF.cap / p.entry) }))), curve: sm.curve } } : {}),
    updated_at: new Date().toISOString() }], 'id');
}
// Sirf dekhna (kuch likhta nahi): node cfpaper.js picks 2026-12-24 -> us din ke dono records ke picks log mein
// Sirf dekhna: node cfpaper.js picks candles:2026-12-23:2026-12-24:GLENMARK,KPITTECH -> cash aur future ki 5-min candles (15:00 ke baad, aur 09:15-09:45)
async function showCandles(arg) {
  const [, d1, d2, list] = arg.split(':'); const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || []; const by = new Map(uni.map((x) => [x.s, x]));
  const ist = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 16).replace('T', ' ');
  for (const s of list.split(',')) { const u = by.get(s); if (!u) { console.log('CANDLE', s, 'universe mein nahi'); continue; }
    for (const [k, nm] of [[u.eq, 'cash'], [u.fut, 'future']]) for (const day of [d1, d2]) {
      const c = ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(k)}/minutes/5/${day}/${day}`)).data?.candles || []).map((z) => [Date.parse(z[0]), ...z.slice(1)]).sort((a, b) => a[0] - b[0]);
      for (const z of c) { const t = ist(z[0]).slice(11); if ((day === d1 && t >= '15:00') || (day === d2 && t <= '09:40')) console.log(`CANDLE ${s} ${nm} ${k} ${ist(z[0])} O ${z[1]} H ${z[2]} L ${z[3]} C ${z[4]} V ${z[5]}`); } } }
}
async function showPicks(d) {
  if (String(d).startsWith('candles:')) return showCandles(d);
  // Sirf dekhna (kuch likhta nahi): din d ke picks + agle trading din ka exit + 1 lot, Rs 900 ka P&L (cash records aur futures record)
  const { sb } = await import('./sb.js'), U = await import('./upstox.js');
  const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
  const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10), istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
  const c5of = async (key, day) => ((await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/minutes/5/${day}/${day}`)).data?.candles || [])
    .map((k) => [Date.parse(k[0]), k[1], k[2], k[3], k[4], k[5]]).filter((k) => istDay(k[0]) === day).sort((a, b) => a[0] - b[0]);
  const items = { eq: [], fut: [] }, DL = new Map();
  for (const x of uni) { try {
    const dl = (await U.daily(x.eq, new Date(Date.parse(d) - 60 * 864e5).toISOString().slice(0, 10), d)).map((k) => [k.d, k.h, k.l, k.c]).filter((k) => k[0] < d); DL.set(x.s, dl);
    const c = await c5of(x.eq, d); if (c.length) items.eq.push({ s: x.s, c5: c, dl });
    if (x.fut) { const f = await c5of(x.fut, d); if (f.length) items.fut.push({ s: x.s, c5: f, dl }); }
  } catch (e) { if (/401/.test(e.message)) throw e; } }
  console.log(d, 'stocks', items.eq.length, 'futures', items.fut.length); const by = new Map(uni.map((x) => [x.s, x]));
  let nx = null; for (let t = Date.parse(d + 'T12:00:00Z') + 864e5, i = 0; i < 7 && !nx; t += 864e5, i++) { const day = new Date(t).toISOString().slice(0, 10), w = new Date(t).getUTCDay(); if (w === 0 || w === 6) continue; try { if ((await c5of(uni[0].eq, day)).length) nx = day; } catch {} }
  console.log('exit din', nx);
  for (const [P, nm] of [[CF, '10 stock 9:15'], [CF1, 'roz 1 trade'], [CF2, '10 stock PDC + gap'], [CF3, 'FUTURES']]) {
    const it = P.fut ? items.fut : items.eq; if (it.length < 100) { console.log('PICK', nm, '| data nahi'); continue; }
    let tot = 0;
    for (const p of picks(it, P).picks) { const u = by.get(p.s), lot = u?.lot; let ex = null, at = '';
      try { if (nx) { const c = await c5of(P.fut ? u.fut : u.eq, nx); const k = exitPrice(c, p.entry, P, istMin); if (k) { ex = k.px; at = k.at; } } } catch {}
      const pnl = ex && lot ? Math.round(lot * (ex - p.entry) - LOT_COST) : null; if (pnl != null) tot += pnl;
      console.log(`PICK ${nm} | ${p.s} | girawat ${p.sig}${P.mode === 'raw' ? '%' : ' ATR'} | kharid ${d} 15:29 @ ${p.entry} | bech ${nx} ${at} @ ${ex ?? '?'} | lot ${lot ?? '?'} | P&L ${pnl ?? '?'}`); }
    console.log(`TOTAL ${nm} | ${tot}`);
  }
}
async function runAll() { await run(CF, CF_NAME, CF_RULES, CBT); await run(CF1, CF1_NAME, CF1_RULES, CBT1); await run(CF2, CF2_NAME, CF2_RULES, CBT2); await run(CF3, CF3_NAME, CF3_RULES, CBT3); await run(CF4, CF4_NAME, CF4_RULES, CBT4); await run(CF5, CF5_NAME, CF5_RULES, CBT5); await run(CF6, CF6_NAME, CF6_RULES, CBT6); await run(CF7, CF7_NAME, CF7_RULES, CBT7); }
if (process.argv[1]?.split('/').pop() === 'cfpaper.js') { (process.argv[2] === 'picks' ? showPicks(process.argv[3]) : runAll()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); }); }
