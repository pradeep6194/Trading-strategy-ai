// upstox_feed.js — Upstox Market Data Feed V3 (WebSocket) se lagataar tick. Engine (optionbuy.js) aur PICK paper (flow_paper.js) dono use karte hain.
// FAIL-SOFT: feed na jude / ruk jaaye to fresh() khaali deta hai aur caller purane REST quotes (har minute) par chalta hai. Kabhi throw nahi.
// Wire format (V3): GET /v3/feed/market-data-feed/authorize -> data.authorized_redirect_uri (wss, ek baar ka). Subscribe = JSON ka binary frame
// {guid, method:'sub', data:{mode, instrumentKeys}}. Server binary protobuf FeedResponse bhejta hai (MarketDataFeedV3.proto); decoder neeche, bina dependency.
// Limit: Upstox ek user ko gine-chune connection deta hai (aam taur par 2) — har process ek hi Feed rakhta hai.
const API = 'https://api.upstox.com';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), '[feed]', ...a);

// ───────────────────────── protobuf (sirf decode, sirf jo chahiye) ─────────────────────────
// schema: field no -> [naam, type, repeated?]; type: 'double' | 'int64' | 'string' | 'enum' | message ka naam | 'map:<MsgName>'
const PROTO = {
  FeedResponse: { 1: ['type', 'enum'], 2: ['feeds', 'map:Feed'], 3: ['currentTs', 'int64'], 4: ['marketInfo', 'MarketInfo'] },
  MarketInfo: { 1: ['segmentStatus', 'map:enum'] },
  Feed: { 1: ['ltpc', 'LTPC'], 2: ['fullFeed', 'FullFeed'], 3: ['firstLevelWithGreeks', 'FirstLevelWithGreeks'], 4: ['requestMode', 'enum'] },
  FullFeed: { 1: ['marketFF', 'MarketFullFeed'], 2: ['indexFF', 'IndexFullFeed'] },
  MarketFullFeed: { 1: ['ltpc', 'LTPC'], 2: ['marketLevel', 'MarketLevel'], 3: ['optionGreeks', 'OptionGreeks'], 4: ['marketOHLC', 'MarketOHLC'], 5: ['atp', 'double'], 6: ['vtt', 'int64'], 7: ['oi', 'double'], 8: ['iv', 'double'], 9: ['tbq', 'double'], 10: ['tsq', 'double'] },
  IndexFullFeed: { 1: ['ltpc', 'LTPC'], 2: ['marketOHLC', 'MarketOHLC'] },
  FirstLevelWithGreeks: { 1: ['ltpc', 'LTPC'], 2: ['firstDepth', 'Quote'], 3: ['optionGreeks', 'OptionGreeks'], 4: ['vtt', 'int64'], 5: ['oi', 'double'], 6: ['iv', 'double'] },
  LTPC: { 1: ['ltp', 'double'], 2: ['ltt', 'int64'], 3: ['ltq', 'int64'], 4: ['cp', 'double'] },
  MarketLevel: { 1: ['bidAskQuote', 'Quote', true] },
  Quote: { 1: ['bidQ', 'int64'], 2: ['bidP', 'double'], 3: ['askQ', 'int64'], 4: ['askP', 'double'] },
  OptionGreeks: { 1: ['delta', 'double'], 2: ['theta', 'double'], 3: ['gamma', 'double'], 4: ['vega', 'double'], 5: ['rho', 'double'] },
  MarketOHLC: { 1: ['ohlc', 'OHLC', true] },
  OHLC: { 1: ['interval', 'string'], 2: ['open', 'double'], 3: ['high', 'double'], 4: ['low', 'double'], 5: ['close', 'double'], 6: ['vol', 'int64'], 7: ['ts', 'int64'] },
};
function varint(b, p) { let x = 0, m = 1, c; do { c = b[p.i++]; x += (c & 0x7f) * m; m *= 128; } while (c & 0x80 && p.i < b.length); return x; } // 2^53 tak sahi (bhav/volume/ms ke liye kaafi)
const enumNames = { type: ['initial_feed', 'live_feed', 'market_info'], requestMode: ['ltpc', 'full_d5', 'option_greeks', 'full_d30'] };
export function decode(buf, msg = 'FeedResponse', start = 0, end = buf.length) {
  const S = PROTO[msg], o = {}, p = { i: start }, dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  while (p.i < end) {
    const tag = varint(buf, p), f = Math.floor(tag / 8), wt = tag & 7, d = S?.[f];
    let v;
    if (wt === 0) v = varint(buf, p);
    else if (wt === 1) { v = dv.getFloat64(p.i, true); p.i += 8; }
    else if (wt === 5) { v = dv.getFloat32(p.i, true); p.i += 4; }
    else if (wt === 2) { const n = varint(buf, p), a = p.i; p.i += n; if (!d) continue;
      const ty = d[1];
      if (ty === 'string') v = Buffer.from(buf.buffer, buf.byteOffset + a, n).toString('utf8');
      else if (ty === 'double') { v = dv.getFloat64(a, true); }
      else if (ty.startsWith('map:')) { const e = decodeEntry(buf, a, a + n, ty.slice(4)); (o[d[0]] ||= {})[e.k] = e.v; continue; }
      else v = decode(buf, ty, a, a + n);
    } else break; // group / anjaan wire type: aage padhna sambhav nahi
    if (!d) continue;
    if (d[1] === 'enum' && enumNames[d[0]]) v = enumNames[d[0]][v] ?? v;
    if (d[2]) (o[d[0]] ||= []).push(v); else o[d[0]] = v;
  }
  return o;
}
function decodeEntry(buf, a, end, ty) { // map entry: 1 = key (string), 2 = value
  const p = { i: a }; let k = '', v = null;
  while (p.i < end) { const tag = varint(buf, p), f = tag >> 3, wt = tag & 7;
    if (wt === 2) { const n = varint(buf, p), s = p.i; p.i += n; if (f === 1) k = Buffer.from(buf.buffer, buf.byteOffset + s, n).toString('utf8'); else if (f === 2) v = decode(buf, ty, s, s + n); }
    else if (wt === 0) { const x = varint(buf, p); if (f === 2) v = x; } else break; }
  return { k, v };
}

