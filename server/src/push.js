// Web Push (VAPID). Keys are derived from JWT_SECRET so they stay stable across restarts without storing a key file.
const crypto = require('crypto');
const webpush = require('web-push');
const db = require('./db');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
function vapid() {
  const secret = process.env.JWT_SECRET || 'gharhelp-dev-secret';
  const priv = crypto.createHash('sha256').update('gharhelp-vapid:' + secret).digest();
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(priv) };
}
const keys = vapid();
webpush.setVapidDetails('mailto:support@gharhelp.local', keys.publicKey, keys.privateKey);

function send(userId, { title, body, link }) {
  const subs = db.prepare('SELECT * FROM push_subs WHERE user_id = ?').all(userId);
  if (!subs.length) return;
  const payload = JSON.stringify({ title, body, link: link || '/' });
  for (const s of subs) {
    webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 }).catch((e) => {
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE id = ?').run(s.id);
    });
  }
}
module.exports = { send, publicKey: keys.publicKey };
