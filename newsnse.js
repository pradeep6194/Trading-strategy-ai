// newsnse.js — NSE corporate announcements API (www.nseindia.com/api, pehle home page se cookie). Server (closefade page) aur newsfetch.js dono isse use karte hain.
const H = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json,text/html,*/*', 'Accept-Language': 'en-US,en;q=0.9' };
export async function nseCookie() {
  const h = await fetch('https://www.nseindia.com/', { headers: H, signal: AbortSignal.timeout(30000) });
  return (h.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
}
const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
// '29-Dec-2026 20:45:12' -> '2026-12-29 20:45:12'
export function annTime(x) {
  if (x.sort_date && /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(x.sort_date)) return x.sort_date.slice(0, 19);
  const m = String(x.an_dt || x.exchdisstime || '').match(/(\d\d)-(\w{3})-(\d{4}) (\d\d:\d\d:\d\d)/);
  return m ? `${m[3]}-${MON[m[2]]}-${m[1]} ${m[4]}` : null;
}
// from/to 'DD-MM-YYYY'; symbol null = saare stocks. -> [[time, desc, text]]
export async function annFetch(sym, from, to, ck) {
  const u = `https://www.nseindia.com/api/corporate-announcements?index=equities${sym ? '&symbol=' + encodeURIComponent(sym) : ''}&from_date=${from}&to_date=${to}`;
  const r = await fetch(u, { headers: { ...H, Cookie: ck || '', Referer: 'https://www.nseindia.com/companies-listing/corporate-filings-announcements' }, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error('announcements API ' + r.status);
  const j = await r.json(), arr = Array.isArray(j) ? j : j.data || [];
  return arr.map((x) => [annTime(x), String(x.desc || '').trim(), String(x.attchmntText || '').replace(/\s+/g, ' ').trim().slice(0, 160), x.symbol || sym])
    .filter((r) => r[0]).map((r) => (sym ? r.slice(0, 3) : r));
}
