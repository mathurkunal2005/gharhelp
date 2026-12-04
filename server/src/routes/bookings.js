const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const {
  HttpError, need, todayStr, nowMin, addDays, isValidDate, monthOf, fmtMin,
} = require('../util');
const { authRequired, roleRequired } = require('./auth');
const svc = require('../bookingService');
const { recomputeTrust } = require('../trust');
const { notify, refresh } = require('../notify');

const router = express.Router();
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const GROUPS = {
  pending: ['REQUESTED', 'COUNTERED'],
  active: ['ACCEPTED', 'ACTIVE'],
  past: ['COMPLETED', 'DECLINED', 'EXPIRED', 'CANCELLED'],
};
const CONTACT_VISIBLE = new Set(['ACCEPTED', 'ACTIVE', 'COMPLETED']);

function loadBooking(id) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(id));
  need(b, 'Booking not found', 404);
  return b;
}
function loadForUser(id, user) {
  const b = loadBooking(id);
  need(b.customer_id === user.id || b.helper_id === user.id, 'Booking not found', 404);
  return b;
}
const roleIn = (b, user) => (b.customer_id === user.id ? 'customer' : 'helper');
const dayLabel = (s) => s;

function ratingOf(userId) {
  const r = db.prepare('SELECT AVG(rating) AS a, COUNT(*) AS n FROM reviews WHERE reviewee_id = ?').get(userId);
  return { avg: r.a === null ? null : Math.round(r.a * 10) / 10, count: r.n };
}

function counts(bookingId) {
  const c = db
    .prepare(
      `SELECT COUNT(*) AS total,
         SUM(status='present') AS present, SUM(status='absent') AS absent,
         SUM(status='leave') AS leave, SUM(status='scheduled') AS scheduled, SUM(status='cancelled') AS cancelled
       FROM visits WHERE booking_id = ?`
    )
    .get(bookingId);
  return {
    total: c.total || 0, present: c.present || 0, absent: c.absent || 0,
    leave: c.leave || 0, scheduled: c.scheduled || 0, cancelled: c.cancelled || 0,
  };
}

function hasReviewed(bookingId, userId) {
  return !!db.prepare('SELECT 1 FROM reviews WHERE booking_id = ? AND reviewer_id = ?').get(bookingId, userId);
}
function canReview(b, user, c) {
  if (hasReviewed(b.id, user.id)) return false;
  if (b.status === 'COMPLETED') return true;
  return (b.status === 'ACTIVE' || b.status === 'CANCELLED') && c.present > 0;
}

function actionsFor(b, user, c) {
  const role = roleIn(b, user);
  const a = [];
  if (role === 'helper') {
    if (b.status === 'REQUESTED') a.push('accept', 'decline', 'counter');
    if (b.status === 'ACCEPTED' || b.status === 'ACTIVE') a.push('cancel');
  } else {
    if (b.status === 'REQUESTED') a.push('cancel');
    if (b.status === 'COUNTERED') a.push('accept_counter', 'decline_counter', 'cancel');
    if (b.status === 'ACCEPTED' || b.status === 'ACTIVE') a.push('cancel');
    if (['ACCEPTED', 'ACTIVE', 'COMPLETED'].includes(b.status) || (b.status === 'CANCELLED' && c.present > 0)) a.push('pay');
  }
  if (canReview(b, user, c)) a.push('review');
  if (CONTACT_VISIBLE.has(b.status)) a.push('sos');
  return a;
}

function pubVisit(v) {
  if (!v) return v;
  const { arrival_code, arrival_tries, ...rest } = v;
  return { ...rest, has_code: !!arrival_code };
}

