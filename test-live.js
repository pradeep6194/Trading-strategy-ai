// live check (paper vs backtest), mix, option spread stats
import { liveCheck } from './live.js';
import { mixOf } from './factors.js';
import { spreadStats, applySpread, OPT } from './options.js';
import { rng } from './stats.js';
const fail = m => { console.log('FAIL:', m); process.exit(1); };
const R = rng(5), g = (n, mu, s) => Array.from({ length: n }, () => mu + (R() - 0.5) * 2 * s);
// backtest jaisa live -> pause nahi
let c = liveCheck(g(40, 50, 150), { mean: 50, dd: 8 }, 6); if (c.pause) fail('live: backtest jaisa par pause ' + c.why);
// live saaf kharab -> pause
c = liveCheck(g(25, -60, 100), { mean: 50, dd: 8 }, 6); if (!c.pause) fail('live: saaf kharab par pause nahi');
// DD bahut zyada -> turant pause (kam trades par bhi)
c = liveCheck(g(4, 10, 50), { mean: 50, dd: 6 }, 14); if (!c.pause) fail('live: DD 14% vs 6% par pause nahi');
// kam trades -> early
c = liveCheck(g(5, -20, 50), { mean: 50, dd: 8 }, 3); if (c.pause || c.status !== 'early') fail('live: 5 trades par faisla nahi hona chahiye');
console.log('live check ok');
// mix: do ulti chalne wali strategies -> mix DD dono se kam, correlation negative
const n = 504, a = new Float64Array(n), b = new Float64Array(n);
for (let i = 0; i < n; i++) { const w = Math.sin(i / 40) * 300; a[i] = 40 + w + (R() - 0.5) * 100; b[i] = 40 - w + (R() - 0.5) * 100; }
const X = mixOf([{ id: 'a', name: 'A', pnl: a }, { id: 'b', name: 'B', pnl: b }]);
if (!(X.dd < X.avgDD) || !(X.corr < 0)) fail('mix: ' + JSON.stringify({ dd: X.dd, avgDD: X.avgDD, corr: X.corr }));
console.log('mix ok: DD', X.dd, '% vs akeli average', X.avgDD, '% · corr', X.corr);
// spread stats + cost apply
const S = Array.from({ length: 300 }, (_, i) => ({ mid: 20 + i, h: 0.2 + (i % 10) / 10 }));
const st = spreadStats(S); if (st.n !== 300 || !(st.p75 >= st.med)) fail('spread stats ' + JSON.stringify(st));
const before = OPT.spreadPct; applySpread({ spread: { n: 50, p75: 0.4 } }); if (OPT.spreadPct !== before) fail('spread: 200 se kam samples par lagna nahi chahiye');
applySpread({ spread: st }); if (OPT.spreadPct !== Math.max(0.25, st.p75)) fail('spread apply');
console.log('spread ok:', JSON.stringify(st.buckets), 'p75', st.p75);
console.log('OK: live/mix/spread test');
