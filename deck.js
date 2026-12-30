// deck.js — NABZ deck (/deck): ek dark, ghani screen par poora bazaar (Pradeep 30 Dec 2026: "Can you create a page like Bloomberg terminal").
// Apna design, apna naam (NABZ = nabz / pulse). Sirf jaankari: koi order nahi, kisi paper record ko nahi chhoota.
// Naye API (baaki panel pehle se bane API padhte hain: /api/closefade, /api/summary):
//   /api/deck        NIFTY, BANKNIFTY, SENSEX, INDIA VIX, FINNIFTY ka bhav (Upstox quote; market khula ho to 15 s cache, band ho to 5 min)
//   /api/deck/mkt    F&O stocks ka breadth (flow state se, jo /flow page bhi padhta hai): badhe/gire, build-up, sector, top movers, saare stocks ka chhota bhav
//   /api/deck/news   NSE corporate filings (pichhle trading din 3:30 se ab tak, routine chhod kar) + bazaar ki headlines (RSS); 5 min cache
//   /api/deck/c?s=   aaj (ya pichhle session) ke 5-min candle: index Upstox se, stock flow state se; 60 s cache
//   /api/deck/d?s= / /api/deck/h?s=  2 saal ke daily / 5 din ke 15-min candle (stock ya index), chart ke samay aur tulna ke liye
//   /api/deck/s/SYM  ek stock ka poora page (Pradeep 30 Dec: "stock par click karu to poora khule"): 1 saal ke daily candle, 52 hafte ki range,
//   /api/deck/net/SYM  stock ka kaarobaar jaal (group, deal, customer, supplier) source ke saath; network.js dekho
//                    future (bhav, OI, basis, lot), option chain ka saar (PCR, max pain, OI ki deewarein, ATM IV), sector ke saathi, paper trades, khabrein
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ist } from './ob_lib.js';
import { refresh, flowState, snapshot, upstoxGet, quoteMap, candles, SECTOR, mockDay } from './flow.js';
import { parseChain, chainMetrics, atmIV, atmRow } from './ob_lib.js';
import { sb } from './sb.js';
import { stockNet } from './network.js';

const MOCK = process.env.FLOW_MOCK === '1';
export const DECK_IDX = [
  { s: 'NIFTY', nm: 'NIFTY 50', key: 'NSE_INDEX|Nifty 50' },
  { s: 'BANKNIFTY', nm: 'NIFTY BANK', key: 'NSE_INDEX|Nifty Bank' },
  { s: 'SENSEX', nm: 'SENSEX', key: 'BSE_INDEX|SENSEX' },
  { s: 'FINNIFTY', nm: 'NIFTY FIN', key: 'NSE_INDEX|Nifty Fin Service' },
  { s: 'VIX', nm: 'INDIA VIX', key: 'NSE_INDEX|India VIX' }
];
const IDX_BY = Object.fromEntries(DECK_IDX.map((x) => [x.s, x]));
const enc = encodeURIComponent, rd = (x, n = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : null);
export const mktOpen = (now) => { const p = ist(now); return p.dow > 0 && p.dow < 6 && p.min >= 555 && p.min <= 930; };

