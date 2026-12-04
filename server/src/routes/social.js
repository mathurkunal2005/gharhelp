// Favorites, blocks, complaints, SOS, notifications, demo outbox.
const express = require('express');
const db = require('../db');
const { need } = require('../util');
const { authRequired, roleRequired } = require('./auth');
const { recomputeTrust, checkSuspension } = require('../trust');
const { notify, refresh } = require('../notify');

const router = express.Router();

// ---- Favorites ("my trusted helpers") ----
router.get('/favorites', authRequired, roleRequired('customer'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.locality, hp.rate_per_visit, hp.trust_score, hp.suspended,
              (SELECT json_group_array(service) FROM helper_services WHERE helper_id = u.id) AS services,
              (SELECT AVG(rating) FROM reviews WHERE reviewee_id = u.id) AS rating_avg,
              (SELECT COUNT(*) FROM reviews WHERE reviewee_id = u.id) AS rating_count
       FROM favorites f JOIN users u ON u.id = f.helper_id JOIN helper_profiles hp ON hp.user_id = u.id
       WHERE f.customer_id = ? ORDER BY u.name`
    )
    .all(req.user.id);
  res.json({
    helpers: rows.map((r) => ({
      ...r, services: JSON.parse(r.services || '[]'), suspended: !!r.suspended,
      rating_avg: r.rating_avg === null ? null : Math.round(r.rating_avg * 10) / 10,
    })),
  });
});

router.post('/favorites/:helperId', authRequired, roleRequired('customer'), (req, res) => {
  const hid = Number(req.params.helperId);
  need(db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'helper'").get(hid), 'Helper not found', 404);
  db.prepare('INSERT OR IGNORE INTO favorites (customer_id, helper_id) VALUES (?,?)').run(req.user.id, hid);
  res.json({ favorite: true });
});

router.delete('/favorites/:helperId', authRequired, roleRequired('customer'), (req, res) => {
  db.prepare('DELETE FROM favorites WHERE customer_id = ? AND helper_id = ?').run(req.user.id, Number(req.params.helperId));
  res.json({ favorite: false });
});

// ---- Blocks ----
router.get('/blocks', authRequired, (req, res) => {
  const rows = db
    .prepare('SELECT u.id, u.name, u.role, b.created_at FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC')
    .all(req.user.id);
  res.json({ blocks: rows });
});

router.post('/blocks/:userId', authRequired, (req, res) => {
  const uid = Number(req.params.userId);
  need(uid !== req.user.id, 'You cannot block yourself');
  const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(uid);
  need(target && target.role !== req.user.role, 'User not found', 404);
  db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?,?)').run(req.user.id, uid);
  db.prepare('DELETE FROM favorites WHERE (customer_id = ? AND helper_id = ?) OR (customer_id = ? AND helper_id = ?)').run(req.user.id, uid, uid, req.user.id);
  res.json({ blocked: true });
});

router.delete('/blocks/:userId', authRequired, (req, res) => {
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user.id, Number(req.params.userId));
  res.json({ blocked: false });
});

// ---- Complaints (auto-suspension, no admin) ----
router.post('/complaints', authRequired, (req, res) => {
  const { target_id, booking_id, reason, details } = req.body || {};
  const target = db.prepare('SELECT id, role, name FROM users WHERE id = ?').get(Number(target_id));
  need(target && target.role !== req.user.role, 'User not found', 404);
  const reasons = ['no_show', 'rude_behaviour', 'theft_or_damage', 'unsafe', 'fraud', 'other'];
  need(reasons.includes(reason), 'Choose a valid reason');
  if (booking_id) {
    const b = db.prepare('SELECT 1 FROM bookings WHERE id = ? AND ((customer_id = ? AND helper_id = ?) OR (customer_id = ? AND helper_id = ?))')
      .get(Number(booking_id), req.user.id, target.id, target.id, req.user.id);
    need(b, 'That booking does not involve this user', 400);
  }
  need(
    !db.prepare("SELECT 1 FROM complaints WHERE reporter_id = ? AND target_id = ? AND status = 'open'").get(req.user.id, target.id),
    'You already have an open report against this user', 409
  );
  db.prepare('INSERT INTO complaints (reporter_id, target_id, booking_id, reason, details) VALUES (?,?,?,?,?)')
    .run(req.user.id, target.id, booking_id ? Number(booking_id) : null, reason, String(details || '').slice(0, 500));
  let suspended = false;
  if (target.role === 'helper') {
    recomputeTrust(target.id);
    suspended = checkSuspension(target.id);
    if (suspended) {
      notify(target.id, {
        type: 'suspended', title: 'Your profile is suspended',
        body: 'Several customers reported you. You can appeal after the cooling-off period.', link: '/profile',
      });
    }
  }
  res.status(201).json({ ok: true, helper_suspended: suspended });
});

// ---- SOS ----
router.post('/sos', authRequired, (req, res) => {
  const { booking_id, message } = req.body || {};
  const u = req.user;
  let b = null;
  if (booking_id) {
    b = db.prepare('SELECT * FROM bookings WHERE id = ? AND (customer_id = ? OR helper_id = ?)').get(Number(booking_id), u.id, u.id);
    need(b, 'Booking not found', 404);
  }
  need(u.emergency_phone, 'Add an emergency contact in your profile first', 422);
  const text = `SOS from ${u.name} (${u.phone})${b ? ` during ${b.service} booking #${b.id}` : ''}${message ? `: ${String(message).slice(0, 200)}` : ''}`;
  db.prepare('INSERT INTO sos_events (user_id, booking_id, message) VALUES (?,?,?)').run(u.id, b ? b.id : null, message || null);
  db.prepare("INSERT INTO outbox (user_id, channel, to_addr, body) VALUES (?, 'sms', ?, ?)").run(u.id, u.emergency_phone, text);
  notify(u.id, { type: 'sos', title: 'SOS sent', body: `${u.emergency_name || 'Your emergency contact'} has been alerted.` });
  res.status(201).json({ ok: true, alerted: u.emergency_name || u.emergency_phone });
});

// ---- Notifications ----
router.get('/notifications', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).n;
  res.json({ notifications: rows, unread });
});

router.post('/notifications/read-all', authRequired, (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

router.post('/notifications/:id/read', authRequired, (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

// ---- Demo outbox: messages the platform "sent" (SMS/email) ----
router.get('/outbox', authRequired, (req, res) => {
  const rows = db.prepare('SELECT * FROM outbox WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json({ messages: rows });
});

module.exports = { router };