function decorate(b, user) {
  const c = counts(b.id);
  const role = roleIn(b, user);
  const showContact = CONTACT_VISIBLE.has(b.status);
  const customer = db.prepare('SELECT id, name, phone, locality FROM users WHERE id = ?').get(b.customer_id);
  const helper = db.prepare('SELECT u.id, u.name, u.phone, u.locality, hp.trust_score, hp.upi_id FROM users u JOIN helper_profiles hp ON hp.user_id = u.id WHERE u.id = ?').get(b.helper_id);
  const next = db
    .prepare("SELECT date, start_min, end_min FROM visits WHERE booking_id = ? AND status = 'scheduled' AND date >= ? ORDER BY date LIMIT 1")
    .get(b.id, todayStr());
  const hideAddress = role === 'helper' && !showContact;
  return {
    id: b.id, status: b.status, service: b.service, type: b.type,
    start_date: b.start_date, end_date: b.end_date, dows: J(b.dows, []),
    start_min: b.start_min, duration_min: b.duration_min, rate: b.rate, notes: b.notes,
    locality: b.locality, address: hideAddress ? null : b.address,
    counter: b.counter_json ? J(b.counter_json, null) : null,
    decline_reason: b.decline_reason, cancelled_by: b.cancelled_by,
    expires_at: b.expires_at, created_at: b.created_at, updated_at: b.updated_at,
    role,
    customer: { id: customer.id, name: customer.name, locality: customer.locality, phone: showContact ? customer.phone : null, rating: ratingOf(customer.id) },
    helper: { id: helper.id, name: helper.name, locality: helper.locality, phone: showContact ? helper.phone : null, trust_score: helper.trust_score, rating: ratingOf(helper.id), upi_id: showContact && role === 'customer' ? helper.upi_id : null },
    counts: c, next_visit: next || null, actions: actionsFor(b, user, c),
  };
}

function bumpExpiry(id) {
  const exp = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  db.prepare('UPDATE bookings SET expires_at = ? WHERE id = ?').run(exp, id);
}

// ---------------- List / detail ------------------------------------------------------------
router.get('/bookings', authRequired, (req, res) => {
  const col = req.user.role === 'customer' ? 'customer_id' : 'helper_id';
  const group = req.query.group;
  let rows;
  if (group && GROUPS[group]) {
    const marks = GROUPS[group].map(() => '?').join(',');
    rows = db.prepare(`SELECT * FROM bookings WHERE ${col} = ? AND status IN (${marks}) ORDER BY updated_at DESC, id DESC LIMIT 200`).all(req.user.id, ...GROUPS[group]);
  } else {
    rows = db.prepare(`SELECT * FROM bookings WHERE ${col} = ? ORDER BY updated_at DESC, id DESC LIMIT 200`).all(req.user.id);
  }
  res.json({ bookings: rows.map((b) => decorate(b, req.user)) });
});

router.get('/bookings/:id', authRequired, (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  const visits = db.prepare('SELECT * FROM visits WHERE booking_id = ? ORDER BY date, start_min').all(b.id).map(pubVisit);
  const payments = db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC').all(b.id);
  const reviews = db
    .prepare('SELECT r.*, u.name AS reviewer_name FROM reviews r JOIN users u ON u.id = r.reviewer_id WHERE booking_id = ?')
    .all(b.id);
  const periods = [...new Set(visits.map((v) => monthOf(v.date)))];
  const cur = svc.currentPeriod();
  const period = req.query.period || (periods.includes(cur) ? cur : periods[periods.length - 1] || cur);
  res.json({
    booking: decorate(b, req.user), visits, payments, reviews, periods,
    statement: svc.statement(b.id, period),
  });
});

router.get('/bookings/:id/statement', authRequired, (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  const period = req.query.period || svc.currentPeriod();
  need(/^\d{4}-\d{2}$/.test(period), 'period must be YYYY-MM');
  res.json({ statement: svc.statement(b.id, period) });
});

