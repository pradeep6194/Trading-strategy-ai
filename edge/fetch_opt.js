// PAPER RESEARCH ONLY: expired index options (Oct 2024 se), har expiry ke aakhri ~3 trading din, spot ke +-3.5% strikes, 5-min candles.
// node edge/fetch_opt.js NIFTY  -> edge/data/NIFTY_opt.json.gz. Koi order nahi.
import fs from 'node:fs'; import zlib from 'node:zlib';
import { upstoxJson } from '../upstox.js';
const enc = encodeURIComponent, B = 'https://api.upstox.com';
const CFG = { NIFTY: ['NSE_INDEX|Nifty 50', 100], BANKNIFTY: ['NSE_INDEX|Nifty Bank', 100], SENSEX: ['BSE_INDEX|SENSEX', 200] };
const s = process.argv[2], [key, step] = CFG[s];
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const daily = (await upstoxJson(`${B}/v3/historical-candle/${enc(key)}/days/1/${iso(Date.now())}/2024-09-01`)).data.candles.map((c) => [c[0].slice(0, 10), c[4]]).sort();
const prevClose = (e) => { let v = null; for (const [d, c] of daily) if (d < e) v = c; return v; };
const E = ((await upstoxJson(`${B}/v2/expired-instruments/expiries?instrument_key=${enc(key)}`)).data || []).sort();
const out = {}; fs.mkdirSync('edge/data', { recursive: true });
let n = 0;
for (const e of E) {
  const S = prevClose(e); if (!S) continue;
  let C = []; try { C = (await upstoxJson(`${B}/v2/expired-instruments/option/contract?instrument_key=${enc(key)}&expiry_date=${e}`)).data || []; } catch (er) { console.log(e, 'contract err', er.message); continue; }
  C = C.filter((c) => Math.abs(c.strike_price / S - 1) <= 0.035 && c.strike_price % step === 0);
  const from = iso(Date.parse(e) - 6 * 864e5), X = { S, lot: C[0]?.lot_size, k: {} };
  for (const c of C) {
    try { const h = await upstoxJson(`${B}/v2/expired-instruments/historical-candle/${enc(c.instrument_key)}/5minute/${e}/${from}`);
      X.k[`${c.strike_price}${c.instrument_type}`] = (h.data?.candles || []).map((r) => [r[0].slice(0, 16), r[1], r[2], r[3], r[4], r[5]]).sort((a, b) => a[0] < b[0] ? -1 : 1); n++;
    } catch (er) { if (/401/.test(er.message)) throw er; console.log(e, c.trading_symbol, 'err', er.message.slice(0, 80)); }
  }
  out[e] = X; console.log(s, e, 'S', S, 'contracts', Object.keys(X.k).length, 'total req', n);
}
fs.writeFileSync(`edge/data/${s}_opt.json.gz`, zlib.gzipSync(JSON.stringify(out)));
console.log('DONE', s, Object.keys(out).length, 'expiries');
