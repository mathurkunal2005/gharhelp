// In-app notifications + live socket push + demo SMS/email outbox.
const db = require('./db');
const push = require('./push');

let io = null;
let mailer = null;

function setIO(instance) {
  io = instance;
}

function getMailer() {
  if (mailer !== null) return mailer || null;
  if (!process.env.SMTP_HOST) {
    mailer = false;
    return null;
  }
  const nodemailer = require('nodemailer');
  mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return mailer;
}

const SMS_TYPES = new Set([
  'booking_request',
  'booking_accepted',
  'booking_declined',
  'booking_countered',
  'booking_cancelled',
  'payment',
  'sos',
  'suspended',
]);

function notify(userId, { type, title, body = '', link = '' }) {
  db.prepare('INSERT INTO notifications (user_id, type, title, body, link) VALUES (?,?,?,?,?)').run(
    userId, type, title, body, link
  );
  if (io) io.to(`user:${userId}`).emit('notification', { type, title, body, link });
  try { push.send(userId, { title, body, link }); } catch { /* push is best effort */ }

  const u = db.prepare('SELECT phone, email FROM users WHERE id = ?').get(userId);
  if (!u) return;
  const text = body ? `${title} - ${body}` : title;
  if (SMS_TYPES.has(type)) {
    db.prepare("INSERT INTO outbox (user_id, channel, to_addr, body) VALUES (?, 'sms', ?, ?)").run(userId, u.phone, text);
  }
  if (u.email && SMS_TYPES.has(type)) {
    db.prepare("INSERT INTO outbox (user_id, channel, to_addr, body) VALUES (?, 'email', ?, ?)").run(userId, u.email, text);
    const m = getMailer();
    if (m) {
      m.sendMail({ from: process.env.SMTP_FROM || 'GharHelp <no-reply@gharhelp.local>', to: u.email, subject: title, text })
        .catch((e) => console.error('[mail] failed:', e.message));
    }
  }
}

// Tell the UI of these users to re-fetch (booking changed, etc).
function refresh(userIds, what = 'bookings') {
  if (!io) return;
  for (const id of new Set(userIds)) io.to(`user:${id}`).emit('refresh', { what });
}

module.exports = { setIO, notify, refresh };
