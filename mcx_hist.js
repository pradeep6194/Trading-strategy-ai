// mcx_hist.js — research only (Pradeep, 31 Dec 2026: "Crude oil or natural gass pr bhi try karo ise", "Gold pr bhi").
// MCX CRUDEOIL, NATURALGAS, GOLD futures ki 15-min history (expired + chalu contracts) download karke mcxdata/ mein JSON likhta hai.
// Koi order nahi, Supabase mein kuch nahi likhta, koi paper strategy nahi chhoota. GitHub Actions (mcxhist.yml) par chalta hai, token wahan.
import zlib from 'node:zlib';
import fs from 'node:fs';
import * as U from './upstox.js';
U.limiter.gap = 1000; // live engines ke liye Upstox limit khaali rahe
const SYMS = (process.env.SYMS || 'CRUDEOIL,NATURALGAS,GOLD').split(','), FROM = process.env.FROM || '2021-11-01';
const enc = encodeURIComponent, addD = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const C = (j) => (j?.data?.candles || []).map((r) => [r[0], +r[1], +r[2], +r[3], +r[4], +r[5] || 0, +r[6] || 0]);
fs.mkdirSync('mcxdata', { recursive: true });
const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz');
const M = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString());
const out = { made: new Date().toISOString(), from: FROM, syms: {} };
for (const s of SYMS) {
  const live = M.filter((x) => x.segment === 'MCX_FO' && x.instrument_type === 'FUT' && x.underlying_symbol === s).sort((a, b) => a.expiry - b.expiry);
  const S = out.syms[s] = { master: live.slice(0, 2), contracts: [], errors: [] };
  if (!live.length) { S.errors.push('master mein FUT nahi'); continue; }
  const ukey = live[0].underlying_key; S.ukey = ukey;
  // spot/commodity key (MCX_COM|..) ki history: kya Upstox deta hai? (expired MCX futures nahi deta)
  try { const t0 = await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(ukey)}/minutes/15/2022-01-28/2022-01-03`); S.spotProbe = (t0.data?.candles || []).length; }
  catch (e) { S.spotProbe = 'err ' + e.message.slice(0, 140); if (/401/.test(e.message)) throw e; }
  log(s, 'spot probe', S.spotProbe);
  if (typeof S.spotProbe === 'number' && S.spotProbe > 0) { const bars = [];
    for (let a = FROM; a <= today; a = addD(a, 28)) { const b = addD(a, 27) < today ? addD(a, 27) : today;
      try { bars.push(...C(await U.upstoxJson(`https://api.upstox.com/v3/historical-candle/${enc(ukey)}/minutes/15/${b}/${a}`))); } catch (e) { S.errors.push(`spot ${a}: ${e.message.slice(0, 100)}`); if (/401/.test(e.message)) throw e; } }
    bars.sort((x, y) => (x[0] < y[0] ? -1 : 1)); S.spot = bars; log(s, 'spot bars', bars.length, bars[0]?.[0], bars.at(-1)?.[0]); }
  let E = [];
  for (const k of [ukey, `MCX_FO|${s}`, `MCX_COM|${s}`].filter(Boolean)) {
    try { E = ((await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/expiries?instrument_key=${enc(k)}`)).data || []); S.ekey = k; if (E.length) break; }
    catch (e) { S.errors.push(`expiries ${k}: ${e.message.slice(0, 140)}`); if (/401/.test(e.message)) throw e; } }
  log(s, 'ukey', ukey, 'expired expiries', E.length, E.slice(0, 3), E.slice(-3));
  const L = [];
  for (const e of E.filter((e) => e >= FROM && e < today).sort()) {
    try { const c = (await U.upstoxJson(`https://api.upstox.com/v2/expired-instruments/future/contract?instrument_key=${enc(S.ekey)}&expiry_date=${e}`)).data || [];
      const f = c.find((x) => (x.underlying_symbol || x.trading_symbol || '').toUpperCase().startsWith(s)) || c[0];
      if (f) L.push({ exp: e, key: f.instrument_key, lot: +f.lot_size, sym: f.trading_symbol, live: false, raw: f }); }
    catch (err) { S.errors.push(`contract ${e}: ${err.message.slice(0, 120)}`); if (/401/.test(err.message)) throw err; } }
  for (const x of live) { const e = new Date(+x.expiry + 19800e3).toISOString().slice(0, 10); if (e >= today) L.push({ exp: e, key: x.instrument_key, lot: +x.lot_size, sym: x.trading_symbol, live: true }); }
  L.sort((a, b) => (a.exp < b.exp ? -1 : 1));
  // har contract: pichhle contract ki expiry se 20 din pehle se apni expiry tak (rollover ke liye overlap). Chalu contract: aaj tak.
  for (let i = 0; i < L.length; i++) { const f = L[i], a0 = i ? addD(L[i - 1].exp, -20) : FROM, end = f.exp < today ? f.exp : today, bars = [];
    if (i > 2 && f.live && L[i - 1].live && L[i - 2].live) break; // aage ke door wale chalu contract nahi chahiye
    for (let a = a0 < FROM ? FROM : a0; a <= end; a = addD(a, 28)) { const b = addD(a, 27) < end ? addD(a, 27) : end;
      const p = f.live ? `https://api.upstox.com/v3/historical-candle/${enc(f.key)}/minutes/15/${b}/${a}` : `https://api.upstox.com/v2/expired-instruments/historical-candle/${enc(f.key)}/15minute/${b}/${a}`;
      try { bars.push(...C(await U.upstoxJson(p))); } catch (e) { S.errors.push(`${f.sym} ${a}..${b}: ${e.message.slice(0, 120)}`); if (/401/.test(e.message)) throw e; } }
    bars.sort((x, y) => (x[0] < y[0] ? -1 : 1)); S.contracts.push({ ...f, raw: undefined, rawLot: f.raw?.lot_size, bars });
    log(s, f.sym, f.exp, f.live ? 'live' : 'expired', bars.length, bars[0]?.[0], bars.at(-1)?.[0]); }
}
fs.writeFileSync('mcxdata/mcx15.json', JSON.stringify(out));
const sum = Object.fromEntries(Object.entries(out.syms).map(([s, S]) => [s, { ukey: S.ukey, ekey: S.ekey, n: S.contracts.length, bars: S.contracts.reduce((t, c) => t + c.bars.length, 0), first: S.contracts.find((c) => c.bars.length)?.bars[0]?.[0], errs: S.errors.slice(0, 8), spotProbe: S.spotProbe, spotBars: S.spot?.length, master: S.master.map((x) => ({ ts: x.trading_symbol, lot: x.lot_size, tick: x.tick_size, mult: x.qty_multiplier, ukey: x.underlying_key, ut: x.underlying_type })) }]));
console.log(JSON.stringify(sum, null, 1));
