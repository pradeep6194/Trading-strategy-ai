// ob_test.js — node ob_test.js   (no network, no DB). Exit code 1 on any failure.
import * as L from './ob_lib.js';
import * as B from './ob_brain.js';
import { makeCtx, path1m, rng } from './ob_world.js';
import { S, manage, closeOrPartial, buildReport, canOpen, shouldHandoff } from './optionbuy.js';

let pass = 0, fail = 0; const T = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const sec = (n) => console.log('\n# ' + n);

sec('math / options');
{ const S0 = 25000, K = 25000, Tm = 7 / 365, sig = 0.15; const c = L.bs(S0, K, Tm, sig, 'CE'), p = L.bs(S0, K, Tm, sig, 'PE');
  T('put-call parity', Math.abs(c.price - p.price - (S0 - K * Math.exp(-L.CFG.rate * Tm))) < 0.05, `${c.price - p.price}`);
  T('ATM call delta ~0.5, put ~-0.5', Math.abs(c.delta - 0.5) < 0.06 && Math.abs(p.delta + 0.5) < 0.06);
  T('theta negative, vega positive', c.theta < 0 && c.vega > 0);
  const iv = L.impliedVol(c.price, S0, K, Tm, 'CE'); T('implied vol round-trip', Math.abs(iv - sig) < 1e-3, iv);
  T('normInv(0.975)=1.96', Math.abs(L.normInv(0.975) - 1.96) < 0.01); T('normCdf(1.96)=0.975', Math.abs(L.normCdf(1.96) - 0.975) < 0.001);
  const p0 = L.projectPremium({ K, type: 'CE', T: Tm, iv: sig }, S0 + 60, 30); T('premium rises when spot rises', p0 > c.price); T('premium decays with time at same spot', L.projectPremium({ K, type: 'CE', T: Tm, iv: sig }, S0, 120) < c.price); }

sec('costs / sizing');
{ const buy = L.legCost('BUY', 200, 65), sell = L.legCost('SELL', 200, 65); T('STT only on sell side', sell > buy && L.legCost('BUY', 200, 65) < 40, `${buy.toFixed(1)} ${sell.toFixed(1)}`);
  T('round trip cost ~₹60-120 on one NIFTY lot @200', buy + sell > 60 && buy + sell < 120, (buy + sell).toFixed(1));
  const lots = L.sizeLots({ entry: 200, stop: 170, lot: 65, capital: 500000 }); T('size respects 0.5% risk (<= ₹2500 / lot-risk 1950)', lots === 1, lots); T('zero size when risk > budget', L.sizeLots({ entry: 200, stop: 100, lot: 65, capital: 100000 }) === 0); }

sec('candlestick patterns');
{ const base = (n) => Array.from({ length: n }, (_, i) => ({ t: i, o: 100 - i, h: 100.5 - i, l: 99 - i, c: 99.2 - i, v: 100 })); // downtrend
  const dn = base(8); dn.push({ t: 9, o: 91.5, h: 91.8, l: 88.5, c: 91.6, v: 100 }); T('hammer after downtrend', L.candlePatterns(dn, 1.2).some((p) => p.name === 'hammer' && p.dir === 1));
  const e = base(8); e.push({ t: 9, o: 91.8, h: 94, l: 91.4, c: 93.8, v: 100 }); T('bull engulfing', L.candlePatterns(e, 1.2).some((p) => p.name === 'bull_engulfing'));
  const up = Array.from({ length: 8 }, (_, i) => ({ t: i, o: 100 + i, h: 101 + i, l: 99.6 + i, c: 100.8 + i, v: 100 })); up.push({ t: 9, o: 109.4, h: 112.5, l: 109.3, c: 109.5, v: 100 }); T('shooting star after uptrend', L.candlePatterns(up, 1.5).some((p) => p.name === 'shooting_star' && p.dir === -1)); }

sec('levels / events');
{ const cs = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 99.5, h: 100, l: 99, c: 99.6, v: 1000 })); cs.push({ t: 31, o: 99.7, h: 101.5, l: 99.6, c: 101.3, v: 2500 });
  const ev = L.levelEvents(cs, [{ p: 100.2, w: 1.2 }], 1.0); T('breakout with volume detected', ev.some((e) => e.type === 'breakout' && e.dir === 1 && e.vol > 1.5));
  const sw = cs.slice(0, 30); sw.push({ t: 31, o: 99.9, h: 101, l: 99.6, c: 99.5, v: 1800 }); T('sweep_up (bearish) detected', L.levelEvents(sw, [{ p: 100.4, w: 1.2 }], 1.0).some((e) => e.type === 'sweep_up' && e.dir === -1)); }

