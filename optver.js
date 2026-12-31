// optver.js — PAPER ONLY. Stock strategies ke OPTION versions ke liye saajha helpers (Pradeep 31 Dec 2026: "Inke option versions bhi banao or papar pr chalao").
// Koi order nahi. Rally cf15 (cfpaper.js CF7) aur Trapped iceberg return (icepaper.js ICEO) dono long hain -> CALL (CE) kharido.
//   - Strike: ATM = stock ke entry bhav ke sabse paas ka strike (barabar door ho to neeche wala, thoda ITM). ATM mein OI 0 ho to
//     agla sabse paas wala (3 paas wale strikes mein) jisme OI ho.
//   - Expiry: sabse nazdeek monthly jisme entry din se kam se kam minDays din bache (Rally 3, Iceberg 7 kyunki 3 din tak hold).
//   - Bhav: option ki apni 5-min candles (Upstox). Entry candle mein trade na hua ho to us se pehle ka aakhri trade (likha jata hai).
//   - Kharcha: flat Rs 60 har trade, kharid + bech milakar (Pradeep 28 Dec).
import zlib from 'node:zlib';
export const OPT_COST = 60;
const istDay = (ms) => new Date(ms + 19800e3).toISOString().slice(0, 10);
const istMin = (ms) => { const t = new Date(ms + 19800e3); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const dDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

// Upstox instruments file -> { SYM: [{ key, sym, K, exp, lot }] } (sirf stock CE). Ek process mein ek hi baar.
let IC = null;
export async function stockCalls() {
  if (IC) return IC;
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
  const L = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString()), m = {};
  for (const x of L) {
    if (x.segment !== 'NSE_FO' || x.instrument_type !== 'CE' || (x.underlying_type && x.underlying_type !== 'EQUITY')) continue;
    const s = x.underlying_symbol || x.asset_symbol; if (!s) continue;
    (m[s] ||= []).push({ key: x.instrument_key, sym: x.trading_symbol, K: +x.strike_price, exp: istDay(+x.expiry), lot: +x.lot_size });
  }
  IC = m; return m;
}
// contracts [{K, exp, ...}] -> chuna hua call ya null. oi = { key: open interest } (abhi ka quote) diya ho to sabse paas ke 3 strikes mein
// se (paas wala pehle) pehla jisme OI > 0 ho: kuch stocks ke ATM strike mein koi sauda hi nahi hota (jaise SAIL 140 CE, 31 Dec OI 0).
export function chooseCall(contracts, d, spot, minDays = 3, oi = null) {
  if (!(spot > 0)) return null;
  const ex = [...new Set((contracts || []).map((c) => c.exp))].filter((e) => dDays(d, e) >= minDays).sort()[0]; if (!ex) return null;
  const C = contracts.filter((c) => c.exp === ex && c.K > 0).sort((a, b) => Math.abs(a.K - spot) - Math.abs(b.K - spot) || a.K - b.K);
  if (!C.length) return null;
  if (oi) { const z = C.slice(0, 3).find((c) => oi[c.key] > 0); if (z) return z; }
  return C[0];
}
// abhi ka OI (Upstox quotes) -> { key: oi }. Fail ho to null (tab seedha ATM).
export async function liveOi(U, keys) {
  try { const m = {}; const K = [...new Set(keys)].filter(Boolean);
    for (let i = 0; i < K.length; i += 400) { const d = (await U.upstoxJson('https://api.upstox.com/v2/market-quote/quotes?instrument_key=' + K.slice(i, i + 400).map(encodeURIComponent).join(','))).data || {};
      for (const v of Object.values(d)) if (v?.instrument_token) m[v.instrument_token] = +v.oi || 0; }
    return m; } catch (e) { if (/401/.test(e.message)) throw e; return null; }
}
// call ke paas wale strikes (OI dekhne ke liye)
export function nearKeys(contracts, d, spot, minDays = 3) {
  const ex = [...new Set((contracts || []).map((c) => c.exp))].filter((e) => dDays(d, e) >= minDays).sort()[0]; if (!ex || !(spot > 0)) return [];
  return contracts.filter((c) => c.exp === ex && c.K > 0).sort((a, b) => Math.abs(a.K - spot) - Math.abs(b.K - spot) || a.K - b.K).slice(0, 3).map((c) => c.key);
}
export const optName = (o) => o ? `${o.K} CE ${new Date(o.exp + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : '?';
// c: [[ms,o,h,l,c,v]] ek din ki 5-min candles (purane se naye). Entry minute m (candle shuru) ka CLOSE; candle na ho to us se pehle ka aakhri close.
export function optAtClose(c, m) {
  let last = null; for (const z of c || []) { const k = istMin(z[0]); if (k > m) break; if (+z[4] > 0) last = z; }
  if (!last) return null; const k = istMin(last[0]);
  return { px: +last[4], at: hm(k + 5), stale: k !== m };
}
// candle minute m ka OPEN (exit 09:15 open); na ho to din ki pehli candle ka open agar `upto` minute tak shuru hui ho
export function optAtOpen(c, m, upto = m + 30) {
  for (const z of c || []) { const k = istMin(z[0]); if (k < m) continue; if (k > upto) return null; if (+z[1] > 0) return { px: +z[1], at: hm(k), stale: k !== m }; }
  return null;
}
// 15-min bar ke beech ka andaza (iceberg ka stop/target bar ke andar laga): us bar ki beech wali 5-min candle ka (open+close)/2; na ho to pehle ka aakhri close
export function optMid(c, m15) {
  const z = (c || []).find((x) => istMin(x[0]) === m15 + 5);
  if (z && +z[1] > 0) return { px: Math.round((+z[1] + +z[4]) / 2 * 100) / 100, at: hm(m15 + 7), stale: false };
  return optAtClose(c, m15 + 5);
}
export function optTrade(entry, exit, lot, cost = OPT_COST) {
  if (!(entry > 0) || !(exit >= 0) || !(lot > 0)) return null;
  const gross = Math.round((exit - entry) * lot * 100) / 100;
  return { q: lot, entry, exit, gross, cost, net: Math.round((gross - cost) * 100) / 100 };
}