// ---------------- Create -----------------------------------------------------------------------------
router.post('/bookings', authRequired, roleRequired('customer'), (req, res) => {
  const body = req.body || {};
  const helperId = Number(body.helper_id);
  const row = db
    .prepare(
      `SELECT u.id, u.name, hp.rate_per_visit, hp.suspended, hp.active FROM users u
       JOIN helper_profiles hp ON hp.user_id = u.id WHERE u.id = ? AND u.role = 'helper' AND u.phone_verified = 1`
    )
    .get(helperId);
  need(row, 'Helper not found', 404);
  need(!row.suspended && row.active, 'This helper is not accepting requests right now', 409);
  need(
    !db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(req.user.id, helperId, helperId, req.user.id),
    'You cannot book this helper', 403
  );
  need(db.prepare('SELECT 1 FROM helper_services WHERE helper_id = ? AND service = ?').get(helperId, body.service), 'This helper does not offer that service');
  const address = String(body.address || req.user.address || '').trim();
  need(address.length >= 5, 'Please enter the address where help is needed');
  const locality = body.locality || req.user.locality;
  need(locality, 'Please choose your locality');

  const { fields, slots } = svc.normalizeFields(body);
  svc.assertNotInPast(slots);
  svc.assertWithinAvailability(helperId, slots);
  svc.assertNoConflict(helperId, slots);

  const dup = db.prepare("SELECT * FROM bookings WHERE customer_id = ? AND helper_id = ? AND status IN ('REQUESTED','COUNTERED')").all(req.user.id, helperId);
  for (const d of dup) {
    const dslots = svc.normalizeFields(svc.effectiveFields(d)).slots;
    need(!svc.slotsOverlap(slots, dslots), 'You already have a pending request with this helper for overlapping times', 409);
  }

  const exp = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const r = db
    .prepare(
      `INSERT INTO bookings (customer_id, helper_id, service, type, start_date, end_date, dows, start_min, duration_min,
        locality, address, notes, rate, status, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'REQUESTED',?)`
    )
    .run(req.user.id, helperId, body.service, fields.type, fields.start_date, fields.end_date, JSON.stringify(fields.dows),
      fields.start_min, fields.duration_min, locality, address, String(body.notes || '').slice(0, 300), row.rate_per_visit, exp);
  const id = r.lastInsertRowid;
  notify(helperId, {
    type: 'booking_request', title: `New ${body.service} request`,
    body: `${req.user.name} (${locality}) - ${fields.type === 'recurring' ? `${slots.length} visits from ${fields.start_date}` : fields.start_date} at ${fmtMin(fields.start_min)}`,
    link: `/bookings/${id}`,
  });
  refresh([helperId, req.user.id]);
  res.status(201).json({ booking: decorate(loadBooking(id), req.user) });
});

// ---------------- Helper decisions ----------------------------------------------------------------
router.post('/bookings/:id/accept', authRequired, roleRequired('helper'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(b.status === 'REQUESTED', `This request is ${b.status.toLowerCase()} and can no longer be accepted`, 409);
  const result = db.transaction(() => svc.acceptBooking(b.id))();
  notify(b.customer_id, {
    type: 'booking_accepted', title: 'Request accepted',
    body: `${req.user.name} accepted your ${b.service} request.`, link: `/bookings/${b.id}`,
  });
  for (const d of result.declined) {
    notify(d.customer_id, {
      type: 'booking_declined', title: 'Request declined',
      body: `${req.user.name} is no longer available at that time.`, link: `/bookings/${d.id}`,
    });
  }
  recomputeTrust(req.user.id);
  refresh([b.customer_id, req.user.id, ...result.declined.map((d) => d.customer_id)]);
  res.json({ booking: decorate(loadBooking(b.id), req.user), auto_declined: result.declined.map((d) => d.id) });
});