// Feed -> engine ka quote row (ob_feeds quotes() jaisa: key, ltp, bid, ask, bq, aq, vol, oi, atp, cp, t)
export function rowOf(key, f, prev) {
  const ff = f?.fullFeed?.marketFF || f?.fullFeed?.indexFF || f?.firstLevelWithGreeks || null, l = ff?.ltpc || f?.ltpc; if (!l || !(l.ltp > 0)) return null;
  const top = ff?.marketLevel?.bidAskQuote?.[0] || ff?.firstDepth, r = { ...(prev || {}), key, ltp: l.ltp, t: l.ltt || Date.now(), at: Date.now() };
  if (l.cp > 0) r.cp = l.cp;
  if (top) { r.bid = top.bidP || 0; r.ask = top.askP || 0; }
  const lv = ff?.marketLevel?.bidAskQuote; if (lv?.length) r.lvl = lv.slice(0, 5).map((x) => [x.bidP || 0, x.bidQ || 0, x.askP || 0, x.askQ || 0]); // 5 level depth (order flow page)
  if (l.ltq > 0) r.ltq = l.ltq;
  if (ff?.tbq > 0) r.bq = ff.tbq; if (ff?.tsq > 0) r.aq = ff.tsq; if (ff?.vtt > 0) r.vol = ff.vtt; if (ff?.oi > 0) r.oi = ff.oi; if (ff?.atp > 0) r.atp = ff.atp;
  return r;
}

