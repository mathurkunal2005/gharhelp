// Trust score (0-100) for helpers.
//
//   score = 100 * ( 0.50 * rating/5
//                 + 0.20 * completion
//                 + 0.20 * response
//                 + 0.10 * attendance )  -  complaint_penalty
//
// Every component is "smoothed" with a prior (Bayesian-style) so a brand-new helper
// is neither 0 nor 100 and a single review cannot swing the score wildly.
const db = require('./db');

const PRIOR = { rating: 3.5, ratingWeight: 3, ratio: 0.8, ratioWeight: 4 };
const SUSPEND_AT_REPORTERS = 3;
const PENALTY_PER_REPORTER = 10;
const PENALTY_CAP = 30;

function components(helperId) {
  const r = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(rating),0) AS s FROM reviews WHERE reviewee_id = ?').get(helperId);
  const ratingAvg = r.n ? r.s / r.n : null;
  const ratingSmoothed = (r.s + PRIOR.rating * PRIOR.ratingWeight) / (r.n + PRIOR.ratingWeight);

  const b = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status IN ('ACCEPTED','ACTIVE','COMPLETED') THEN 1 ELSE 0 END) AS good,
         SUM(CASE WHEN status = 'CANCELLED' AND cancelled_by = 'helper' AND responded_at IS NOT NULL THEN 1 ELSE 0 END) AS helper_cancelled,
         SUM(CASE WHEN responded_at IS NOT NULL THEN 1 ELSE 0 END) AS responded,
         SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired
       FROM bookings WHERE helper_id = ?`
    )
    .get(helperId);
  const good = b.good || 0;
  const hc = b.helper_cancelled || 0;
  const completion = (good + PRIOR.ratio * PRIOR.ratioWeight) / (good + hc + PRIOR.ratioWeight);
  const responded = b.responded || 0;
  const expired = b.expired || 0;
  const response = (responded + PRIOR.ratio * PRIOR.ratioWeight) / (responded + expired + PRIOR.ratioWeight);

  const v = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'present' AND confirm_state != -1 THEN 1 ELSE 0 END) AS present,
         SUM(CASE WHEN status = 'absent' AND confirm_state != -1 THEN 1 ELSE 0 END) AS absent
       FROM visits WHERE helper_id = ?`
    )
    .get(helperId);
  const present = v.present || 0;
  const absent = v.absent || 0;
  const attendance = (present + PRIOR.ratio * PRIOR.ratioWeight) / (present + absent + PRIOR.ratioWeight);

  const reporters = db
    .prepare("SELECT COUNT(DISTINCT reporter_id) AS n FROM complaints WHERE target_id = ? AND status = 'open'")
    .get(helperId).n;
  const penalty = Math.min(PENALTY_CAP, reporters * PENALTY_PER_REPORTER);

  return { ratingAvg, ratingCount: r.n, ratingSmoothed, completion, response, attendance, reporters, penalty };
}

function score(c) {
  const raw =
    100 * (0.5 * (c.ratingSmoothed / 5) + 0.2 * c.completion + 0.2 * c.response + 0.1 * c.attendance) - c.penalty;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function recomputeTrust(helperId) {
  const c = components(helperId);
  const s = score(c);
  db.prepare('UPDATE helper_profiles SET trust_score = ?, rating_avg = ?, rating_count = ? WHERE user_id = ?').run(
    s, c.ratingAvg === null ? null : Math.round(c.ratingAvg * 100) / 100, c.ratingCount, helperId
  );
  return { score: s, ...c };
}

// Auto-suspend once enough different customers have open reports. Returns true if newly suspended.
function checkSuspension(helperId) {
  const hp = db.prepare('SELECT suspended FROM helper_profiles WHERE user_id = ?').get(helperId);
  if (!hp || hp.suspended) return false;
  const n = db
    .prepare("SELECT COUNT(DISTINCT reporter_id) AS n FROM complaints WHERE target_id = ? AND status = 'open'")
    .get(helperId).n;
  if (n >= SUSPEND_AT_REPORTERS) {
    db.prepare("UPDATE helper_profiles SET suspended = 1, suspended_at = datetime('now') WHERE user_id = ?").run(helperId);
    return true;
  }
  return false;
}

module.exports = { components, score, recomputeTrust, checkSuspension, SUSPEND_AT_REPORTERS };
