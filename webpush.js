// Web Push (phone/browser notification) bina kisi package ke: VAPID (RFC 8292) + aes128gcm (RFC 8291), sirf node:crypto.
// Payload encrypt hota hai, isliye phone ka service worker seedha notification dikha deta hai; Render (free plan, so jaata hai) se kuch nahi maangna padta.
import crypto from 'node:crypto';

export const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const SITE = 'https://trading-strategy-ai-v2.onrender.com';

// naya VAPID key pair: pub = 65 byte (04|x|y), priv = 32 byte d — dono base64url
export function vapidKeys() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { pub: b64u(e.getPublicKey()), priv: b64u(e.getPrivateKey()) }; }

function privKey({ pub, priv }) {
  const p = unb64u(pub);
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: priv, x: b64u(p.subarray(1, 33)), y: b64u(p.subarray(33, 65)) }, format: 'jwk' });
}
// Authorization header: ES256 JWT (aud = push service ka origin, 12 ghante valid)
export function vapidAuth(endpoint, keys, { sub = SITE, now = Date.now() } = {}) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: privKey(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}

const hkdf = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
// RFC 8291: ek record (rs 4096), payload + 0x02. test ke liye asPriv/salt de sakte hain.
export function encrypt(payload, p256dh, auth, { asPriv = null, salt = null } = {}) {
  const ua = unb64u(p256dh), au = unb64u(auth), e = crypto.createECDH('prime256v1');
  if (asPriv) e.setPrivateKey(unb64u(asPriv)); else e.generateKeys();
  const as = e.getPublicKey(), secret = e.computeSecret(ua), sl = salt ? unb64u(salt) : crypto.randomBytes(16);
  const ikm = hkdf(au, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hkdf(sl, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(sl, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sl, rs, Buffer.from([as.length]), as, ct]);
}
// test ke liye: phone ki taraf se kholna (ua private key + auth se)
export function decrypt(body, uaPriv, auth) {
  const sl = body.subarray(0, 16), n = body[20], as = body.subarray(21, 21 + n), ct = body.subarray(21 + n);
  const e = crypto.createECDH('prime256v1'); e.setPrivateKey(unb64u(uaPriv)); const ua = e.getPublicKey(), secret = e.computeSecret(as);
  const ikm = hkdf(unb64u(auth), secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hkdf(sl, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(sl, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(-16));
  const pt = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]); let i = pt.length - 1; while (i >= 0 && pt[i] === 0) i--;
  if (pt[i] !== 2) throw new Error('padding delimiter galat'); return pt.subarray(0, i);
}

// sirf jaane-maane push service (server kisi bhi URL par POST na kare)
const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /^push\.services\.mozilla\.com$/];
export function okEndpoint(u) { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.some((r) => r.test(x.hostname)) && u.length < 1000; } catch { return false; } }

// ek subscription par bhejo. Lauta: HTTP status (201 = gaya; 404/410 = subscription khatam, hata do)
export async function sendPush(sub, data, keys, { ttl = 600, urgency = 'high', fetchFn = fetch } = {}) {
  if (!okEndpoint(sub.endpoint)) return 400;
  const body = encrypt(JSON.stringify(data), sub.p256dh, sub.auth);
  const r = await fetchFn(sub.endpoint, { method: 'POST', body, headers: { TTL: String(ttl), Urgency: urgency, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidAuth(sub.endpoint, keys) } });
  return r.status;
}
