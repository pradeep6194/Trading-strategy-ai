// test-setups.js — /setups (setups.js): breakout / breakdown / reversal ke niyam band 5-min candle par, pending -> triggered -> fail,
// CUB 18 Dec 2026 ki asli candles (13:25 wali candle ne 197 ke upar close diya), index delta, aur /api/setups + /setups (FLOW_MOCK).
process.env.FLOW_MOCK = '1'; delete process.env.SUPABASE_URL;
await import('./test-clock.js');
const M = await import('./setups.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// CUB 18 Dec 2026, 5-min [t, o, h, l, c, v] 09:15 se (Upstox, site ke /api/flow/s/CUB se)
const T0 = 1797565500000;
const CUB = [[196,196.24,194.52,195.02,94999],[194.99,194.99,194.35,194.45,40440],[194.45,194.92,194.16,194.47,58948],[194.59,194.97,194.5,194.63,20995],[194.55,194.72,194.23,194.24,22227],[194.24,194.37,193.84,193.85,15544],[193.92,194.75,193.78,194.6,21752],[194.6,194.65,194.31,194.57,8187],[194.5,195,194.3,194.35,17150],[194.36,194.53,192.67,193.1,133042],[193.1,193.19,192.37,192.84,45315],[192.85,192.99,192.5,192.55,15483],[192.55,192.85,192.51,192.84,12043],[192.77,192.95,192.67,192.89,13684],[192.9,192.95,192.2,192.45,52291],[192.49,192.71,192.45,192.71,6176],[192.63,192.75,192.5,192.7,9033],[192.63,193.2,192.63,192.81,12025],[192.81,193.31,192.75,193.09,36230],[193.08,193.56,193.05,193.07,40582],[193.15,193.46,192.95,193.44,6490],[193.39,193.85,193.2,193.79,14876],[193.79,194.39,193.79,193.93,46939],[193.9,194.62,193.6,194.34,36293],[194.34,194.95,194.18,194.84,41375],[194.84,195.27,194.83,195.19,59253],[195.19,195.42,194.55,194.6,54768],[194.54,194.86,194.54,194.62,23555],[194.63,194.87,194.33,194.73,9180],[194.73,195.33,194.25,194.35,125868],[194.33,194.71,194.29,194.3,19638],[194.38,194.38,193.74,193.74,25759],[193.73,193.8,193.5,193.8,7789],[193.66,193.92,193.65,193.85,4956],[193.84,193.93,193.75,193.8,5696],[193.85,193.88,193.52,193.7,5788],[193.63,193.79,193.32,193.63,32366],[193.63,193.66,193.38,193.42,8407],[193.5,193.72,193.32,193.55,8034],[193.59,193.59,193.33,193.35,3402],[193.44,193.49,193.22,193.29,8731],[193.33,193.33,193.06,193.07,8332],[193.15,193.91,193.08,193.8,13024],[193.78,194.1,193.78,193.97,17642],[193.97,194.07,193.61,193.76,4984],[193.89,193.89,193.51,193.63,2573],[193.63,193.93,193.63,193.68,11173],[193.69,193.92,193.68,193.76,8662],[193.86,193.88,193.68,193.78,6087],[193.68,196.3,193.68,195.53,261413],[195.53,199,195.02,198.65,592778],[198.63,201.02,197.85,198.72,784689],[198.72,198.72,197.76,197.89,151787],[197.82,199.54,197.57,199.27,211788],[199.35,200.9,199.27,200.35,241264],[200.39,201.34,199,199.35,478516],[199.35,199.44,198.96,199.26,92693],[199.35,200.6,199.15,199.72,647206],[199.72,200.56,199.7,199.9,148519],[199.92,201.41,199.88,201,212852],[201,202.65,200.6,202.3,212430],[202.29,204.49,202.05,203.93,438901],[203.78,205.2,203.71,205.15,520998],[205.03,205.24,204.16,204.5,356216],[204.4,205.92,204.4,205.73,440495],[205.69,205.73,204.6,204.76,347531],[204.8,204.99,203.99,204.66,236301],[204.78,205.96,204.66,205.11,534866],[205.2,205.69,205.07,205.31,162118],[205.35,205.86,205.31,205.81,137757],[205.85,205.97,205.2,205.33,177548],[205.41,206.25,205.3,206.15,231394],[206.23,207.38,206.11,207.25,340504],[207.25,207.28,206.33,206.97,345897],[206.97,207.24,206.75,207.21,150189],[207.21,207.21,207.21,207.21,0],[207.21,209,207.21,209,119639]]
  .map((k, j) => [T0 + j * 300e3, ...k]);
// CUB: subah girta, 10:25 low 192.2; pichhla close ~194.29 (sirf 1.1% gira = reversal ki shart nahi). kal ka high yahan 197 maana.
const cub = (t) => M.scan({ s: 'CUB', c5: CUB, pc: 194.29, pdh: 197, pdl: 190 }, t);
const a10 = cub(600);
ok(a10.length === 1 && a10[0].kind === 'BO' && a10[0].st === 'P' && a10[0].dir === -1 && a10[0].trig === 193.78, 'CUB 10:00: neeche breakdown PENDING (din ka low 193.78 ke paas, VWAP ke neeche)');
ok(!cub(700).some((r) => r.kind === 'REV'), 'CUB: 1.1% girna reversal ke liye kam (shart 1.5%)');
const a1330 = cub(815).find((r) => r.kind === 'BO');
ok(a1330.st === 'T' && a1330.dir === 1 && a1330.at === '13:30' && a1330.trig === 197 && a1330.cancel === 196.8 && /kal ka high/.test(a1330.why) && /vol 19x/.test(a1330.why), 'CUB 13:35: kal ka high 197 ke upar 13:30 par close, cancel 0.1% neeche, volume 19x');
ok(cub(809).every((r) => r.at !== '13:30') && cub(810).some((r) => r.at === '13:30'), 'CUB 13:29: 13:25 wali candle abhi ban rahi (ginti mein nahi), 13:30 par band — banti candle ginti mein nahi');

// nakli: 30 min patli range, phir upar close (TRIGGERED), phir waapas neeche (FAIL), phir paas (PENDING)
const t0 = Date.parse('2026-12-21T09:15:00+05:30'), mk = (a) => a.map((c, i) => [t0 + i * 300e3, c[0], c[1], c[2], c[3], c[4] ?? 1000, ...(c.length > 5 ? c.slice(5) : [])]);
const fl = (p, k) => Array.from({ length: k }, (_, i) => [p, p + 0.1, p - 0.1, p + (i % 2 ? 0.05 : -0.05)]);
const brk = [[100, 100.2, 99.7, 100], ...fl(100, 8), [100.05, 100.6, 100, 100.5, 2500]];
const B1 = M.scan({ s: 'X', c5: mk(brk), pc: 100 }, 930)[0];
ok(B1.kind === 'BO' && B1.st === 'T' && B1.trig === 100.2 && B1.at === '10:05' && B1.cancel === 100.1, 'nakli: din ka high 100.2 (09:15) ke upar 10:00 wali candle ka close = TRIGGERED 10:05');
const B2 = M.scan({ s: 'X', c5: mk([...brk, [100.5, 100.5, 99.9, 100]]), pc: 100 }, 930).find((r) => r.kind === 'BO');
ok(B2.st === 'F' && B2.fAt === '10:10' || B2.st === 'P', 'nakli: trigger ke baad cancel ke neeche close = FAIL (ya naya PENDING)');
// reversal upar (Dr Reddy jaisa): -3% gira, 7 candle VWAP ke neeche, phir VWAP ke upar close
const rv = [[100, 100, 97.5, 97.6], [97.6, 97.8, 96, 97], ...fl(97.2, 6), [97.3, 98.5, 97.2, 98.4, 3000]];
const R1 = M.scan({ s: 'DR', c5: mk(rv), pc: 100, oiP: -0.7, b: 'LU' }, 930).find((r) => r.kind === 'REV');
ok(R1 && R1.dir === 1 && R1.st === 'T' && R1.at === '10:00' && R1.ext === 96 && /4.0% gir kar/.test(R1.why) && /long unwinding/.test(R1.why), 'reversal upar: -4% ke baad VWAP ke upar close, low 96, OI ke saath');
const R0 = M.scan({ s: 'DR', c5: mk(rv.slice(0, -1).concat([[97.2, 97.3, 97.15, 97.2]])), pc: 100 }, 930).find((r) => r.kind === 'REV');
ok(R0 && R0.st === 'P' && R0.cancel === 96 && R0.trig > 97.2, 'reversal PENDING: VWAP ke 0.5% ke andar neeche, cancel = din ka low');
// index: delta lots mein
const ix = [[25700, 25720, 25650, 25660, 1000, 300, 700], ...Array.from({ length: 8 }, (_, i) => [25660, 25675, 25645, 25660 + (i % 2 ? 5 : -5), 1000, 500, 500]), [25660, 25700, 25658, 25690, 2000, 1500, 500]];
const I1 = M.scan({ s: 'NIFTY FUT', idx: true, c5: mk(ix), pc: 25800, lot: 75 }, 930).find((r) => r.kind === 'BO');
ok(I1 && I1.st === 'T' && I1.trig === 25675 && /30 min range high/.test(I1.why) && /candle delta \+13 lots/.test(I1.why), 'index: 30 min range (0.35% tak) ke upar close, candle delta lots mein');
const all = M.scanAll([...M.mockItems(t0 + 7 * 3600e3), { s: 'NIFTY FUT', idx: true, c5: mk(ix), pc: 25800, lot: 75 }], 930);
ok(all.rows[0].idx && all.cnt.T >= 2 && all.rows.filter((r) => !r.idx).every((r, i, a) => i === 0 || { T: 0, P: 1, F: 2 }[a[i - 1].st] <= { T: 0, P: 1, F: 2 }[r.st]), 'scanAll: index upar, phir TRIGGERED / PENDING / FAIL kram');
const lowV = [[100, 100.2, 99.7, 100], ...fl(100, 8), [100, 100.05, 99.6, 99.65, 900]];
ok(!M.scan({ s: 'Y', c5: mk(lowV), pc: 100 }, 930).some((r) => r.st === 'T' && /30 min range/.test(r.lvl)), 'patli range ka toot kam volume par (0.9x) breakout nahi ginte');
ok(M.SU_RULES.length >= 6 && M.SU_RULES.some((t) => /Sirf jaankari/.test(t)), 'niyam page ke liye');

const { handleFlow } = await import('./flow.js');
const call = (url) => new Promise((resolve) => { const res = { st: 0, body: '', writeHead(s) { this.st = s; }, end(b) { this.body = String(b ?? ''); resolve({ handled: true, st: this.st, body: this.body }); }, setHeader() {} };
  handleFlow({ url, headers: {} }, res).then((h) => { if (!h) resolve({ handled: false }); }); });
const api = JSON.parse((await call('/api/setups')).body);
ok(api.rows.length > 20 && api.rows.some((r) => r.idx && /NIFTY/.test(r.s)) && api.rows.every((r) => ['T', 'P', 'F'].includes(r.st) && r.trig > 0 && r.cancel > 0 && r.why) && api.rules.length >= 6, '/api/setups: stock + index rows, har row mein trigger, cancel, status, wajah');
const pg = await call('/setups');
ok(pg.st === 200 && /BREAKOUT · REVERSAL/.test(pg.body) && /\/api\/setups/.test(pg.body), '/setups page');
console.log(`test-setups: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