sec('order-flow proxies');
{ const r = rng(5); const persist = Array.from({ length: 30 }, () => ({ bq: 160 + 10 * r(), aq: 100 })); const rand = Array.from({ length: 30 }, () => ({ bq: 100 + 30 * (r() - 0.5), aq: 100 + 30 * (r() - 0.5) }));
  const a = L.imbalanceStats(persist), b = L.imbalanceStats(rand); T('persistent bid imbalance scores bullish', a.score > 0.5 && a.consistency > 0.9); T('random imbalance scores ~0 (no false persistence)', Math.abs(b.score) < 0.35, b.score);
  const buys = Array.from({ length: 30 }, (_, i) => ({ ltp: 100 + i * 0.1, vol: i * 1000 })); T('CVD up-ticks bullish', L.cvdStats(buys).score > 0.5);
  const absorb = Array.from({ length: 30 }, (_, i) => ({ ltp: 100 - i * 0.02 * (i % 2 ? 1 : -1) * 0, vol: i * 1000 })).map((x, i) => ({ ltp: 100 + (i % 2 ? -0.1 : 0.1) * 0 + (i < 15 ? -i * 0.1 : -1.5 + (i - 15) * 0.12), vol: i * 1000 }));
  T('cvd absorb logic runs (flag is 0 or ±1)', [0, 1, -1].includes(L.cvdStats(absorb).absorb));
  T('buildup classification', L.buildup(1, 1).type === 'long_buildup' && L.buildup(-1, 1).type === 'short_buildup' && L.buildup(1, -1).type === 'short_covering' && L.buildup(-1, -1).type === 'long_unwinding'); }

sec('option chain analytics');
{ const c = makeCtx('bull', { seed: 4 }); T('chain parsed with strikes', c.chain.rows.length > 40 && c.chain.spot > 0);
  T('walls found (call wall above, put wall below)', c.cm.callWalls[0].k > c.spot && c.cm.putWalls[0].k < c.spot, JSON.stringify([c.cm.callWalls[0], c.cm.putWalls[0]]));
  T('bullish writing/covering => positive day buildup', c.cm.day.score > 0.3, c.cm.day.score); T('bullish intraday buildup positive', c.cm.intra.score > 0.3, c.cm.intra?.score);
  const b = makeCtx('bear', { seed: 4 }); T('bearish chain => negative buildup', b.cm.day.score < -0.3 && b.cm.intra.score < -0.3); T('maxPain/pcr finite', Number.isFinite(c.cm.maxPain) && Number.isFinite(c.cm.pcr)); }

sec('verdict (multiple testing, fail-closed)');
{ const r = rng(99); const g = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  let anyCand = 0, sims = 300; for (let s = 0; s < sims; s++) { let hit = false; for (let k = 0; k < 20; k++) { const v = L.verdict(Array.from({ length: 150 }, () => g() * 800), { trials: 20 }); if (v.stage === 'candidate') hit = true; } if (hit) anyCand++; }
  T(`zero-edge x20 strategies: P(any 'candidate') <= 8% (got ${(100 * anyCand / sims).toFixed(1)}%)`, anyCand / sims <= 0.08);
  T('planted edge (+0.4 sd, n=150) => candidate', L.verdict(Array.from({ length: 150 }, () => 320 + g() * 800), { trials: 20 }).stage === 'candidate');
  T('negative edge => losing', L.verdict(Array.from({ length: 60 }, () => -400 + g() * 800), { trials: 20 }).stage === 'losing'); T('n<30 => collecting', L.verdict([1, 2, 3], {}).stage === 'collecting'); }

