'use strict';
// ---- Web Push: შეტყობინებები აიფონზე („მთავარ ეკრანზე დამატებული“ Nubo) და ბრაუზერში ----
// გარე ბიბლიოთეკების გარეშე: VAPID ხელმოწერა (RFC 8292) და დაშიფვრა aes128gcm (RFC 8291).
// შეტყობინებას მხოლოდ მიმღების ბრაუზერი კითხულობს, Apple-ის ან Google-ის სერვერი — ვერა.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// მისამართს ბრაუზერი გვაძლევს, ამიტომ მხოლოდ ცნობილ სერვისებზე ვაგზავნით (სხვაგან სერვერს ვერავინ „გაგზავნის“).
const HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const TEST = process.env.WEBPUSH_TEST_ORIGIN || ''; // მხოლოდ ტესტებისთვის

function allowed(endpoint) {
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  if (TEST && url.origin === TEST) return true;
  return url.protocol === 'https:' && !url.port && !url.username && HOSTS.some((h) => h.test(url.hostname));
}

const b64 = (buffer) => Buffer.from(buffer).toString('base64url');
const hkdf = (salt, ikm, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));

function encrypt(text, p256dh, auth) {
  const theirs = Buffer.from(p256dh, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const ours = ecdh.generateKeys();
  const ikm = hkdf(Buffer.from(auth, 'base64url'), ecdh.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const salt = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, body]);
}

// გასაღები პირველ გაშვებაზე იქმნება და მონაცემებთან ინახება. შეიცვლება — ყველა თავიდან უნდა გამოიწეროს.
function loadKeys(dir) {
  const file = path.join(dir, 'vapid.json');
  let jwk;
  try { jwk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
    fs.writeFileSync(file, JSON.stringify(jwk), { mode: 0o600 });
  }
  const publicKey = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
  return { publicKey, privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }) };
}

module.exports = (dir) => {
  const keys = loadKeys(dir);
  const subject = process.env.VAPID_SUBJECT || 'https://nubochat.online';
  let failure = null;

  function authorization(endpoint) {
    const part = (o) => b64(JSON.stringify(o));
    const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
    const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
    return `vapid t=${unsigned}.${b64(signature)}, k=${keys.publicKey}`;
  }

  // აბრუნებს 'ok', 'gone' (გამოწერა აღარ არსებობს) ან 'failed'.
  async function send(sub, data, ttl = 86400) {
    if (!allowed(sub.endpoint)) return 'gone';
    try {
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: { Authorization: authorization(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high' },
        body: encrypt(JSON.stringify(data), sub.p256dh, sub.auth),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) { failure = null; return 'ok'; }
      if (res.status === 404 || res.status === 410) return 'gone';
      const text = (await res.text()).slice(0, 200);
      failure = { at: Date.now(), text: `${res.status}: ${text}` };
      console.error(`Web Push ${res.status}: ${text}`);
    } catch (e) {
      failure = { at: Date.now(), text: e.message };
      console.error('Web Push ვერ გაიგზავნა:', e.message);
    }
    return 'failed';
  }

  return { publicKey: keys.publicKey, send, allowed, lastError: () => failure };
};
