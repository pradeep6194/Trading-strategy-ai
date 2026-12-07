// Paper (live) vs backtest: ek hi rule stocks, options aur baskets ke liye.
// 1) Paper drawdown > 1.5x backtest DD (aur > 5%)        -> pause turant (kitne bhi trades)
// 2) 10+ trades: paper average backtest average se saaf neeche (t <= -2.5)  -> pause
// 3) 30+ trades: net <= 0 ya backtest ke 50% se kam        -> pause
// Warna 'ok' (ya 'dhyan do' jab ratio < 75%).
import { mean, sd } from './stats.js';
const r1 = x => Math.round(x * 10) / 10;

// paper: per-trade (ya per-din) returns bps mein; bt: { mean bps, dd % }; dd: paper DD %
export function liveCheck(paper, bt, dd, unit = 'trade') {
  const n = paper.length, m = mean(paper), s = sd(paper), btm = bt.mean ?? 0, btdd = bt.dd ?? 0;
  const t = n > 1 && s ? (m - btm) / (s / Math.sqrt(n)) : 0, ratio = btm > 0 ? m / btm : null;
  const value = `${n} ${unit} · live ${r1(m)} vs backtest ${r1(btm)} bps · DD ${r1(dd)}% vs ${r1(btdd)}%`;
  if (dd > Math.max(5, 1.5 * btdd)) return { pause: true, status: 'fail', why: `Paper drawdown ${r1(dd)}% backtest ke ${r1(btdd)}% ke 1.5 guna se zyada`, value, t: r1(t), ratio };
  if (n >= 10 && t <= -2.5) return { pause: true, status: 'fail', why: `Live average backtest se saaf neeche (t ${r1(t)})`, value, t: r1(t), ratio };
  if (n >= 30 && (m <= 0 || (btm > 0 && m < 0.5 * btm))) return { pause: true, status: 'fail', why: `${n} ${unit} ke baad live ${r1(m)} bps vs backtest ${r1(btm)} bps`, value, t: r1(t), ratio };
  const warn = n >= 10 && ratio != null && ratio < 0.75;
  return { pause: false, status: n < 10 ? 'early' : warn ? 'warn' : 'ok', why: n < 10 ? `Abhi sirf ${n} ${unit} — faisla 10+ par` : warn ? `Live backtest ka sirf ${Math.round(ratio * 100)}%` : 'Live backtest ke hisaab se chal raha hai', value, t: r1(t), ratio: ratio == null ? null : r1(ratio) };
}
