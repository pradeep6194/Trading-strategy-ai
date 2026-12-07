import zlib from 'node:zlib';
const H = () => ({ Authorization: 'Bearer ' + process.env.UPSTOX_ANALYTICS_TOKEN, Accept: 'application/json' });
// Upstox limit ~2000 requests / 30 min. Har request ke beech kam se kam `limiter.gap` ms; 429/5xx par exponential backoff.
export const limiter = { gap: 250, last: 0 };
export async function upstoxJson(url) {
  for (let k = 0; k < 10; k++) {
    const w = limiter.last + limiter.gap - Date.now(); if (w > 0) await new Promise(s => setTimeout(s, w)); limiter.last = Date.now();
    const r = await fetch(url, { headers: H() });
    if (r.ok) return r.json();
    if (r.status === 401) throw new Error('upstox 401: UPSTOX_ANALYTICS_TOKEN expire/galat hai');
    if (r.status === 429 || r.status >= 500) { await new Promise(s => setTimeout(s, 1000 * 2 ** k)); continue; }
    throw new Error('upstox ' + r.status + ' ' + (await r.text()).slice(0, 160));
  }
  throw new Error('upstox retries exhausted');
}
export async function instrumentMap() {
  const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
  const l = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString()), m = {};
  for (const x of l) if (x.segment === 'NSE_EQ' && x.instrument_type === 'EQ') m[x.trading_symbol] = x.instrument_key;
  return m;
}
export async function daily(key, from, to) {
  const j = await upstoxJson(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(key)}/days/1/${to}/${from}`);
  return (j.data?.candles || []).map(c => ({ d: c[0].slice(0, 10), o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] })).sort((a, b) => a.d < b.d ? -1 : 1);
}
// NSE index keys: normalized naam (lowercase, bina space) aur trading symbol dono se.
export async function indexMap() {
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  try {
    const r = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
    const l = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString()), m = {};
    for (const x of l) if (x.segment === 'NSE_INDEX') { m[norm(x.name)] = x.instrument_key; m[norm(x.trading_symbol)] = x.instrument_key; }
    return { get: n => m[norm(n)] };
  } catch { return { get: () => null }; }
}