// Upstox quote -> { ltp, chg, pct, o, h, l, prev }. Index ke quote mein net_change pichhle close se hota hai.
export function idxRow(x, q) {
  if (!q) return { s: x.s, nm: x.nm, ltp: null };
  const L = +q.last_price, ch = Number.isFinite(+q.net_change) ? +q.net_change : null, prev = ch != null ? L - ch : null, o = q.ohlc || {};
  return { s: x.s, nm: x.nm, ltp: rd(L), chg: rd(ch), pct: prev ? rd((ch / prev) * 100) : null, o: rd(+o.open), h: rd(+o.high), l: rd(+o.low), prev: rd(prev) };
}
const QC = { at: 0, v: null, p: null };
async function idxQuotes(now) {
  const ttl = mktOpen(now) ? 15e3 : 300e3;
  if (QC.v && now - QC.at < ttl) return QC.v;
  if (MOCK) { QC.v = { at: new Date(now).toISOString(), live: false, rows: DECK_IDX.map((x, i) => { const L = [26150.4, 59420.1, 85240.7, 27510.2, 12.84][i], ch = [84.2, -120.5, 260.3, 40.1, -0.42][i]; return idxRow(x, { last_price: L, net_change: ch, ohlc: { open: L - ch * 0.6, high: L + Math.abs(ch) * 0.4, low: L - Math.abs(ch) * 1.2 } }); }) }; QC.at = now; return QC.v; }
  if (!QC.p) QC.p = quoteMap(DECK_IDX.map((x) => x.key)).then((m) => {
    const v = { at: new Date().toISOString(), live: mktOpen(Date.now()), rows: DECK_IDX.map((x) => idxRow(x, m.get(x.key))) };
    QC.v = v; QC.at = Date.now(); return v;
  }).finally(() => { QC.p = null; });
  try { return await QC.p; } catch (e) { if (QC.v) return { ...QC.v, stale: e.message }; throw e; }
}

// Breadth: flow state ke saare F&O stocks. rows = [s, ltp, pct, build, sector] (watchlist + search ke liye)
export function breadth(snap) {
  const st = snap?.st || [], up = st.filter((x) => x.pct > 0), dn = st.filter((x) => x.pct < 0);
  const build = { LB: 0, SB: 0, SC: 0, LU: 0 }; for (const x of st) if (build[x.b] != null) build[x.b]++;
  const by = new Map(); for (const x of st) { const k = x.sec || 'Other'; const g = by.get(k) || { sec: k, n: 0, sum: 0, adv: 0 }; g.n++; g.sum += x.pct || 0; if (x.pct > 0) g.adv++; by.set(k, g); }
  const sectors = [...by.values()].map((g) => ({ sec: g.sec, n: g.n, avg: rd(g.sum / g.n), adv: g.adv })).sort((a, b) => b.avg - a.avg);
  const srt = [...st].filter((x) => Number.isFinite(x.pct)).sort((a, b) => b.pct - a.pct), mv = (x) => ({ s: x.s, ltp: x.ltp, pct: x.pct, b: x.b, sec: x.sec, oiP: x.oiP });
  return { at: snap?.at || null, date: snap?.date || null, live: !!snap?.live, phase: snap?.phase || 'idle', done: snap?.done, total: snap?.total, err: snap?.err || null,
    n: st.length, adv: up.length, dec: dn.length, flat: st.length - up.length - dn.length, avg: st.length ? rd(st.reduce((a, x) => a + (x.pct || 0), 0) / st.length) : null,
    build, sectors, gain: srt.slice(0, 8).map(mv), lose: srt.slice(-8).reverse().map(mv), nifty: snap?.idx ? { ltp: snap.idx.ltp, pct: snap.idx.pct } : null,
    rows: st.map((x) => [x.s, x.ltp, x.pct, x.b || null, x.sec || '']) };
}

