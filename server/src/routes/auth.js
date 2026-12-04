const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { HttpError, need, LOCALITIES, SERVICES } = require('../util');
const { notify } = require('../notify');

const router = express.Router();
let SECRET = process.env.JWT_SECRET || 'gharhelp-dev-secret-change-me';
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  // Safe fallback: a random secret per start (everyone is logged out on restart). Set JWT_SECRET to avoid that.
  SECRET = require('crypto').randomBytes(48).toString('hex');
  console.warn('[warn] JWT_SECRET is not set; using a temporary random secret. Set JWT_SECRET in your host settings.');
}
const ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);
const OTP_VISIBLE = process.env.OTP_MODE !== 'hidden'; // demo mode shows the OTP on screen

const signToken = (user) => jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '7d' });

function verifyToken(token) {
  try {
    return jwt.verify(token, SECRET);
  } catch {
    return null;
  }
}

function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const payload = token && verifyToken(token);
  if (!payload) return next(new HttpError(401, 'Please log in'));
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
  if (!user) return next(new HttpError(401, 'Account not found'));
  req.user = user;
  next();
}

const roleRequired = (role) => (req, res, next) =>
  req.user.role === role ? next() : next(new HttpError(403, `Only ${role}s can do this`));

function publicUser(u) {
  const { password_hash, otp_code, otp_expires, ...rest } = u;
  return rest;
}

function issueOtp(userId) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.prepare('UPDATE users SET otp_code = ?, otp_expires = ? WHERE id = ?').run(code, Date.now() + 10 * 60 * 1000, userId);
  if (process.env.OTP_LOG !== '0') console.log(`[otp] user ${userId}: ${code}`);
  return code;
}

const cleanPhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);

router.get('/meta', (req, res) => {
  res.json({ services: SERVICES, localities: LOCALITIES });
});

router.post('/auth/register', (req, res) => {
  const { role, name, password, email, locality } = req.body || {};
  const phone = cleanPhone(req.body?.phone);
  need(role === 'customer' || role === 'helper', 'Choose customer or helper');
  need(name && String(name).trim().length >= 2, 'Name is required');
  need(/^[6-9]\d{9}$/.test(phone), 'Enter a valid 10-digit Indian mobile number');
  need(password && String(password).length >= 6, 'Password must be at least 6 characters');
  need(!email || /^\S+@\S+\.\S+$/.test(email), 'Invalid email');
  need(!locality || LOCALITIES[locality], 'Unknown locality');
  const existing = db.prepare('SELECT id, phone_verified FROM users WHERE phone = ?').get(phone);
  need(!existing || !existing.phone_verified, 'This phone number is already registered', 409);
  if (existing) db.prepare('DELETE FROM users WHERE id = ?').run(existing.id); // abandoned, unverified signup

  const hash = bcrypt.hashSync(String(password), ROUNDS);
  const id = db.transaction(() => {
    const r = db
      .prepare('INSERT INTO users (role, name, phone, email, password_hash, locality) VALUES (?,?,?,?,?,?)')
      .run(role, String(name).trim(), phone, email || null, hash, locality || null);
    if (role === 'helper') db.prepare('INSERT INTO helper_profiles (user_id) VALUES (?)').run(r.lastInsertRowid);
    return r.lastInsertRowid;
  })();
  const otp = issueOtp(id);
  res.status(201).json({ phone, message: 'OTP sent to your phone', ...(OTP_VISIBLE ? { devOtp: otp } : {}) });
});

router.post('/auth/resend-otp', (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  need(u, 'No account with this number', 404);
  need(!u.phone_verified, 'Phone already verified');
  const otp = issueOtp(u.id);
  res.json({ message: 'OTP sent', ...(OTP_VISIBLE ? { devOtp: otp } : {}) });
});

router.post('/auth/verify-otp', (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const otp = String(req.body?.otp || '').trim();
  const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  need(u, 'No account with this number', 404);
  need(u.otp_code && u.otp_code === otp, 'Incorrect OTP', 400);
  need(u.otp_expires > Date.now(), 'OTP expired, request a new one', 400);
  db.prepare('UPDATE users SET phone_verified = 1, otp_code = NULL, otp_expires = NULL WHERE id = ?').run(u.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
  notify(u.id, { type: 'welcome', title: 'Welcome to GharHelp', body: 'Your phone number is verified.' });
  res.json({ token: signToken(fresh), user: publicUser(fresh) });
});

router.post('/auth/login', (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  need(u && bcrypt.compareSync(String(req.body?.password || ''), u.password_hash), 'Wrong phone or password', 401);
  if (!u.phone_verified) {
    const otp = issueOtp(u.id);
    throw new HttpError(403, 'Phone not verified. We sent you a new OTP.', {
      needsOtp: true, phone, ...(OTP_VISIBLE ? { devOtp: otp } : {}),
    });
  }
  res.json({ token: signToken(u), user: publicUser(u) });
});

function loadMe(user) {
  const out = { user: publicUser(user) };
  if (user.role === 'helper') {
    const p = db.prepare('SELECT * FROM helper_profiles WHERE user_id = ?').get(user.id);
    out.profile = { ...p, areas: JSON.parse(p.areas || '[]') };
    out.services = db.prepare('SELECT service FROM helper_services WHERE helper_id = ?').all(user.id).map((r) => r.service);
    out.availability = db
      .prepare('SELECT dow, start_min, end_min FROM availability WHERE helper_id = ? ORDER BY dow, start_min')
      .all(user.id);
  }
  return out;
}

router.get('/me', authRequired, (req, res) => res.json(loadMe(req.user)));

router.put('/me', authRequired, (req, res) => {
  const b = req.body || {};
  need(b.name === undefined || String(b.name).trim().length >= 2, 'Name is too short');
  need(!b.locality || LOCALITIES[b.locality], 'Unknown locality');
  need(!b.email || /^\S+@\S+\.\S+$/.test(b.email), 'Invalid email');
  const ep = b.emergency_phone ? cleanPhone(b.emergency_phone) : null;
  need(!ep || /^[6-9]\d{9}$/.test(ep), 'Emergency contact must be a valid 10-digit mobile number');
  const u = req.user;
  db.prepare(
    'UPDATE users SET name = ?, email = ?, locality = ?, address = ?, emergency_name = ?, emergency_phone = ? WHERE id = ?'
  ).run(
    b.name !== undefined ? String(b.name).trim() : u.name,
    b.email !== undefined ? b.email || null : u.email,
    b.locality !== undefined ? b.locality || null : u.locality,
    b.address !== undefined ? b.address || null : u.address,
    b.emergency_name !== undefined ? b.emergency_name || null : u.emergency_name,
    b.emergency_phone !== undefined ? ep : u.emergency_phone,
    u.id
  );
  res.json(loadMe(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)));
});

module.exports = { router, authRequired, roleRequired, verifyToken, publicUser, loadMe };
