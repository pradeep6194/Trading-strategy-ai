import { sb } from '../sb.js';
import { load } from '../data.js';
import { STRATS } from '../strategies.js';
import { evaluate, lockbox } from '../research.js';
import { CFG } from '../config.js';

const D = await load();
const N = D.cal.length;
const rows = Object.fromEntries((await sb.select('lab_strategies', 'select=*')).map(row => [row.id, row]));
const hypothesisCount = new Set([...Object.keys(rows), ...STRATS.map(strategy => strategy.id)]).size;

for (const strategy of STRATS) {
  const old = rows[strategy.id];
  if (old && ['paper', 'paused', 'rejected'].includes(old.stage) && !process.env.FORCE) {
    console.log('skip', strategy.id, old.stage);
    continue;
  }
  const lockboxFrom = old?.lockbox_from || D.cal[N - CFG.lockboxBars];
  const lockboxIndex = D.cal.findIndex(date => date >= lockboxFrom);
  const result = evaluate(D, strategy, lockboxIndex, hypothesisCount);
  let checks = result.checks;
  let stage;
  let verdict;
  const extra = {};
  const failed = checks.filter(check => !check.ok);
  if (!failed.length) {
    if (old?.lockbox_opened_at) {
      stage = 'rejected';
      verdict = 'Lockbox pehle khul chuka. Naya version (naya id) banao.';
    } else {
      const lock = lockbox(D, strategy, result.frozen.params, lockboxIndex);
      const passed = lock.n >= 20 && lock.netBps > 0 && lock.pf >= 1.1;
      checks = [...checks, { id: 'lock', label: 'Lockbox (ek hi baar): net>0, PF≥1.1', ok: passed, value: `${lock.n} trades, ${Math.round(lock.netBps)} bps` }];
      extra.lockbox_opened_at = new Date().toISOString();
      stage = passed ? 'paper' : 'rejected';
      verdict = passed ? 'Sab gates pass. Forward paper chal raha hai.' : 'Lockbox fail';
      if (passed) extra.frozen_at = D.cal[N - 1];
    }
  } else if (result.wf.n < CFG.gates.minTrades && checks.find(check => check.id === 'gross')?.ok) {
    stage = 'testing';
    verdict = `Data kam: ${result.wf.n}/${CFG.gates.minTrades} trades`;
  } else {
    stage = 'rejected';
    verdict = `Rejected: ${failed[0].label} (${failed[0].value})`;
  }
  await sb.upsert('lab_strategies', [{
    id: strategy.id, name: strategy.name, hypothesis: strategy.hypothesis, stage,
    params: result.frozen?.params ?? null, verdict, checks, wf: result.wf,
    lockbox_from: lockboxFrom, updated_at: new Date().toISOString(), ...extra
  }], 'id');
  console.log(strategy.id, stage, verdict);
}
await sb.upsert('lab_kv', [{ k: 'hb', v: { at: new Date().toISOString(), lastBar: D.cal[N - 1] } }], 'k');
