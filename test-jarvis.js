import fs from 'node:fs';
// test-jarvis.js — JARVIS (jarvis.js): command samajhna, hisaab, NO_ORDER, data taaza hai ya nahi, Groq ka fallback. Network / DB nahi.
import assert from 'node:assert/strict';
import { parseCmd, pageDefault, brief, aggregate, toBars, marketPart, strategyPart, researchPart, combine, freshness, groqChat, groqParse, groqWrite, groqFacts, groqStatus, groqAsk, pageFacts, jparse } from './jarvis.js';

let n = 0; const t = (name, f) => { f(); n++; };
const at = async (name, f) => { await f(); n++; };

// ── commands ──
const P = (s) => parseCmd(s);
t('basic', () => assert.deepEqual(P('BANKNIFTY 15m'), { ok: true, kind: 'sym', sym: 'BANKNIFTY', tf: 15 }));
t('hinglish', () => assert.deepEqual(P('bank nifty 15 min dekho'), { ok: true, kind: 'sym', sym: 'BANKNIFTY', tf: 15 }));
t('analyse', () => assert.deepEqual(P('Analyse RELIANCE on 5M'), { ok: true, kind: 'sym', sym: 'RELIANCE', tf: 5 }));
t('1h', () => assert.equal(P('hdfcbank 1h').tf, 60));
t('1 ghanta', () => assert.equal(P('SBIN 1 ghanta').tf, 60));
t('bare number', () => assert.equal(P('NIFTY 30').tf, 30));
t('default tf', () => assert.equal(P('SENSEX').tf, 15));
t('nifty 50', () => assert.equal(P('nifty 50 5m').sym, 'NIFTY'));
t('M&M', () => assert.equal(P('M&M 15m').sym, 'M&M'));
t('360ONE', () => assert.equal(P('360ONE 15m').sym, '360ONE'));
t('bad tf', () => { const r = P('NIFTY 7m'); assert.equal(r.ok, false); assert.match(r.why, /7 min/); });
t('free text not guessed', () => assert.equal(P('kal ka plan batao bhai jaldi').ok, false));
t('two symbols', () => assert.equal(P('NIFTY BANKNIFTY 5m').ok, false));
t('movers', () => assert.equal(P('aaj kaunse movers').kind, 'movers'));
t('research', () => assert.equal(P('research status').kind, 'research'));
t('help', () => assert.equal(P('').kind, 'help'));
// page ka context (floating JARVIS)
const OF = { p: '/orderflow', s: 'HDFCBANK', tf: 5 };
t('ctx yeh', () => assert.deepEqual(parseCmd('yeh 1h', OF), { ok: true, kind: 'sym', sym: 'HDFCBANK', tf: 60 }));
t('ctx empty', () => assert.deepEqual(parseCmd('', OF), { ok: true, kind: 'sym', sym: 'HDFCBANK', tf: 5 }));
t('ctx haal', () => assert.equal(parseCmd('iska kya haal hai', OF).sym, 'HDFCBANK'));
t('ctx other sym wins', () => assert.equal(parseCmd('SBIN 5m', OF).sym, 'SBIN'));
t('page movers', () => assert.equal(pageDefault({ p: '/movers' }).kind, 'movers'));
t('page home', () => assert.equal(pageDefault({ p: '/' }).kind, 'lab'));
t('page setups', () => assert.equal(pageDefault({ p: '/sideways' }).kind, 'setups'));
t('nav', () => assert.deepEqual(P('orderflow kholo'), { ok: true, kind: 'nav', url: '/orderflow', page: 'orderflow' }));
t('nav sym', () => assert.equal(P('bank nifty order flow kholo').url, '/orderflow?s=BANKNIFTY'));
t('nav open', () => assert.equal(P('open research').url, '/research'));
t('movers not nav', () => assert.equal(P('movers').kind, 'movers'));
t('setups', () => assert.equal(P('breakout').kind, 'setups'));
t('lab', () => assert.equal(P('paper strategies').kind, 'lab'));
t('word numbers', () => assert.equal(P('bank nifty fifteen minute').tf, 15));
t('market = nifty', () => assert.equal(P('market kaisa hai').sym, 'NIFTY'));