sec('brain: direction, gates, fail-closed');
const scan = (sc, seeds, mins, mut) => { const out = []; for (const seed of seeds) for (const m of mins) { const ctx = makeCtx(sc, { seed, nowMin: m }); if (mut) mut(ctx); const a = B.analyze(ctx); out.push({ ctx, a }); } return out; };
const seeds = Array.from({ length: 40 }, (_, i) => i + 1), mins = [600, 645, 720, 810];
{ const bull = scan('bull', seeds, mins), bear = scan('bear', seeds, mins), noise = scan('noise', seeds, mins), sparse = scan('sparse', seeds, mins);
  const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length; const ok = (r) => r.a.ok;
  T('bull: composite > 0 in >=95% scans', avg(bull.filter(ok).map((r) => +(r.a.comp.D > 0))) >= 0.95); T('bear: composite < 0 in >=95% scans', avg(bear.filter(ok).map((r) => +(r.a.comp.D < 0))) >= 0.95);
  T('bull conviction >> noise conviction', avg(bull.filter(ok).map((r) => r.a.comp.conv)) > 2 * avg(noise.filter(ok).map((r) => r.a.comp.conv)), `${avg(bull.filter(ok).map((r) => r.a.comp.conv)).toFixed(2)} vs ${avg(noise.filter(ok).map((r) => r.a.comp.conv)).toFixed(2)}`);
  const rate = (xs) => xs.filter((r) => r.a.cands?.length).length / xs.length; console.log(`   candidate rate bull ${(100 * rate(bull)).toFixed(1)}% bear ${(100 * rate(bear)).toFixed(1)}% noise ${(100 * rate(noise)).toFixed(1)}% sparse ${(100 * rate(sparse)).toFixed(1)}%`);
  T('noise candidate rate <= 3%', rate(noise) <= 0.03); T('planted trend produces more candidates than noise', rate(bull) > 4 * rate(noise) && rate(bear) > 4 * rate(noise));
  T('sparse data => zero candidates (fail-closed)', rate(sparse) === 0); T('sparse data => coverage < 0.6', sparse.filter(ok).every((r) => r.a.comp.coverage < 0.6));
  const dirOK = (rs, d) => { const cs = rs.flatMap((r) => r.a.cands || []).filter((c) => c.family === 'trend'); return cs.length ? cs.filter((c) => c.dir === d).length / cs.length : 1; };
  T('trend candidates in bull world are CE (dir +1) >= 95%', dirOK(bull, 1) >= 0.95); T('trend candidates in bear world are PE (dir -1) >= 95%', dirOK(bear, -1) >= 0.95);
  // geometry & risk invariants for every candidate
  let geomOK = true, riskOK = true, n = 0, bad = '';
  for (const r of [...bull, ...bear]) for (const c of r.a.cands || []) { n++; const p = c.plan; if (c.family === 'vol') continue; const d = c.dir;
    if (!(d * (p.spotStop - p.spotEntry) < 0 && d * (p.spotT1 - p.spotEntry) > 0 && d * (p.spotT2 - p.spotT1) >= -1e-9 && p.premStop < p.entryTot && p.prem1 > p.entryTot && p.prem2 >= p.prem1 - 1e-9)) { geomOK = false; bad = `${c.id} ${JSON.stringify([p.spotStop, p.spotEntry, p.spotT1, p.spotT2, p.premStop, p.entryTot, p.prem1, p.prem2])}`; }
    if ((p.entryTot - p.premStop) * p.qty > L.CFG.capital * L.CFG.riskPct * 1.001 || p.entryTot * p.qty > L.CFG.capital * L.CFG.maxPremiumPct * 1.001) riskOK = false; if (p.rr < L.CFG.minRR) riskOK = false; }
  console.log('   candidates inspected', n); T('stop < entry < T1 <= T2 and premium ladder consistent', geomOK, bad); T('risk <= 0.5% capital, outlay <= 10%, net R:R >= 1.5 on every plan', riskOK);
  // gates
  const blocked = scan('bull', seeds.slice(0, 15), mins, (c) => { c.ev = { block: true, damp: 1 }; }); T('event block => zero candidates', rate(blocked) === 0);
  const early = scan('bull', seeds.slice(0, 15), [560], null), late = scan('bull', seeds.slice(0, 15), [905], null); T('no candidates at 09:20 or 15:05', rate(early) === 0 && rate(late) === 0);
  const ids = new Set(bull.flatMap((r) => (r.a.cands || []).map((c) => c.id))); const dis = scan('bull', seeds.slice(0, 15), mins, (c) => { c.disabled = ids; }); T('auto-disabled strategies never fire', rate(dis) === 0);
  const thin = scan('bull', seeds.slice(0, 15), mins, (c) => { for (const r of c.chain.rows) { for (const o of [r.ce, r.pe]) { o.bid = o.ltp * 0.9; o.ask = o.ltp * 1.1; } } }); T('wide option spreads => zero candidates (liquidity gate)', rate(thin) === 0);
  const noCap = scan('bull', seeds.slice(0, 15), mins, () => { L.CFG.capital = 20000; }); L.CFG.capital = 500000; T('tiny capital => sizing rejects (never over-risks)', noCap.flatMap((r) => r.a.cands || []).every((c) => (c.plan.entryTot - c.plan.premStop) * c.plan.qty <= 20000 * L.CFG.riskPct * 1.001));
}

