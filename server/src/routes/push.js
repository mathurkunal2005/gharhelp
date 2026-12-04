const express = require('express');
const db = require('../db');
const { need } = require('../util');
const { authRequired } = require('./auth');
const push = require('../push');

const router = express.Router();
router.get('/push/key', (req, res) => res.json({ key: push.publicKey }));
router.post('/push/subscribe', authRequired, (req, res) => {
  const { endpoint, keys } = req.body || {};
  need(typeof endpoint === 'string' && /^https:\/\//.test(endpoint) && endpoint.length < 600, 'Invalid subscription');
  need(keys && typeof keys.p256dh === 'string' && typeof keys.auth === 'string', 'Invalid subscription');
  db.prepare('INSERT INTO push_subs (user_id, endpoint, p256dh, auth) VALUES (?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth')
    .run(req.user.id, endpoint, keys.p256dh, keys.auth);
  res.json({ ok: true });
});
router.post('/push/unsubscribe', authRequired, (req, res) => {
  db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(String((req.body || {}).endpoint || ''), req.user.id);
  res.json({ ok: true });
});
module.exports = { router };
