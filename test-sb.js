// test-sb.js — Supabase ki 1000-row seema: sb.all / db.all poora record laate hain, aur runner apna record isi se padhte hain.
import fs from 'node:fs'; import http from 'node:http';
let p = 0, f = 0; const ok = (c, m) => { if (c) p++; else { f++; console.log('FAIL', m); } };
// nakli Supabase: order + limit + offset, par kabhi 1000 se zyada nahi (asli jaisa, bina bataye)
const ROWS = Array.from({ length: 2345 }, (_, i) => ({ id: 'r' + String(i).padStart(5, '0'), entry_at: new Date(1.79e12 + Math.floor(i / 3) * 6e4).toISOString(), status: i > 2340 ? 'open' : 'closed' })); let hits = [];
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); hits.push(u.search); const g = (k, d) => +(u.searchParams.get(k) ?? d), o = g('offset', 0), n = Math.min(g('limit', 1e9), 1000);
  const T = u.pathname.endsWith('/khaali') ? [] : u.pathname.endsWith('/hazaar') ? ROWS.slice(0, 1000) : ROWS; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(T.slice(o, o + n))); });
await new Promise((r) => srv.listen(0, r)); process.env.SUPABASE_URL = 'http://localhost:' + srv.address().port; process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
const { sb, pageAll } = await import('./sb.js'), { db } = await import('./ob_feeds.js'), Q = 'select=*&order=entry_at.asc,id.asc', uniq = (a) => new Set(a.map((x) => x.id)).size;
const warns = [], w0 = console.warn; console.warn = (m) => warns.push(String(m));
const cut = await sb.select('t', Q); ok(cut.length === 1000 && cut.every((x) => x.status === 'closed'), 'purana tareeka: 1000 par kat jaata, khule trade gayab'); ok(warns.length === 1 && /sb\.all/.test(warns[0]), 'theek 1000 aaye to chetavani');
await sb.select('t', Q + '&limit=1000'); await sb.select('khaali', Q); ok(warns.length === 1, 'khud maanga 1000 / khaali: chetavani nahi'); console.warn = w0;
hits = []; const A = await sb.all('t', Q); ok(A.length === 2345 && uniq(A) === 2345 && A.filter((x) => x.status === 'open').length === 4 && A.every((x, i) => x.id === ROWS[i].id), 'sb.all: saari rows, kram mein, khule trade bhi'); ok(hits.length === 5, 'paanch panne');
const B = await db.all('t', Q); ok(B.length === 2345 && uniq(B) === 2345, 'db.all (option engine) bhi');
ok((await sb.all('t', Q, 1200)).length === 1200 && (await sb.all('khaali', Q)).length === 0 && (await sb.all('hazaar', Q)).length === 1000, 'max, khaali table, theek 1000');
for (const q of ['select=*', Q + '&limit=5', Q + '&offset=5']) { let e = null; try { await pageAll(async () => [], 't', q); } catch (x) { e = x; } ok(e, 'galat query roko: ' + q); }
let bad = null; try { await pageAll(async () => { throw new Error('band'); }, 't', Q); } catch (e) { bad = e; } ok(bad?.message === 'band', 'galti chhupti nahi (aadha record poora na samjha jaaye)');
srv.close();
// runner: poora trade record kabhi seedhe select se nahi
const read = (x) => fs.readFileSync(new URL('./' + x, import.meta.url), 'utf8');
for (const [file, tb] of [['flow_paper.js', 'flow_trades'], ['flow_paper.js', 'flow_opt_trades'], ['flow_paper.js', 'flow_churn_trades'], ['flow_paper.js', 'flow_churn_opt_trades'], ['absorb.js', 'absorb_trades'], ['levels.js', 'lvl_trades']])
  ok(new RegExp(`sb\\.all\\('${tb}', '[^']*order=entry_at\\.asc,id\\.asc'`).test(read(file)) && !new RegExp(`sb\\.select\\('${tb}', 'select=\\*`).test(read(file)), `${file}: ${tb} poora padhta hai`);
console.log(`test-sb: ${p} pass, ${f} fail`); process.exit(f ? 1 : 0);