sec('strategy update knobs (ob_params): sirf strike/stop/target/time/sakhti — CFG gates kabhi dheele nahi');
{ const cp = B.cleanParams({ SQUEEZE_UNWIND: { ver: 'v3', p: { stopX: 1.4, strict: -1, minConviction: 0.1, minCoverage: 0.2, delta: 0.95, win: 'am' } }, NOPE: { p: { delta: 0.4 } } });
  T('cleanParams: anjaan / gate-dheela karne wale keys aur range ke bahar values hat jaate', JSON.stringify(cp) === JSON.stringify({ SQUEEZE_UNWIND: { stopX: 1.4, win: 'am', ver: 'v3' } }), JSON.stringify(cp));
  const all = (P) => Object.fromEntries(Object.keys(B.STRATEGIES).map((id) => [id, { ...P, ver: 'vT' }]));
  const sc = (P) => { const out = []; for (const seed of seeds.slice(0, 25)) for (const m of mins) { const ctx = makeCtx('bull', { seed, nowMin: m }); ctx.params = P; out.push(B.analyze(ctx)); } return out; };
  const cs = (as) => as.flatMap((a) => (a.cands || []).filter((c) => c.family !== 'vol'));
  const base = sc(undefined), strict = sc(all({ strict: 2 })), am = sc(all({ win: 'am' })), d4 = sc(all({ delta: 0.4 })), d6 = sc(all({ delta: 0.6 })), t3 = sc(all({ t2R: 3 })), s14 = sc(all({ stopX: 1.4 })), s075 = sc(all({ stopX: 0.75 })), np = sc(all({ noPartial: true, horizonX: 2 }));
  T('params na ho to wahi purana analyze (cands same)', JSON.stringify(base.map((a) => (a.cands || []).map((c) => c.id + c.plan.entryTot))) === JSON.stringify(sc({}).map((a) => (a.cands || []).map((c) => c.id + c.plan.entryTot))));
  T('gate sakht +2: candidates purane ka subset, trend conv >= min+0.2', cs(base).length > cs(strict).length && strict.every((a, i) => (a.cands || []).every((c) => (base[i].cands || []).some((b) => b.id === c.id) && (c.family !== 'trend' || a.comp.conv >= L.CFG.minConviction + 0.2 - 1e-12))));
  T('naya version tag (ver) har candidate par', cs(strict).length > 0 && cs(strict).every((c) => c.ver === 'vT'));
  T('entry sirf 12:00 tak: 12:00 ke baad koi candidate nahi', cs(am).length > 0 && am.every((a) => !(a.cands || []).length || a.f.p.min <= 720));
  const dl = (as) => cs(as).map((c) => Math.abs(c.plan.delta)); T('delta knob: 0.4 wale strike ka delta 0.6 wale se kam', dl(d4).length > 0 && dl(d6).length > 0 && L.mean(dl(d4)) < L.mean(dl(d6)) - 0.05, `${L.mean(dl(d4)).toFixed(2)} vs ${L.mean(dl(d6)).toFixed(2)}`);
  const xR = (c) => Math.abs(c.plan.spotT2 - c.plan.spotEntry) / Math.abs(c.plan.spotEntry - c.plan.spotStop);
  T('target 3R: T2 kabhi 3R se aage nahi, level na ho to theek 3R', cs(t3).length > 0 && cs(t3).every((c) => xR(c) <= 3 + 1e-9) && cs(t3).some((c) => Math.abs(xR(c) - 3) < 1e-6) && cs(base).every((c) => xR(c) <= 2 + 1e-9));
  const rk = (as) => L.mean(cs(as).map((c) => Math.abs(c.plan.spotEntry - c.plan.spotStop))); T('stop knob: 1.4x ka spot risk 0.75x se bada', rk(s14) > rk(s075), `${rk(s14).toFixed(1)} vs ${rk(s075).toFixed(1)}`);
  T('noPartial + horizon 2x knob candidate/plan tak pahunchta', cs(np).length > 0 && np.every((a, i) => (a.cands || []).every((c) => { const b0 = (base[i].cands || []).find((b) => b.id === c.id); return c.noPartial === true && (!b0 || c.plan.horizonMin === Math.round(b0.horizonMin * 2)); })) && np.some((a, i) => (a.cands || []).some((c) => (base[i].cands || []).some((b) => b.id === c.id))));
  T('kisi bhi knob ke saath CFG gates poore (coverage, R:R, trend conv + groups)', [base, strict, am, d4, d6, t3, s14, s075, np].every((as) => as.every((a) => (a.cands || []).every((c) => a.comp.coverage >= L.CFG.minCoverage && c.plan.rr >= L.CFG.minRR && (c.family !== 'trend' || (a.comp.conv >= L.CFG.minConviction && a.comp.groupsAgree >= L.CFG.minGroupsAgree)))))); }

sec('pipeline P&L: random-walk has no edge, planted edge pays (after costs, with theta + spread)');
{ // take every plan the engine produces, then replay the NEXT 90 minutes on a synthetic path with (a) zero drift, (b) drift continuing in the signalled direction.
  const play = (c, fut) => { const p = c.plan, d = c.dir, A = 1; void A; let t = 0, S0 = p.spotEntry, stop = p.spotStop, peak = S0, partial = false; let unit = p.entryTot; const leg = p.legs[0]; const Tm0 = p.T; let exitUnit = null;
    for (const x of fut) { t++; const S1 = x.c; const prem = L.projectPremium({ K: leg.strike, type: leg.type, T: Tm0, iv: leg.iv }, S1, t) * (p.entryTot / L.bs(S0, leg.strike, Tm0, leg.iv, leg.type).price); const bid = prem * 0.996; unit = bid; peak = d > 0 ? Math.max(peak, S1) : Math.min(peak, S1);
      if (bid <= p.premStop) { exitUnit = bid; break; } if (d * (S1 - stop) <= 0) { exitUnit = bid; break; } if (d * (S1 - p.spotT2) >= 0) { exitUnit = bid; break; } if (!partial && d * (S1 - p.spotT1) >= 0) { partial = true; stop = S0; }
      if (t >= c.plan.horizonMin && !partial) { exitUnit = bid; break; } } if (exitUnit === null) exitUnit = unit; const qty = p.qty;
    return (exitUnit - p.entryTot) * qty - L.legCost('BUY', p.entryTot, qty) - L.legCost('SELL', exitUnit, qty); };
  const run = (planted) => { const nets = []; for (const sc of ['bull', 'bear']) for (let seed = 1; seed <= 60; seed++) for (const m of [600, 645, 720]) { const ctx = makeCtx(sc, { seed, nowMin: m }); const a = B.analyze(ctx); for (const c of (a.cands || []).slice(0, 1)) { if (c.family === 'vol') continue; const dir = c.dir;
      const fut = path1m({ seed: seed * 31 + m, start: ctx.spot, days: 1, endDate: '2026-12-08', nowMin: 929, mu: 0, sig: 10, todayMu: planted ? dir * 1.2 : 0, todaySig: 10 }).slice(0, 90); nets.push(play(c, fut)); } } return nets; };
  const nul = run(false), pl = run(true); const m = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  console.log(`   trades: null ${nul.length} avg ₹${m(nul).toFixed(0)} t=${L.tstat(nul).toFixed(2)} | planted ${pl.length} avg ₹${m(pl).toFixed(0)} t=${L.tstat(pl).toFixed(2)}`);
  T('no edge on random walk: average net after costs <= 0', m(nul) <= 0); T('planted edge: average net > 0 and t > 2', m(pl) > 0 && L.tstat(pl) > 2); T('costs matter: planted edge pays more than null by a wide margin', m(pl) - m(nul) > 500); }