router.post('/bookings/:id/decline', authRequired, roleRequired('helper'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(b.status === 'REQUESTED', `This request is ${b.status.toLowerCase()}`, 409);
  const reason = String(req.body?.reason || 'Not available').slice(0, 200);
  db.prepare("UPDATE bookings SET status = 'DECLINED', decline_reason = ?, responded_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(reason, b.id);
  notify(b.customer_id, { type: 'booking_declined', title: 'Request declined', body: `${req.user.name}: ${reason}`, link: `/bookings/${b.id}` });
  recomputeTrust(req.user.id);
  refresh([b.customer_id, req.user.id]);
  res.json({ booking: decorate(loadBooking(b.id), req.user) });
});

router.post('/bookings/:id/counter', authRequired, roleRequired('helper'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(b.status === 'REQUESTED', `This request is ${b.status.toLowerCase()}`, 409);
  const cur = svc.effectiveFields(b);
  const body = req.body || {};
  const merged = { ...cur };
  for (const k of ['start_date', 'end_date', 'dows', 'start_min', 'duration_min']) if (body[k] !== undefined) merged[k] = body[k];
  if (b.type === 'one_time') merged.end_date = merged.start_date;
  const { fields, slots } = svc.normalizeFields(merged);
  svc.assertNotInPast(slots);
  svc.assertNoConflict(b.helper_id, slots, b.id);
  const changed = JSON.stringify(fields) !== JSON.stringify({ ...cur, dows: cur.dows });
  need(changed, 'Counter-offer must change the date, time or days');
  db.prepare("UPDATE bookings SET status = 'COUNTERED', counter_json = ?, responded_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(fields), b.id);
  bumpExpiry(b.id);
  notify(b.customer_id, {
    type: 'booking_countered', title: 'Counter-offer received',
    body: `${req.user.name} suggests ${fields.start_date} at ${fmtMin(fields.start_min)}${fields.type === 'recurring' ? ` (${slots.length} visits)` : ''}.`,
    link: `/bookings/${b.id}`,
  });
  recomputeTrust(req.user.id);
  refresh([b.customer_id, req.user.id]);
  res.json({ booking: decorate(loadBooking(b.id), req.user) });
});

// ---------------- Customer responds to counter ---------------------------------------------------
router.post('/bookings/:id/accept-counter', authRequired, roleRequired('customer'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(b.status === 'COUNTERED', 'There is no counter-offer to accept', 409);
  const { slots } = svc.normalizeFields(svc.effectiveFields(b));
  svc.assertNotInPast(slots);
  const result = db.transaction(() => svc.acceptBooking(b.id))();
  notify(b.helper_id, { type: 'booking_accepted', title: 'Counter-offer accepted', body: `${req.user.name} accepted your suggested time.`, link: `/bookings/${b.id}` });
  for (const d of result.declined) {
    notify(d.customer_id, { type: 'booking_declined', title: 'Request declined', body: 'The helper is no longer available at that time.', link: `/bookings/${d.id}` });
  }
  recomputeTrust(b.helper_id);
  refresh([b.customer_id, b.helper_id, ...result.declined.map((d) => d.customer_id)]);
  res.json({ booking: decorate(loadBooking(b.id), req.user) });
});

router.post('/bookings/:id/decline-counter', authRequired, roleRequired('customer'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(b.status === 'COUNTERED', 'There is no counter-offer to decline', 409);
  db.prepare("UPDATE bookings SET status = 'DECLINED', decline_reason = 'Counter-offer declined by customer', counter_json = NULL, updated_at = datetime('now') WHERE id = ?").run(b.id);
  notify(b.helper_id, { type: 'booking_declined', title: 'Counter-offer declined', body: `${req.user.name} declined your suggested time.`, link: `/bookings/${b.id}` });
  refresh([b.customer_id, b.helper_id]);
  res.json({ booking: decorate(loadBooking(b.id), req.user) });
});

// ---------------- Cancel ------------------------------------------------------------------------------------
router.post('/bookings/:id/cancel', authRequired, (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  const role = roleIn(b, req.user);
  const reason = String(req.body?.reason || '').slice(0, 200);
  if (b.status === 'REQUESTED' || b.status === 'COUNTERED') {
    need(role === 'customer', 'Helpers should decline pending requests instead', 403);
  } else {
    need(b.status === 'ACCEPTED' || b.status === 'ACTIVE', `A ${b.status.toLowerCase()} booking cannot be cancelled`, 409);
  }
  db.transaction(() => {
    db.prepare("UPDATE bookings SET status = 'CANCELLED', cancelled_by = ?, decline_reason = ?, counter_json = NULL, updated_at = datetime('now') WHERE id = ?").run(role, reason || null, b.id);
    db.prepare("UPDATE visits SET status = 'cancelled' WHERE booking_id = ? AND status = 'scheduled' AND date >= ?").run(b.id, todayStr());
  })();
  const other = role === 'customer' ? b.helper_id : b.customer_id;
  notify(other, { type: 'booking_cancelled', title: 'Booking cancelled', body: `${req.user.name} cancelled the ${b.service} booking.${reason ? ` Reason: ${reason}` : ''}`, link: `/bookings/${b.id}` });
  recomputeTrust(b.helper_id);
  refresh([b.customer_id, b.helper_id]);
  res.json({ booking: decorate(loadBooking(b.id), req.user) });
});

// ---------------- Visits: attendance ------------------------------------------------------------------------------
function loadVisit(id, user) {
  const v = db.prepare('SELECT * FROM visits WHERE id = ?').get(Number(id));
  need(v && (v.customer_id === user.id || v.helper_id === user.id), 'Visit not found', 404);
  return v;
}

router.post('/visits/:id/mark', authRequired, (req, res) => {
  const v = loadVisit(req.params.id, req.user);
  const b = loadBooking(v.booking_id);
  const status = req.body?.status;
  need(['present', 'absent', 'leave', 'scheduled'].includes(status), 'status must be present, absent, leave or scheduled');
  need(['ACCEPTED', 'ACTIVE', 'COMPLETED'].includes(b.status), 'This booking is not running', 409);
  need(v.status !== 'cancelled', 'This visit was cancelled', 409);
  if (status === 'present' || status === 'absent') {
    const started = v.date < todayStr() || (v.date === todayStr() && v.start_min <= nowMin());
    need(started, 'You can mark attendance only after the visit has started');
  }
  const role = roleIn(b, req.user);
  if (status === 'scheduled') {
    db.prepare("UPDATE visits SET status = 'scheduled', marked_by = NULL, marked_at = NULL, confirm_state = 0, note = NULL WHERE id = ?").run(v.id);
  } else {
    db.prepare("UPDATE visits SET status = ?, marked_by = ?, marked_at = datetime('now'), confirm_state = 0, note = ? WHERE id = ?")
      .run(status, role, String(req.body?.note || '').slice(0, 200) || null, v.id);
    const other = role === 'customer' ? v.helper_id : v.customer_id;
    notify(other, {
      type: 'attendance', title: `Visit on ${v.date} marked ${status}`,
      body: `${req.user.name} marked the ${b.service} visit as ${status}. Please confirm or dispute.`, link: `/bookings/${b.id}`,
    });
  }
  recomputeTrust(v.helper_id);
  refresh([v.customer_id, v.helper_id]);
  res.json({ visit: pubVisit(db.prepare('SELECT * FROM visits WHERE id = ?').get(v.id)), statement: svc.statement(b.id, monthOf(v.date)) });
});

router.post('/visits/:id/confirm', authRequired, (req, res) => {
  const v = loadVisit(req.params.id, req.user);
  const b = loadBooking(v.booking_id);
  need(v.marked_by, 'This visit has not been marked yet', 409);
  const role = roleIn(b, req.user);
  need(v.marked_by !== role, 'The other person must confirm this entry', 403);
  const ok = req.body?.confirm !== false;
  db.prepare('UPDATE visits SET confirm_state = ? WHERE id = ?').run(ok ? 1 : -1, v.id);
  const other = role === 'customer' ? v.helper_id : v.customer_id;
  notify(other, {
    type: 'attendance', title: ok ? 'Attendance confirmed' : 'Attendance disputed',
    body: `${req.user.name} ${ok ? 'confirmed' : 'disputed'} the visit on ${v.date}.`, link: `/bookings/${b.id}`,
  });
  recomputeTrust(v.helper_id);
  refresh([v.customer_id, v.helper_id]);
  res.json({ visit: pubVisit(db.prepare('SELECT * FROM visits WHERE id = ?').get(v.id)), statement: svc.statement(b.id, monthOf(v.date)) });
});

// ---------------- Arrival code: customer shows a 4-digit code, helper types it, visit is marked present -----------------------
function codeVisit(req) {
  const v = loadVisit(req.params.id, req.user);
  const b = loadBooking(v.booking_id);
  need(['ACCEPTED', 'ACTIVE'].includes(b.status), 'This booking is not running', 409);
  need(v.status === 'scheduled' || v.status === 'present', 'This visit is not open', 409);
  need(v.date === todayStr(), 'The arrival code works only on the day of the visit', 409);
  return { v, b };
}
router.get('/visits/:id/arrival-code', authRequired, roleRequired('customer'), (req, res) => {
  const { v } = codeVisit(req);
  need(v.customer_id === req.user.id, 'Visit not found', 404);
  let code = v.arrival_code;
  if (!code) {
    code = String(crypto.randomInt(1000, 10000));
    db.prepare('UPDATE visits SET arrival_code = ? WHERE id = ?').run(code, v.id);
  }
  res.json({ code, used: v.status === 'present' });
});
router.post('/visits/:id/arrive', authRequired, roleRequired('helper'), (req, res) => {
  const { v, b } = codeVisit(req);
  need(v.helper_id === req.user.id, 'Visit not found', 404);
  need(v.status === 'scheduled', 'Attendance is already recorded for this visit', 409);
  need(v.arrival_code, 'Ask the customer to open their arrival code first', 409);
  need(v.arrival_tries < 5, 'Too many wrong codes. Ask the customer to mark attendance instead.', 429);
  const given = String((req.body || {}).code || '').trim();
  if (given !== v.arrival_code) {
    db.prepare('UPDATE visits SET arrival_tries = arrival_tries + 1 WHERE id = ?').run(v.id);
    need(false, 'That code is not correct');
  }
  db.prepare("UPDATE visits SET status = 'present', marked_by = 'helper', marked_at = datetime('now'), confirm_state = 1, note = 'Arrival code verified' WHERE id = ?").run(v.id);
  notify(v.customer_id, { type: 'attendance', title: 'Arrival confirmed', body: `${req.user.name} entered your arrival code. The ${b.service} visit is marked present.`, link: `/bookings/${b.id}` });
  recomputeTrust(v.helper_id);
  refresh([v.customer_id, v.helper_id]);
  res.json({ visit: pubVisit(db.prepare('SELECT * FROM visits WHERE id = ?').get(v.id)), statement: svc.statement(b.id, monthOf(v.date)) });
});

// ---------------- Live visit status (helper, same day) ------------------------------------------------------------------
const LIVE = {
  on_the_way: { title: 'is on the way', rank: 1 },
  arrived: { title: 'has arrived', rank: 2 },
  working: { title: 'has started work', rank: 3 },
  done: { title: 'has finished the work', rank: 4 },
};
router.post('/visits/:id/live', authRequired, roleRequired('helper'), (req, res) => {
  const v = loadVisit(req.params.id, req.user);
  const b = loadBooking(v.booking_id);
  const state = req.body?.state;
  need(LIVE[state], 'state must be on_the_way, arrived, working or done');
  need(['ACCEPTED', 'ACTIVE'].includes(b.status), 'This booking is not running', 409);
  need(v.status === 'scheduled' || v.status === 'present', 'This visit is not open', 409);
  need(v.date === todayStr(), 'You can share live status only on the day of the visit', 409);
  need(!v.live || LIVE[state].rank > LIVE[v.live].rank, 'That step is already done', 409);
  db.prepare("UPDATE visits SET live = ?, live_at = datetime('now') WHERE id = ?").run(state, v.id);
  notify(v.customer_id, {
    type: 'live', title: `${req.user.name.split(' ')[0]} ${LIVE[state].title}`,
    body: `${b.service} visit at ${fmtMin(v.start_min)}.`, link: `/bookings/${b.id}`,
  });
  refresh([v.customer_id, v.helper_id]);
  res.json({ visit: pubVisit(db.prepare('SELECT * FROM visits WHERE id = ?').get(v.id)) });
});

// ---------------- Share a booking with family (read-only public link) -----------------------------------------------------------
router.post('/bookings/:id/share', authRequired, roleRequired('customer'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  need(['ACCEPTED', 'ACTIVE'].includes(b.status), 'You can share a booking once it is accepted', 409);
  const token = b.share_token || crypto.randomBytes(12).toString('hex');
  if (!b.share_token) db.prepare('UPDATE bookings SET share_token = ? WHERE id = ?').run(token, b.id);
  res.json({ token });
});
router.delete('/bookings/:id/share', authRequired, roleRequired('customer'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  db.prepare('UPDATE bookings SET share_token = NULL WHERE id = ?').run(b.id);
  res.json({ ok: true });
});
router.get('/share/:token', (req, res) => {
  const token = String(req.params.token || '');
  need(/^[a-f0-9]{24}$/.test(token), 'This link is not valid', 404);
  const b = db.prepare('SELECT * FROM bookings WHERE share_token = ?').get(token);
  need(b && ['ACCEPTED', 'ACTIVE', 'COMPLETED'].includes(b.status), 'This link is not valid any more', 404);
  const h = db.prepare('SELECT u.name, hp.trust_score, hp.rating_avg FROM users u JOIN helper_profiles hp ON hp.user_id = u.id WHERE u.id = ?').get(b.helper_id);
  const c = db.prepare('SELECT name FROM users WHERE id = ?').get(b.customer_id);
  const visits = db.prepare("SELECT date, start_min, end_min, status, live FROM visits WHERE booking_id = ? AND status != 'cancelled' AND date >= ? ORDER BY date, start_min LIMIT 5").all(b.id, addDays(todayStr(), -1));
  res.set('Cache-Control', 'no-store');
  res.json({
    service: b.service, locality: b.locality, status: b.status, customer_first: c.name.split(' ')[0],
    helper: { name: h.name, trust_score: Math.round(h.trust_score), rating_avg: h.rating_avg },
    today: todayStr(), visits,
  });
});

// ---------------- Payments (recorded, no gateway) -----------------------------------------------------------------------
router.post('/bookings/:id/payments', authRequired, roleRequired('customer'), (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  const c = counts(b.id);
  need(['ACCEPTED', 'ACTIVE', 'COMPLETED'].includes(b.status) || (b.status === 'CANCELLED' && c.present > 0), 'Payments can be recorded only for running or finished bookings', 409);
  const { type, method } = req.body || {};
  const amount = Number(req.body?.amount);
  need(type === 'salary' || type === 'advance', 'type must be salary or advance');
  need(method === 'cash' || method === 'upi', 'method must be cash or upi');
  need(Number.isInteger(amount) && amount > 0 && amount <= 500000, 'Enter a valid amount');
  const period = type === 'advance' ? svc.currentPeriod() : req.body?.period || svc.currentPeriod();
  need(/^\d{4}-\d{2}$/.test(period), 'period must be YYYY-MM');
  if (type === 'salary') {
    const st = svc.statement(b.id, period);
    need(amount <= Math.max(0, st.due), `Amount exceeds what is due for ${period} (Rs ${Math.max(0, st.due)}). Record extra money as an advance instead.`, 422);
  }
  const r = db.prepare('INSERT INTO payments (booking_id, type, period, amount, method, note) VALUES (?,?,?,?,?,?)')
    .run(b.id, type, period, amount, method, String(req.body?.note || '').slice(0, 200) || null);
  notify(b.helper_id, {
    type: 'payment', title: `${type === 'advance' ? 'Advance' : 'Payment'} of Rs ${amount} recorded`,
    body: `${req.user.name} paid by ${method}. Please confirm you received it.`, link: `/bookings/${b.id}`,
  });
  refresh([b.customer_id, b.helper_id]);
  res.status(201).json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(r.lastInsertRowid), statement: svc.statement(b.id, period) });
});

