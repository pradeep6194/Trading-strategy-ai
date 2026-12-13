// test-feed.js — upstox_feed.js: protobuf decode, quote row, Feed (nakli WebSocket/fetch), overlay; flow.js applyTicks.
import { decode, rowOf, Feed, overlay } from './upstox_feed.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// chhota protobuf encoder (sirf test ke liye)
const vi = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
const tag = (f, wt) => vi(f * 8 + wt);
const dbl = (f, x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); return [...tag(f, 1), ...b]; };
const int = (f, x) => [...tag(f, 0), ...vi(x)];
const str = (f, s) => { const b = Buffer.from(s); return [...tag(f, 2), ...vi(b.length), ...b]; };
const msg = (f, bytes) => [...tag(f, 2), ...vi(bytes.length), ...bytes];
const ltpc = (ltp, ltt, cp) => [...dbl(1, ltp), ...int(2, ltt), ...int(3, 10), ...dbl(4, cp)];
const quote = (bq, bp, aq, ap) => [...int(1, bq), ...dbl(2, bp), ...int(3, aq), ...dbl(4, ap)];
const T = 1765252800123;
const mff = [...msg(1, ltpc(101.5, T, 100)), ...msg(2, [...msg(1, quote(50, 101.45, 70, 101.55)), ...msg(1, quote(10, 101.4, 5, 101.6))]), ...msg(4, msg(1, [...str(1, 'I1'), ...dbl(2, 100), ...dbl(5, 101), ...int(6, 999)])), ...dbl(5, 100.8), ...int(6, 123456), ...dbl(7, 5e6), ...dbl(9, 1000), ...dbl(10, 2000)];
const feedEq = [...msg(2, msg(1, mff)), ...int(4, 1)];
const feedIdx = msg(2, msg(2, msg(1, ltpc(26000.5, T, 25900))));
const entry = (k, f) => msg(2, [...str(1, k), ...msg(2, f)]);
const buf = Uint8Array.from([...int(1, 1), ...entry('NSE_EQ|INE1', feedEq), ...entry('NSE_INDEX|Nifty 50', feedIdx), ...int(3, T + 5)]);
const m = decode(buf);
ok(m.type === 'live_feed' && m.currentTs === T + 5, 'FeedResponse type + currentTs');
const eq = m.feeds['NSE_EQ|INE1'].fullFeed.marketFF;
ok(eq.ltpc.ltp === 101.5 && eq.ltpc.ltt === T && eq.ltpc.cp === 100 && eq.marketLevel.bidAskQuote.length === 2 && eq.marketLevel.bidAskQuote[0].askP === 101.55, 'MarketFullFeed: ltpc + depth (repeated)');
ok(eq.atp === 100.8 && eq.vtt === 123456 && eq.oi === 5e6 && eq.tbq === 1000 && eq.marketOHLC.ohlc[0].interval === 'I1' && eq.marketOHLC.ohlc[0].vol === 999, 'atp/vtt/oi/tbq + OHLC');
ok(m.feeds['NSE_EQ|INE1'].requestMode === 'full_d5', 'enum naam');
ok(m.feeds['NSE_INDEX|Nifty 50'].fullFeed.indexFF.ltpc.ltp === 26000.5, 'IndexFullFeed');
const r = rowOf('NSE_EQ|INE1', m.feeds['NSE_EQ|INE1']);
ok(r.ltp === 101.5 && r.bid === 101.45 && r.ask === 101.55 && r.bq === 1000 && r.aq === 2000 && r.vol === 123456 && r.oi === 5e6 && r.atp === 100.8 && r.cp === 100 && r.t === T, 'quote row ob_feeds jaisa');
ok(rowOf('X', { ltpc: { ltp: 0 } }) === null && rowOf('X', {}) === null, 'bina bhav = null');
ok(r.lvl?.length === 2 && r.lvl[0][0] === 101.45 && r.lvl[0][2] === 101.55 && r.lvl[0].length === 4 && r.ltq === 10, 'row mein 5 level depth (lvl) aur ltq (order flow page)');
const r2 = rowOf('NSE_EQ|INE1', { ltpc: { ltp: 102, ltt: T + 1 } }, r); ok(r2.ltp === 102 && r2.bid === 101.45 && r2.oi === 5e6, 'ltpc-only tick purana depth/OI rakhta hai'); ok(r2.lvl === r.lvl, 'ltpc-only tick purani depth (lvl) rakhta hai');
ok(Object.keys(decode(Uint8Array.from([...int(99, 5), ...int(3, 7)]))).join() === 'currentTs', 'anjaan field chhod deta hai');

