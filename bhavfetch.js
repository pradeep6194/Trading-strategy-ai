// NSE bhavcopy downloader (GitHub Actions se chalta hai; NSE ka archive is sandbox se block hai).
//   node bhavfetch.js probe                      -> har source ka ek din jaanch kar status
//   node bhavfetch.js range <dir> <from> <to>    -> naye se purane, jo din file mein nahi woh laata hai
//   node bhavfetch.js recent <dir> [days=10]      -> pichhle N din (roz ka job)
//   node bhavfetch.js feat <dir> <out.json.gz>    -> saari roz ki files se stock-wise features
//   node bhavfetch.js results <out.json>          -> NSE board meeting (financial results) tareekhein
import fs from 'node:fs';
import zlib from 'node:zlib';
import { urls, get, fetchDay, saveDay, dayFile, listDays, buildFeat, unzipFirst, parseFo, compactFo, readDay, oldEq, EQFULL_FROM } from './bhav.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = t => new Date(t).toISOString().slice(0, 10);
function weekdays(from, to) { const out = []; for (let t = Date.parse(to); t >= Date.parse(from); t -= 864e5) { const w = new Date(t).getUTCDay(); if (w && w < 6) out.push(iso(t)); } return out; }
const HOL = 'holidays.json';

async function run(dir, days, budgetMin) {
  const end = Date.now() + budgetMin * 6e4, hf = `${dir}/${HOL}`, hol = new Set(fs.existsSync(hf) ? JSON.parse(fs.readFileSync(hf)) : []);
  let got = 0, miss = 0, err = 0, n = 0, fixed = 0;
  for (const d of days) {
    if (Date.now() > end) { console.log('budget khatam'); break; }
    if (hol.has(d)) continue;
    if (fs.existsSync(dayFile(dir, d))) { // purani file jisme equity close nahi (pehle ka code): sirf equity dobara
      if (d >= EQFULL_FROM) continue; const x = readDay(dayFile(dir, d)); if (x.cm) continue;
      try { x.eq = await oldEq(d); x.cm = 1; saveDay(dir, x); fixed++; } catch (e) { console.log(d, 'eq fix error', e.message); } await sleep(200); continue; }
    n++;
    try {
      const x = await fetchDay(d);
      if (x) { saveDay(dir, x); got++; if (got % 25 === 0) console.log(d, 'ok', x.src, Object.keys(x.fo).length, 'underlyings', Object.keys(x.eq).length, 'eq'); }
      else { miss++; if (d < iso(Date.now() - 3 * 864e5)) hol.add(d); }
      err = 0;
    } catch (e) { console.log(d, 'error', e.message); if (++err >= 8) { console.log('lagatar error: ruk rahe hain'); break; } await sleep(5000); }
    await sleep(350);
    if (n % 100 === 0) fs.writeFileSync(hf, JSON.stringify([...hol].sort()));
  }
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(hf, JSON.stringify([...hol].sort()));
  console.log(`naye din ${got}, equity theek ${fixed}, chhutti/file nahi ${miss}, kul files ${listDays(dir).length}`);
}

async function probe() {
  const u = urls('2024-12-24'), u2 = urls('2012-06-15');
  for (const [k, url] of [['foNew', u.foNew], ['foOld', u2.foOld], ['eqFull', u.eqFull], ['mto', u2.mto]]) {
    try { const b = await get(url, 1); console.log(k, b ? `ok ${b.length} bytes` : 'nahi mila', url);
      if (b && k.startsWith('fo')) { const r = parseFo(unzipFirst(b).toString()); console.log('  rows', r.length, 'underlyings', Object.keys(compactFo(r, k === 'foNew' ? '2024-12-24' : '2012-06-15')).length); }
    } catch (e) { console.log(k, 'error', e.message); }
  }
  try { const R = await results(1); console.log('results', R.length, 'rows', JSON.stringify(R.slice(0, 5))); } catch (e) { console.log('results error', e.message); }
}

