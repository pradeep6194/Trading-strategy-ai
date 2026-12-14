// test-push.js — webpush.js (RFC 8291 encryption, VAPID JWT), orderflow.js notification (alertsOf, alertText, pusher), routes + page.
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as W from './webpush.js';
import * as O from './orderflow.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// RFC 8291 Appendix A (asli udaharan): wahi bytes banne chahiye
{ const ua = { pub: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', priv: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94' }, auth = 'BTBZMqHH6r4Tts7J_aSIgg';
  const out = W.encrypt(W.unb64u('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'), ua.pub, auth, { asPriv: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  ok(W.b64u(out) === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'encrypt = RFC 8291 Appendix A');
  ok(W.decrypt(out, ua.priv, auth).toString() === 'When I grow up, I want to be a watermelon', 'decrypt (phone ki taraf) wapas wahi');
  const k = W.vapidKeys(), r = W.encrypt('{"a":1}', k.pub, W.b64u(crypto.randomBytes(16)));
  ok(r.length === 16 + 4 + 1 + 65 + 8 + 16 && r[20] === 65 && r.readUInt32BE(16) === 4096, 'header: salt, rs 4096, keyid 65 byte, +16 tag');
  const a2 = W.b64u(crypto.randomBytes(16)); ok(W.decrypt(W.encrypt('namaste 🔔', k.pub, a2), k.priv, a2).toString() === 'namaste 🔔', 'har baar naya salt/key, phir bhi khulta');
}
// VAPID: ES256 JWT, aud = push service ka origin, public key se verify
{ const k = W.vapidKeys(), now = Date.parse('2026-12-14T08:00:00Z'), h = W.vapidAuth('https://fcm.googleapis.com/fcm/send/abc:xyz', k, { now });
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/), body = JSON.parse(W.unb64u(m[2]));
  const pub = W.unb64u(k.pub), key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: W.b64u(pub.subarray(1, 33)), y: W.b64u(pub.subarray(33)) }, format: 'jwk' });
  ok(m && m[4] === k.pub && JSON.parse(W.unb64u(m[1])).alg === 'ES256', 'header: vapid t=..., k=pub');
  ok(body.aud === 'https://fcm.googleapis.com' && body.exp === Math.floor(now / 1000) + 43200 && /^https:\/\//.test(body.sub) && !/@/.test(body.sub), 'claims: aud origin, 12 ghante, sub = site URL (email nahi)');
  ok(crypto.verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key, dsaEncoding: 'ieee-p1363' }, W.unb64u(m[3])), 'signature public key se verify');
}
// sirf jaane-maane push service; sendPush headers
{ ok(W.okEndpoint('https://fcm.googleapis.com/fcm/send/x') && W.okEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x') && W.okEndpoint('https://web.push.apple.com/x') && W.okEndpoint('https://db5p.notify.windows.com/w/?token=x'), 'push service URL chalte hain');
  ok(!W.okEndpoint('http://fcm.googleapis.com/x') && !W.okEndpoint('https://evil.com/fcm.googleapis.com') && !W.okEndpoint('https://fcm.googleapis.com.evil.com/x') && !W.okEndpoint('https://169.254.169.254/') && !W.okEndpoint('nahi'), 'baaki URL par server POST nahi karega');
  const k = W.vapidKeys(), ua = W.vapidKeys(), auth = W.b64u(crypto.randomBytes(16)); let seen = null;
  const st = await W.sendPush({ endpoint: 'https://fcm.googleapis.com/fcm/send/q', p256dh: ua.pub, auth }, { title: 't' }, k, { fetchFn: async (u, o) => { seen = { u, o }; return { status: 201 }; } });
  ok(st === 201 && seen.o.headers['Content-Encoding'] === 'aes128gcm' && seen.o.headers.TTL === '600' && seen.o.headers.Urgency === 'high' && /^vapid t=/.test(seen.o.headers.Authorization), 'sendPush: aes128gcm, TTL, Urgency, VAPID');
  ok(JSON.parse(W.decrypt(seen.o.body, ua.priv, auth)).title === 't', 'phone par payload khulta hai');
  ok(await W.sendPush({ endpoint: 'https://evil.com/x', p256dh: ua.pub, auth }, {}, k, { fetchFn: () => { throw new Error('nahi bulana tha'); } }) === 400, 'galat endpoint par fetch hi nahi');
}
// alertsOf: wahi gola jo page dikhata hai; sirf poore minute, pichhle 5 min ke, ek baar
{ const D = '2026-12-11', T = (hm) => Date.parse(`${D}T${hm}:00+05:30`), now = T('14:30') + 2500, B = O.mockBooks(now, ['NIFTY'])[0];
  const page = O.view(B.dayJSON(now), B.liveJSON(now), { tf: 1 }).abs, all = O.absorptions(O.mergeBars(B.dayJSON(now), null), B.step, B.prev);
  ok(all.length > 3 && page.length === all.length && page.every((a, i) => a.t === all[i].t && a.side === all[i].side), 'notification aur page ka gola ek hi hisaab');
  const last = all[all.length - 1], at = last.t + 62e3, al = O.alertsOf(B, at);
  ok(al.length === 1 && al[0].id === `NIFTY|${last.t}|${last.side}` && al[0].lot === B.lot, 'minute band hote hi naya gola = 1 alert');
  ok(O.alertsOf(B, last.t + 30e3).length === 0, 'minute abhi chal raha = alert nahi');
  ok(O.alertsOf(B, last.t + 7 * 60e3).every((x) => x.a.t !== last.t), '5 min se purana = nahi (restart par baarish nahi)');
  ok(O.alertsOf(B, at, new Set([al[0].id])).length === 0, 'bhej diya = dobara nahi');
  const tx = O.alertText(al[0]);
  ok(tx.title.includes('NIFTY FUT') && tx.title.includes(last.side === 'buy' ? 'BUY absorption' : 'SELL absorption') && /\d\d:\d\d$/.test(tx.title) && tx.url === '/orderflow?s=NIFTY' && tx.tag === al[0].id, 'title: symbol, prakar, samay; click par wahi symbol');
  ok(tx.body.includes(String(last.p)) && tx.body.includes('Sirf dekhne ke liye') && tx.body.includes(Math.round(last.v / B.lot) + ' lot'), 'body: bhav, lots, chetavni');
  // pusher: subscription ke symbol/level ke hisaab se, 410 = hatao, dobara nahi
  const rows = { 'lab_kv:of_alert_sent': [], 'lab_kv:push_vapid': [{ v: W.vapidKeys() }] }, patched = [], upserts = [], sent = [];
  const subs = [{ endpoint: 'https://fcm.googleapis.com/a', p256dh: 'x', auth: 'y', syms: ['NIFTY'], lvl: false }, { endpoint: 'https://fcm.googleapis.com/b', p256dh: 'x', auth: 'y', syms: ['BANKNIFTY'], lvl: false },
    { endpoint: 'https://fcm.googleapis.com/c', p256dh: 'x', auth: 'y', syms: ['NIFTY'], lvl: true }, { endpoint: 'https://fcm.googleapis.com/gone', p256dh: 'x', auth: 'y', syms: ['NIFTY'], lvl: false }];
  const sb = { select: async (t, q) => t === 'push_subs' ? subs.map((s) => ({ ...s })) : rows['lab_kv:' + (q.match(/k=eq\.(\w+)/) || [])[1]] || [], upsert: async (t, r) => { upserts.push(r[0]); }, patch: async (t, q, r) => { patched.push([q, r]); } };
  const Wf = { sendPush: async (s, msg) => { sent.push([s.endpoint, msg.tag]); return s.endpoint.endsWith('/gone') ? 410 : 201; } };
  const P = O.pusher({ sb, books: [B], date: D, log: () => {}, W: Wf }), r1 = await P.tick(at);
  const toC = !!last.lvl;
  ok(r1.length === 1 && sent.some((x) => x[0].endsWith('/a')) && !sent.some((x) => x[0].endsWith('/b')) && sent.some((x) => x[0].endsWith('/c')) === toC, 'sirf us symbol wale ko; "sirf key level" wale ko tabhi jab gola level par');
  ok(patched.length === 1 && patched[0][0].includes(encodeURIComponent('https://fcm.googleapis.com/gone')) && patched[0][1].fails === 99, '410 (phone ne band kiya) = subscription hatao');
  ok(upserts.some((u) => u.k === 'of_alert_sent' && u.v.date === D && u.v.ids.includes(al[0].id)), 'bheje gole yaad (restart par dobara nahi)');
  const n1 = sent.length, r2 = await P.tick(at + 1000);
  ok(r2.length === 0 && sent.length === n1, 'agli tick par wahi gola dobara nahi');
  const sb2 = { ...sb, select: async (t, q) => t === 'push_subs' ? [] : sb.select(t, q) }, P2 = O.pusher({ sb: sb2, books: [B], date: D, log: () => {}, W: { sendPush: async () => { throw new Error('nahi'); } } });
  ok((await P2.tick(at)).length === 0, 'koi subscription nahi = kuch nahi (hisaab bhi nahi)');
  const sb3 = { ...sb, select: async (t, q) => /of_alert_sent/.test(q) ? [{ v: { date: D, ids: [al[0].id] } }] : sb.select(t, q) }, sent3 = [];
  const P3 = O.pusher({ sb: sb3, books: [B], date: D, log: () => {}, W: { sendPush: async (s) => { sent3.push(s); return 201; } } });
  ok((await P3.tick(at)).length === 0 && sent3.length === 0, 'runner restart: pehle bheja gola dobara nahi');
}
// wiring: runner, routes, page, sw
{ const of = fs.readFileSync('./orderflow.js', 'utf8'), fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8'), sw = fs.readFileSync('./sw.js', 'utf8'), sch = fs.readFileSync('./schema.sql', 'utf8');
  ok(/pusher\(\{ sb, books, date, log, W: await import\('\.\/webpush\.js'\) \}\)/.test(of) && /clearInterval\(ta\)/.test(of) && /t % 60e3 < 2000/.test(of), 'runner: har minute band hone ke baad, flush par band');
  ok(/'\/sw\.js'/.test(fl) && /'\/api\/push\/key'/.test(fl) && /'\/api\/push\/sub' && m === 'POST'/.test(fl) && /'\/api\/push\/sub' && m === 'DELETE'/.test(fl) && /'\/api\/push\/test'/.test(fl) && /okEndpoint\(ep\)/.test(fl), 'Render: sw.js + push key/sub/test, endpoint jaanch');
  ok(/serviceWorker\.register\('\/sw\.js'\)/.test(pg) && /pushManager\.subscribe\(\{userVisibleOnly:true,applicationServerKey:u8\(k\.pub\)\}\)/.test(pg) && /id="nsy"/.test(pg) && /id="nlv"/.test(pg) && /get\('s'\)/.test(pg), 'page: 🔔 button, symbol chunna, sirf level, ?s= se khulna');
  ok(/addEventListener\('push'/.test(sw) && /showNotification/.test(sw) && /notificationclick/.test(sw) && /openWindow/.test(sw), 'sw: notification dikhao, click par page');
  ok(/create table if not exists push_subs/.test(sch) && /alter table push_subs enable row level security/.test(sch), 'schema: push_subs (RLS)');
  const u8 = (b) => { const s = atob(b.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }, k = W.vapidKeys();
  ok(Buffer.from(u8(k.pub)).equals(W.unb64u(k.pub)) && u8(k.pub).length === 65, 'page ka base64url -> bytes (applicationServerKey 65 byte)');
}
console.log(`test-push: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