router.post('/payments/:id/confirm', authRequired, roleRequired('helper'), (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(req.params.id));
  need(p, 'Payment not found', 404);
  const b = loadForUser(p.booking_id, req.user);
  need(b.helper_id === req.user.id, 'Payment not found', 404);
  const ok = req.body?.confirm !== false;
  db.prepare("UPDATE payments SET status = ?, confirmed_at = datetime('now') WHERE id = ?").run(ok ? 'confirmed' : 'disputed', p.id);
  notify(b.customer_id, {
    type: 'payment', title: ok ? 'Payment confirmed' : 'Payment disputed',
    body: `${req.user.name} ${ok ? 'confirmed receiving' : 'disputed'} Rs ${p.amount}.`, link: `/bookings/${b.id}`,
  });
  refresh([b.customer_id, b.helper_id]);
  res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(p.id), statement: svc.statement(b.id, p.period) });
});

const REVIEW_TAGS = ['On time', 'Clean work', 'Polite', 'Trustworthy', 'Hard working', 'Flexible', 'Respectful', 'Pays on time', 'Clear instructions', 'Friendly'];
// ---------------- Reviews ------------------------------------------------------------------------------------------------
router.post('/bookings/:id/review', authRequired, (req, res) => {
  const b = loadForUser(req.params.id, req.user);
  const c = counts(b.id);
  need(canReview(b, req.user, c), hasReviewed(b.id, req.user.id) ? 'You already reviewed this booking' : 'You can review after the work is done', 409);
  const rating = Number(req.body?.rating);
  need(Number.isInteger(rating) && rating >= 1 && rating <= 5, 'Rating must be 1 to 5');
  const reviewee = roleIn(b, req.user) === 'customer' ? b.helper_id : b.customer_id;
  const tags = (Array.isArray(req.body?.tags) ? req.body.tags : []).filter((t, i, a) => REVIEW_TAGS.includes(t) && a.indexOf(t) === i).slice(0, 4);
  db.prepare('INSERT INTO reviews (booking_id, reviewer_id, reviewee_id, rating, comment, tags) VALUES (?,?,?,?,?,?)')
    .run(b.id, req.user.id, reviewee, rating, String(req.body?.comment || '').slice(0, 400), JSON.stringify(tags));
  if (reviewee === b.helper_id) recomputeTrust(b.helper_id);
  notify(reviewee, { type: 'review', title: `New ${rating}-star review`, body: `${req.user.name} reviewed the ${b.service} booking.`, link: `/bookings/${b.id}` });
  refresh([b.customer_id, b.helper_id]);
  res.status(201).json({ ok: true });
});

