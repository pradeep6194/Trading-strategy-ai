// ob_feeds.js — network layer. Every fetcher is FAIL-SOFT: returns null on failure, never throws into the engine.
// Secrets come only from env: UPSTOX_ANALYTICS_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { normCandles, ok, ist, mean } from './ob_lib.js';
import { pageAll } from './sb.js';

const gunzip = promisify(zlib.gunzip);
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ───────────────────────── http ─────────────────────────
export async function http(url, { headers = {}, timeout = 15000, retries = 2, raw = false, method = 'GET', body } = {}) {
  let err;
  for (let i = 0; i <= retries; i++) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(url, { method, headers: { 'User-Agent': UA, ...headers }, signal: ac.signal, body });
      clearTimeout(t);
      if (r.status === 429) { await sleep(1000 * (i + 1)); err = new Error('429'); continue; }
      if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; e.body = (await r.text()).slice(0, 200); throw e; }
      return raw ? r : await r.json();
    } catch (e) { clearTimeout(t); err = e; if (e.status && e.status < 500 && e.status !== 429) break; await sleep(400 * (i + 1)); }
  }
  throw err;
}
const soft = async (label, fn) => { try { return await fn(); } catch (e) { log('feed-fail', label, e.status || '', e.message); return null; } };

// ───────────────────────── Supabase (tiny REST client) ─────────────────────────
const SU = process.env.SUPABASE_URL, SK = process.env.SUPABASE_SERVICE_ROLE_KEY;
// User-Agent override zaroori: Supabase secret key browser jaisa UA dekh kar 401 deta hai (http() default Chrome UA bhejta hai).
const sbH = (extra = {}) => ({ apikey: SK, Authorization: `Bearer ${SK}`, 'Content-Type': 'application/json', 'User-Agent': 'trading-lab-ob', ...extra });
export const db = {
  enabled: !!(SU && SK),
  async select(table, qs = '') { if (!this.enabled) return []; return http(`${SU}/rest/v1/${table}?${qs}`, { headers: sbH() }); },
  all(table, qs, max) { return pageAll((t, q) => this.select(t, q), table, qs, max); }, // 1000 se zyada rows bhi (sb.js)
  async upsert(table, rows, onConflict) {
    if (!this.enabled || !rows.length) return; const q = onConflict ? `?on_conflict=${onConflict}` : '';
    await http(`${SU}/rest/v1/${table}${q}`, { method: 'POST', headers: sbH({ Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(rows), raw: true });
  },
  async insert(table, rows) { if (!this.enabled || !rows.length) return; await http(`${SU}/rest/v1/${table}`, { method: 'POST', headers: sbH({ Prefer: 'return=minimal' }), body: JSON.stringify(rows), raw: true }); },
  async del(table, qs) { if (!this.enabled) return; await http(`${SU}/rest/v1/${table}?${qs}`, { method: 'DELETE', headers: sbH({ Prefer: 'return=minimal' }), raw: true }); },
  async kvGet(k) { const r = await soft('kvGet', () => this.select('lab_kv', `select=v&k=eq.${encodeURIComponent(k)}`)); return r?.[0]?.v ?? null; },
  async kvSet(k, v) { return soft('kvSet', () => this.upsert('lab_kv', [{ k, v, updated_at: new Date().toISOString() }], 'k')); },
};

// ───────────────────────── Upstox ─────────────────────────
const UP = 'https://api.upstox.com';
const TOKEN = () => process.env.UPSTOX_ANALYTICS_TOKEN;
const upH = () => ({ Accept: 'application/json', Authorization: `Bearer ${TOKEN()}` });
const enc = encodeURIComponent;
let queue = Promise.resolve(); // serialise calls: ~15 req/s max, well inside Upstox limits (50/s, 500/min, 2000/30min)
function up(path) { const p = queue.then(() => sleep(60)).then(() => http(UP + path, { headers: upH() })); queue = p.catch(() => {}); return p; }

export const upstox = {
  enabled: () => !!TOKEN(),
  // daily candles, ascending
  async daily(key, days = 400) {
    const to = ist(Date.now()).date, from = ist(Date.now() - days * 86400000).date;
    return soft('daily ' + key, async () => normCandles((await up(`/v3/historical-candle/${enc(key)}/days/1/${to}/${from}`)).data?.candles));
  },
  // today's 1-minute candles (index/equity/futures; futures carry oi)
  async intraday1m(key) { return soft('1m ' + key, async () => normCandles((await up(`/v3/historical-candle/intraday/${enc(key)}/minutes/1`)).data?.candles)); },
  // N-minute historical (last `days` calendar days) — used for 15m structure
  async minutes(key, interval, days = 10) {
    const to = ist(Date.now()).date, from = ist(Date.now() - days * 86400000).date;
    return soft(`m${interval} ${key}`, async () => normCandles((await up(`/v3/historical-candle/${enc(key)}/minutes/${interval}/${to}/${from}`)).data?.candles));
  },
  // full quotes. Response keys look like "NSE_FO:SYMBOL" so we index by instrument_token.
  async quotes(keys) {
    if (!keys.length) return new Map(); const out = new Map();
    for (let i = 0; i < keys.length; i += 40) {
      const part = keys.slice(i, i + 40);
      const r = await soft('quotes', () => up(`/v2/market-quote/quotes?instrument_key=${enc(part.join(','))}`)); if (!r?.data) continue;
      for (const [k, q] of Object.entries(r.data)) {
        const tok = q.instrument_token || k; const d = q.depth || {};
        const bq = ok(q.total_buy_quantity) && q.total_buy_quantity > 0 ? q.total_buy_quantity : (d.buy || []).reduce((s, x) => s + (x.quantity || 0), 0);
        const aq = ok(q.total_sell_quantity) && q.total_sell_quantity > 0 ? q.total_sell_quantity : (d.sell || []).reduce((s, x) => s + (x.quantity || 0), 0);
        const row = { key: tok, ltp: q.last_price, vol: q.volume, oi: q.oi, poi: q.previous_oi, bid: d.buy?.[0]?.price || 0, ask: d.sell?.[0]?.price || 0, bq, aq, ohlc: q.ohlc, chg: q.net_change, t: +q.last_trade_time || Date.now() }; out.set(tok, row); out.set(k.replace(':', '|'), row);
      }
    }
    return out;
  },
  async contracts(key, expiry) { return soft('contracts ' + key, async () => (await up(`/v2/option/contract?instrument_key=${enc(key)}${expiry ? '&expiry_date=' + expiry : ''}`)).data || []); },
  async chain(key, expiry) { return soft(`chain ${key} ${expiry}`, async () => (await up(`/v2/option/chain?instrument_key=${enc(key)}&expiry_date=${expiry}`)).data || null); },
};

// instrument master (equity keys + futures) — one download per run
export async function loadMaster() {
  const out = { eq: new Map(), fut: new Map(), lot: new Map() }; const today0 = Date.parse(ist(Date.now()).date + 'T00:00:00+05:30');
  for (const ex of ['NSE', 'BSE']) {
    const arr = await soft('master ' + ex, async () => {
      const r = await http(`https://assets.upstox.com/market-quote/instruments/exchange/${ex}.json.gz`, { raw: true, timeout: 60000 });
      return JSON.parse((await gunzip(Buffer.from(await r.arrayBuffer()))).toString());
    }); if (!arr) continue;
    for (const x of arr) {
      if (ex === 'NSE' && x.segment === 'NSE_EQ' && x.instrument_type === 'EQ') out.eq.set(x.trading_symbol, { key: x.instrument_key, isin: (x.instrument_key || '').split('|')[1], name: x.name });
      if ((x.segment === 'NSE_FO' || x.segment === 'BSE_FO') && x.instrument_type === 'FUT' && x.expiry >= today0) {
        const u = x.underlying_symbol, cur = out.fut.get(u); if (!cur || x.expiry < cur.expiry) out.fut.set(u, { key: x.instrument_key, expiry: x.expiry, lot: x.lot_size, sym: x.trading_symbol });
      }
    }
  }
  return out;
}

// ───────────────────────── Yahoo (US markets, crude, DXY, yields, INR, Asia) ─────────────────────────
export const YH = { SPX: '^GSPC', NDX: '^IXIC', DJI: '^DJI', VIXUS: '^VIX', ES: 'ES=F', NQ: 'NQ=F', BRENT: 'BZ=F', WTI: 'CL=F', DXY: 'DX-Y.NYB', US10Y: '^TNX', USDINR: 'INR=X', GOLD: 'GC=F', N225: '^N225', HSI: '^HSI', KOSPI: '^KS11' };
export async function yahooQuote(sym) {
  return soft('yahoo ' + sym, async () => {
    const j = await http(`https://query1.finance.yahoo.com/v8/finance/chart/${enc(sym)}?range=5d&interval=1d`, { retries: 1 });
    const r = j.chart?.result?.[0]; if (!r) return null; const c = (r.indicators?.quote?.[0]?.close || []).filter(ok);
    const last = ok(r.meta?.regularMarketPrice) ? r.meta.regularMarketPrice : c[c.length - 1]; const prev = c.length >= 2 ? (c[c.length - 1] === last ? c[c.length - 2] : c[c.length - 1]) : r.meta?.chartPreviousClose;
    if (!ok(last) || !ok(prev) || !prev) return null; return { sym, last, prev, chgPct: (last / prev - 1) * 100, chgAbs: last - prev, asOf: (r.meta?.regularMarketTime || 0) * 1000 };
  });
}
// Ek-ek karke (15 parallel calls par Yahoo 429 deta tha)
export async function globalCues() {
  const o = {}; for (const k of Object.keys(YH)) { const r = await yahooQuote(YH[k]); if (r) o[k] = r; await sleep(300); } return o;
}

// ───────────────────────── NSE: FII/DII participant OI + cash ─────────────────────────
const dmy = (d) => d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4);
export function parseParticipant(txt) {
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); const hi = lines.findIndex((l) => /^client type/i.test(l)); if (hi < 0) return null;
  const hdr = lines[hi].split(',').map((s) => s.trim().toLowerCase()); const rows = {};
  for (const l of lines.slice(hi + 1)) { const p = l.split(','); const name = (p[0] || '').trim().toUpperCase(); if (!name) continue; const o = {}; hdr.forEach((h, i) => { o[h] = +String(p[i] || '').replace(/[^0-9.\-]/g, ''); }); rows[name] = o; }
  return rows;
}
const g = (o, re) => { const k = Object.keys(o).find((x) => re.test(x)); return k ? o[k] : NaN; };
export function fiiDerived(row) {
  if (!row) return null; const fl = g(row, /future index long/), fs = g(row, /future index short/), cl = g(row, /option index call long/), cs = g(row, /option index call short/), pl = g(row, /option index put long/), ps = g(row, /option index put short/);
  if (![fl, fs, cl, cs, pl, ps].every(ok)) return null; const bull = cl + ps, bear = pl + cs;
  return { futLong: fl, futShort: fs, futNet: fl - fs, futRatio: (fl - fs) / (fl + fs || 1), optRatio: (bull - bear) / (bull + bear || 1) };
}
export async function fiiParticipantOI(nowMs = Date.now()) {
  const found = []; // latest two available trading days
  for (let back = 0; back < 9 && found.length < 2; back++) {
    const d = ist(nowMs - back * 86400000); if (d.dow === 0 || d.dow === 6) continue;
    const txt = await soft('fiioi ' + d.date, async () => { const r = await http(`https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${dmy(d.date)}.csv`, { raw: true, retries: 0 }); return r.text(); });
    if (!txt) continue; const rows = parseParticipant(txt); const f = fiiDerived(rows?.FII); if (f) found.push({ date: d.date, ...f });
  }
  if (!found.length) return null; const [a, b] = found; return { date: a.date, ...a, prev: b || null, dFutRatio: b ? a.futRatio - b.futRatio : 0 };
}
export async function fiiDiiCash() {
  return soft('fiidii', async () => {
    const h = await http('https://www.nseindia.com/', { raw: true, retries: 0, headers: { Accept: 'text/html' } }); const ck = (h.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
    const j = await http('https://www.nseindia.com/api/fiidiiTradeReact', { headers: { Cookie: ck, Referer: 'https://www.nseindia.com/', Accept: 'application/json' }, retries: 0 });
    const f = (re) => j.find((x) => re.test(x.category)); const F = f(/FII|FPI/i), D = f(/DII/i);
    return { date: F?.date, fii: F ? +F.netValue : NaN, dii: D ? +D.netValue : NaN };
  });
}

// ───────────────────────── news (Google News RSS) + lexicon ─────────────────────────
const POS = ['surge', 'surges', 'rally', 'rallies', 'jump', 'jumps', 'gain', 'gains', 'rise', 'rises', 'soar', 'soars', 'record high', 'upgrade', 'upgrades', 'beat', 'beats', 'strong', 'bullish', 'outperform', 'buy rating', 'rate cut', 'dovish', 'easing', 'ceasefire', 'deal', 'order win', 'wins order', 'profit up', 'growth', 'optimism', 'recovery', 'rebound', 'boost', 'approval', 'dividend', 'buyback', 'bonus'];
const NEG = ['fall', 'falls', 'plunge', 'plunges', 'slump', 'slumps', 'crash', 'tumble', 'tumbles', 'drop', 'drops', 'slide', 'downgrade', 'downgrades', 'miss', 'misses', 'weak', 'bearish', 'sell-off', 'selloff', 'probe', 'fraud', 'ban', 'war', 'tariff', 'tariffs', 'rate hike', 'hawkish', 'default', 'loss', 'losses', 'recession', 'fear', 'fears', 'concern', 'concerns', 'warning', 'warns', 'penalty', 'raid', 'resign', 'resigns', 'cut target', 'sanction', 'sanctions', 'inflation worries', 'higher for longer'];
const NEGATORS = /\b(no|not|without|fails? to|unlikely|denies?)\b/;
export function headlineScore(t) {
  const s = ' ' + t.toLowerCase() + ' '; let p = 0, n = 0;
  for (const w of POS) if (s.includes(' ' + w + ' ') || s.includes(' ' + w + ',') || s.includes(' ' + w + ':')) p++;
  for (const w of NEG) if (s.includes(' ' + w + ' ') || s.includes(' ' + w + ',') || s.includes(' ' + w + ':')) n++;
  if (NEGATORS.test(s) && p + n > 0) { const x = p; p = n; n = x; } return (p - n) / (p + n + 1);
}
const decode = (x) => x.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export async function news(query, nowMs = Date.now(), maxItems = 25) {
  return soft('news ' + query, async () => {
    const r = await http(`https://news.google.com/rss/search?q=${enc(query + ' when:2d')}&hl=en-IN&gl=IN&ceid=IN:en`, { raw: true, retries: 1 }); const x = await r.text(); const items = [];
    for (const m of x.matchAll(/<item>([\s\S]*?)<\/item>/g)) { const t = /<title>([\s\S]*?)<\/title>/.exec(m[1]); const d = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(m[1]); if (!t) continue; items.push({ title: decode(t[1]).replace(/\s+-\s+[^-]+$/, ''), at: d ? Date.parse(d[1]) : nowMs }); if (items.length >= maxItems) break; }
    let ws = 0, w = 0; const heads = []; for (const it of items) { const age = Math.max(0, (nowMs - it.at) / 3600000), dec = Math.exp(-age / 12); const sc = headlineScore(it.title); ws += sc * dec; w += dec; heads.push({ t: it.title, s: +sc.toFixed(2) }); }
    return { n: items.length, score: w > 0 ? Math.max(-1, Math.min(1, (ws / w) * 3)) : 0, heads: heads.filter((h) => h.s !== 0).slice(0, 3) };
  });
}

// ───────────────────────── fundamentals + dividends (Yahoo quoteSummary, best-effort) ─────────────────────────
let crumb = null;
async function yahooCrumb() {
  if (crumb) return crumb;
  const r = await http('https://fc.yahoo.com', { raw: true, retries: 0 }).catch((e) => e); const resp = r instanceof Response ? r : null;
  const cookie = (resp?.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const c = await http('https://query2.finance.yahoo.com/v1/test/getcrumb', { raw: true, retries: 0, headers: { Cookie: cookie } }); const txt = await c.text();
  crumb = { crumb: txt, cookie }; return crumb;
}
const rv = (o) => (o && typeof o === 'object' ? o.raw : o);
export async function fundamentals(symbol) {
  return soft('fund ' + symbol, async () => {
    const cr = await yahooCrumb(); const j = await http(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/${enc(symbol + '.NS')}?modules=financialData,summaryDetail,calendarEvents,defaultKeyStatistics&crumb=${enc(cr.crumb)}`, { headers: { Cookie: cr.cookie }, retries: 0 });
    const r = j.quoteSummary?.result?.[0]; if (!r) return null; const fd = r.financialData || {}, sd = r.summaryDetail || {}, ce = r.calendarEvents || {};
    return { pe: rv(sd.trailingPE), fpe: rv(sd.forwardPE), divYield: rv(sd.dividendYield), payout: rv(sd.payoutRatio), exDiv: rv(sd.exDividendDate) ? rv(sd.exDividendDate) * 1000 : null, divRate: rv(sd.dividendRate),
      revGrowth: rv(fd.revenueGrowth), earnGrowth: rv(fd.earningsGrowth), margin: rv(fd.profitMargins), roe: rv(fd.returnOnEquity), debtEq: rv(fd.debtToEquity), rec: rv(fd.recommendationMean), target: rv(fd.targetMeanPrice), price: rv(fd.currentPrice),
      earningsAt: (ce.earnings?.earningsDate || []).map((x) => rv(x) * 1000).filter(ok)[0] || null };
  });
}

// ───────────────────────── scheduled events ─────────────────────────
// FOMC decision days (statement 14:00 ET). Source: federalreserve.gov calendars (2026 + tentative 2027 as of Nov-2026 update).
export const FOMC = ['2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17'];
const usDST = (y, m, d) => { // US DST: 2nd Sun Mar .. 1st Sun Nov
  const nth = (mo, wd, n) => { let c = 0; for (let day = 1; day <= 31; day++) { const dt = new Date(Date.UTC(y, mo, day)); if (dt.getUTCMonth() !== mo) break; if (dt.getUTCDay() === wd && ++c === n) return day; } };
  const s = new Date(Date.UTC(y, 2, nth(2, 0, 2))), e = new Date(Date.UTC(y, 10, nth(10, 0, 1))); const t = new Date(Date.UTC(y, m - 1, d)); return t >= s && t < e;
};
export function buildEvents(nowMs, extraJson = process.env.OB_EXTRA_EVENTS) {
  const ev = [];
  for (const d of FOMC) { const [y, m, dd] = d.split('-').map(Number); const utc = Date.UTC(y, m - 1, dd, usDST(y, m, dd) ? 18 : 19, 0); ev.push({ at: utc, name: 'FOMC decision', impact: 3, india: false }); }
  // US jobs report (first Friday, 08:30 ET) — heuristic date; add exact dates via OB_EXTRA_EVENTS if you want precision
  for (let k = -1; k <= 2; k++) { const base = new Date(nowMs); const y = base.getUTCFullYear(), m = base.getUTCMonth() + k; const f = new Date(Date.UTC(y, m, 1)); while (f.getUTCDay() !== 5) f.setUTCDate(f.getUTCDate() + 1); const dd = f.getUTCDate(), yy = f.getUTCFullYear(), mm = f.getUTCMonth() + 1; ev.push({ at: Date.UTC(yy, mm - 1, dd, usDST(yy, mm, dd) ? 12 : 13, 30), name: 'US NFP (approx)', impact: 2, india: false }); }
  // Union Budget
  const by = new Date(nowMs).getUTCFullYear(); for (const y of [by, by + 1]) ev.push({ at: Date.parse(`${y}-02-01T11:00:00+05:30`), name: 'Union Budget', impact: 3, india: true });
  try { for (const e of JSON.parse(extraJson || '[]')) { const at = Date.parse(`${e.date}T${e.time || '10:00'}:00+05:30`); if (ok(at)) ev.push({ at, name: e.name || 'event', impact: e.impact || 2, india: e.india !== false }); } } catch { /* bad env json ignored */ }
  return ev.sort((a, b) => a.at - b.at);
}
// flags for the engine: block entries around India-hours events; damp conviction near big global events
export function eventFlags(nowMs, events = buildEvents(nowMs)) {
  let block = false, damp = 1, volEvent = null, indiaEvent = null; const names = [];
  for (const e of events) {
    const dh = (e.at - nowMs) / 3600000; if (dh < -2 || dh > 36) continue;
    if (e.india && dh > -0.33 && dh < 0.33) block = true;
    if (!e.india && dh > -1 && dh < 14) { damp = Math.min(damp, e.impact >= 3 ? 0.8 : 0.9); }
    if (e.impact >= 3 && dh > 0 && dh < 30) volEvent = e;
    if (e.india && dh > 0 && dh < 3 && !indiaEvent) indiaEvent = e; names.push(`${e.name} in ${dh.toFixed(1)}h`);
  }
  return { block, damp, volEvent, indiaEvent, names };
}

// ───────────────────────── symbol universe ─────────────────────────
export const INDEX = {
  NIFTY: { key: 'NSE_INDEX|Nifty 50', exch: 'NSE', kind: 'index', name: 'Nifty 50' },
  BANKNIFTY: { key: 'NSE_INDEX|Nifty Bank', exch: 'NSE', kind: 'index', name: 'Nifty Bank' },
  SENSEX: { key: 'BSE_INDEX|SENSEX', exch: 'BSE', kind: 'index', name: 'Sensex' },
};
export const VIX_KEY = 'NSE_INDEX|India VIX';
export const DEFAULT_STOCKS = 'RELIANCE,HDFCBANK,ICICIBANK,SBIN,INFY,TCS,AXISBANK,KOTAKBANK,LT,ITC,BHARTIARTL,MARUTI,SUNPHARMA,BAJFINANCE,HINDUNILVR,M&M,TITAN,ONGC,NTPC,TATASTEEL';
export function pickExpiry(contracts, nowMs, { monthly = false, minDte = 0 } = {}) {
  const today = ist(nowMs).date; const ex = [...new Set(contracts.map((c) => c.expiry))].filter((e) => e >= today).sort(); if (!ex.length) return null;
  const dte = (e) => Math.round((Date.parse(e) - Date.parse(today)) / 86400000);
  const cand = ex.filter((e) => dte(e) >= minDte); if (!cand.length) return null;
  if (!monthly) return cand[0]; // nearest weekly/near expiry
  const byMonth = {}; for (const e of cand) byMonth[e.slice(0, 7)] = e; // last expiry of each month = monthly
  return Object.values(byMonth).find((e) => dte(e) >= Math.max(3, minDte)) || cand[0];
}
export { mean };
