// cfnews.js — close-fade gap-up score ke saath "news number" (Pradeep 30 Dec 2026: "Close fade ke top 3 ki ranking me news ke number bhi add karo").
// Source: NSE corporate announcements (company ki apni filings) + NSE board meetings (results). Sirf jaankari / paper, koi order nahi.
// Har stock ke liye 3:28 tak jo pata hota hai:
//   n   = pichhle trading din 3:30 se aaj 3:28 tak company ki filings, nx = unme se routine chhod kar (analyst meet, trading window, newspaper, share certificate waghera)
//   res = 'aaj' agar aaj board meeting (results) hai, 'kal' agar agle trading din hai
// Research (edge-research/closefade_gap/news.py, 264 stocks ki filings 2022-26, 1 lot, Rs 950):
//   score top 3 mein aaj results wale: 2022-25 59% gap up (baaki 79%), 2026 68% (73%). Unhe neeche: 2022-25 +62.2L -> +63.3L, 2026 +12.9L -> +13.0L.
//   Aaj ki filings ki ginti par rank badalna nuksaan (2022-25 khaas filing wale neeche -> +57.5L), isliye sirf dikhayi jaati hai.
//   Raat ki filings (3:30 ke baad) se gap up kam hota hai (2026 68% vs 75%) par woh 3:28 par pata nahi hoti.
import { nseCookie, annFetch } from './newsnse.js';

export const NEWS_ROUT = /Analysts\/Institutional|Trading Window|Certificate under SEBI|Shareholders meeting|Newspaper|Loss of Share|Duplicate|Investor Presentation|Record Date|ESOP|ESOS|ESPS|Change in Director/i;
const pad = (x) => String(x).padStart(2, '0');
const dmy = (d) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
export function nextWeekday(d) { let t = Date.parse(d + 'T12:00:00Z'); do t += 864e5; while ([0, 6].includes(new Date(t).getUTCDay())); return new Date(t).toISOString().slice(0, 10); }
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
export function bmDate(x) { const m = String(x || '').match(/(\d{1,2})-(\w{3})-(\d{4})/); return m && MON[m[2]] ? `${m[3]}-${pad(MON[m[2]])}-${pad(m[1])}` : null; }

// ann: [[time 'YYYY-MM-DD HH:MM:SS', category, text, sym]], bm: [[sym, 'YYYY-MM-DD']] (sirf results wali meetings)
// prevD = pichhla trading din, d = aaj, nd = agla trading din (na pata ho to agla weekday), cut = 'HH:MM:SS' (live: abhi; paper: 15:28)
export function newsFor(s, ann, bm, prevD, d, nd, cut = '15:28:00') {
  const a = `${prevD || d} 15:30:00`, b = `${d} ${cut}`;
  const L = (ann || []).filter((r) => r[3] === s && r[0] > a && r[0] <= b), X = L.filter((r) => !NEWS_ROUT.test(r[1]));
  const days = new Set((bm || []).filter((r) => r[0] === s).map((r) => r[1]));
  return { n: L.length, nx: X.length, cats: [...new Set(X.map((r) => r[1]))].slice(0, 3), res: days.has(d) ? 'aaj' : days.has(nd || nextWeekday(d)) ? 'kal' : null };
}
// News rule (score ke baad): aaj results/board meeting wale stock neeche (baaki ka score order wahi). rows: [{ ..., score, news }] score order mein.
export function newsRank(rows) {
  const bad = (r) => r.news?.res === 'aaj';
  const R = [...rows.filter((r) => !bad(r)), ...rows.filter(bad)];
  return R.map((r, i) => ({ ...r, nrk: i + 1 }));
}
export const RULE_NOTE = 'News rule: jis stock ki aaj board meeting (results) hai, woh score top 3 se neeche. Baaki filings ki ginti sirf dikhayi jaati hai, rank nahi badalti.';

// NSE se din d ki filings (pichhle din 3:30 ke baad se) + d se agle 5 din ki results meetings. Saare stocks ek saath.
export async function fetchNews(d, prevD) {
  const ck = await nseCookie();
  const ann = await annFetch(null, dmy(prevD || d), dmy(d), ck);
  const to = new Date(Date.parse(d + 'T12:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
  const H = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json', Cookie: ck, Referer: 'https://www.nseindia.com/companies-listing/corporate-filings-board-meetings' };
  const r = await fetch(`https://www.nseindia.com/api/corporate-board-meetings?index=equities&from_date=${dmy(d)}&to_date=${dmy(to)}`, { headers: H, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error('board meetings API ' + r.status);
  const j = await r.json(), arr = Array.isArray(j) ? j : j.data || [];
  const bm = arr.filter((x) => /result/i.test((x.bm_purpose || x.purpose || '') + ' ' + (x.bm_desc || ''))).map((x) => [x.bm_symbol || x.symbol, bmDate(x.bm_date || x.date)]).filter((x) => x[0] && x[1]);
  return { ann, bm, at: new Date().toISOString() };
}
