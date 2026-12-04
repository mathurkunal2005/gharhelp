// Core booking logic: validation, availability, conflict detection, accept, statements.
const db = require('./db');
const {
  HttpError, need, slotsFor, isValidDate, todayStr, nowMin, daysBetween, dowOf, fmtMin, monthOf,
} = require('./util');

const MAX_SPAN_DAYS = 366;

function normalizeFields(input) {
  const type = input.type;
  need(type === 'one_time' || type === 'recurring', 'type must be one_time or recurring');
  need(isValidDate(input.start_date), 'start_date must be YYYY-MM-DD');
  const start_min = Number(input.start_min);
  const duration_min = Number(input.duration_min);
  need(Number.isInteger(start_min) && start_min >= 0 && start_min < 1440, 'Invalid start time');
  need(Number.isInteger(duration_min) && duration_min >= 30 && duration_min <= 720, 'Duration must be 30 to 720 minutes');
  need(start_min + duration_min <= 1440, 'Visit must finish before midnight');

  let end_date = input.start_date;
  let dows = [];
  if (type === 'recurring') {
    need(isValidDate(input.end_date), 'end_date must be YYYY-MM-DD for recurring bookings');
    end_date = input.end_date;
    need(end_date >= input.start_date, 'end_date must be on or after start_date');
    need(daysBetween(input.start_date, end_date) <= MAX_SPAN_DAYS, `Recurring bookings can span at most ${MAX_SPAN_DAYS} days`);
    dows = Array.isArray(input.dows) ? [...new Set(input.dows.map(Number))].sort((a, b) => a - b) : [];
    need(dows.length > 0 && dows.every((d) => Number.isInteger(d) && d >= 0 && d <= 6), 'Pick at least one weekday');
  }
  const fields = { type, start_date: input.start_date, end_date, dows, start_min, duration_min };
  const slots = slotsFor(fields);
  need(slots.length > 0, 'No visits fall within those dates and weekdays');
  return { fields, slots };
}

function assertNotInPast(slots) {
  const first = slots[0];
  const today = todayStr();
  need(first.date >= today, 'Start date cannot be in the past');
  need(!(first.date === today && first.start_min <= nowMin()), 'That start time has already passed today');
}