// ── synthetic bars (IST 09:15 se 5-min) ──
const T0 = Date.parse('2026-12-24T09:15:00+05:30');
function day(step, k = 75, noise = 0.3, fp = true) { const B = []; let p = 1000, s = 11;
  const R = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < k; i++) { const o = p, c = o + step + noise * R() * 4, h = Math.max(o, c) + Math.abs(R()), l = Math.min(o, c) - Math.abs(R()), v = 1000;
    const b = fp ? (c > o ? 650 : 350) : 0, sl = fp ? v - b : 0; B.push([T0 + i * 300e3, o, h, l, c, v, b, sl, 0, 0, 0]); p = c; }
  return B; }
const view = (B, extra = {}) => ({ bars: B, px: B[B.length - 1][4], cp: B[0][1], prev: { h: B[0][1] + 2, l: B[0][1] - 2, c: B[0][1] }, lv: [], date: '2026-12-24', ...extra });
t('aggregate 15->60', () => { const b15 = toBars(day(0.5, 25)); const a = aggregate(b15, 60); assert.equal(a.length, 3); assert.equal(a.reduce((s, x) => s + x.v, 0), b15.reduce((s, x) => s + x.v, 0)); });
t('uptrend bullish', () => { const m = marketPart(view(day(0.8)), 5); assert.ok(m.ok && m.S > 0.4, 'S ' + m.S); assert.ok(m.flow && m.flow.S > 0); });
t('downtrend bearish', () => { const m = marketPart(view(day(-0.8)), 5); assert.ok(m.S < -0.4, 'S ' + m.S); });
t('rest = no flow', () => { const m = marketPart(view(day(0.8, 75, 0.3, false)), 5); assert.equal(m.flow, null); });
t('few bars', () => assert.equal(marketPart(view(day(1, 2)), 5).ok, false));

// ── combine: action hamesha NO_ORDER ──
const meta = { stale: null, rest: false, date: '2026-12-24' };
const now = Date.parse('2026-12-24T11:00:00+05:30');
for (const [nm, st] of [['up', 0.8], ['down', -0.8], ['flat', 0]]) t('no order ' + nm, () => {
  const m = marketPart(view(day(st)), 5), R = combine({ sym: 'NIFTY', tf: 5, m, st: { ok: true, S: 0, pts: [] }, rs: { ok: false, pts: [] }, meta, now });
  assert.equal(R.action, 'NO_ORDER'); assert.ok(R.confidence >= 0 && R.confidence <= 75); });
t('bias direction', () => { const R = combine({ sym: 'X', tf: 5, m: marketPart(view(day(-0.8)), 5), st: null, rs: null, meta, now }); assert.equal(R.bias, 'BEARISH'); assert.equal(R.parts.risk.plan.side, 'short'); assert.ok(R.parts.risk.plan.stop > R.data.px && R.parts.risk.plan.target < R.data.px); });
t('stale lowers confidence', () => { const m = marketPart(view(day(0.8)), 5), a = combine({ sym: 'X', tf: 5, m, meta, now }), b = combine({ sym: 'X', tf: 5, m, meta: { ...meta, stale: 'purana' }, now });
  assert.ok(b.confidence < a.confidence); assert.ok(b.parts.risk.flags.includes('purana')); assert.equal(b.data.live, false); });
t('brief sym', () => { const R = combine({ sym: 'NIFTY', tf: 5, m: marketPart(view(day(0.8)), 5), meta: { ...meta, stale: 'x' }, now }); const b = brief({ kind: 'sym', ...R });
  assert.match(b, /no order/); assert.match(b, /aakhri session/); });
t('market missing', () => { const R = combine({ sym: 'X', tf: 5, m: { ok: false, err: 'nahi' }, st: null, rs: null, meta: { stale: 'x' }, now }); assert.equal(R.bias, 'NEUTRAL'); assert.equal(R.action, 'NO_ORDER'); });
t('setup fail flag', () => { const st = strategyPart('SBIN', { rows: [{ s: 'SBIN', kind: 'BO', dir: 1, st: 'F', trig: 1, cancel: 1 }], live: true }, null, null);
  const R = combine({ sym: 'SBIN', tf: 5, m: marketPart(view(day(0.8)), 5), st, meta, now }); assert.ok(R.parts.risk.flags.some((f) => /FAIL/.test(f))); });