sec('paper risk rules');
{ S.open = new Map(); S.cool = new Map(); S.day = { pnl: -100, n: 5, consec: 5 }; T('paper: 5 lagataar loss ke baad bhi naya trade allowed (3-loss stop off)', canOpen('NIFTY', 'X') === null);
  S.day = { pnl: -L.CFG.dailyLossPct * L.CFG.capital - 1, n: 5, consec: 0 }; T('daily -2% loss limit abhi bhi lagu', canOpen('NIFTY', 'X') === 'daily loss limit');
  const rep = buildReport(Array.from({ length: 40 }, (_, i) => ({ strategy: 'BAD', net: -500 + (i % 3) * 10, closed_at: new Date(1.79e12 + i * 6e5).toISOString(), reason: 'prem_stop', dir: 1, sym: 'NIFTY' })));
  T('losing strategy band nahi hoti, update list mein jaati hai', rep.strategies.BAD.verdict === 'losing' && rep.update.includes('BAD') && rep.disable === undefined); S.day = { pnl: 0, n: 0, consec: 0 }; }
{ T('6h limit: 345 min par handoff (positions khuli hon tab bhi)', shouldHandoff(345, 2, 870, 345) && !shouldHandoff(330, 2, 870, 345));
  T('handoff 45 min pehle sirf jab koi position khuli na ho', shouldHandoff(301, 0, 860, 345) && !shouldHandoff(299, 0, 860, 345));
  T('15:25 ke baad handoff nahi (session khatam, report isi run mein)', !shouldHandoff(350, 0, 926, 345)); }
sec('trade management & accounting (paper)');
{ const mk = (over = {}) => ({ id: 'T1', strategy: 'TEST', sym: 'NIFTY', shape: 'CE', dir: 1, status: 'open', openedAt: Date.parse('2026-12-08T04:30:00Z'), lots: 2, lot: 65, qty: 130, entry: 200, stop: 170, p1: 230, p2: 260, spotEntry: 25000, spotStop: 24950, spotStop0: 24950, spotT1: 25050, spotT2: 25100, legs: [{ key: 'K1', type: 'CE', strike: 25000, entry: 200 }], horizonMin: 90, peak: 25000, mfe: 0, mae: 0, a15: 40, partial: null, buyCost: L.legCost('BUY', 200, 130), ...over });
  const q = (ltp) => new Map([['K1', { ltp, bid: ltp * 0.998, ask: ltp * 1.002 }]]); const run = async (tr, spot, ltp, clock = '2026-12-08T05:00:00Z') => { S.open = new Map([[tr.id, tr]]); S.clock = Date.parse(clock); S.day = { pnl: 0, n: 0, consec: 0 }; await manage({ q: q(ltp), spot: () => spot, flip: null }); return tr; };
  let tr = await run(mk(), 24940, 185); T('spot below spot-stop => closed spot_stop with loss', tr.status === 'closed' && tr.reason === 'spot_stop' && tr.net < 0);
  tr = await run(mk(), 25110, 262); T('T2 hit => closed target with profit', tr.status === 'closed' && tr.reason === 'target' && tr.net > 0);
  tr = await run(mk(), 25020, 150); T('premium hard stop (prem<=stop) => prem_stop', tr.reason === 'prem_stop');
  tr = await run(mk(), 25055, 232); T('T1 => partial half off, stop to breakeven', tr.status === 'open' && tr.partial && tr.lots === 1 && tr.spotStop === 25000 && Number.isFinite(tr.partial.net));
  await run(tr, 25200, 330); T('after partial, further run to T2 closes remainder', tr.status === 'closed' && tr.reason === 'target');
  { const rep = buildReport([{ strategy: 'X', net: 10, closed_at: '2026-12-08T05:00:00Z' }, { strategy: 'X', net: -5, closed_at: '2026-12-08T06:00:00Z', extra: { ver: 'v2' } }, { strategy: 'X', net: 3, closed_at: '2026-12-08T07:00:00Z', ver: 'v2' }]);
    T('report: naye version ka hisaab alag (X aur X@v2)', rep.strategies.X?.n === 1 && rep.strategies['X@v2']?.n === 2); }
  { const mk2 = (k, ver) => Array.from({ length: 40 }, (_, i) => ({ strategy: k, net: 100 + (i % 2 ? 150 : -150), closed_at: new Date(1.79e12 + i * 6e5).toISOString(), ...(ver ? { ver } : {}) }));
    const a1 = buildReport(mk2('X'), 19).strategies.X.tAdj, a2 = buildReport([...mk2('X'), ...mk2('Y', 'v2'), ...mk2('Z', 'v3')], 19).strategies.X.tAdj; T('versions badhne par candidate ka t-threshold sakht hota (kabhi dheela nahi)', a2 > a1, `${a1} -> ${a2}`); }
  const nets = tr.net; const manual = ((tr.partial.unit - 200) * 65) + ((tr.exit - 200) * 65) - tr.cost; T('accounting: net = gross - total costs; partial + final consistent', Math.abs(tr.gross - ((tr.partial.unit - 200) * 65 + (tr.exit - 200) * 65)) < 1e-6 && Math.abs(tr.net - manual) < 1e-6, `${nets} vs ${manual}`);
  { const t2 = await run(mk({ id: 'T9', noPartial: true }), 25055, 232); T('update knob noPartial: T1 par partial nahi, poori position chalti', t2.status === 'open' && !t2.partial && t2.lots === 2 && t2.spotStop === 24950); }
  tr = await run(mk({ openedAt: Date.parse('2026-12-08T03:00:00Z') }), 25010, 205, '2026-12-08T05:00:00Z'); T('time stop after horizon without progress', tr.reason === 'time');
  tr = await run(mk(), 25010, 205, '2026-12-08T09:46:00Z'); T('15:15 IST => forced eod exit (no overnight)', tr.reason === 'eod');
  tr = mk({ dir: -1, shape: 'PE', spotStop: 25050, spotStop0: 25050, spotT1: 24950, spotT2: 24900 }); await run(tr, 24890, 262); T('PE trade: target on downside', tr.reason === 'target' && tr.net > 0);
  const rows = Array.from({ length: 40 }, (_, i) => ({ strategy: i % 2 ? 'A' : 'B', sym: 'NIFTY', net: (i % 3 ? -300 : 500), reason: 'x', closed_at: new Date(2026, 0, 1 + i).toISOString(), dir: 1, factors: { top: [{ id: 'trend_15m', s: 0.8 }] } })); const rep = buildReport(rows); T('report builds with per-strategy verdicts', rep.strategies.A && rep.strategies.B && rep.n === 40); }