// Board meetings (purpose me Financial Results): www.nseindia.com/api, pehle home page se cookie.
async function results(yearsBack = 16) {
  const H = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json,text/html,*/*', 'Accept-Language': 'en-US,en;q=0.9' };
  const h = await fetch('https://www.nseindia.com/', { headers: H, signal: AbortSignal.timeout(30000) });
  const ck = (h.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  console.log('home', h.status, 'cookies', ck ? ck.split(';').length : 0);
  const out = [], now = new Date();
  for (let k = 0; k < yearsBack * 4; k++) {
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3 * k + 2, 0)), from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 2, 1));
    const f = d => `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
    const url = `https://www.nseindia.com/api/corporate-board-meetings?index=equities&from_date=${f(from)}&to_date=${f(to)}`;
    const r = await fetch(url, { headers: { ...H, Cookie: ck, Referer: 'https://www.nseindia.com/companies-listing/corporate-filings-board-meetings' }, signal: AbortSignal.timeout(45000) });
    if (!r.ok) { console.log('board meetings', r.status, f(from)); if (k === 0) throw new Error('board meetings API ' + r.status); continue; }
    const j = await r.json(), arr = Array.isArray(j) ? j : j.data || [];
    if (k === 0 && arr[0]) console.log('sample', JSON.stringify(arr[0]).slice(0, 600));
    for (const x of arr) { const p = (x.bm_purpose || x.purpose || '') + ' ' + (x.bm_desc || ''); if (/result/i.test(p)) out.push([x.bm_symbol || x.symbol, (x.bm_date || x.date || '').trim(), (x.bm_timestamp || x.attachment_date || '').trim()]); }
    console.log('board meetings', f(from), '-', f(to), arr.length);
    await sleep(1200);
  }
  return out;
}

const [cmd, a, b, c, mins] = process.argv.slice(2);
if (cmd === 'probe') await probe();
else if (cmd === 'range') await run(a, weekdays(b, c), +(mins || process.env.BUDGET_MIN || 330));
else if (cmd === 'recent') await run(a, weekdays(iso(Date.now() - (+(b || 10)) * 864e5), iso(Date.now())), 60);
else if (cmd === 'feat') { const F = buildFeat(listDays(a)); fs.writeFileSync(b, zlib.gzipSync(JSON.stringify(F))); console.log('features', F.dates.length, 'din', Object.keys(F.syms).length, 'symbols', F.dates[0], '-', F.dates.at(-1)); }
else if (cmd === 'results') { const R = await results(+(b || 17)); fs.writeFileSync(a, JSON.stringify({ at: new Date().toISOString(), rows: R })); console.log('results rows', R.length); }
// Results saal-wise files (bhav/results/<YYYY>.json): har hafte sirf chalu saal ki chhoti file badalti hai, poori 8 MB nahi (git history kam badhe).
else if (cmd === 'results-merge') {
  const dir = a, add = JSON.parse(fs.readFileSync(b)).rows, legacy = `${dir}/../results.json`, yr = r => { const m = String(r[1]).match(/(\d{4})/); return m ? m[1] : '0000'; };
  fs.mkdirSync(dir, { recursive: true });
  const extra = fs.existsSync(legacy) ? JSON.parse(fs.readFileSync(legacy)).rows : [], by = {};
  for (const r of [...extra, ...add]) (by[yr(r)] ??= []).push(r);
  let changed = 0;
  for (const [y, rows] of Object.entries(by)) {
    const f = `${dir}/${y}.json`, old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : [], m = new Map(old.map(r => [r[0] + '|' + r[1], r]));
    for (const r of rows) { const k = r[0] + '|' + r[1], o = m.get(k); if (!o || (r[2] && (!o[2] || r[2] < o[2]))) m.set(k, r); }
    const next = [...m.values()].sort((p, q) => (p[0] + p[1] < q[0] + q[1] ? -1 : 1)), txt = JSON.stringify(next);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== txt) { fs.writeFileSync(f, txt); changed++; }
  }
  if (fs.existsSync(legacy)) fs.rmSync(legacy);
  console.log('results files badli:', changed);
} else if (cmd === 'results-cat') {
  const rows = fs.existsSync(a) ? fs.readdirSync(a).filter(f => /^\d{4}\.json$/.test(f)).sort().flatMap(f => JSON.parse(fs.readFileSync(`${a}/${f}`))) : [];
  fs.writeFileSync(b, JSON.stringify({ at: new Date().toISOString(), rows })); console.log('results rows', rows.length);
}
else { console.log('?', cmd); process.exit(1); }
