// test-push.js — webpush.js (RFC 8291 encryption, VAPID JWT), orderflow.js bada sauda + notification (bigPrints, alertsOf, alertText, pusher), routes + page.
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
// bigPrints: ek bhav par ek minute mein ek taraf ka sauda, pichhle 60 min ke "har minute ki sabse badi row" ke median ka guna
{ const D = '2026-12-14', T = (hm) => Date.parse(`${D}T${hm}:00+05:30`), lot = 65, step = 2.5;
  const mk = (i, fp, extra = {}) => ({ t: T('09:16') + i * 60e3, o: 100, h: 101, l: 99, c: 100.5, v: 50 * lot, b: 25 * lot, s: 25 * lot, fp, part: !fp, ...extra });
  const bars = []; for (let i = 0; i < 40; i++) bars.push(mk(i, { 10356: [10 * lot + (i % 3) * lot, 2 * lot], 10357: [3 * lot, 12 * lot] })); // aam: sabse badi row ~10-12 lot
  bars.push(mk(40, { 10357: [0, 980 * lot], 10358: [5 * lot, 2 * lot] }, { b: 5 * lot, s: 1036 * lot, v: 1232 * lot }));
  bars.push(mk(41, { 10356: [200 * lot, 190 * lot] })); bars.push(mk(42, null));
  const bp = O.bigPrints(bars, step, { lot }), a = bp.find((x) => x.t === bars[40].t);
  ok(a && a.side === 'sell' && a.p === 25892.5 && a.q === 980 * lot && a.o === 0 && a.x > 50 && a.med === 12 * lot && a.d === -1031 * lot, '980 lot bikri ek bhav par = bada sauda (bhav, side, guna, median)');
  ok(bp.find((x) => x.t === bars[41].t)?.side === 'both', 'dono taraf bada (200 × 190) = "dono taraf"');
  ok(bp.length === 2 && !bp.some((x) => x.t < bars[40].t), 'aam minute nahi; REST minute (footprint nahi) nahi');
  ok(O.bigPrints(bars.slice(0, 5).concat([bars[40]]), step, { lot }).length === 0, '10 minute se kam pichhla data = nahi');
  ok(O.bigPrints(bars, step, { lot, mult: 100 }).length === 0 && O.bigPrints(bars, step, { lot, mult: 50 }).length === 1, 'guna ki seema');
  // runner ki tarah: book se, minute band hone ke baad, ek baar
  const day = { v: 1, s: 'NIFTY', key: 'K', lot, step, date: D, prev: null, at: '', bars: bars.map(O.packBar) };
  const B = { s: 'NIFTY', lot, step, prev: null, dayJSON: () => day }, at = bars[40].t + 62e3, al = O.alertsOf(B, at);
  ok(al.length === 1 && al[0].id === `NIFTY|${bars[40].t}|big` && al[0].lot === lot, 'minute band hote hi = 1 alert');
  ok(O.alertsOf(B, bars[40].t + 30e3).length === 0, 'minute abhi chal raha = alert nahi');
  ok(O.alertsOf(B, bars[40].t + 7 * 60e3).every((x) => x.a.t !== bars[40].t), '5 min se purana = nahi (restart par baarish nahi)');
  ok(O.alertsOf(B, at, new Set([al[0].id])).length === 0, 'bhej diya = dobara nahi');
  const tx = O.alertText(al[0]);
  ok(tx.title === '🔴 NIFTY FUT · BADA SAUDA (bikri) · 09:56' && tx.url === '/orderflow?s=NIFTY' && tx.tag === al[0].id, 'title: symbol, bikri, samay; click par wahi symbol');
  ok(tx.body.startsWith('980 lot ek hi bhav 25,892.5 par aggressive bikri (saamne 0)') && /aam se \d+ guna/.test(tx.body) && tx.body.includes('median 12 lot') && tx.body.includes('delta −1,031') && tx.body.includes('trade signal nahi'), 'body: lot, bhav, guna, delta, chetavni');
  ok(O.alertText({ ...al[0], a: bp[1] }).title.includes('🟡') && O.alertText({ ...al[0], a: { ...a, side: 'buy' } }).title.includes('🟢 NIFTY FUT · BADA SAUDA (kharid)'), 'kharid 🟢, dono taraf 🟡');
  const v = O.view(day, null, { tf: 1 }); ok(Array.isArray(v.bp) && v.bp.length === 2 && v.bp[0].t === bars[40].t, 'page ko bhi wahi list (view.bp)');
  // pusher: paanchon symbol sabko, guna ki seema subscription ke hisaab se, 410 = hatao, dobara nahi
  const rows = { of_alert_sent: [], push_vapid: [{ v: W.vapidKeys() }] }, patched = [], upserts = [], sent = [];
  const subs = [{ endpoint: 'https://fcm.googleapis.com/a', p256dh: 'x', auth: 'y', syms: ['NIFTY'], mult: 15 }, { endpoint: 'https://fcm.googleapis.com/b', p256dh: 'x', auth: 'y', syms: ['BANKNIFTY'], mult: 15 },
    { endpoint: 'https://fcm.googleapis.com/c', p256dh: 'x', auth: 'y', syms: ['NIFTY'], mult: 50 }, { endpoint: 'https://fcm.googleapis.com/d', p256dh: 'x', auth: 'y', syms: ['NIFTY'], mult: 9999 },
    { endpoint: 'https://fcm.googleapis.com/gone', p256dh: 'x', auth: 'y', syms: ['NIFTY'], mult: 15 }];
  const sb = { select: async (t, q) => t === 'push_subs' ? subs.map((s) => ({ ...s })) : rows[(q.match(/k=eq\.(\w+)/) || [])[1]] || [], upsert: async (t, r) => { upserts.push(r[0]); }, patch: async (t, q, r) => { patched.push([q, r]); } };
  const Wf = { sendPush: async (s, msg) => { sent.push([s.endpoint, msg.tag]); return s.endpoint.endsWith('/gone') ? 410 : 201; } };
  const P = O.pusher({ sb, books: [B], date: D, log: () => {}, W: Wf }), r1 = await P.tick(at), to = (e) => sent.some((x) => x[0].endsWith(e));
  ok(r1.length === 1 && to('/a') && to('/b') && to('/c') && !to('/d'), 'paanchon symbol sabko (purana syms nahi dekhta), sirf guna-seema paar ho');
  ok(patched.length === 1 && patched[0][0].includes(encodeURIComponent('https://fcm.googleapis.com/gone')) && patched[0][1].fails === 99, '410 (phone ne band kiya) = subscription hatao');
  ok(upserts.some((u) => u.k === 'of_alert_sent' && u.v.date === D && u.v.ids.includes(al[0].id)), 'bheje saude yaad (restart par dobara nahi)');
  const n1 = sent.length; ok((await P.tick(at + 1000)).length === 0 && sent.length === n1, 'agli tick par wahi dobara nahi');
  const sb2 = { ...sb, select: async (t, q) => t === 'push_subs' ? [] : sb.select(t, q) }, P2 = O.pusher({ sb: sb2, books: [B], date: D, log: () => {}, W: { sendPush: async () => { throw new Error('nahi'); } } });
  ok((await P2.tick(at)).length === 0, 'koi subscription nahi = kuch nahi');
  const sb3 = { ...sb, select: async (t, q) => /of_alert_sent/.test(q) ? [{ v: { date: D, ids: [al[0].id] } }] : sb.select(t, q) }, sent3 = [];
  const P3 = O.pusher({ sb: sb3, books: [B], date: D, log: () => {}, W: { sendPush: async (s) => { sent3.push(s); return 201; } } });
  ok((await P3.tick(at)).length === 0 && sent3.length === 0, 'runner restart: pehle bheja dobara nahi');
  // MCX runner: apna "bheja" key, NSE wale ko nahi chhoota
  const up4 = [], sb4 = { ...sb, upsert: async (t, r) => { up4.push(r[0].k); } }, P4 = O.pusher({ sb: sb4, books: [B], date: D, log: () => {}, W: { sendPush: async () => 201 }, sentKey: 'of_alert_sent_mcx' });
  ok((await P4.tick(at)).length === 1 && up4.includes('of_alert_sent_mcx') && !up4.includes('of_alert_sent'), 'MCX pusher: alag key mein yaad');
  ok(O.alertText({ id: 'GOLD|1|big', s: 'GOLD', lot: 1, a: { ...al[0].a, q: 37, o: 2, med: 2, vol: 60, d: 30 } }).body.startsWith('37 lot ek hi bhav'), 'MCX: lot 1 = volume seedha lot mein');
}
// wiring: runner, routes, page, sw
{ const of = fs.readFileSync('./orderflow.js', 'utf8'), fl = fs.readFileSync('./flow.js', 'utf8'), pg = fs.readFileSync('./orderflow.html', 'utf8'), sw = fs.readFileSync('./sw.js', 'utf8'), sch = fs.readFileSync('./schema.sql', 'utf8');
  ok(/pusher\(\{ sb, books, date, log, W: await import\('\.\/webpush\.js'\), sentKey: ex === 'NSE' \? 'of_alert_sent' : 'of_alert_sent_' \+ ex\.toLowerCase\(\) \}\)/.test(of) && /clearInterval\(ta\)/.test(of) && /t % 60e3 < 2000/.test(of), 'runner: har minute band hone ke baad, flush par band');
  ok(/'\/sw\.js'/.test(fl) && /'\/api\/push\/key'/.test(fl) && /'\/api\/push\/sub' && m === 'POST'/.test(fl) && /'\/api\/push\/sub' && m === 'DELETE'/.test(fl) && /'\/api\/push\/test'/.test(fl) && /okEndpoint\(ep\)/.test(fl) && /\[15, 25, 50\]\.includes\(\+b\.mult\)/.test(fl) && /syms = OF_SYMS\.slice\(\)/.test(fl), 'Render: sw.js + push key/sub/test, endpoint jaanch');
  ok(/serviceWorker\.register\('\/sw\.js'\)/.test(pg) && /pushManager\.subscribe\(\{userVisibleOnly:true,applicationServerKey:u8\(k\.pub\)\}\)/.test(pg) && /aathon, hamesha/.test(pg) && !/id="nsy"/.test(pg) && /NT=\{syms:ALLS\.slice\(\)/.test(pg) && /id="nmu"/.test(pg) && /mult:NT\.mult/.test(pg) && /id="bpt"/.test(pg) && /D\.bp/.test(pg) && /get\('s'\)/.test(pg), 'page: 🔔 button, symbol aur guna chunna, aaj ke bade saude, footprint mein dabba, ?s= se khulna');
  ok(/id="nch"/.test(pg) && /intent:\/\/\$\{location\.host\}.*package=com\.android\.chrome;end/.test(pg) && /requestPermission\(\)\}finally\{clearTimeout\(slow\)\}/.test(pg) && /2\/4 Service worker/.test(pg) && /AbortController/.test(pg) && /NT\.busy=false/.test(pg), 'page: har kadam dikhe, atke to samay seema, app ke andar se Chrome mein kholne ka button');
  ok(/'\/api\/push\/log' && m === 'POST'/.test(fl) && /\+\+PLOG\.n <= 60/.test(fl) && /console\.log\('\[push\] chalu: /.test(fl) && /id="ndg"/.test(pg) && /nDiag\(\{step:'permission jawab: '\+perm\}\)/.test(pg) && /fetch\('\/api\/push\/log'/.test(pg), 'jaanch: phone ka har kadam card par aur server log mein (minute mein 60 tak)');
  ok(/addEventListener\('push'/.test(sw) && /showNotification/.test(sw) && /notificationclick/.test(sw) && /openWindow/.test(sw), 'sw: notification dikhao, click par page');
  ok(/create table if not exists push_subs\(.*mult integer not null default 15/.test(sch) && !/push_subs\(.*lvl/.test(sch) && /alter table push_subs enable row level security/.test(sch), 'schema: push_subs (RLS)');
  const u8 = (b) => { const s = atob(b.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }, k = W.vapidKeys();
  ok(Buffer.from(u8(k.pub)).equals(W.unb64u(k.pub)) && u8(k.pub).length === 65, 'page ka base64url -> bytes (applicationServerKey 65 byte)');
}
console.log(`test-push: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