function assertWithinAvailability(helperId, slots) {
  const rows = db.prepare('SELECT dow, start_min, end_min FROM availability WHERE helper_id = ?').all(helperId);
  need(rows.length > 0, 'This helper has not set availability yet', 422);
  const off = new Set(db.prepare('SELECT date FROM helper_leaves WHERE helper_id = ?').all(helperId).map((r) => r.date));
  for (const s of slots) {
    if (off.has(s.date)) throw new HttpError(422, `Helper has marked ${s.date} as a day off`);
    const d = dowOf(s.date);
    const ok = rows.some((r) => r.dow === d && r.start_min <= s.start_min && r.end_min >= s.end_min);
    if (!ok) {
      throw new HttpError(
        422,
        `Helper is not available on ${s.date} (${DAY_NAMES[d]}) at ${fmtMin(s.start_min)}-${fmtMin(s.end_min)}`
      );
    }
  }
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Returns the first slot that clashes with an already-accepted visit, or null.
function findConflict(helperId, slots, excludeBookingId = null) {
  if (!slots.length) return null;
  const from = slots[0].date;
  const to = slots[slots.length - 1].date;
  const rows = db
    .prepare(
      `SELECT date, start_min, end_min FROM visits
       WHERE helper_id = ? AND status != 'cancelled' AND date BETWEEN ? AND ?
         AND (? IS NULL OR booking_id != ?)`
    )
    .all(helperId, from, to, excludeBookingId, excludeBookingId);
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  for (const s of slots) {
    const list = byDate.get(s.date);
    if (list && list.some((r) => r.start_min < s.end_min && r.end_min > s.start_min)) return s;
  }
  return null;
}

function assertNoConflict(helperId, slots, excludeBookingId = null) {
  const c = findConflict(helperId, slots, excludeBookingId);
  if (c) {
    throw new HttpError(
      409,
      `Helper is already booked on ${c.date} at ${fmtMin(c.start_min)}-${fmtMin(c.end_min)}`,
      { conflict: c }
    );
  }
}

function slotsOverlap(a, b) {
  const map = new Map();
  for (const s of a) {
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  }
  return b.some((s) => (map.get(s.date) || []).some((x) => x.start_min < s.end_min && x.end_min > s.start_min));
}

// A booking's "proposed" fields (the counter-offer, if one is pending).
function effectiveFields(b) {
  const base = {
    type: b.type, start_date: b.start_date, end_date: b.end_date,
    dows: JSON.parse(b.dows || '[]'), start_min: b.start_min, duration_min: b.duration_min,
  };
  if (b.status === 'COUNTERED' && b.counter_json) return { ...base, ...JSON.parse(b.counter_json) };
  return base;
}

// Accept a booking. MUST run inside a transaction (callers wrap with db.transaction).
// Returns the bookings that were auto-declined because they overlap the newly accepted slots.
function acceptBooking(bookingId, fieldsOverride = null) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  need(b, 'Booking not found', 404);
  need(b.status === 'REQUESTED' || b.status === 'COUNTERED', `Booking is ${b.status}, cannot be accepted`, 409);

  const f = fieldsOverride || effectiveFields(b);
  const { fields, slots } = normalizeFields(f);
  assertNoConflict(b.helper_id, slots, bookingId);

  const today = todayStr();
  const status = fields.start_date <= today ? 'ACTIVE' : 'ACCEPTED';
  db.prepare(
    `UPDATE bookings SET status = ?, type = ?, start_date = ?, end_date = ?, dows = ?, start_min = ?, duration_min = ?,
       counter_json = NULL, responded_at = COALESCE(responded_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`
  ).run(status, fields.type, fields.start_date, fields.end_date, JSON.stringify(fields.dows), fields.start_min, fields.duration_min, bookingId);

  const ins = db.prepare(
    'INSERT INTO visits (booking_id, helper_id, customer_id, date, start_min, end_min) VALUES (?,?,?,?,?,?)'
  );
  for (const s of slots) ins.run(bookingId, b.helper_id, b.customer_id, s.date, s.start_min, s.end_min);

  // Auto-decline other pending requests for this helper that now clash.
  const pending = db
    .prepare("SELECT * FROM bookings WHERE helper_id = ? AND id != ? AND status IN ('REQUESTED','COUNTERED')")
    .all(b.helper_id, bookingId);
  const declined = [];
  for (const p of pending) {
    let pslots;
    try {
      pslots = normalizeFields(effectiveFields(p)).slots;
    } catch {
      continue;
    }
    if (slotsOverlap(slots, pslots)) {
      db.prepare(
        "UPDATE bookings SET status = 'DECLINED', decline_reason = ?, counter_json = NULL, updated_at = datetime('now') WHERE id = ?"
      ).run('Helper accepted another booking for the same time', p.id);
      declined.push(p);
    }
  }
  return { status, declined, slots };
}

// ---- Payments statement for one month -------------------------------------------------
function statement(bookingId, period) {
  const b = db.prepare('SELECT rate FROM bookings WHERE id = ?').get(bookingId);
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status='present' AND confirm_state != -1 THEN 1 ELSE 0 END) AS present,
         SUM(CASE WHEN status='present' AND confirm_state = -1 THEN 1 ELSE 0 END) AS disputed,
         SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END) AS absent,
         SUM(CASE WHEN status='leave' THEN 1 ELSE 0 END) AS leave,
         SUM(CASE WHEN status='scheduled' THEN 1 ELSE 0 END) AS scheduled
       FROM visits WHERE booking_id = ? AND substr(date,1,7) = ?`
    )
    .get(bookingId, period);
  const sum = (type) =>
    db
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE booking_id = ? AND period = ? AND type = ? AND status != 'disputed'")
      .get(bookingId, period, type).s;
  const present = counts.present || 0;
  const earned = present * b.rate;
  const advances = sum('advance');
  const salaryPaid = sum('salary');
  return {
    period,
    rate: b.rate,
    present,
    disputed: counts.disputed || 0,
    absent: counts.absent || 0,
    leave: counts.leave || 0,
    scheduled: counts.scheduled || 0,
    earned,
    advances,
    salaryPaid,
    due: earned - advances - salaryPaid,
  };
}

function currentPeriod() {
  return monthOf(todayStr());
}

module.exports = {
  normalizeFields, assertNotInPast, assertWithinAvailability, assertNoConflict, findConflict,
  effectiveFields, acceptBooking, statement, currentPeriod, slotsOverlap, DAY_NAMES,
};
