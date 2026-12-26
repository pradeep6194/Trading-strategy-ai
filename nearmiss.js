// Near-miss paper (PAPER ONLY, Pradeep 26 Dec 2026: "Paper-trial top 5 near-misses").
// Cycle s9 (10 saal data) ki top 5 near-miss families (validation t >= 1.5, par bar t 4.6 se neeche) ko aage ke naye data par
// paper mein chalao. Ye discovery ke tests PASS NAHI kiye; asli jaanch sirf forward paper hai. Koi broker order nahi.
// `node nearmiss.js setup`: lab_strategies mein disc_<hash> rows (stage paper) banata hai, sirf ek baar (pehle se ho to chhod deta hai).
// Roz ka paper hisaab `node discover.js paper` karta hai (disc_* stage paper; liveCheck se auto-pause).
import { sb } from './sb.js';
import { load } from './data.js';
import { span, signals, hash, atomsOf, exOf, DISC_YEARS } from './discover.js';
import { sim, metrics } from './engine.js';

const CYCLE = 's9', TOP = 5, r1 = x => Math.round(x * 10) / 10;
// "upstreak:3|vixfall:0.08" + "1.5/2/5" -> spec (atoms k ke hisaab se sorted, jaise discover.js banata hai)
export function specOf(atoms, ex) {
  const [stopATR, targetATR, hold] = ex.split('/').map(Number);
  const at = atoms.split('|').map(a => { const [k, v] = a.split(':'); return { k, v: Number(v) }; }).sort((a, b) => (a.k < b.k ? -1 : 1));
  return { atoms: at, exit: { stopATR, targetATR, hold } };
}

async function setup() {
  const rows = await sb.select('lab_experiments', `h=like.${CYCLE}%5C_*&stage=eq.incub&select=h,atoms,ex,t,n,net&order=t.desc,n.desc&limit=${TOP}`);
  if (!rows.length) return console.log('near-miss: koi incub row nahi');
  const specs = rows.map(r => ({ r, sp: specOf(r.atoms, r.ex) })), ids = specs.map(({ sp }) => 'disc_' + hash(sp));
  const have = new Set((await sb.select('lab_strategies', `id=in.(${ids.join(',')})&select=id`)).map(x => x.id));
  const todo = specs.filter(({ sp }) => !have.has('disc_' + hash(sp)));
  if (!todo.length) return console.log('near-miss: saari', ids.length, 'rows pehle se hain');
  const D = await load({ years: DISC_YEARS }), N = D.cal.length, { mid, lb } = span(D), now = new Date().toISOString();
  for (const { r, sp } of todo) {
    const m = metrics(sim(D, signals(D, sp), sp.exit, mid, lb)), id = 'disc_' + hash(sp);
    await sb.upsert('lab_strategies', [{
      id, name: 'Near-miss paper: ' + sp.atoms.map(a => a.k).join('+'), stage: 'paper', params: sp,
      hypothesis: `Near-miss (${CYCLE}): ${atomsOf(sp)} | stop/target/hold ${exOf(sp.exit)}`,
      verdict: `PAPER ONLY · near-miss, discovery ke tests paas NAHI kiye (validation t ${r1(m.t)}, bar 4.6) · aapke kehne par forward paper ${D.cal[N - 1]} se`,
      checks: [{ id: 'val', label: `Validation (${D.cal[mid]} → ${D.cal[lb]}): bar t ≥ 4.6`, ok: false, value: `t ${r1(m.t)} · ${m.n} trades · ${r1(m.netBps)} bps` }],
      wf: { n: m.n, netBps: r1(m.netBps), grossBps: r1(m.grossBps), costBps: r1(m.costBps), t: r1(m.t), pf: r1(m.pf), dd: r1(m.dd), win: r1(m.win), net: Math.round(m.net), curve: [] },
      lockbox_from: D.cal[lb], frozen_at: D.cal[N - 1], updated_at: now
    }], 'id');
    console.log('near-miss paper', id, atomsOf(sp), exOf(sp.exit), 't', r1(m.t), 'n', m.n, 'from', D.cal[N - 1]);
  }
}

if (process.argv[1]?.split('/').pop() === 'nearmiss.js') {
  const cmd = process.argv[2];
  if (cmd !== 'setup') console.log('usage: node nearmiss.js setup');
  else { await setup(); process.exit(0); }
}