// ---------------- Schedule & ledger (dashboards) ---------------------------------------------------------------------------------
// ---------------- In-app chat (only after the helper accepts) ----------------------------------------------------
const lastChatPing = new Map();
function chatBooking(req) {
  const b = loadForUser(req.params.id, req.user);
  return b;
}
router.get('/bookings/:id/messages', authRequired, (req, res) => {
  const b = chatBooking(req);
  const after = Number(req.query.after) || 0;
  const rows = db.prepare('SELECT id, sender_id, body, created_at FROM messages WHERE booking_id = ? AND id > ? ORDER BY id LIMIT 200').all(b.id, after);
  const open = CONTACT_VISIBLE.has(b.status) && b.status !== 'COMPLETED' ;
  res.json({ messages: rows, can_send: open });
});
router.post('/bookings/:id/messages', authRequired, (req, res) => {
  const b = chatBooking(req);
  need(b.status === 'ACCEPTED' || b.status === 'ACTIVE', 'Chat is available while a booking is accepted or active');
  const body = String((req.body || {}).body || '').trim();
  need(body.length >= 1 && body.length <= 500, 'Message must be 1 to 500 characters');
  const other = req.user.id === b.customer_id ? b.helper_id : b.customer_id;
  need(!db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(req.user.id, other, other, req.user.id), 'You cannot message this user');
  const recent = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE sender_id = ? AND created_at > datetime('now','-1 minute')").get(req.user.id).n;
  need(recent < 20, 'You are sending messages too fast. Please wait a moment.', 429);
  const r = db.prepare('INSERT INTO messages (booking_id, sender_id, body) VALUES (?, ?, ?)').run(b.id, req.user.id, body);
  const key = `${b.id}:${req.user.id}`;
  if (Date.now() - (lastChatPing.get(key) || 0) > 120000) {
    lastChatPing.set(key, Date.now());
    notify(other, { type: 'message', title: `New message from ${req.user.name}`, body: body.slice(0, 80), link: `/bookings/${b.id}` });
  }
  refresh([b.customer_id, b.helper_id]);
  res.status(201).json({ message: db.prepare('SELECT id, sender_id, body, created_at FROM messages WHERE id = ?').get(r.lastInsertRowid) });
});