sec('feeds parse documented API shapes (mocked HTTP, no network)');
{ const F = await import('./ob_feeds.js'); process.env.UPSTOX_ANALYTICS_TOKEN = 'x'; const real = globalThis.fetch; const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
  const csv = 'Participant wise Open Interest (no. of contracts) in Futures and Options as on Dec 05, 2026\nClient Type,Future Index Long,Future Index Short,Future Stock Long,Future Stock Short,Option Index Call Long,Option Index Put Long,Option Index Call Short,Option Index Put Short\nClient,1,2,3,4,5,6,7,8\nDII,1,2,3,4,5,6,7,8\nFII,150000,250000,3,4,300000,200000,100000,400000\nPro,1,2,3,4,5,6,7,8\nTOTAL,1,2,3,4,5,6,7,8\n';
  const rss = '<rss><channel><item><title><![CDATA[Sensex surges 600 points as US Fed signals rate cut - Economic Times]]></title><pubDate>' + new Date().toUTCString() + '</pubDate></item><item><title>Nifty falls as crude rises, war fears - Mint</title><pubDate>' + new Date().toUTCString() + '</pubDate></item></channel></rss>';
  globalThis.fetch = async (url) => { url = String(url);
    if (url.includes('market-quote/quotes')) return J({ status: 'success', data: { 'NSE_FO:NIFTY25DEC25000CE': { instrument_token: 'NSE_FO|12345', last_price: 150.5, volume: 1000, oi: 5000, previous_oi: 4000, total_buy_quantity: 0, total_sell_quantity: 0, depth: { buy: [{ quantity: 100, price: 150, orders: 2 }, { quantity: 50, price: 149.5, orders: 1 }], sell: [{ quantity: 40, price: 151, orders: 1 }] }, ohlc: { open: 1, high: 2, low: 1, close: 1 }, last_trade_time: '1757000551130' } } });
    if (url.includes('historical-candle')) return J({ status: 'success', data: { candles: [['2026-12-08T09:16:00+05:30', 101, 102, 100, 101.5, 900, 0], ['2026-12-08T09:15:00+05:30', 100, 101, 99, 100.5, 1000, 0]] } });
    if (url.includes('query1.finance.yahoo.com')) return J({ chart: { result: [{ meta: { regularMarketPrice: 5100, regularMarketTime: 1765000000 }, indicators: { quote: [{ close: [5000, 5050, 5100] }] } }] } });
    if (url.includes('fao_participant_oi')) return new Response(csv, { status: 200 }); if (url.includes('news.google.com')) return new Response(rss, { status: 200 });
    if (url.includes('option/contract')) return J({ status: 'success', data: [{ expiry: '2026-12-15', instrument_key: 'NSE_FO|1', lot_size: 65, instrument_type: 'CE', strike_price: 25000 }] }); return new Response('nf', { status: 404 }); };
  try { const q = await F.upstox.quotes(['NSE_FO|12345']); const x = q.get('NSE_FO|12345'); T('quotes: keyed by instrument_token, depth sums used when totals are 0', x && x.ltp === 150.5 && x.bq === 150 && x.aq === 40 && x.bid === 150 && x.ask === 151, JSON.stringify(x));
    const d = await F.upstox.daily('NSE_INDEX|Nifty 50', 30); T('candles: newest-first input -> ascending objects', d.length === 2 && d[0].t < d[1].t && d[1].c === 101.5);
    const y = await F.yahooQuote('^GSPC'); T('yahoo chart parse (last, prev, chg%)', y && y.last === 5100 && Math.abs(y.chgPct - (5100 / 5050 - 1) * 100) < 1e-6, JSON.stringify(y));
    const fo = await F.fiiParticipantOI(Date.parse('2026-12-08T05:00:00Z')); T('NSE participant CSV: FII fut net short, options net bullish exposure', fo && fo.futRatio < -0.2 && fo.optRatio > 0.3, JSON.stringify(fo));
    const n = await F.news('nifty', Date.now()); T('news RSS: 2 items, mixed sentiment parsed', n && n.n === 2 && n.heads.length === 2, JSON.stringify(n));
    const c = await F.upstox.contracts('NSE_INDEX|Nifty 50'); T('contracts: lot size / expiry', c[0].lot_size === 65 && F.pickExpiry(c, Date.parse('2026-12-08T05:00:00Z'), { minDte: 1 }) === '2026-12-15');
    const ev = F.eventFlags(Date.parse('2026-12-09T10:00:00Z'), F.buildEvents(Date.parse('2026-12-09T10:00:00Z'))); T('FOMC day (Dec 9) damps conviction', ev.damp < 1 && ev.names.some((x) => x.includes('FOMC'))); } finally { globalThis.fetch = real; } }

