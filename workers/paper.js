import { sb } from '../sb.js';
import { load } from '../data.js';
import { STRATS } from '../strategies.js';
import { sim, metrics } from '../engine.js';
import { CFG } from '../config.js';

const D = await load();
const N = D.cal.length;
const last = D.cal[N - 1];
const rows = await sb.select('lab_strategies', 'stage=eq.paper&select=*');
const round1 = value => Math.round(value * 10) / 10;

for (const row of rows) {
  const strategy = STRATS.find(item => item.id === row.id);
  if (!strategy || !row.params) continue;
  const signals = strategy.build(D, row.params);
  const freezeIndex = Math.max(0, D.cal.findIndex(date => date >= row.frozen_at));
  const trades = sim(D, signals, row.params, freezeIndex, N);
  const closed = trades.filter(trade => trade.why !== 'window');
  const open = trades.length - closed.length;
  const summary = metrics(closed);
  const pending = Object.keys(signals).filter(symbol => signals[symbol][N - 1]);
  await sb.upsert('lab_trades', closed.map(trade => ({
    key: `${row.id}|${trade.s}|${D.cal[trade.ei]}`,
    strategy_id: row.id, symbol: trade.s,
    entry_at: D.cal[trade.ei], exit_at: D.cal[trade.xi],
    entry: trade.e, exit: trade.ex, qty: trade.q,
    gross: round1(trade.gross), cost: round1(trade.cost), net: round1(trade.net),
    reason: trade.why, source: 'paper'
  })), 'key');
  let stage = 'paper';
  let verdict = row.verdict;
  if (summary.n >= CFG.paperMinTrades && (summary.netBps <= 0 || summary.netBps < 0.5 * (row.wf?.netBps || 0))) {
    stage = 'paused';
    verdict = `Paper fail: ${round1(summary.netBps)} bps vs backtest ${row.wf?.netBps} bps`;
  }
  await sb.upsert('lab_strategies', [{
    id: row.id, name: row.name, stage, verdict,
    paper: {
      n: summary.n, netBps: round1(summary.netBps), pf: round1(summary.pf),
      dd: round1(summary.dd), win: round1(summary.win), net: Math.round(summary.net),
      open, pending,
      curve: summary.curve.filter((_, index) => index % Math.ceil(summary.curve.length / 50 || 1) === 0).map(Math.round)
    },
    updated_at: new Date().toISOString()
  }], 'id');
  console.log(row.id, stage, summary.n, 'closed', open, 'open');
}
await sb.upsert('lab_kv', [{ k: 'hb', v: { at: new Date().toISOString(), lastBar: last } }], 'k');
await sb.rpc('lab_cleanup');