t('index future row', () => assert.equal(strategyPart('NIFTY', { rows: [{ s: 'NIFTY FUT', kind: 'BO', dir: -1, st: 'T' }] }).S, -0.7));
t('movers row', () => { const r = researchPart('SBIN', { n: 200, rows: [{ s: 'SBIN', rk: 3, rng: 2.5, p: 80, why: 'x' }] }, null); assert.equal(r.mv.rk, 3); });

// ── freshness ──
t('holiday', () => assert.match(freshness('2026-12-24', Date.parse('2026-12-25T11:00:00+05:30')).stale, /aakhri session 2026-12-24/));
t('open today', () => assert.equal(freshness('2026-12-24', Date.parse('2026-12-24T11:00:00+05:30')).stale, null));
t('after close', () => assert.match(freshness('2026-12-24', Date.parse('2026-12-24T18:00:00+05:30')).stale, /Bazaar band/));

// ── Groq: key nahi / 429 / galat jawab = tay commands. Asli network nahi (fake fetch). ──
const env = { GROQ_API_KEY: 'test', GROQ_DAILY_MAX: '50' }, ok = (content, status = 200) => async () => ({ ok: status === 200, status, headers: new Map(), json: async () => ({ choices: [{ message: { content } }] }) });
t('no key', () => assert.equal(groqStatus(now, {}).on, false));
await at('no key chat', async () => { const r = await groqChat([], { env: {}, now }); assert.equal(r.ok, false); });
await at('parse ok', async () => { const r = await groqParse('bank nifty ka 15 minute chart kaisa hai', { env, now, fetchFn: ok('{"cmd":"BANKNIFTY 15m"}') }); assert.equal(r.ok, true); assert.equal(r.sym, 'BANKNIFTY'); assert.equal(r.tf, 15); });
await at('parse junk rejected', async () => { const r = await groqParse('x', { env, now, fetchFn: ok('{"cmd":"BUY RELIANCE NOW 7m"}') }); assert.equal(r.ok, false); });
await at('parse not json', async () => { const r = await groqParse('x', { env, now, fetchFn: ok('hello') }); assert.equal(r.ok, false); });
await at('writer', async () => { const R = combine({ sym: 'NIFTY', tf: 5, m: marketPart(view(day(0.8)), 5), meta, now }); let sent = null;
  const f = async (u, o) => { sent = JSON.parse(o.body); return ok('NIFTY upar ki taraf, koi order nahi.')(); };
  const w = await groqWrite(R, 'nifty?', { env, now, fetchFn: f }); assert.equal(w.ok, true); assert.ok(sent.messages[1].content.includes('NO_ORDER')); });
t('facts no strategy names', () => { const R = combine({ sym: 'SBIN', tf: 5, m: marketPart(view(day(0.8)), 5), st: strategyPart('SBIN', { rows: [] }, { s: [{ id: 'a', name: 'SecretStrat', stage: 'paper' }] }, { lv: [{ s: 'SBIN', sname: 'SecretStrat', side: 'long', entry: 1 }] }), meta, now });
  assert.ok(!JSON.stringify(groqFacts(R)).includes('SecretStrat')); });
await at('429 -> off', async () => { const f = async () => ({ ok: false, status: 429, headers: new Map([['retry-after', '60']]) });
  const r = await groqChat([{ role: 'user', content: 'x' }], { env, now: now + 1, fetchFn: f }); assert.equal(r.ok, false); assert.equal(groqStatus(now + 2, env).on, false); assert.equal(groqStatus(now + 61e3, env).on, true); });
await at('timeout -> fallback', async () => { const f = (u, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('a'), { name: 'AbortError' }))));
  const r = await groqChat([{ role: 'user', content: 'x' }], { env: { ...env, GROQ_TIMEOUT_MS: '50' }, now: now + 120e3, fetchFn: f }); assert.equal(r.ok, false); assert.match(r.why, /der/); });