sec('engine end-to-end (mocked Upstox/Yahoo/NSE/news HTTP): scan -> plan -> paper fill -> manage -> close');
{ const F2 = await import('./ob_feeds.js'); process.env.UPSTOX_ANALYTICS_TOKEN = 'x'; const { mkChain } = await import('./ob_world.js'); const { tickOnce } = await import('./optionbuy.js'); const real = globalThis.fetch; const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } }); const quiet = console.log; 
  async function trySeed(seed, sc='bull') {
  const ctx = makeCtx(sc, { seed, nowMin: 660 }); const dir = sc==='bull'?1:-1; const today = L.ist(ctx.nowMs).date;
  const arr = (cs)=>[...cs].reverse().map(x=>[new Date(x.t).toISOString().replace('Z','+00:00'),x.o,x.h,x.l,x.c,x.v,x.oi]);
  const raw = mkChain({ spot: ctx.spot, nowMs: ctx.nowMs, bias: dir*0.4, seed }); const keyIdx = new Map(); for (const r of raw){ keyIdx.set(r.call_options.instrument_key,r.call_options); keyIdx.set(r.put_options.instrument_key,r.put_options);} 
  let spotNow = ctx.spot;
  globalThis.fetch = async (url) => { url=String(url); const dec=decodeURIComponent(url);
    if (dec.includes('historical-candle/intraday')) { const isFut = dec.includes('FUT1'); const cs=(isFut?ctx.futM1:ctx.m1).filter(x=>L.ist(x.t).date===today); return J({data:{candles:arr(cs)}}); }
    if (dec.includes('historical-candle/')) { const isFut = dec.includes('FUT1'); const cs=(isFut?ctx.futM1:ctx.m1).filter(x=>L.ist(x.t).date<today); return J({data:{candles:arr(cs)}}); }
    if (dec.includes('market-quote/quotes')) { const keys=(dec.split('instrument_key=')[1]||'').split(','); const data={}; for (const k of keys){ if(k==='NSE_INDEX|Nifty 50') data['NSE_INDEX:Nifty 50']={instrument_token:k,last_price:spotNow,depth:{buy:[],sell:[]},total_buy_quantity:0,total_sell_quantity:0};
        else if(k==='NSE_INDEX|India VIX') data['NSE_INDEX:India VIX']={instrument_token:k,last_price:13.5,depth:{buy:[],sell:[]}};
        else if(k==='NSE_FO|FUT1') data['NSE_FO:NIFTYFUT']={instrument_token:k,last_price:spotNow+5,volume:ctx.cvdSeries.at(-1).vol,oi:1e7,total_buy_quantity:ctx.imb.at(-1).bq,total_sell_quantity:ctx.imb.at(-1).aq,depth:{buy:[{quantity:1,price:spotNow,orders:1}],sell:[{quantity:1,price:spotNow+1,orders:1}]}};
        else { const o=keyIdx.get(k); if(o){ const m=o.market_data; const scale = spotNow===ctx.spot?1:(1+ (spotNow-ctx.spot)/ctx.spot*20*(k.includes('CE')?1:-1)); const ltp=Math.max(0.05,m.ltp*scale); data['NSE_FO:'+k]={instrument_token:k,last_price:ltp,volume:m.volume,oi:m.oi,depth:{buy:[{quantity:500,price:ltp*0.998,orders:3}],sell:[{quantity:500,price:ltp*1.002,orders:3}]},total_buy_quantity:500,total_sell_quantity:500}; } } }
      return J({status:'success',data}); }
    if (dec.includes('option/chain')) return J({status:'success',data:raw});
    if (dec.includes('option/contract')) return J({status:'success',data:['2026-12-08','2026-12-15','2026-12-22'].flatMap(e=>[{expiry:e,instrument_key:'NSE_FO|X',lot_size:65,instrument_type:'CE',strike_price:25000}])});
    if (dec.includes('finance.yahoo.com/v8')) { const sym=decodeURIComponent(dec.split('/chart/')[1].split('?')[0]); const up=['^GSPC','^IXIC','ES=F','NQ=F','^N225','^HSI','^KS11'].includes(sym), dn=['BZ=F','DX-Y.NYB','^TNX','INR=X','^VIX','CL=F'].includes(sym); const last=100*(1+(up?dir*0.008:dn?-dir*0.01:0)); return J({chart:{result:[{meta:{regularMarketPrice:last,regularMarketTime:1765000000},indicators:{quote:[{close:[100,100,last]}]}}]}}); }
    if (dec.includes('fao_participant_oi')) return new Response('x\nClient Type,Future Index Long,Future Index Short,Option Index Call Long,Option Index Put Long,Option Index Call Short,Option Index Put Short\nFII,'+(dir>0?'300000,100000,300000,100000,100000,300000':'100000,300000,100000,300000,300000,100000')+'\n',{status:200});
    if (dec.includes('news.google.com')) return new Response('<rss><item><title>Sensex surges as markets rally on strong growth</title><pubDate>'+new Date(ctx.nowMs).toUTCString()+'</pubDate></item></rss>',{status:200});
    return new Response('nf',{status:404}); };
  const daily = ctx.daily; const hist1m = ctx.m1.filter(x=>L.ist(x.t).date<today); const histFut1m = ctx.futM1.filter(x=>L.ist(x.t).date<today);
  const snapAt = new Map(ctx.chain.rows.map(r=>[r.k,{ce:{ltp:r.ce.ltp*(1-0.02*dir),oi:r.ce.oi*(1+0.03*dir)},pe:{ltp:r.pe.ltp*(1+0.02*dir),oi:r.pe.oi*(1-0.04*dir)}}]));
  S.meta = new Map([['NIFTY',{sym:'NIFTY',kind:'index',key:'NSE_INDEX|Nifty 50',exch:'NSE',name:'Nifty 50',futKey:'NSE_FO|FUT1',lot:65,contracts:['2026-12-08','2026-12-15','2026-12-22'].map(e=>({expiry:e,lot_size:65})),daily,hist1m,histFut1m,imb:[...ctx.imb],cvd:[...ctx.cvdSeries],snaps:[{t:ctx.nowMs-15*60000,map:snapAt}],pushTick:-1,hv:0.13,ivHist:[]}]]);
  S.open=new Map(); S.clock=ctx.nowMs; S.tick=0; S.cool=new Map(); S.stopCool=new Map(); S.day={pnl:0,n:0,consec:0}; S.g={}; S.gAt=0; S.fii=null; S.newsAt=0; S.news={}; S.vixDaily=ctx.daily.slice(-300).map(x=>({t:x.t,c:13+ (x.c%7)*0.3})); S.disabled=new Set(); S.events=[]; S.noData=0;
  await tickOnce(); return { ctx, S, setSpot:(v)=>{spotNow=v;} };
}

  console.log = () => {}; let hit = null; try { for (const sc of ['bull', 'bear']) for (let seed = 1; seed <= 40 && !hit; seed++) { const r = await trySeed(seed, sc); if (S.open.size) hit = { seed, sc, ...r }; } } finally { console.log = quiet; }
  T('engine opened a paper trade from a planted-trend session', !!hit); if (hit) { const tr = [...S.open.values()][0]; const isBull = hit.sc === 'bull'; T('direction matches scenario (CE in bull / PE in bear)', isBull ? tr.legs[0].type === 'CE' : tr.legs[0].type === 'PE'); T('trade carries factor snapshot + thesis + risk plan', tr.factors?.top?.length > 0 && tr.thesis && tr.stop < tr.entry && tr.p2 > tr.entry);
    T('size risk <= 0.5% capital', (tr.entry - tr.stop) * tr.qty <= L.CFG.capital * L.CFG.riskPct * 1.001); console.log = () => {}; S.clock += 5 * 60000; const q = await F2.upstox.quotes(['NSE_INDEX|Nifty 50', ...tr.legs.map((l) => l.key)]); await manage({ q, spot: () => tr.spotStop - tr.dir * 5, flip: null }); console.log = quiet;
    T('stop breach closes the paper trade with a loss that includes costs', tr.status === 'closed' && tr.net < 0 && tr.cost > 0 && Math.abs(tr.net - (tr.gross - tr.cost)) < 1e-6, `${tr.status} ${tr.reason} ${tr.net}`); }
  globalThis.fetch = real; }

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
