// PAPER RESEARCH ONLY: Upstox expired options data kitna purana milta hai, sirf jaanch.
import { upstoxJson } from '../upstox.js';
const enc = encodeURIComponent, B = 'https://api.upstox.com';
for (const k of ['NSE_INDEX|Nifty 50', 'NSE_INDEX|Nifty Bank', 'BSE_INDEX|SENSEX']) {
  try {
    const E = ((await upstoxJson(`${B}/v2/expired-instruments/expiries?instrument_key=${enc(k)}`)).data || []).sort();
    console.log(k, 'expiries', E.length, E[0], E.at(-1), JSON.stringify(E.slice(0, 6)));
    const e = E[0]; const c = (await upstoxJson(`${B}/v2/expired-instruments/option/contract?instrument_key=${enc(k)}&expiry_date=${e}`)).data || [];
    console.log(' options on', e, c.length, JSON.stringify(c[0] || {}).slice(0, 300));
    const o = c[Math.floor(c.length / 2)];
    if (o) { const d0 = new Date(Date.parse(e) - 10 * 864e5).toISOString().slice(0, 10);
      const h = await upstoxJson(`${B}/v2/expired-instruments/historical-candle/${enc(o.instrument_key)}/1minute/${e}/${d0}`);
      const cs = h.data?.candles || []; console.log(' candles', o.trading_symbol, cs.length, JSON.stringify(cs.at(-1)), JSON.stringify(cs[0])); }
  } catch (err) { console.log(k, 'ERR', err.message); }
}
