// preopen.js — market khulne se pehle (gap 0 maan kar) "Aaj chalenge" 09:15 andaza: sab F&O stocks ki ranking.
// Sirf jaankari (research). Chalana: node preopen.js 2026-12-28  (GitHub Actions preopen.yml, workflow_dispatch). Koi order nahi.
import { feats, predict } from './movers.js';
const d = process.argv[2] || new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
const { sb } = await import('./sb.js'), U = await import('./upstox.js');
const uni = (await sb.select('lab_kv', 'select=v&k=eq.flow_universe'))?.[0]?.v?.list || [];
const from = new Date(Date.parse(d) - 90 * 864e5).toISOString().slice(0, 10), to = new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
const rows = [];
for (const x of uni) {
  try {
    const dl = (await U.daily(x.eq, from, to)).map((k) => [k.d, k.h, k.l, k.c]);
    const F = feats(dl, d, 0, null); if (!F) continue; const P = predict(F.f, '915');
    rows.push({ s: x.s, rng: +P.rng.toFixed(2), p: Math.round(P.p * 100), atr: +F.raw.atr.toFixed(2), prng: +F.raw.prng.toFixed(2), last: dl[dl.length - 1]?.[0] });
  } catch (e) { if (/401/.test(e.message)) throw e; }
}
rows.sort((a, b) => b.rng - a.rng);
console.log('PREOPEN', d, 'stocks', rows.length);
rows.slice(0, 60).forEach((r, i) => console.log('ROW', JSON.stringify({ rk: i + 1, ...r })));
process.exit(0);
