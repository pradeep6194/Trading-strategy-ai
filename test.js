// Sanity: random-walk data pe koi strategy PASS nahi honi chahiye. Pass ho = engine mein bug.
import { STRATS } from './strategies.js';
import { evaluate } from './research.js';
import { prep } from './data.js';
import { rng } from './stats.js';

const random = rng(3);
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
for (let i = 0; i < 30; i++) symbols[`S${i}`] = walk(500, 0.04);
const data = prep({ cal, S: symbols, N: walk(18000, 0.012), V: walk(15, 0.06) });
let failures = 0;
for (const strategy of STRATS) {
  const result = evaluate(data, strategy, N - 126, STRATS.length);
  const failedChecks = result.checks.filter(check => !check.ok).map(check => check.id);
  console.log(strategy.id, `n=${result.wf.n}`, 'fail:', failedChecks.join(',') || 'NONE');
  if (!failedChecks.length) failures++;
}
console.log(failures ? 'FAIL: random data pe strategy pass hui' : 'OK: random data pe sab reject');
process.exit(failures ? 1 : 0);
