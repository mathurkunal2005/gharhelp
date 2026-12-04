const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { HttpError, need, LOCALITIES, SERVICES, haversineKm, dowOf, isValidDate, todayStr } = require('../util');
const { authRequired, roleRequired } = require('./auth');
const { components, recomputeTrust } = require('../trust');
const { notify } = require('../notify');

const router = express.Router();
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.mimetype);
    cb(ok ? null : new HttpError(400, 'Upload a PNG, JPG, WEBP or PDF (max 3 MB)'), ok);
  },
});

const parseJSON = (s, d) => {
  try { return JSON.parse(s); } catch { return d; }
};

// ---------------- Search -----------------------------------------------------------------
router.get('/helpers', authRequired, (req, res) => {
  const q = req.query;
  const service = q.service || null;
  need(!service || SERVICES.includes(service), 'Unknown service');
  const maxPrice = q.maxPrice ? Number(q.maxPrice) : null;
  const minRating = q.minRating ? Number(q.minRating) : 0;
  const radius = q.radius ? Number(q.radius) : 8;
  const locality = q.locality !== undefined ? q.locality : req.user.locality;
  need(!locality || LOCALITIES[locality], 'Unknown locality');
  let day = q.day !== undefined && q.day !== '' ? Number(q.day) : null;
  if (q.date) {
    need(isValidDate(q.date), 'Invalid date');
    day = dowOf(q.date);
  }
  const sort = q.sort || 'best';
  const limit = Math.min(100, Number(q.limit) || 30);
  const offset = Math.max(0, Number(q.offset) || 0);

  // Lean, SQL-filtered candidate list (no per-row subqueries) ...
  const rows = db
    .prepare(
      `SELECT u.id, u.locality, hp.areas, hp.rate_per_visit, hp.trust_score, hp.rating_avg, hp.rating_count
       FROM users u JOIN helper_profiles hp ON hp.user_id = u.id
       WHERE u.role = 'helper' AND u.phone_verified = 1 AND hp.suspended = 0 AND hp.active = 1
         AND hp.rate_per_visit > 0
         AND EXISTS (SELECT 1 FROM availability a WHERE a.helper_id = u.id AND (? IS NULL OR a.dow = ?))
         AND (? IS NULL OR EXISTS (SELECT 1 FROM helper_services s WHERE s.helper_id = u.id AND s.service = ?))
         AND (? IS NULL OR hp.rate_per_visit <= ?)
         AND (? = 0 OR hp.rating_avg >= ?)
         AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
         AND u.id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)`
    )
    .all(day, day, service, service, maxPrice, maxPrice, minRating, minRating, req.user.id, req.user.id);

  // ... then location filter + ranking in JS on the lean rows.
  const target = locality ? LOCALITIES[locality] : null;
  let list = [];
  for (const r of rows) {
    let distance = null;
    let areaMatch = false;
    if (target) {
      areaMatch = r.locality === locality || r.areas.includes(`"${locality}"`);
      const base = LOCALITIES[r.locality];
      distance = base ? Math.round(haversineKm(target, base) * 10) / 10 : null;
      if (!areaMatch && (distance === null || distance > radius)) continue;
    }
    list.push({
      id: r.id, rate_per_visit: r.rate_per_visit, trust_score: r.trust_score,
      rating_avg: r.rating_avg === null ? null : Math.round(r.rating_avg * 10) / 10, rating_count: r.rating_count,
      distance_km: distance, area_match: areaMatch,
    });
  }

  if (list.length) {
    let minR = Infinity;
    let maxR = -Infinity;
    for (const h of list) { if (h.rate_per_visit < minR) minR = h.rate_per_visit; if (h.rate_per_visit > maxR) maxR = h.rate_per_visit; }
    const spread = maxR - minR + 1;
    for (const h of list) {
      const proximity = h.distance_km === null && !target ? 0.5 : h.area_match ? 1 : Math.max(0, 1 - (h.distance_km ?? radius) / radius);
      const price = 1 - (h.rate_per_visit - minR) / spread;
      h.rank_score = Math.round((0.6 * (h.trust_score / 100) + 0.25 * proximity + 0.15 * price) * 1000) / 1000;
    }
  }
  const sorters = {
    best: (a, b) => b.rank_score - a.rank_score,
    price: (a, b) => a.rate_per_visit - b.rate_per_visit,
    rating: (a, b) => (b.rating_avg ?? 0) - (a.rating_avg ?? 0) || b.rating_count - a.rating_count,
    distance: (a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999),
    trust: (a, b) => b.trust_score - a.trust_score,
  };
  list.sort(sorters[sort] || sorters.best);
  const total = list.length;
  const page = list.slice(offset, offset + limit);

  // ... finally load full details for just the page we return.
  const details = new Map();
  if (page.length) {
    const marks = page.map(() => '?').join(',');
    const drows = db
      .prepare(
        `SELECT u.id, u.name, u.locality, hp.bio, hp.experience_years, hp.areas, hp.id_submitted,
                (SELECT json_group_array(service) FROM helper_services WHERE helper_id = u.id) AS services,
                (SELECT json_group_array(json_object('dow', dow, 'start_min', start_min, 'end_min', end_min))
                   FROM availability WHERE helper_id = u.id) AS availability,
                EXISTS (SELECT 1 FROM favorites f WHERE f.customer_id = ? AND f.helper_id = u.id) AS favorite
         FROM users u JOIN helper_profiles hp ON hp.user_id = u.id WHERE u.id IN (${marks})`
      )
      .all(req.user.id, ...page.map((h) => h.id));
    for (const d of drows) details.set(d.id, d);
  }
  const helpers = page.map((h) => {
    const d = details.get(h.id);
    return {
      ...h, name: d.name, locality: d.locality, bio: d.bio, experience_years: d.experience_years,
      areas: parseJSON(d.areas, []), id_submitted: !!d.id_submitted, services: parseJSON(d.services, []),
      availability: parseJSON(d.availability, []), favorite: !!d.favorite,
    };
  });
  res.json({ total, helpers, locality: locality || null });
});

