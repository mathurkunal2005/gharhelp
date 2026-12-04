// Background jobs: expire unanswered requests, activate/complete bookings, visit reminders.
const cron = require('node-cron');
const db = require('./db');
const { todayStr, addDays } = require('./util');
const { notify, refresh } = require('./notify');
const { recomputeTrust } = require('./trust');
const svc = require('./bookingService');

function runJobs() {
  const changed = { expired: 0, activated: 0, completed: 0, reminded: 0 };
  const today = todayStr();

  // 1. Unanswered requests / counter-offers expire after 24h.
  const nowIso = new Date().toISOString();
  const stale = db.prepare("SELECT * FROM bookings WHERE status IN ('REQUESTED','COUNTERED') AND expires_at IS NOT NULL AND expires_at < ?").all(nowIso);
  for (const b of stale) {
    db.prepare("UPDATE bookings SET status = 'EXPIRED', counter_json = NULL, updated_at = datetime('now') WHERE id = ?").run(b.id);
    notify(b.customer_id, { type: 'booking_expired', title: 'Request expired', body: `Your ${b.service} request got no response in 24 hours.`, link: `/bookings/${b.id}` });
    if (b.status === 'REQUESTED') {
      notify(b.helper_id, { type: 'booking_expired', title: 'You missed a request', body: 'Respond within 24 hours to keep your response rate high.', link: `/bookings/${b.id}` });
      recomputeTrust(b.helper_id);
    }
    refresh([b.customer_id, b.helper_id]);
    changed.expired++;
  }

  // 2. Accepted bookings start.
  const act = db.prepare("UPDATE bookings SET status = 'ACTIVE', updated_at = datetime('now') WHERE status = 'ACCEPTED' AND start_date <= ?").run(today);
  changed.activated = act.changes;

  // 3. Finished bookings complete (ask for reviews).
  const done = db.prepare("SELECT * FROM bookings WHERE status = 'ACTIVE' AND end_date < ?").all(today);
  for (const b of done) {
    db.prepare("UPDATE bookings SET status = 'COMPLETED', updated_at = datetime('now') WHERE id = ?").run(b.id);
    for (const uid of [b.customer_id, b.helper_id]) {
      notify(uid, { type: 'booking_completed', title: 'Booking completed', body: 'Please rate your experience and settle the payment.', link: `/bookings/${b.id}` });
    }
    recomputeTrust(b.helper_id);
    refresh([b.customer_id, b.helper_id]);
    changed.completed++;
  }

  // 4. Reminders for tomorrow's visits.
  const tomorrow = addDays(today, 1);
  const vs = db
    .prepare(
      `SELECT v.*, b.service FROM visits v JOIN bookings b ON b.id = v.booking_id
       WHERE v.date = ? AND v.status = 'scheduled' AND v.reminded = 0 AND b.status IN ('ACCEPTED','ACTIVE')`
    )
    .all(tomorrow);
  for (const v of vs) {
    const hh = String(Math.floor(v.start_min / 60)).padStart(2, '0');
    const mm = String(v.start_min % 60).padStart(2, '0');
    for (const uid of [v.customer_id, v.helper_id]) {
      notify(uid, { type: 'reminder', title: `Tomorrow: ${v.service} visit at ${hh}:${mm}`, body: 'Mark leave in advance if the visit will not happen.', link: `/bookings/${v.booking_id}` });
    }
    db.prepare('UPDATE visits SET reminded = 1 WHERE id = ?').run(v.id);
    changed.reminded++;
  }

  // 5. Salary-due reminders on the 1st and 5th for last month's unpaid balance.
  changed.dueReminded = 0;
  const dom = today.slice(8);
  if (dom === '01' || dom === '05') {
    const prev = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
    const bs = db.prepare("SELECT * FROM bookings WHERE status IN ('ACTIVE','COMPLETED') AND start_date <= ?").all(prev + '-31');
    for (const b of bs) {
      const st = svc.statement(b.id, prev);
      if (st.due <= 0) continue;
      const r = db.prepare('INSERT OR IGNORE INTO due_reminders (booking_id, period, day) VALUES (?,?,?)').run(b.id, prev, today);
      if (!r.changes) continue;
      notify(b.customer_id, { type: 'salary_due', title: `Payment due for ${prev}`, body: `Rs ${st.due} is still due for your ${b.service} helper. Record it once paid.`, link: `/bookings/${b.id}` });
      notify(b.helper_id, { type: 'salary_due', title: `Payment pending for ${prev}`, body: `Rs ${st.due} is due from the customer for ${b.service}.`, link: `/bookings/${b.id}` });
      changed.dueReminded++;
    }
  }
  return changed;
}

function startJobs() {
  try {
    runJobs();
  } catch (e) {
    console.error('[jobs] startup run failed:', e);
  }
  return cron.schedule('* * * * *', () => {
    try {
      runJobs();
    } catch (e) {
      console.error('[jobs] failed:', e);
    }
  });
}

module.exports = { runJobs, startJobs };