// ───────────────────────── connection ─────────────────────────
export class Feed {
  constructor({ token = process.env.UPSTOX_ANALYTICS_TOKEN, mode = 'full', staleMs = 15000, onTick = null, WS = globalThis.WebSocket, fetchFn = globalThis.fetch } = {}) {
    Object.assign(this, { token, mode, staleMs, onTick, WS, fetchFn });
    this.keys = new Set(); this.q = new Map(); this.ws = null; this.state = 'idle'; this.lastMsg = 0; this.ticks = 0; this.fails = 0; this.closed = false; this.err = null;
  }
  // naye keys jodo (pehle se jude rahe to turant subscribe)
  add(keys) { const nw = [...keys].filter((k) => k && !this.keys.has(k)); for (const k of nw) this.keys.add(k); if (nw.length && this.state === 'open') this.sub(nw); return nw.length; }
  sub(keys) { for (let i = 0; i < keys.length; i += 500) this.send({ guid: 'g' + Date.now() + i, method: 'sub', data: { mode: this.mode, instrumentKeys: keys.slice(i, i + 500) } }); }
  send(o) { try { this.ws?.send(Buffer.from(JSON.stringify(o))); } catch (e) { this.err = e.message; } }
  async start() { if (!this.token || !this.WS || !this.fetchFn) { this.state = 'off'; this.err = !this.WS ? 'WebSocket nahi (Node 22 chahiye)' : 'token nahi'; log(this.err, '— REST par'); return false; } this.connect(); return true; }
  async connect() {
    if (this.closed) return; this.state = 'connecting';
    try {
      const r = await this.fetchFn(API + '/v3/feed/market-data-feed/authorize', { headers: { Authorization: 'Bearer ' + this.token, Accept: 'application/json' } });
      if (!r.ok) throw Object.assign(new Error('authorize HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160)), { status: r.status });
      const url = (await r.json())?.data?.authorized_redirect_uri; if (!url) throw new Error('authorized_redirect_uri nahi mila');
      const ws = new this.WS(url); ws.binaryType = 'arraybuffer'; this.ws = ws;
      ws.onopen = () => { this.state = 'open'; this.fails = 0; this.err = null; log('connected,', this.keys.size, 'keys'); if (this.keys.size) this.sub([...this.keys]); };
      ws.onmessage = (ev) => this.onMsg(ev.data);
      ws.onerror = (e) => { this.err = e?.message || 'ws error'; };
      ws.onclose = (ev) => { if (this.ws !== ws) return; this.ws = null; this.state = 'down'; log('band hua', ev?.code || '', ev?.reason || ''); this.retry(); };
    } catch (e) { this.err = e.message; this.state = 'down'; log('connect fail:', e.message); if (e.status === 401 || e.status === 403) { this.fails += 5; } this.retry(); }
  }
  retry() { if (this.closed) return; this.fails++; const ms = Math.min(60000, 1000 * 2 ** Math.min(this.fails, 6)); clearTimeout(this.rt); this.rt = setTimeout(() => this.connect(), ms); this.rt.unref?.(); }
  onMsg(data) {
    let m; try { m = decode(new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)); } catch (e) { this.err = 'decode: ' + e.message; return; }
    this.lastMsg = Date.now(); if (!m.feeds) return;
    const changed = [];
    for (const [k, f] of Object.entries(m.feeds)) { const r = rowOf(k, f, this.q.get(k)); if (r) { this.q.set(k, r); changed.push(k); } }
    this.ticks += changed.length; if (changed.length && this.onTick) try { this.onTick(changed, this); } catch (e) { this.err = 'onTick: ' + e.message; }
  }
  // feed abhi zinda hai? (market band hone par tick nahi aate — tab bhi caller REST par chale)
  live(now = Date.now()) { return this.state === 'open' && now - this.lastMsg < this.staleMs; }
  // sirf taaze quote (staleMs ke andar ka); purana ho to nahi — caller REST wala le
  fresh(key, now = Date.now(), maxAge = 5 * 60000) { const r = this.q.get(key); return r && this.live(now) && now - r.at < maxAge ? r : null; }
  status() { return { state: this.state, keys: this.keys.size, ticks: this.ticks, lastMsg: this.lastMsg ? new Date(this.lastMsg).toISOString() : null, err: this.err }; }
  stop() { this.closed = true; clearTimeout(this.rt); try { this.ws?.close(); } catch {} this.state = 'off'; }
}
// REST quotes ke Map mein taaze feed rows bhar do (dono ek hi shape ke). Lauta: kitne feed se aaye.
export function overlay(q, feed, keys, now = Date.now(), maxAge) { let n = 0; if (!feed) return 0; for (const k of keys) { const r = feed.fresh(k, now, maxAge); if (r) { q.set(k, { ...(q.get(k) || {}), ...r, src: 'tick' }); n++; } } return n; }