// Feed: nakli fetch + WebSocket
class FakeWS { constructor(url) { this.url = url; this.sent = []; FakeWS.last = this; setTimeout(() => this.onopen?.(), 0); } send(b) { this.sent.push(JSON.parse(Buffer.from(b).toString())); } close() { this.onclose?.({ code: 1000 }); } }
let auth = 0; const fetchFn = async (u, o) => { auth++; ok(u.endsWith('/v3/feed/market-data-feed/authorize') && o.headers.Authorization === 'Bearer TKN', 'authorize URL + token'); return { ok: true, json: async () => ({ data: { authorized_redirect_uri: 'wss://x/feed?code=1' } }) }; };
const seen = []; const F = new Feed({ token: 'TKN', WS: FakeWS, fetchFn, onTick: (keys) => seen.push(...keys) });
F.add(['NSE_EQ|INE1', 'NSE_INDEX|Nifty 50']); await F.start(); await new Promise((r) => setTimeout(r, 10));
const ws = FakeWS.last; ok(F.state === 'open' && ws.url === 'wss://x/feed?code=1' && ws.sent[0].method === 'sub' && ws.sent[0].data.mode === 'full' && ws.sent[0].data.instrumentKeys.length === 2, 'jude hi subscribe (binary JSON)');
F.add(['NSE_EQ|INE1', 'NSE_FO|F1']); ok(ws.sent.length === 2 && ws.sent[1].data.instrumentKeys.join() === 'NSE_FO|F1', 'naya key turant subscribe, purana dobara nahi');
ok(!F.live() && F.fresh('NSE_EQ|INE1') === null, 'tick se pehle live nahi');
ws.onmessage({ data: buf.buffer });
ok(F.live() && F.fresh('NSE_EQ|INE1').ltp === 101.5 && seen.join() === 'NSE_EQ|INE1,NSE_INDEX|Nifty 50', 'tick -> quote + onTick');
const q = new Map([['NSE_EQ|INE1', { key: 'NSE_EQ|INE1', ltp: 99, poi: 7, ohlc: { open: 1 } }]]);
ok(overlay(q, F, ['NSE_EQ|INE1', 'NSE_FO|F1']) === 1 && q.get('NSE_EQ|INE1').ltp === 101.5 && q.get('NSE_EQ|INE1').poi === 7, 'overlay: taaza feed REST row ke upar, baaki REST field bache');
ok(!F.live(Date.now() + 20000) && overlay(new Map(), F, ['NSE_EQ|INE1'], Date.now() + 20000) === 0, 'feed ruka (15s) = REST par');
ws.onclose({ code: 1006 }); ok(F.state === 'down' && F.fails === 1, 'toota -> reconnect queue'); F.stop(); ok(F.state === 'off', 'stop');
const bad = new Feed({ token: 'T', WS: FakeWS, fetchFn: async () => ({ ok: false, status: 401, text: async () => 'Invalid token' }) }); await bad.start(); await new Promise((r) => setTimeout(r, 5));
ok(bad.state === 'down' && /401/.test(bad.err) && bad.fails >= 5, '401: lamba ruk kar dobara, throw nahi'); bad.stop();
const none = new Feed({ token: '' }); ok((await none.start()) === false && none.state === 'off', 'token nahi = off (REST)');

// flow.js: tick se stock ka bhav, bid/ask, OI aur chalti candle
process.env.FLOW_MOCK = '1'; const FL = await import('./flow.js'); await FL.refresh(Date.now());
const S = FL.flowState, x = [...S.st.values()][0]; S.live = true; x.c = x.c.filter((k) => k[0] <= Date.now() - 5 * 60e3); const n0 = x.c.length; // mock poora din banata hai; abhi tak ke bar rakho
const fk = FL.feedKeys(); ok(fk.length === S.st.size * 2 + 1 && fk.includes(x.eq) && fk.includes(x.fut), 'flow feed keys: equity + futures + NIFTY');
const fake = { q: new Map([[x.eq, { ltp: 123.4, bid: 123.35, ask: 123.45, atp: 122, cp: 120, vol: 5e6 }], [x.fut, { ltp: 124, oi: 4242 }]]) };
const isMkt = (() => { const p = new Date(Date.now() + 5.5 * 36e5); const mn = p.getUTCHours() * 60 + p.getUTCMinutes(), d = p.getUTCDay(); return d >= 1 && d <= 5 && mn >= 555 && mn < 930; })();
ok(FL.applyTicks(fake, [x.eq, x.fut, 'NSE_EQ|NOPE']) === 1 && x.ltp === 123.4 && x.bid === 123.35 && x.ask === 123.45 && x.vw === 122 && x.prev === 120 && x.oi === 4242, 'applyTicks: bhav/bid/ask/VWAP/OI');
ok(isMkt ? x.c.length >= n0 && x.c.length > 0 && x.c[x.c.length - 1][4] === 123.4 : x.c.length === n0, 'market khula ho to chalti candle update');

// option engine: khule trade ka live P&L
const { liveNet } = await import('./optionbuy.js'); const { legCost } = await import('./ob_lib.js');
const otr = { sym: 'NIFTY', entry: 100, qty: 150, buyCost: 40, legs: [{ entry: 100 }] };
const ln = liveNet(otr, 110), exp = 10 * 150 - legCost('SELL', 110, 150, 'NSE') - 40;
ok(Math.abs(ln - exp) < 0.01 && ln < 1500, 'option live P&L = gross - sell cost - buy cost');
ok(Math.abs(liveNet({ ...otr, partialNet: 500 }, 110) - (exp + 500)) < 0.01, 'partial booked jud jaata hai');
console.log(`test-feed: ${pass} pass, ${fail} fail`); if (fail) process.exit(1);