// khula sawaal (groqAsk): page ke data se jawab, ya command, ya bekaar jawab = fallback
const RES = { kind: 'research', on: true, disc: { ver: 's9', phase: 'screen' }, valLooks: 18374, rounds: 3, agentLooks: 15, total: 40, counts: { val_fail: 12, review_fail: 20 }, paper: 0,
  recent: [{ round: 3, status: 'review_fail', fam: 'dn+ll+mktdn', weak: 'VIX <= 15', idea: 'VIX filter', val: null, failed: ['padosi threshold'] }] };
await at('ask answer', async () => { let sent = null; const f = async (u, o) => { sent = JSON.parse(o.body); return ok('{"answer":"Haan, 3 round ho chuke."}')(); };
  const r = await groqAsk('kya tum yaha kuch seekh rahe ho', { p: '/research' }, pageFacts(RES), { env, now: now + 200e3, fetchFn: f });
  assert.equal(r.ok, true); assert.match(r.answer, /3 round/); assert.ok(sent.messages[1].content.includes('"agent_rounds":3')); assert.ok(sent.messages[1].content.includes('Page: /research')); });
await at('ask cmd', async () => { const r = await groqAsk('bank nifty ka haal', { p: '/' }, {}, { env, now: now + 200e3, fetchFn: ok('{"cmd":"BANKNIFTY 5m"}') }); assert.equal(r.cmd.sym, 'BANKNIFTY'); assert.equal(r.cmd.tf, 5); });
await at('ask bad cmd + no answer', async () => { const r = await groqAsk('x', { p: '/' }, {}, { env, now: now + 200e3, fetchFn: ok('{"cmd":"SELL ALL NOW"}') }); assert.equal(r.ok, false); });
await at('ask text around json', async () => { const r = await groqAsk('x', { p: '/research' }, {}, { env, now: now + 200e3, fetchFn: ok('Sure: {"answer":"theek"} done') }); assert.equal(r.answer, 'theek'); });
await at('400 json -> plain retry', async () => { let k = 0, plain = null; const f = async (u, o) => { k++; const b = JSON.parse(o.body); if (b.response_format) return { ok: false, status: 400, headers: new Map() }; plain = b; return ok('{"answer":"ok"}')(); };
  const r = await groqAsk('x', { p: '/' }, {}, { env, now: now + 200e3, fetchFn: f }); assert.equal(k, 2); assert.equal(r.answer, 'ok'); assert.ok(!plain.response_format); });
t('jparse', () => assert.deepEqual(jparse('abc {"a":1} xyz'), { a: 1 }));
t('facts research', () => { const F = pageFacts(RES); assert.equal(F.agent_rounds, 3); assert.ok(F.about.some((x) => /Memory \(ideas se\)/.test(x)));
  assert.ok(F.about.some((x) => /abhi nahi badalta/.test(x)), 'paper trades ki seema saaf likhi ho'); assert.ok(!F.about.some((x) => /apne niyam ya features nahi badalta/.test(x))); });
await at('ask yes/no rule in prompt', async () => { let sent = null; const f = async (u, o) => { sent = JSON.parse(o.body); return ok('{"answer":"Kuch had tak."}')(); };
  await groqAsk('kya ye seekh raha hai', { p: '/research' }, pageFacts(RES), { env, now: now + 200e3, fetchFn: f }); assert.match(sent.messages[0].content, /yes\/no question/); });
t('widget: Commands label sirf list ke saath', () => { const w = fs.readFileSync(new URL('./jarvis-widget.js', import.meta.url), 'utf8'); assert.ok(/hl \? `<div class="mu" style="margin-top:3px">Commands:/.test(w)); assert.ok(/D\.say \|\| \(D\.kind !== 'help'/.test(w)); });
t('daily cap', () => assert.equal(groqStatus(now + 130e3, { ...env, GROQ_DAILY_MAX: '1' }).on, false));

console.log(`test-jarvis: ${n} checks ok`);
