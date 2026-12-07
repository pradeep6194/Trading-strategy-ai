// Sanity: random-walk data pe discovery engine se koi spec 'paper' tak nahi pahunchna chahiye. Saare blocks crash-free chalne chahiye.
import { prep } from './data.js';
import { rng } from './stats.js';
import { sample, experiment, hash } from './discover.js';

const random = rng(5);
const N = 1000;
const cal = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2022, 0, 1) + i * 864e5).toISOString().slice(0, 10));
const walk = (initial, volatility) => {
  let price = initial;
  return cal.map(d => {
    const open = price;
    const close = price * (1 + (random() - 0.5) * volatility);
    price = close;
    return { d, o: open, h: Math.max(open, close) * (1 + random() * 0.005), l: Math.min(open, close) * (1 - random() * 0.005), c: close, v: 1e6 * (0.5 + random()) };
  });
};
const symbols = {};
for (let i = 0; i < (+process.env.N_SYM || 30); i++) symbols[`S${i}`] = walk(500, 0.04);
const D = prep({ cal, S: symbols, N: walk(18000, 0.012), V: walk(15, 0.06) });
const R = rng(9), seen = new Set(), stages = {}, keys = new Set();
const t0 = Date.now(), runs = +process.env.N_EXP || 300;
let passed = 0;
for (let i = 0; i < runs; ) {
  const sp = sample(R), h = hash(sp);
  if (seen.has(h)) continue;
  seen.add(h); i++;
  sp.atoms.forEach(a => keys.add(a.k));
  const r = experiment(D, sp, i, R);
  stages[r.stage] = (stages[r.stage] || 0) + 1;
  if (r.stage === 'paper') passed++;
}
console.log('experiments', runs, 'ms/exp', ((Date.now() - t0) / runs).toFixed(1), 'blocks used', keys.size, JSON.stringify(stages));
console.log(passed ? 'FAIL: random data pe discovery spec pass hua' : 'OK: random data pe discovery sab reject');
process.exit(passed ? 1 : 0);