// ---------------- Public helper profile -------------------------------------------------------------
router.get('/helpers/:id', authRequired, (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare("SELECT id, name, locality, created_at FROM users WHERE id = ? AND role = 'helper' AND phone_verified = 1").get(id);
  need(u, 'Helper not found', 404);
  const hp = db.prepare('SELECT * FROM helper_profiles WHERE user_id = ?').get(id);
  const isSelf = req.user.id === id;
  need(isSelf || !hp.suspended, 'This helper is currently unavailable', 404);
  const blocked = db
    .prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
    .get(req.user.id, id, id, req.user.id);
  const c = components(id);
  const reviews = db
    .prepare(
      `SELECT r.id, r.rating, r.comment, r.tags, r.created_at, cu.name AS reviewer_name, b.service
       FROM reviews r JOIN users cu ON cu.id = r.reviewer_id JOIN bookings b ON b.id = r.booking_id
       WHERE r.reviewee_id = ? ORDER BY r.id DESC LIMIT 20`
    )
    .all(id);
  const stats = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM bookings WHERE helper_id = ? AND status IN ('ACCEPTED','ACTIVE','COMPLETED')) AS jobs,
              (SELECT COUNT(*) FROM visits WHERE helper_id = ? AND status = 'present' AND confirm_state != -1) AS visits_done`
    )
    .get(id, id);
  res.json({
    helper: {
      id: u.id, name: u.name, locality: u.locality, member_since: u.created_at,
      bio: hp.bio, rate_per_visit: hp.rate_per_visit, experience_years: hp.experience_years,
      areas: parseJSON(hp.areas, []), id_submitted: !!hp.id_submitted, active: !!hp.active,
      trust_score: hp.trust_score, suspended: !!hp.suspended,
      services: db.prepare('SELECT service FROM helper_services WHERE helper_id = ?').all(id).map((r) => r.service),
      availability: db.prepare('SELECT dow, start_min, end_min FROM availability WHERE helper_id = ? ORDER BY dow, start_min').all(id),
      days_off: db.prepare('SELECT date FROM helper_leaves WHERE helper_id = ? AND date >= ? ORDER BY date LIMIT 60').all(id, todayStr()).map((r) => r.date),
    },
    rating: { avg: c.ratingAvg === null ? null : Math.round(c.ratingAvg * 10) / 10, count: c.ratingCount },
    trust: {
      score: hp.trust_score,
      completion: Math.round(c.completion * 100),
      response: Math.round(c.response * 100),
      attendance: Math.round(c.attendance * 100),
      reports: c.reporters,
    },
    stats,
    reviews,
    favorite: !!db.prepare('SELECT 1 FROM favorites WHERE customer_id = ? AND helper_id = ?').get(req.user.id, id),
    blocked: !!blocked,
  });
});

// ---------------- Days off ---------------------------------------------------------------------------------
router.get('/helper/leaves', authRequired, roleRequired('helper'), (req, res) => {
  res.json({ dates: db.prepare('SELECT date FROM helper_leaves WHERE helper_id = ? AND date >= ? ORDER BY date').all(req.user.id, todayStr()).map((r) => r.date) });
});
router.put('/helper/leaves', authRequired, roleRequired('helper'), (req, res) => {
  const dates = (req.body || {}).dates;
  need(Array.isArray(dates) && dates.length <= 120 && dates.every((d) => isValidDate(d) && d >= todayStr()), 'Choose valid future dates');
  db.transaction(() => {
    db.prepare('DELETE FROM helper_leaves WHERE helper_id = ? AND date >= ?').run(req.user.id, todayStr());
    for (const d of new Set(dates)) db.prepare('INSERT INTO helper_leaves (helper_id, date) VALUES (?, ?)').run(req.user.id, d);
  })();
  res.json({ dates: [...new Set(dates)].sort() });
});

// ---------------- Helper's own profile management -------------------------------------------------------------
router.put('/helper/profile', authRequired, roleRequired('helper'), (req, res) => {
  const b = req.body || {};
  const uid = req.user.id;
  const cur = db.prepare('SELECT * FROM helper_profiles WHERE user_id = ?').get(uid);

  if (b.rate_per_visit !== undefined) need(Number.isInteger(b.rate_per_visit) && b.rate_per_visit >= 10 && b.rate_per_visit <= 20000, 'Rate per visit must be between 10 and 20000');
  if (b.experience_years !== undefined) need(Number.isInteger(b.experience_years) && b.experience_years >= 0 && b.experience_years <= 60, 'Invalid experience');
  if (b.upi_id !== undefined) need(b.upi_id === '' || b.upi_id === null || /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(String(b.upi_id).trim()), 'Enter a valid UPI ID like name@bank');
  if (b.bio !== undefined) need(String(b.bio).length <= 500, 'Bio is too long (max 500 characters)');
  if (b.areas !== undefined) need(Array.isArray(b.areas) && b.areas.every((a) => LOCALITIES[a]), 'Unknown locality in areas');
  if (b.services !== undefined) need(Array.isArray(b.services) && b.services.every((s) => SERVICES.includes(s)), 'Unknown service');
  if (b.availability !== undefined) {
    need(Array.isArray(b.availability), 'availability must be a list');
    for (const a of b.availability) {
      need(Number.isInteger(a.dow) && a.dow >= 0 && a.dow <= 6, 'Invalid weekday');
      need(Number.isInteger(a.start_min) && Number.isInteger(a.end_min) && a.start_min >= 0 && a.end_min <= 1440 && a.start_min < a.end_min, 'Invalid availability time range');
    }
    const days = b.availability.map((a) => a.dow);
    need(new Set(days).size === days.length, 'Only one time window per weekday');
  }

  db.transaction(() => {
    db.prepare('UPDATE helper_profiles SET bio = ?, rate_per_visit = ?, experience_years = ?, areas = ?, active = ? WHERE user_id = ?').run(
      b.bio !== undefined ? String(b.bio) : cur.bio,
      b.rate_per_visit !== undefined ? b.rate_per_visit : cur.rate_per_visit,
      b.experience_years !== undefined ? b.experience_years : cur.experience_years,
      b.areas !== undefined ? JSON.stringify([...new Set(b.areas)]) : cur.areas,
      b.active !== undefined ? (b.active ? 1 : 0) : cur.active,
      uid
    );
    if (b.upi_id !== undefined) db.prepare('UPDATE helper_profiles SET upi_id = ? WHERE user_id = ?').run(b.upi_id ? String(b.upi_id).trim() : null, uid);
    if (b.services !== undefined) {
      db.prepare('DELETE FROM helper_services WHERE helper_id = ?').run(uid);
      const ins = db.prepare('INSERT INTO helper_services (helper_id, service) VALUES (?,?)');
      for (const s of new Set(b.services)) ins.run(uid, s);
    }
    if (b.availability !== undefined) {
      db.prepare('DELETE FROM availability WHERE helper_id = ?').run(uid);
      const ins = db.prepare('INSERT INTO availability (helper_id, dow, start_min, end_min) VALUES (?,?,?,?)');
      for (const a of b.availability) ins.run(uid, a.dow, a.start_min, a.end_min);
    }
  })();
  if (b.locality !== undefined) {
    need(!b.locality || LOCALITIES[b.locality], 'Unknown locality');
    db.prepare('UPDATE users SET locality = ? WHERE id = ?').run(b.locality || null, uid);
  }
  recomputeTrust(uid);
  const { loadMe } = require('./auth');
  res.json(loadMe(db.prepare('SELECT * FROM users WHERE id = ?').get(uid)));
});

// ID document: stored privately (not served), only a "ID submitted" badge is shown. Not verified by the platform.
router.post('/helper/id', authRequired, roleRequired('helper'), (req, res, next) => {
  upload.single('id')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(400, 'File too large (max 3 MB)'));
      return next(err);
    }
    if (!req.file) return next(new HttpError(400, 'Choose a file to upload'));
    db.prepare('UPDATE helper_profiles SET id_doc = ?, id_submitted = 1 WHERE user_id = ?').run(req.file.filename, req.user.id);
    res.json({ ok: true, id_submitted: true });
  });
});

// Appeal an automatic suspension (allowed after a cooldown). Existing reports are archived.
router.post('/helper/appeal', authRequired, roleRequired('helper'), (req, res) => {
  const cooldown = Number(process.env.APPEAL_COOLDOWN_DAYS ?? 7);
  const hp = db
    .prepare('SELECT suspended, julianday(\'now\') - julianday(suspended_at) AS days FROM helper_profiles WHERE user_id = ?')
    .get(req.user.id);
  need(hp.suspended, 'Your account is not suspended');
  if (hp.days < cooldown) {
    const left = Math.ceil(cooldown - hp.days);
    throw new HttpError(429, `You can appeal after the ${cooldown}-day cooling-off period. About ${left} day(s) left.`);
  }
  db.transaction(() => {
    db.prepare("UPDATE complaints SET status = 'archived' WHERE target_id = ? AND status = 'open'").run(req.user.id);
    db.prepare("UPDATE helper_profiles SET suspended = 0, suspended_at = NULL, last_appeal_at = datetime('now') WHERE user_id = ?").run(req.user.id);
  })();
  recomputeTrust(req.user.id);
  notify(req.user.id, { type: 'appeal', title: 'Suspension lifted', body: 'Your profile is visible again. New reports can suspend it again.' });
  res.json({ ok: true });
});

module.exports = { router };
