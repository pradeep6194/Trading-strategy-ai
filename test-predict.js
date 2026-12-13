// /predict ("AI kal ka bhav batata hai" ki jaanch): math, nakli data par nateeja, Upstox tukde, Render route.
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
import fs from 'node:fs';
import * as M from './predict.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// solve / fit / features
{ const x = M.solve([[2, 1], [1, 3]], [3, 5]); ok(near(x[0], 0.8) && near(x[1], 1.4), 'solve: 2x2'); }
{ let s = 3; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5, X = [], y = [];
  for (let i = 0; i < 500; i++) { const a = R(), b = R(); X.push([a, b]); y.push(0.01 + 0.5 * a - 0.2 * b); }
  const be = M.fit(X, y, 0); ok(near(be[0], 0.01, 1e-9) && near(be[1], 0.5, 1e-9) && near(be[2], -0.2, 1e-9), 'fit: seedha rishta wapas milta hai'); ok(near(M.predict(be, [0.1, 0.1]), 0.01 + 0.05 - 0.02, 1e-9), 'predict'); }
{ const f = M.features([100, 110, 120, 125], 3, 3); ok(f.length === 2 && near(f[0], 110 / 125 - 1) && near(f[1], 120 / 125 - 1), 'features: pichhle N-1 din aaj ke mukable'); }
ok(near(M.r2([1, 2, 3], [1, 2, 3]), 1) && near(M.r2([2, 2, 2], [1, 2, 3]), 0) && near(M.corr([1, 2, 3], [2, 4, 6]), 1), 'r2 / corr');

// nakli random walk: bhav ka R² ~1, badlav ka ~0, AI = kal ka bhav
{ const rows = M.mockDaily(), r = M.evaluate(rows), t = r.stats.test, q = r.stats.train;
  ok(r.win === 30 && r.split === 2023 && r.params === 30, 'default window 30, split 2023, 30 parameter');
  ok(r.series.length === rows.length && r.series.every((x, j) => x[0] === rows[j].d), 'series: har din');
  ok(r.series.filter(x => x[3]).every(x => x[0] >= '2023-01-01') && r.series.filter(x => !x[3]).every(x => x[0] < '2023-01-01'), 'train/test split saal se');
  ok(r.testFrom >= '2023-01-01' && r.trainTo < '2023-01-01' && t.n + q.n === rows.length - 30, 'train + test din ginti');
  ok(r.series.slice(0, 30).every(x => x[2] === null) && r.series.slice(30).every(x => x[2] !== null), 'AI andaaza window ke baad se');
  ok(t.r2Price > 0.98 && Math.abs(t.r2Price - t.r2PriceCopy) < 0.002, 'bhav R²: AI ~ copy, dono ~1');
  ok(Math.abs(t.r2Chg) < 0.03 && Math.abs(t.corrChg) < 0.1, 'badlav R² ~0 (random walk)');
  ok(t.maeToday * 4 < t.maeNext && r.lag[1].mae === Math.min(...r.lag.map(l => l.mae)), 'AI aaj ke bhav ke sabse paas (lag 1)');
  ok(t.absPred < t.absAct / 4, 'andaaze ka size asli badlav se bahut chhota');
  ok(r.equity.length === t.n && near(r.equity.at(-1)[1], t.retAI, .006) && near(r.equity.at(-1)[2], t.retAINet, .006) && near(r.equity.at(-1)[3], t.retBH, .006), 'equity ka aakhri = stats');
  ok(t.retAINet < t.retAI && t.flips > 0, 'kharche ke baad kam');
  ok(r.scatter.length <= M.PRED.scatterMax + 1 && r.scatter.length > 500, 'scatter chhota kiya');
  const r5 = M.evaluate(rows, { win: '5', split: '2020' }); ok(r5.win === 5 && r5.split === 2020 && r5.params === 5, 'window/split badalte hain');
  const rx = M.evaluate(rows, { win: '7', split: '1999' }); ok(rx.win === 30 && rx.split === 2023, 'galat window/split par default');
  let e = null; try { M.evaluate(rows.slice(0, 100)); } catch (x) { e = x; } ok(e && /data kam/.test(e.message), 'kam data par saaf error'); }

// asli rishta ho to model pakadta hai (model bekaar nahi, data mein jaankari nahi)
{ const rows = []; let p = 1000, prev = 0, s = 9; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5;
  for (let i = 0; i < 4000; i++) { const r = 0.6 * prev + R() * 0.01; prev = r; p *= 1 + r; rows.push({ d: new Date(Date.UTC(2010, 0, 1) + i * 864e5).toISOString().slice(0, 10), c: p }); }
  const t = M.evaluate(rows, { win: 5, split: 2019 }).stats.test; ok(t.r2Chg > 0.25 && t.dirAI > 0.65, 'momentum wale data par badlav R² aur disha upar'); }

// loadDaily: 4 saal ke tukde, jod kar purane se naya
{ const seen = []; const of = global.fetch;
  global.fetch = async (u) => { seen.push(String(u)); const m = String(u).match(/days\/1\/(\d{4}-\d\d-\d\d)\/(\d{4}-\d\d-\d\d)/), to = m[1], fr = m[2];
    return { ok: true, json: async () => ({ data: { candles: [[to + 'T00:00:00+05:30', 1, 1, 1, 2], [fr + 'T00:00:00+05:30', 1, 1, 1, 3]] } }) }; };
  const rows = await M.loadDaily('NSE_INDEX|Nifty 50', '2010-01-01', '2026-12-13'); global.fetch = of;
  ok(seen.length === 5 && seen[0].includes('/2013-12-31/2010-01-01') && seen[4].includes('/2026-12-13/2026-01-01'), 'loadDaily: 4 saal ke tukde, aaj tak');
  ok(rows.length === 10 && rows[0].d === '2010-01-01' && rows.at(-1).d === '2026-12-13' && rows.every((x, i) => !i || rows[i - 1].d < x.d), 'loadDaily: purane se naya, bina dohraav'); }

// Render route + page
{ const F = await import('./flow.js');
  const call = async (url) => { let st = 0, body = null, hd = {}; const res = { writeHead: (s, h) => { st = s; hd = h; }, end: (b) => { body = b; } }; const handled = await F.handleFlow({ url, headers: {} }, res); return { handled, st, body: body && String(body), hd }; };
  const pg = await call('/predict'), api = await call('/api/predict?s=BANKNIFTY&w=10&y=2021'), j = JSON.parse(api.body || '{}'), bad = JSON.parse((await call('/api/predict?s=XYZ')).body || '{}');
  ok(pg.handled && pg.st === 200 && /text\/html/.test(pg.hd['content-type']) && pg.body.includes('/api/predict') && ['id="c1"', 'id="c2"', 'id="c3"', 'id="c4"', 'id="zs"'].every(x => pg.body.includes(x)), '/predict page: 4 chart + zoom');
  ok(api.st === 200 && j.s === 'BANKNIFTY' && j.win === 10 && j.split === 2021 && j.live === false && j.stats?.test?.n > 0 && j.syms.length === 2, '/api/predict: index/window/split');
  ok(bad.s === 'NIFTY', '/api/predict: anjaan index par NIFTY'); }
{ const h = fs.readFileSync(new URL('./flow.html', import.meta.url), 'utf8'); ok(h.includes('href="/predict"'), 'flow page se link'); }

console.log(`predict: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
