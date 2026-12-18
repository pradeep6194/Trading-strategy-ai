import { report, sumUp } from './stock_755.js';
// synthetic: 2 stocks, few days of random-walk 1-min bars
const mk = (d, s, p0, seed) => { let x = seed, p = p0; const t0 = Date.parse(d + 'T03:45:00Z'), bars = [];
  for (let i = 0; i < 375; i++) { x = (x * 9301 + 49297) % 233280; const r = (x / 233280 - 0.5) * p * 0.002; const o = p; p = Math.max(1, p + r); bars.push([t0 + i * 60e3, o, Math.max(o, p) * 1.0003, Math.min(o, p) * 0.9997, p, 1000 + (x % 500), 0]); }
  return { s, d, lot: 500, bars, L: [], pc: p0, cp: 0.5 }; };
const days = []; const ds = ['2026-09-01', '2026-09-20', '2026-11-10', '2026-12-01', '2026-12-17'];
ds.forEach((d, i) => { days.push(mk(d, 'AAA', 1500, 11 + i * 7)); days.push(mk(d, 'BBB', 800, 3 + i * 13)); });
const r = report(days); console.log(JSON.stringify(r.all), Object.keys(r.byPart).join(','), Object.keys(r.bySym).join(','));
const s = sumUp([{ gross: 100, cost: 30, net: 70, d: 'x' }, { gross: -50, cost: 30, net: -80, d: 'y' }]);
if (s.net !== -10 || s.rev.gross !== -50 || s.rev.net !== -110) throw new Error('sumUp galat ' + JSON.stringify(s));
console.log('stock755 test ok');