router.get('/schedule', authRequired, (req, res) => {
  const from = req.query.from && isValidDate(req.query.from) ? req.query.from : todayStr();
  const to = req.query.to && isValidDate(req.query.to) ? req.query.to : addDays(from, 6);
  const col = req.user.role === 'customer' ? 'v.customer_id' : 'v.helper_id';
  const other = req.user.role === 'customer' ? 'v.helper_id' : 'v.customer_id';
  const rows = db
    .prepare(
      `SELECT v.*, b.service, b.status AS booking_status, b.locality, ou.name AS other_name
       FROM visits v JOIN bookings b ON b.id = v.booking_id JOIN users ou ON ou.id = ${other}
       WHERE ${col} = ? AND v.date BETWEEN ? AND ? AND v.status != 'cancelled' ORDER BY v.date, v.start_min`
    )
    .all(req.user.id, from, to);
  res.json({ from, to, visits: rows.map(pubVisit) });
});

router.get('/ledger', authRequired, (req, res) => {
  const period = req.query.period || svc.currentPeriod();
  need(/^\d{4}-\d{2}$/.test(period), 'period must be YYYY-MM');
  const col = req.user.role === 'customer' ? 'customer_id' : 'helper_id';
  const rows = db
    .prepare(`SELECT * FROM bookings WHERE ${col} = ? AND status IN ('ACCEPTED','ACTIVE','COMPLETED','CANCELLED') ORDER BY id DESC`)
    .all(req.user.id);
  const items = [];
  const totals = { earned: 0, advances: 0, paid: 0, due: 0 };
  for (const b of rows) {
    const st = svc.statement(b.id, period);
    if (!st.present && !st.advances && !st.salaryPaid && !st.scheduled) continue;
    const other = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.role === 'customer' ? b.helper_id : b.customer_id);
    items.push({ booking_id: b.id, service: b.service, other_name: other.name, ...st });
    totals.earned += st.earned; totals.advances += st.advances; totals.paid += st.salaryPaid; totals.due += st.due;
  }
  res.json({ period, items, totals });
});

router.get('/earnings', authRequired, (req, res) => {
  const n = Math.min(12, Math.max(2, Number(req.query.months) || 6));
  const col = req.user.role === 'customer' ? 'customer_id' : 'helper_id';
  const rows = db.prepare(`SELECT id FROM bookings WHERE ${col} = ? AND status IN ('ACCEPTED','ACTIVE','COMPLETED','CANCELLED')`).all(req.user.id);
  const [y, m] = svc.currentPeriod().split('-').map(Number);
  const months = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    let amount = 0;
    for (const r of rows) amount += svc.statement(r.id, period).earned || 0;
    months.push({ period, amount });
  }
  res.json({ months });
});

module.exports = { router };