// News: (1) NSE filings, routine chhod kar (cfnews.js ka NEWS_ROUT), F&O stock wali nishaan ke saath. NSE kai baar server ko 403 deta hai,
// isliye (2) bazaar ki khabrein (headlines) RSS se bhi: pehle jo feed chale. Dono alag, ek fail ho to doosra dikhe.
const NC = { at: 0, v: null, p: null };
export function newsRows(ann, rout, fo, max = 60) {
  return (ann || []).filter((r) => r && r[0] && !rout.test(r[1] || '')).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, max)
    .map((r) => ({ t: r[0], s: r[3] || '', cat: r[1] || '', txt: r[2] || '', fo: fo.has(r[3]) }));
}
export const HEAD_FEEDS = [
  { src: 'Google News', url: 'https://news.google.com/rss/search?q=(Nifty%20OR%20Sensex%20OR%20%22stock%20market%22)%20India%20when:2d&hl=en-IN&gl=IN&ceid=IN:en' },
  { src: 'Economic Times', url: 'https://economictimes.indiatimes.com/markets/stocks/news/rssfeeds/2146842.cms' },
  { src: 'Moneycontrol', url: 'https://www.moneycontrol.com/rss/marketreports.xml' }
];
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unx = (x) => String(x || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();
// RSS 2.0 -> [{ t: ISO, title, src, url }] naya pehle. url sirf http(s).
export function parseRss(xml, src, max = 40) {
  const out = [];
  for (const it of String(xml || '').split(/<item[\s>]/i).slice(1)) {
    const tag = (k) => { const m = it.match(new RegExp(`<${k}[^>]*>([\\s\\S]*?)</${k}>`, 'i')); return m ? unx(m[1]) : ''; };
    let title = tag('title'); const so = tag('source') || src, url = tag('link'), ms = Date.parse(tag('pubDate'));
    if (!title) continue; if (so && title.endsWith(' - ' + so)) title = title.slice(0, -(so.length + 3));
    out.push({ t: Number.isFinite(ms) ? new Date(ms).toISOString() : null, title: title.slice(0, 220), src: so.slice(0, 40), url: /^https?:\/\//.test(url) ? url : null });
  }
  return out.sort((a, b) => (b.t || '').localeCompare(a.t || '')).slice(0, max);
}
async function headlines() {
  const errs = [];
  for (const f of HEAD_FEEDS) {
    try { const r = await fetch(f.url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/rss+xml,application/xml,text/xml,*/*' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status); const rows = parseRss(await r.text(), f.src); if (!rows.length) throw new Error('khaali');
      return { src: f.src, rows };
    } catch (e) { errs.push(`${f.src}: ${e.message}`); }
  }
  return { error: errs.join(' · ') };
}
async function filings(N, fo) {
  const { nseCookie, annFetch } = await import('./newsnse.js'), d = ist(Date.now()).date, from = prevWd(d), ck = await nseCookie();
  const ann = await annFetch(null, dmy(from), dmy(d), ck), cut = `${from} 15:30:00`;
  return { from, rows: newsRows(ann.filter((r) => r[0] > cut), N.NEWS_ROUT, fo) };
}
const prevWd = (d) => { let t = Date.parse(d + 'T12:00:00Z'); do t -= 864e5; while ([0, 6].includes(new Date(t).getUTCDay())); return new Date(t).toISOString().slice(0, 10); };
const dmy = (d) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
async function news(now) {
  if (NC.v && now - NC.at < 300e3) return NC.v;
  const N = await import('./cfnews.js'), fo = new Set(Object.keys(SECTOR));
  if (MOCK) { const d = ist(now).date; NC.v = { at: new Date(now).toISOString(), nse: { from: prevWd(d), rows: newsRows([[`${d} 14:05:11`, 'Outcome of Board Meeting', 'Board approved interim dividend of Rs 5 per share', 'RELIANCE'], [`${d} 12:40:02`, 'Analysts/Institutional Investor Meet/Con. Call Updates', 'Schedule of analyst meet', 'TCS'], [`${d} 11:02:45`, 'Acquisition', 'Company acquires 51% stake in a renewable energy firm', 'NTPC'], [`${d} 09:31:10`, 'Press Release', 'Bags order worth Rs 1,200 crore', 'SMALLCO']], N.NEWS_ROUT, fo) },
    head: { src: 'mock', rows: [{ t: new Date(now - 36e5).toISOString(), title: 'Sensex, Nifty end lower as banks drag', src: 'mock', url: null }] } }; NC.at = now; return NC.v; }
  if (!NC.p) NC.p = (async () => {
    const [a, b] = await Promise.allSettled([filings(N, fo), headlines()]);
    const v = { at: new Date().toISOString(), nse: a.status === 'fulfilled' ? a.value : { error: a.reason?.message || 'NSE nahi mila' }, head: b.status === 'fulfilled' ? b.value : { error: b.reason?.message } };
    if (v.nse.error && NC.v?.nse?.rows) v.nse = { ...NC.v.nse, stale: v.nse.error };
    if (v.head.error && NC.v?.head?.rows) v.head = { ...NC.v.head, stale: v.head.error };
    NC.v = v; NC.at = Date.now(); return v;
  })().finally(() => { NC.p = null; });
  return NC.p;
}

// Chart: 5-min candle [t,o,h,l,c,v]. Index: Upstox intraday (aaj), khaali ho to pichhle 7 din ka 5-min aur aakhri din. Stock: flow state.
const CC = new Map();
export const lastDay = (C) => { if (!C.length) return C; const d = ist(C[C.length - 1][0]).date; return C.filter((k) => ist(k[0]).date === d); };
async function chart(sym, now) {
  const ix = IDX_BY[sym];
  if (!ix) {
    await refresh(now); const x = flowState.st.get(sym);
    if (!x?.c?.length) { const e = new Error(flowState.phase === 'ready' ? `${sym} F&O list mein nahi mila` : 'Market data abhi load ho raha hai'); e.code = 404; throw e; }
    return { s: sym, kind: 'stk', date: flowState.date, c: x.c.map((k) => k.slice(0, 6)), prev: x.prev ?? null };
  }
  const c0 = CC.get(sym); if (c0 && now - c0.at < (mktOpen(now) ? 60e3 : 600e3)) return c0.v;
  let C;
  if (MOCK) { const m = mockDay(now, sym.length * 3, 75); C = m.idx.c.map((k) => { const f = { NIFTY: 1, BANKNIFTY: 2.27, SENSEX: 3.26, FINNIFTY: 1.05, VIX: 0.0005 }[sym] || 1; return [k[0], ...k.slice(1, 5).map((v) => rd(v * f)), k[5]]; }); }
  else {
    C = candles((await upstoxGet(`/v3/historical-candle/intraday/${enc(ix.key)}/minutes/5`)).data?.candles).reverse();
    if (!C.length) { const to = ist(now).date, from = new Date(Date.parse(to) - 7 * 864e5).toISOString().slice(0, 10);
      C = lastDay(candles((await upstoxGet(`/v3/historical-candle/${enc(ix.key)}/minutes/5/${to}/${from}`)).data?.candles).sort((a, b) => a[0] - b[0])); }
  }
  C = C.filter((k) => k && Number.isFinite(k[4])).sort((a, b) => a[0] - b[0]).map((k) => k.slice(0, 6));
  const v = { s: sym, kind: 'idx', nm: ix.nm, date: C.length ? ist(C[C.length - 1][0]).date : null, c: C };
  CC.set(sym, { at: now, v }); return v;
}

// ───────── /api/deck/s/SYM: stock page. Har hissa alag try: ek fail ho to baaki dikhe ─────────
const SV = new Map(); // `${sym}|${part}` -> { at, v }
async function memo(k, ttl, f) { const c = SV.get(k), now = Date.now(); if (c && now - c.at < ttl) return c.v; const v = await f(); SV.set(k, { at: Date.now(), v }); while (SV.size > 300) SV.delete(SV.keys().next().value); return v; }
const part = async (f) => { try { return await f(); } catch (e) { return { error: e.message }; } };
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export function dailyStats(D, ltp) { // D: [[t,o,h,l,c,v]] purane se naye
  if (!D.length) return null; const Y = D.slice(-250), L = ltp ?? D[D.length - 1][4], hi = Math.max(...Y.map((k) => k[2])), lo = Math.min(...Y.map((k) => k[3]));
  const v20 = D.slice(-21, -1).map((k) => k[5]).filter((v) => v > 0), cl = (n) => (D.length > n ? D[D.length - 1 - n][4] : null), ch = (n) => { const c = cl(n); return c ? rd((L / c - 1) * 100) : null; };
  const sma = (n) => (D.length >= n ? rd(D.slice(-n).reduce((a, k) => a + k[4], 0) / n) : null);
  return { hi52: rd(hi), lo52: rd(lo), pos52: hi > lo ? rd(((L - lo) / (hi - lo)) * 100, 0) : null, avgVol20: v20.length ? Math.round(v20.reduce((a, v) => a + v, 0) / v20.length) : null,
    ch5: ch(5), ch21: ch(21), ch63: ch(63), ch250: ch(Math.min(250, D.length - 1)), sma20: sma(20), sma50: sma(50), sma200: sma(200) };
}
export function chainSummary(ch) { // parseChain ka nateeja -> page ka chhota saar
  if (!ch?.rows?.length) return null; const M = chainMetrics(ch), a = atmRow(ch), iv = atmIV(ch), i = ch.rows.indexOf(a);
  const near = ch.rows.slice(Math.max(0, i - 4), i + 5).map((r) => ({ k: r.k, ce: r.ce ? { ltp: rd(r.ce.ltp), oi: r.ce.oi, doi: r.ce.oi - r.ce.poi } : null, pe: r.pe ? { ltp: rd(r.pe.ltp), oi: r.pe.oi, doi: r.pe.oi - r.pe.poi } : null }));
  return { expiry: ch.expiry, spot: rd(ch.spot), atm: a.k, pcr: rd(M.pcr), maxPain: M.maxPain, iv: Number.isFinite(iv) ? rd(iv * 100, 1) : null,
    straddle: a.ce && a.pe ? rd(a.ce.ltp + a.pe.ltp) : null, callWalls: M.callWalls, putWalls: M.putWalls, near };
}
async function optChain(x, now) {
  return memo(x.s + '|oc', mktOpen(now) ? 120e3 : 900e3, async () => {
    const today = ist(now).date;
    const c = (await upstoxGet(`/v2/option/contract?instrument_key=${enc(x.eq)}`)).data || [];
    const exp = [...new Set(c.map((z) => String(z.expiry || '').slice(0, 10)).filter((e) => e >= today))].sort().find((e) => Date.parse(e + 'T15:30:00+05:30') > now);
    if (!exp) return { error: 'expiry nahi mili' };
    const ch = parseChain((await upstoxGet(`/v2/option/chain?instrument_key=${enc(x.eq)}&expiry_date=${exp}`)).data || [], now);
    return chainSummary(ch) || { error: 'option chain khaali mila' };
  });
}
async function stockNews(x) {
  return memo(x.s + '|news', 600e3, async () => {
    const q = encodeURIComponent(`"${String(x.nm || x.s).replace(/\b(LIMITED|LTD\.?)\b/gi, '').trim()}" OR "${x.s}" share when:14d`);
    const r = await fetch(`https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('khabrein: HTTP ' + r.status); return { src: 'Google News', rows: parseRss(await r.text(), 'Google News', 15) };
  });
}
async function stockTrades(sym) {
  if (MOCK || !process.env.SUPABASE_URL) return { rows: [], note: 'database nahi (mock)' };
  return memo(sym + '|tr', 120e3, async () => {
    const [t, s] = await Promise.all([sb.select('lab_trades', `symbol=eq.${enc(sym)}&select=strategy_id,entry_at,exit_at,entry,exit,qty,net,reason,source&order=exit_at.desc&limit=20`), sb.select('lab_strategies', 'select=id,name,stage')]);
    const nm = Object.fromEntries(s.map((z) => [z.id, z]));
    const rows = t.map((z) => ({ ...z, name: nm[z.strategy_id]?.name || z.strategy_id, stage: nm[z.strategy_id]?.stage || null, reason: String(z.reason || '').slice(0, 140) }));
    const pp = rows.filter((z) => z.source === 'paper');
    return { rows, n: pp.length, net: Math.round(pp.reduce((a, z) => a + Number(z.net || 0), 0)), win: pp.filter((z) => z.net > 0).length };
  });
}
// Daily (2 saal+) aur 15-min (pichhle ~7 din) candle: stock (NSE share) ya index. Chart ke samay (1D..2Y) aur tulna (compare) ke liye.
const keyOf = (sym) => IDX_BY[sym]?.key || flowState.st.get(sym)?.eq || null;
function mockBars(seed, n, stepMs, endMs, base) { const R = []; let p = base; for (let i = n; i > 0; i--) { const o = p, c = o * (1 + Math.sin((i + seed) / 9) * 0.006 + ((((i + seed) * 7919) % 13) - 6) / 900); R.push([endMs - i * stepMs, rd(o), rd(Math.max(o, c) * 1.004), rd(Math.min(o, c) * 0.996), rd(c), 1e5 + (((i + seed) * 104729) % 9e5)]); p = c; } return R; }
async function dailyOf(sym, key, now, base) {
  return memo(sym + '|d', 6 * 36e5, async () => {
    if (MOCK) return mockBars(sym.length * 7, 560, 864e5, Date.parse(ist(now).date + 'T03:45:00Z'), base || (IDX_BY[sym] ? 25000 : 1000));
    if (!key) throw new Error(sym + ' nahi mila');
    const to = ist(now).date; return candles((await upstoxGet(`/v3/historical-candle/${enc(key)}/days/1/${to}/${addDays(to, -800)}`)).data?.candles).sort((a, b) => a[0] - b[0]).map((k) => k.slice(0, 6));
  });
}
async function min15Of(sym, key, now) {
  return memo(sym + '|m15', mktOpen(now) ? 300e3 : 1800e3, async () => {
    if (MOCK) return mockBars(sym.length * 5, 125, 9e5, now, IDX_BY[sym] ? 25000 : 1000);
    if (!key) throw new Error(sym + ' nahi mila');
    const to = ist(now).date, past = candles((await upstoxGet(`/v3/historical-candle/${enc(key)}/minutes/15/${to}/${addDays(to, -10)}`)).data?.candles);
    let today = []; try { today = candles((await upstoxGet(`/v3/historical-candle/intraday/${enc(key)}/minutes/15`)).data?.candles); } catch { /* aaj ka na mile to pichhle din hi */ }
    const m = new Map([...past, ...today].map((k) => [k[0], k.slice(0, 6)])), all = [...m.values()].sort((a, b) => a[0] - b[0]);
    const days = [...new Set(all.map((k) => ist(k[0]).date))].slice(-5); return all.filter((k) => days.includes(ist(k[0]).date));
  });
}
export async function stockView(sym, now = Date.now()) {
  await refresh(now); const S = flowState, x = S.st.get(sym);
  if (!x) { const e = new Error(S.phase === 'ready' ? `${sym} F&O list mein nahi mila` : 'Market data abhi load ho raha hai, thodi der mein dobara kholo'); e.code = 404; throw e; }
  if (!S.snap || S.phase === 'loading') S.snap = snapshot();
  const me = S.snap.st.find((r) => r.s === sym) || null, sec = SECTOR[sym] || '';
  const peers = S.snap.st.filter((r) => r.s !== sym && sec && r.sec === sec).sort((a, b) => Math.abs(b.pct || 0) - Math.abs(a.pct || 0)).slice(0, 10).map((r) => ({ s: r.s, ltp: r.ltp, pct: r.pct, b: r.b || null }));
  const [daily, quote, oc, trades, news] = await Promise.all([
    part(() => dailyOf(sym, x.eq, now, x.prev)),
    part(() => memo(sym + '|q', mktOpen(now) ? 15e3 : 300e3, async () => {
      if (MOCK) { const L = x.ltp; return { eq: { ltp: L, vol: 1234567, vwap: rd(L * 0.998), o: x.c?.[0]?.[1], h: Math.max(...x.c.map((k) => k[2])), l: Math.min(...x.c.map((k) => k[3])), prev: x.prev }, fut: { ltp: rd(L * 1.004), oi: x.oi, poi: x.poi, vol: 45678 } }; }
      const m = await quoteMap([x.eq, x.fut].filter(Boolean)), q = m.get(x.eq), f = m.get(x.fut), o = q?.ohlc || {};
      return { eq: q ? { ltp: q.last_price, vol: q.volume, vwap: q.average_price, o: o.open, h: o.high, l: o.low, prev: Number.isFinite(+q.net_change) ? rd(q.last_price - q.net_change) : null } : null,
        fut: f ? { ltp: f.last_price, oi: f.oi, poi: x.poi ?? null, vol: f.volume, hi: f.oi_day_high, lo: f.oi_day_low } : null };
    })),
    part(async () => (MOCK ? (chainSummary(parseChain((await import('./gamma.js')).mockChain(x.ltp, addDays(ist(now).date, 7), { step: x.ltp > 2000 ? 20 : 5 }), now)) || { error: 'mock mein option chain nahi' }) : optChain(x, now))),
    part(() => stockTrades(sym)),
    part(() => (MOCK ? Promise.resolve({ src: 'mock', rows: [{ t: new Date(now - 72e5).toISOString(), title: `${sym} shares in focus after order win`, src: 'mock', url: null }] }) : stockNews(x)))
  ]);
  const D = Array.isArray(daily) ? daily : [];
  return { s: sym, nm: x.nm || sym, sec, lot: x.lot ?? null, date: S.date, live: !!S.live && mktOpen(now), at: new Date(now).toISOString(),
    flow: me ? { ltp: me.ltp, pct: me.pct, chg: me.chg, vw: me.vw, oiP: me.oiP, b: me.b || null, rk: me.rk, sd: me.sd, lo: me.lo, hi: me.hi, rule: me.rule || null } : null,
    quote, stats: D.length ? dailyStats(D, quote?.eq?.ltp ?? me?.ltp) : null, daily: D.length ? D.slice(-520) : { error: daily?.error || 'daily candle nahi mile' },
    oc, peers, trades, news };
}

function send(req, res, obj, status = 200) {
  const body = Buffer.from(JSON.stringify(obj)), gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  res.end(gz ? zlib.gzipSync(body) : body);
}
const PAGE = fs.readFileSync(new URL('./deck.html', import.meta.url));
export async function handleDeck(req, res) {
  const [p, qs] = (req.url || '').split('?'), q = new URLSearchParams(qs || ''), now = Date.now();
  if (p === '/deck') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(PAGE); return true; }
  if (!p.startsWith('/api/deck')) return false;
  try {
    if (p === '/api/deck') { send(req, res, { ...(await idxQuotes(now)), open: mktOpen(now) }); return true; }
    if (p === '/api/deck/mkt') { await refresh(now); const S = flowState; if (!S.snap || S.phase === 'loading') S.snap = snapshot(); send(req, res, breadth(S.snap)); return true; }
    const sm = p.match(/^\/api\/deck\/s\/([A-Za-z0-9&%-]{1,30})$/);
    if (sm) { send(req, res, await stockView(decodeURIComponent(sm[1]).toUpperCase(), now)); return true; }
    if (p === '/api/deck/d' || p === '/api/deck/h') { const s = String(q.get('s') || '').toUpperCase().replace(/[^A-Z0-9&-]/g, '').slice(0, 20); await refresh(now);
      const key = keyOf(s); if (!key && !MOCK) { send(req, res, { error: s + ' nahi mila' }, 404); return true; }
      send(req, res, { s, c: p === '/api/deck/d' ? (await dailyOf(s, key, now, flowState.st.get(s)?.prev)).slice(-520) : await min15Of(s, key, now) }); return true; }
    const nm2 = p.match(/^\/api\/deck\/net\/([A-Za-z0-9&%-]{1,30})$/);
    if (nm2) { const s = decodeURIComponent(nm2[1]).toUpperCase(); await refresh(now); const S = flowState, x = S.st.get(s);
      if (!x) { send(req, res, { error: S.phase === 'ready' ? `${s} F&O list mein nahi mila` : 'Market data abhi load ho raha hai, thodi der mein dobara kholo' }, 404); return true; }
      const uni = [...S.st.values()].map((z) => ({ s: z.s, nm: z.nm || z.s }));
      send(req, res, await stockNet(s, x.nm || s, uni, { parseRss, mock: MOCK, dbg: q.get('dbg') === '1' })); return true; }
    if (p === '/api/deck/news') { send(req, res, await news(now)); return true; }
    if (p === '/api/deck/c') { const s = String(q.get('s') || 'NIFTY').toUpperCase().replace(/[^A-Z0-9&-]/g, '').slice(0, 20) || 'NIFTY'; send(req, res, await chart(s, now)); return true; }
    send(req, res, { error: 'nahi mila' }, 404); return true;
  } catch (e) { send(req, res, { error: e.message }, e.code === 404 ? 404 : 502); return true; }
}
