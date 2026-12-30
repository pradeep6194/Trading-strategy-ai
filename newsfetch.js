// newsfetch.js — NSE corporate announcements (company ki apni filings) ka history, close-fade news number ki research ke liye.
// GitHub Actions se chalta hai (NSE ka API is sandbox se block hai). Sirf padhta hai, koi order nahi.
//   node newsfetch.js hist <outDir> <fromYear> <toYear> SYM1 SYM2 ...  -> outDir/<SYM>.json = [[sort_date 'YYYY-MM-DD HH:MM:SS', desc, text(160)]]
//   node newsfetch.js probe SYM                                        -> ek symbol ka sample
import fs from 'node:fs';
import { nseCookie, annFetch } from './newsnse.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [cmd, ...a] = process.argv.slice(2);
if (cmd === 'probe' && a[0] === 'ALL') { // closefade page / paper wala call (cfnews.js fetchNews)
  const { fetchNews } = await import('./cfnews.js'); const d = a[1], v = await fetchNews(d, a[2]);
  console.log('ann', v.ann.length, 'stocks', new Set(v.ann.map((r) => r[3])).size, JSON.stringify(v.ann.slice(0, 2)), 'results meetings', v.bm.length, JSON.stringify(v.bm.slice(0, 5)));
} else if (cmd === 'probe') {
  const ck = await nseCookie(); const R = await annFetch(a[0] || 'DIXON', '01-12-2026', '31-12-2026', ck);
  console.log('rows', R.length, JSON.stringify(R.slice(0, 3)));
} else if (cmd === 'hist') {
  const [dir, y0, y1, ...syms] = a; fs.mkdirSync(dir, { recursive: true });
  let ck = await nseCookie(), n = 0, err = 0;
  for (const s of syms) {
    const f = `${dir}/${s}.json`; if (fs.existsSync(f)) continue;
    const all = []; let bad = false;
    for (let y = +y0; y <= +y1; y++) {
      for (const [p, q] of [['01-01', '30-06'], ['01-07', '31-12']]) {
        try { all.push(...(await annFetch(s, `${p}-${y}`, `${q}-${y}`, ck))); err = 0; }
        catch (e) { console.log(s, y, p, 'error', e.message); bad = true; if (++err >= 6) { console.log('lagatar error: ruk rahe hain'); process.exit(0); } ck = await nseCookie().catch(() => ck); await sleep(5000); }
        await sleep(700);
        if (++n % 120 === 0) ck = await nseCookie().catch(() => ck);
      }
    }
    if (!bad) { const m = new Map(all.map((r) => [r.join('|'), r])); fs.writeFileSync(f, JSON.stringify([...m.values()].sort((x, y) => (x[0] < y[0] ? -1 : 1)))); }
    console.log(s, all.length, bad ? '(adhoora, dobara)' : '');
  }
} else { console.log('?', cmd); process.exit(1); }
