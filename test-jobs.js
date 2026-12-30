// jobs.js: "Dhyan do" box ke alert niyam (Pradeep 29 Dec "Sare alert clear karo")
import { jobAlerts, JOBS } from './jobs.js';
let f = 0; const ok = (c, m) => { console.log((c ? 'ok  ' : 'FAIL') + ' ' + m); if (!c) f++; };
const now = Date.parse('2026-12-29T17:36:00Z'), at = (h) => new Date(now - h * 36e5).toISOString();
const H = {
  stock_discover: { ok: true, at: at(81) }, stock_review: { ok: true, at: at(81) }, basket_run: { ok: true, at: at(81) },
  opt_explore: { ok: true, at: at(530) }, agent_selfcheck: { ok: true, at: at(79) },
  intra_fetch: { ok: true, at: at(84) }, intra_lessons: { ok: true, at: at(210) },
  intra_selpaper: { ok: true, at: at(84) }, opt_spreads: { ok: true, at: at(20) },
  agent_run: { ok: true, at: at(5) }, opt_fetch: { ok: false, at: at(1), err: 'x' }, naya_job: { ok: true, at: at(31) },
};
const wf = { 'discover.yml': 'disabled_manually', 'agent.yml': 'active', 'options.yml': 'active', 'intra.yml': 'active', 'mvpaper.yml': 'active', 'watch.yml': 'active' };
const { bad, paused } = jobAlerts(H, wf, now), B = bad.map((b) => b.job).sort();
ok(paused.map((p) => p.job).sort().join() === 'basket_run,stock_discover,stock_review', 'band discover.yml ke jobs: alert nahi, band list mein');
ok(!B.includes('opt_explore') && !B.includes('agent_selfcheck'), 'haath se chalne wale jobs ka alert nahi');
ok(!B.includes('intra_fetch') && B.includes('intra_lessons'), 'hafte wala job 8 din tak theek, uske baad alert');
ok(B.includes('intra_selpaper'), 'roz wala job 80 ghante baad alert');
ok(B.includes('opt_fetch') && bad.find((b) => b.job === 'opt_fetch').ok === false, 'FAIL hamesha alert');
ok(B.includes('naya_job') && !B.includes('agent_run') && !B.includes('opt_spreads'), 'naya job 30 ghante ka niyam; taaza job ka alert nahi');
const all = jobAlerts(H, { 'discover.yml': 'active' }, now).bad.map((b) => b.job);
ok(all.includes('stock_discover'), 'discovery dobara chalu ho to uska purana run fir alert');
ok(jobAlerts(H, {}, now).bad.some((b) => b.job === 'stock_discover'), 'workflow state na mile to pehle jaisa alert (chhupaya nahi)');
ok(Object.values(JOBS).every((j) => j.wf && (j.manual || j.h > 0)), 'har job ka workflow aur ghante');
if (f) { console.log(f + ' fail'); process.exit(1); } console.log('jobs: sab pass');
