// End-to-end API tests. Run with: npm test
// Uses a throwaway in-memory database, so your real data is never touched.
process.env.DB_PATH = ':memory:';
process.env.BCRYPT_ROUNDS = '4';
process.env.APPEAL_COOLDOWN_DAYS = '0';
process.env.OTP_LOG = '0';
process.env.UPLOAD_DIR = require('os').tmpdir() + '/gharhelp-test-uploads';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const { createApp } = require('../src/app');
const { runJobs } = require('../src/jobs');
const { todayStr, addDays } = require('../src/util');

let base;
let server;
let phoneSeq = 7000000000;
const nextPhone = () => String(++phoneSeq);

async function api(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
}

async function signup(role, name, locality = 'Malviya Nagar') {
  const phone = nextPhone();
  const r = await api('POST', '/api/auth/register', { role, name, phone, password: 'secret123', locality });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const v = await api('POST', '/api/auth/verify-otp', { phone, otp: r.body.devOtp });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return { token: v.body.token, id: v.body.user.id, phone, name };
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({ dow, start_min: 6 * 60, end_min: 22 * 60 }));

async function makeHelper(name, services = ['Maid'], rate = 300, locality = 'Malviya Nagar') {
  const h = await signup('helper', name, locality);
  const r = await api('PUT', '/api/helper/profile', {
    bio: 'Experienced and reliable', rate_per_visit: rate, experience_years: 5, areas: [locality], services, availability: ALL_DAYS,
  }, h.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return h;
}

const tomorrow = () => addDays(todayStr(), 1);
function bookingBody(helper, over = {}) {
  return {
    helper_id: helper.id, service: 'Maid', type: 'one_time', start_date: tomorrow(),
    start_min: 9 * 60, duration_min: 60, address: '12 Test Lane, Malviya Nagar', ...over,
  };
}

test.before(async () => {
  const { server: s } = createApp();
  server = s;
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));

test('auth: register, OTP, login, duplicates', async () => {
  const phone = nextPhone();
  const bad = await api('POST', '/api/auth/register', { role: 'customer', name: 'A', phone: '12345', password: 'x' });
  assert.equal(bad.status, 400);
  const r = await api('POST', '/api/auth/register', { role: 'customer', name: 'Asha Verma', phone, password: 'secret123', locality: 'Mansarovar' });
  assert.equal(r.status, 201);
  assert.match(r.body.devOtp, /^\d{6}$/);
  // cannot login before verifying
  const early = await api('POST', '/api/auth/login', { phone, password: 'secret123' });
  assert.equal(early.status, 403);
  assert.equal(early.body.needsOtp, true);
  const wrong = await api('POST', '/api/auth/verify-otp', { phone, otp: '000000' });
  assert.equal(wrong.status, 400);
  const v = await api('POST', '/api/auth/verify-otp', { phone, otp: early.body.devOtp });
  assert.equal(v.status, 200);
  const login = await api('POST', '/api/auth/login', { phone, password: 'secret123' });
  assert.equal(login.status, 200);
  const dup = await api('POST', '/api/auth/register', { role: 'customer', name: 'Asha Again', phone, password: 'secret123' });
  assert.equal(dup.status, 409);
  const wrongPw = await api('POST', '/api/auth/login', { phone, password: 'nope' });
  assert.equal(wrongPw.status, 401);
  const me = await api('GET', '/api/me', null, login.body.token);
  assert.equal(me.body.user.name, 'Asha Verma');
  assert.equal(me.body.user.password_hash, undefined);
  const noAuth = await api('GET', '/api/me');
  assert.equal(noAuth.status, 401);
});

test('helper profile validation and search', async () => {
  const h = await makeHelper('Sunita Devi', ['Maid', 'Cook'], 250);
  const c = await signup('customer', 'Rahul S');
  const badRate = await api('PUT', '/api/helper/profile', { rate_per_visit: 1 }, h.token);
  assert.equal(badRate.status, 400);
  const cust = await api('PUT', '/api/helper/profile', { bio: 'x' }, c.token);
  assert.equal(cust.status, 403);

  const s = await api('GET', '/api/helpers?service=Cook', null, c.token);
  assert.equal(s.status, 200);
  assert.ok(s.body.helpers.some((x) => x.id === h.id));
  const s2 = await api('GET', '/api/helpers?service=Driver', null, c.token);
  assert.ok(!s2.body.helpers.some((x) => x.id === h.id));
  const s3 = await api('GET', '/api/helpers?maxPrice=100', null, c.token);
  assert.ok(!s3.body.helpers.some((x) => x.id === h.id));
  const s4 = await api('GET', `/api/helpers?locality=Jhotwara&radius=1`, null, c.token);
  assert.ok(!s4.body.helpers.some((x) => x.id === h.id), 'far-away locality excluded');
  const detail = await api('GET', `/api/helpers/${h.id}`, null, c.token);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.helper.phone, undefined, 'phone is private');
});

test('booking validation: availability, past dates, bad input', async () => {
  const h = await signup('helper', 'Limited Lata');
  await api('PUT', '/api/helper/profile', {
    rate_per_visit: 200, areas: ['Malviya Nagar'], services: ['Maid'],
    availability: [{ dow: 1, start_min: 9 * 60, end_min: 12 * 60 }],
  }, h.token);
  const c = await signup('customer', 'Validator V');
  // find next Monday and next Tuesday
  let mon = tomorrow();
  while (new Date(mon + 'T00:00:00').getDay() !== 1) mon = addDays(mon, 1);
  const tue = addDays(mon, 1);
  const ok = await api('POST', '/api/bookings', bookingBody(h, { start_date: mon, start_min: 10 * 60 }), c.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const wrongDay = await api('POST', '/api/bookings', bookingBody(h, { start_date: tue }), c.token);
  assert.equal(wrongDay.status, 422);
  const wrongTime = await api('POST', '/api/bookings', bookingBody(h, { start_date: addDays(mon, 7), start_min: 13 * 60 }), c.token);
  assert.equal(wrongTime.status, 422);
  const past = await api('POST', '/api/bookings', bookingBody(h, { start_date: addDays(todayStr(), -1) }), c.token);
  assert.equal(past.status, 400);
  const noService = await api('POST', '/api/bookings', bookingBody(h, { service: 'Driver', start_date: mon }), c.token);
  assert.equal(noService.status, 400);
  const noAddr = await api('POST', '/api/bookings', bookingBody(h, { start_date: addDays(mon, 14), address: '' }), c.token);
  assert.equal(noAddr.status, 400);
  const badRec = await api('POST', '/api/bookings', bookingBody(h, { type: 'recurring', start_date: mon, end_date: addDays(mon, 3), dows: [] }), c.token);
  assert.equal(badRec.status, 400);
  const overlapDup = await api('POST', '/api/bookings', bookingBody(h, { start_date: mon, start_min: 10 * 60 }), c.token);
  assert.equal(overlapDup.status, 409, 'same customer cannot double-request same time');
  const helperBooks = await api('POST', '/api/bookings', bookingBody(h), h.token);
  assert.equal(helperBooks.status, 403);
});

test('full flow: request, accept, conflicts, auto-decline, privacy', async () => {
  const h = await makeHelper('Kamla Bai');
  const c1 = await signup('customer', 'Customer One');
  const c2 = await signup('customer', 'Customer Two');
  const c3 = await signup('customer', 'Customer Three');

  const recurring = bookingBody(h, { type: 'recurring', start_date: tomorrow(), end_date: addDays(tomorrow(), 13), dows: [0, 1, 2, 3, 4, 5, 6] });
  const r1 = await api('POST', '/api/bookings', recurring, c1.token);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r1.body.booking.status, 'REQUESTED');
  // second customer asks for an overlapping slot while first is still pending
  const r2 = await api('POST', '/api/bookings', bookingBody(h, { start_min: 9 * 60 + 30 }), c2.token);
  assert.equal(r2.status, 201);

  // privacy: helper cannot see address/phone of a pending request
  const hv = await api('GET', `/api/bookings/${r1.body.booking.id}`, null, h.token);
  assert.equal(hv.body.booking.address, null);
  assert.equal(hv.body.booking.customer.phone, null);
  assert.deepEqual(hv.body.booking.actions.sort(), ['accept', 'counter', 'decline']);

  // customers cannot accept their own requests
  const cheat = await api('POST', `/api/bookings/${r1.body.booking.id}/accept`, {}, c1.token);
  assert.equal(cheat.status, 403);

  const acc = await api('POST', `/api/bookings/${r1.body.booking.id}/accept`, {}, h.token);
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  assert.equal(acc.body.booking.counts.total, 14);
  assert.ok(['ACCEPTED', 'ACTIVE'].includes(acc.body.booking.status));
  assert.deepEqual(acc.body.auto_declined, [r2.body.booking.id]);
  assert.ok(acc.body.booking.address, 'helper sees address after accepting');
  assert.ok(acc.body.booking.customer.phone, 'helper sees phone after accepting');

  const r2after = await api('GET', `/api/bookings/${r2.body.booking.id}`, null, c2.token);
  assert.equal(r2after.body.booking.status, 'DECLINED');
  const late = await api('POST', `/api/bookings/${r2.body.booking.id}/accept`, {}, h.token);
  assert.equal(late.status, 409);

  // new request clashing with the accepted one is rejected up-front
  const clash = await api('POST', '/api/bookings', bookingBody(h, { start_min: 9 * 60 + 15 }), c3.token);
  assert.equal(clash.status, 409);
  // a slot right after is fine
  const fine = await api('POST', '/api/bookings', bookingBody(h, { start_min: 10 * 60 }), c3.token);
  assert.equal(fine.status, 201);

  // no overlapping visits in the DB for this helper
  const vis = db.prepare("SELECT date, start_min, end_min FROM visits WHERE helper_id = ? AND status != 'cancelled'").all(h.id);
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i]; const b = vis[j];
    assert.ok(!(a.date === b.date && a.start_min < b.end_min && a.end_min > b.start_min), 'no overlaps');
  }
});

test('counter-offer flow and decline', async () => {
  const h = await makeHelper('Meena Counter');
  const c = await signup('customer', 'Counter Customer');
  const c2 = await signup('customer', 'Decline Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 14 * 60 }), c.token);
  const id = r.body.booking.id;
  const same = await api('POST', `/api/bookings/${id}/counter`, { start_min: 14 * 60 }, h.token);
  assert.equal(same.status, 400, 'counter must change something');
  const ctr = await api('POST', `/api/bookings/${id}/counter`, { start_min: 15 * 60 }, h.token);
  assert.equal(ctr.status, 200, JSON.stringify(ctr.body));
  assert.equal(ctr.body.booking.status, 'COUNTERED');
  assert.equal(ctr.body.booking.counter.start_min, 900);
  const acc = await api('POST', `/api/bookings/${id}/accept-counter`, {}, c.token);
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  assert.equal(acc.body.booking.start_min, 900);
  assert.ok(['ACCEPTED', 'ACTIVE'].includes(acc.body.booking.status));

  const r2 = await api('POST', '/api/bookings', bookingBody(h, { start_min: 18 * 60 }), c2.token);
  const dec = await api('POST', `/api/bookings/${r2.body.booking.id}/decline`, { reason: 'Travelling' }, h.token);
  assert.equal(dec.body.booking.status, 'DECLINED');
  assert.equal(dec.body.booking.decline_reason, 'Travelling');

  // customer declines a counter
  const r3 = await api('POST', '/api/bookings', bookingBody(h, { start_min: 19 * 60 }), c2.token);
  await api('POST', `/api/bookings/${r3.body.booking.id}/counter`, { start_min: 20 * 60 }, h.token);
  const d3 = await api('POST', `/api/bookings/${r3.body.booking.id}/decline-counter`, {}, c2.token);
  assert.equal(d3.body.booking.status, 'DECLINED');
});

test('background jobs: expiry, activation, completion, reminders', async () => {
  const h = await makeHelper('Jobs Jyoti');
  const c = await signup('customer', 'Jobs Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 7 * 60 }), c.token);
  db.prepare("UPDATE bookings SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(r.body.booking.id);
  const out = runJobs();
  assert.ok(out.expired >= 1);
  const after = await api('GET', `/api/bookings/${r.body.booking.id}`, null, c.token);
  assert.equal(after.body.booking.status, 'EXPIRED');
  const acceptExpired = await api('POST', `/api/bookings/${r.body.booking.id}/accept`, {}, h.token);
  assert.equal(acceptExpired.status, 409);

  // accepted booking for tomorrow -> reminder, then simulate time passing -> ACTIVE -> COMPLETED
  const r2 = await api('POST', '/api/bookings', bookingBody(h, { start_min: 8 * 60 }), c.token);
  await api('POST', `/api/bookings/${r2.body.booking.id}/accept`, {}, h.token);
  const o2 = runJobs();
  assert.ok(o2.reminded >= 1);
  assert.equal(runJobs().reminded, 0, 'reminders are sent only once');
  db.prepare('UPDATE bookings SET start_date = ?, end_date = ? WHERE id = ?').run(addDays(todayStr(), -2), addDays(todayStr(), -2), r2.body.booking.id);
  runJobs();
  const done = await api('GET', `/api/bookings/${r2.body.booking.id}`, null, c.token);
  assert.equal(done.body.booking.status, 'COMPLETED');
});

test('attendance, confirmation, payments and statement maths', async () => {
  const h = await makeHelper('Pay Pushpa', ['Maid'], 300);
  const c = await signup('customer', 'Pay Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { type: 'recurring', start_date: tomorrow(), end_date: addDays(tomorrow(), 9), dows: [0, 1, 2, 3, 4, 5, 6] }), c.token);
  const id = r.body.booking.id;
  await api('POST', `/api/bookings/${id}/accept`, {}, h.token);
  // pretend the first 5 visits happened earlier this month (all on the 1st, at different times)
  const period = todayStr().slice(0, 7);
  const firstOfMonth = todayStr().slice(0, 8) + '01';
  const vs = db.prepare('SELECT id FROM visits WHERE booking_id = ? ORDER BY date').all(id);
  vs.slice(0, 5).forEach((v, i) =>
    db.prepare('UPDATE visits SET date = ?, start_min = ?, end_min = ? WHERE id = ?').run(firstOfMonth, i * 10, i * 10 + 5, v.id));

  const future = vs[9];
  const tooEarly = await api('POST', `/api/visits/${future.id}/mark`, { status: 'present' }, h.token);
  assert.equal(tooEarly.status, 400, 'cannot mark a future visit present');
  const leave = await api('POST', `/api/visits/${future.id}/mark`, { status: 'leave' }, h.token);
  assert.equal(leave.status, 200, 'but leave can be marked in advance');

  // customer marks 4 present, 1 absent; helper confirms one and disputes one
  const marks = [];
  for (let i = 0; i < 5; i++) {
    const m = await api('POST', `/api/visits/${vs[i].id}/mark`, { status: i < 4 ? 'present' : 'absent' }, c.token);
    assert.equal(m.status, 200, JSON.stringify(m.body));
    marks.push(m.body);
  }
  const selfConfirm = await api('POST', `/api/visits/${vs[0].id}/confirm`, { confirm: true }, c.token);
  assert.equal(selfConfirm.status, 403, 'marker cannot confirm own entry');
  const conf = await api('POST', `/api/visits/${vs[0].id}/confirm`, { confirm: true }, h.token);
  assert.equal(conf.status, 200);
  const disp = await api('POST', `/api/visits/${vs[1].id}/confirm`, { confirm: false }, h.token);
  assert.equal(disp.status, 200);

  const st = (await api('GET', `/api/bookings/${id}/statement?period=${period}`, null, c.token)).body.statement;
  // The booking's visits are spread over this month and next, so assert on the one month we staged.
  assert.equal(st.present, 3, '4 present minus 1 disputed');
  assert.equal(st.disputed, 1);
  assert.equal(st.absent, 1);
  assert.equal(st.earned, 3 * 300);
  assert.equal(st.due, 900);

  const over = await api('POST', `/api/bookings/${id}/payments`, { type: 'salary', amount: 1000, method: 'cash', period }, c.token);
  assert.equal(over.status, 422, 'cannot pay more than due');
  const adv = await api('POST', `/api/bookings/${id}/payments`, { type: 'advance', amount: 200, method: 'upi' }, c.token);
  assert.equal(adv.status, 201);
  assert.equal(adv.body.statement.due, 700, 'due = earned 900 - advance 200');
  const sal = await api('POST', `/api/bookings/${id}/payments`, { type: 'salary', amount: 700, method: 'cash', period }, c.token);
  assert.equal(sal.status, 201, JSON.stringify(sal.body));
  assert.equal(sal.body.statement.due, 0);
  const hp = await api('POST', `/api/payments/${sal.body.payment.id}/confirm`, { confirm: true }, h.token);
  assert.equal(hp.body.payment.status, 'confirmed');
  const custConfirm = await api('POST', `/api/payments/${sal.body.payment.id}/confirm`, { confirm: true }, c.token);
  assert.equal(custConfirm.status, 403);

  const ledgerH = await api('GET', `/api/ledger?period=${period}`, null, h.token);
  assert.equal(ledgerH.status, 200);
  assert.ok(ledgerH.body.items.length >= 1);
});

test('reviews and trust score', async () => {
  const h = await makeHelper('Trust Tara');
  const c = await signup('customer', 'Trust Customer');
  const before = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 6 * 60 + 30 }), c.token);
  const id = r.body.booking.id;
  const early = await api('POST', `/api/bookings/${id}/review`, { rating: 5 }, c.token);
  assert.equal(early.status, 409, 'cannot review before work is done');
  await api('POST', `/api/bookings/${id}/accept`, {}, h.token);
  db.prepare('UPDATE visits SET date = ? WHERE booking_id = ?').run(addDays(todayStr(), -1), id);
  db.prepare('UPDATE bookings SET status = ?, start_date = ?, end_date = ? WHERE id = ?').run('COMPLETED', addDays(todayStr(), -1), addDays(todayStr(), -1), id);
  const vid = db.prepare('SELECT id FROM visits WHERE booking_id = ?').get(id).id;
  await api('POST', `/api/visits/${vid}/mark`, { status: 'present' }, c.token);
  const bad = await api('POST', `/api/bookings/${id}/review`, { rating: 9 }, c.token);
  assert.equal(bad.status, 400);
  const rev = await api('POST', `/api/bookings/${id}/review`, { rating: 5, comment: 'Excellent' }, c.token);
  assert.equal(rev.status, 201, JSON.stringify(rev.body));
  const again = await api('POST', `/api/bookings/${id}/review`, { rating: 1 }, c.token);
  assert.equal(again.status, 409, 'one review per person per booking');
  const hrev = await api('POST', `/api/bookings/${id}/review`, { rating: 4, comment: 'Polite customer' }, h.token);
  assert.equal(hrev.status, 201);
  const after = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  assert.ok(after > before, `trust should rise after a 5-star review (${before} -> ${after})`);
  const detail = await api('GET', `/api/helpers/${h.id}`, null, c.token);
  assert.equal(detail.body.rating.avg, 5);
  assert.equal(detail.body.reviews.length, 1);
});

test('cancellation frees the slot and lowers completion', async () => {
  const h = await makeHelper('Cancel Chanda');
  const c = await signup('customer', 'Cancel Customer');
  const c2 = await signup('customer', 'Next Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 11 * 60 }), c.token);
  await api('POST', `/api/bookings/${r.body.booking.id}/accept`, {}, h.token);
  const blocked = await api('POST', '/api/bookings', bookingBody(h, { start_min: 11 * 60 }), c2.token);
  assert.equal(blocked.status, 409);
  const scoreBefore = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  const cancel = await api('POST', `/api/bookings/${r.body.booking.id}/cancel`, { reason: 'Unwell' }, h.token);
  assert.equal(cancel.body.booking.status, 'CANCELLED');
  assert.equal(cancel.body.booking.cancelled_by, 'helper');
  const free = await api('POST', '/api/bookings', bookingBody(h, { start_min: 11 * 60 }), c2.token);
  assert.equal(free.status, 201, 'slot is free again');
  const scoreAfter = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  assert.ok(scoreAfter < scoreBefore, 'helper cancellation lowers trust');
});

test('safety: favorites, blocks, complaints auto-suspend and appeal, SOS', async () => {
  const h = await makeHelper('Safety Sarla');
  const custs = [];
  for (let i = 0; i < 3; i++) custs.push(await signup('customer', `Reporter ${i}`));
  const [a, b, c] = custs;

  // favorites
  assert.equal((await api('POST', `/api/favorites/${h.id}`, {}, a.token)).status, 200);
  assert.equal((await api('GET', '/api/favorites', null, a.token)).body.helpers.length, 1);
  assert.equal((await api('DELETE', `/api/favorites/${h.id}`, null, a.token)).status, 200);

  // block hides helper
  await api('POST', `/api/blocks/${h.id}`, {}, a.token);
  assert.ok(!(await api('GET', '/api/helpers', null, a.token)).body.helpers.some((x) => x.id === h.id));
  assert.equal((await api('POST', '/api/bookings', bookingBody(h), a.token)).status, 403);
  await api('DELETE', `/api/blocks/${h.id}`, null, a.token);

  // complaints
  const bad = await api('POST', '/api/complaints', { target_id: h.id, reason: 'nonsense' }, a.token);
  assert.equal(bad.status, 400);
  const c1 = await api('POST', '/api/complaints', { target_id: h.id, reason: 'no_show', details: 'Did not come' }, a.token);
  assert.equal(c1.body.helper_suspended, false);
  const dupe = await api('POST', '/api/complaints', { target_id: h.id, reason: 'rude_behaviour' }, a.token);
  assert.equal(dupe.status, 409);
  await api('POST', '/api/complaints', { target_id: h.id, reason: 'unsafe' }, b.token);
  const scoreMid = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  const c3 = await api('POST', '/api/complaints', { target_id: h.id, reason: 'fraud' }, c.token);
  assert.equal(c3.body.helper_suspended, true);
  const scoreEnd = db.prepare('SELECT trust_score FROM helper_profiles WHERE user_id = ?').get(h.id).trust_score;
  assert.ok(scoreEnd < scoreMid);
  assert.ok(!(await api('GET', '/api/helpers', null, a.token)).body.helpers.some((x) => x.id === h.id), 'suspended helper hidden');
  assert.equal((await api('POST', '/api/bookings', bookingBody(h), a.token)).status, 409);

  const appeal = await api('POST', '/api/helper/appeal', {}, h.token);
  assert.equal(appeal.status, 200);
  assert.ok((await api('GET', '/api/helpers', null, a.token)).body.helpers.some((x) => x.id === h.id), 'visible again');
  const noSusp = await api('POST', '/api/helper/appeal', {}, h.token);
  assert.equal(noSusp.status, 400);

  // SOS needs an emergency contact
  const noContact = await api('POST', '/api/sos', { message: 'help' }, a.token);
  assert.equal(noContact.status, 422);
  await api('PUT', '/api/me', { emergency_name: 'Mom', emergency_phone: '9876543210' }, a.token);
  const sos = await api('POST', '/api/sos', { message: 'Feeling unsafe' }, a.token);
  assert.equal(sos.status, 201);
  const out = await api('GET', '/api/outbox', null, a.token);
  assert.ok(out.body.messages.some((m) => m.to_addr === '9876543210' && /SOS/.test(m.body)));
});

test('notifications and schedule', async () => {
  const h = await makeHelper('Notify Nita');
  const c = await signup('customer', 'Notify Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 16 * 60 }), c.token);
  const ns = await api('GET', '/api/notifications', null, h.token);
  assert.ok(ns.body.unread >= 1);
  assert.ok(ns.body.notifications.some((n) => n.type === 'booking_request'));
  await api('POST', '/api/notifications/read-all', {}, h.token);
  assert.equal((await api('GET', '/api/notifications', null, h.token)).body.unread, 0);
  await api('POST', `/api/bookings/${r.body.booking.id}/accept`, {}, h.token);
  const sched = await api('GET', `/api/schedule?from=${tomorrow()}&to=${tomorrow()}`, null, c.token);
  assert.equal(sched.body.visits.length, 1);
  assert.equal(sched.body.visits[0].other_name, 'Notify Nita');
});

test('ID upload', async () => {
  const h = await makeHelper('Upload Usha');
  const fd = new FormData();
  fd.append('id', new Blob([Buffer.from('fakepng')], { type: 'image/png' }), 'id.png');
  const res = await fetch(base + '/api/helper/id', { method: 'POST', headers: { Authorization: `Bearer ${h.token}` }, body: fd });
  assert.equal(res.status, 200);
  const me = await api('GET', '/api/me', null, h.token);
  assert.equal(me.body.profile.id_submitted, 1);
  const fd2 = new FormData();
  fd2.append('id', new Blob([Buffer.from('x')], { type: 'text/plain' }), 'evil.txt');
  const bad = await fetch(base + '/api/helper/id', { method: 'POST', headers: { Authorization: `Bearer ${h.token}` }, body: fd2 });
  assert.equal(bad.status, 400);
});

test('concurrency: no double booking under simultaneous requests and accepts', async () => {
  const h = await makeHelper('Busy Bimla');
  const N = 30;
  const customers = [];
  for (let i = 0; i < N; i++) customers.push(await signup('customer', `Rush ${i}`));
  const body = bookingBody(h, { start_min: 12 * 60 });
  // everyone requests the same slot at once (allowed: nothing is accepted yet)
  const reqs = await Promise.all(customers.map((c) => api('POST', '/api/bookings', body, c.token)));
  assert.equal(reqs.filter((r) => r.status === 201).length, N);
  // helper accepts them all at once - exactly one may win
  const accepts = await Promise.all(reqs.map((r) => api('POST', `/api/bookings/${r.body.booking.id}/accept`, {}, h.token)));
  assert.equal(accepts.filter((r) => r.status === 200).length, 1, 'exactly one accept wins');
  assert.equal(accepts.filter((r) => r.status === 409).length, N - 1);
  const visits = db.prepare("SELECT COUNT(*) AS n FROM visits WHERE helper_id = ? AND status != 'cancelled'").get(h.id).n;
  assert.equal(visits, 1);
  // late arrivals are rejected at creation
  const late = await Promise.all(customers.slice(0, 10).map((c) => api('POST', '/api/bookings', body, c.token)));
  assert.ok(late.every((r) => r.status === 409));
});

test('live visit status, share link, review tags and earnings', async () => {
  const h = await makeHelper('Live Lata', ['Maid'], 350);
  const c = await signup('customer', 'Live Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 14 * 60 }), c.token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.booking.id;
  await api('POST', `/api/bookings/${id}/accept`, {}, h.token);
  // start at 00:00 so the visit counts as started whatever time of day the test runs
  db.prepare('UPDATE visits SET date = ?, start_min = 0, end_min = 60 WHERE booking_id = ?').run(todayStr(), id);
  const vid = db.prepare('SELECT id FROM visits WHERE booking_id = ?').get(id).id;

  // live status: helper only, forward steps only, valid state only
  assert.equal((await api('POST', `/api/visits/${vid}/live`, { state: 'on_the_way' }, c.token)).status, 403);
  assert.equal((await api('POST', `/api/visits/${vid}/live`, { state: 'flying' }, h.token)).status, 400);
  const otw = await api('POST', `/api/visits/${vid}/live`, { state: 'on_the_way' }, h.token);
  assert.equal(otw.status, 200, JSON.stringify(otw.body));
  assert.equal(otw.body.visit.live, 'on_the_way');
  assert.equal((await api('POST', `/api/visits/${vid}/live`, { state: 'on_the_way' }, h.token)).status, 409, 'cannot repeat a step');
  assert.equal((await api('POST', `/api/visits/${vid}/live`, { state: 'arrived' }, h.token)).status, 200);
  const detail = await api('GET', `/api/bookings/${id}`, null, c.token);
  assert.equal(detail.body.visits[0].live, 'arrived');
  const notes = await api('GET', '/api/notifications', null, c.token);
  assert.ok(notes.body.notifications.some((n) => n.type === 'live' && /on the way/.test(n.title)));
  // not on the day of the visit -> rejected
  db.prepare('UPDATE visits SET date = ? WHERE id = ?').run(addDays(todayStr(), 3), vid);
  assert.equal((await api('POST', `/api/visits/${vid}/live`, { state: 'working' }, h.token)).status, 409);
  db.prepare('UPDATE visits SET date = ? WHERE id = ?').run(todayStr(), vid);

  // share link: customer creates, public read works and leaks no private details, revoke kills it
  assert.equal((await api('POST', `/api/bookings/${id}/share`, {}, h.token)).status, 403);
  const sh = await api('POST', `/api/bookings/${id}/share`, {}, c.token);
  assert.equal(sh.status, 200);
  const again = await api('POST', `/api/bookings/${id}/share`, {}, c.token);
  assert.equal(again.body.token, sh.body.token, 'same token on repeat');
  const pub = await api('GET', `/api/share/${sh.body.token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.service, 'Maid');
  const text = JSON.stringify(pub.body);
  assert.ok(!text.includes(c.phone) && !text.includes(h.phone) && !text.includes('12 Test Lane'), 'no phone or address in public link');
  assert.equal((await api('GET', '/api/share/not-a-token')).status, 404);
  assert.equal((await api('DELETE', `/api/bookings/${id}/share`, null, c.token)).status, 200);
  assert.equal((await api('GET', `/api/share/${sh.body.token}`)).status, 404);

  // review tags: only known tags are kept
  db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run('COMPLETED', id);
  await api('POST', `/api/visits/${vid}/mark`, { status: 'present' }, c.token);
  const rev = await api('POST', `/api/bookings/${id}/review`, { rating: 5, tags: ['On time', 'Polite', 'Bogus tag'] }, c.token);
  assert.equal(rev.status, 201, JSON.stringify(rev.body));
  const prof = await api('GET', `/api/helpers/${h.id}`, null, c.token);
  assert.deepEqual(JSON.parse(prof.body.reviews[0].tags), ['On time', 'Polite']);

  // earnings series
  const e = await api('GET', '/api/earnings?months=6', null, h.token);
  assert.equal(e.status, 200);
  assert.equal(e.body.months.length, 6);
  assert.ok(e.body.months.at(-1).amount >= 350, 'this month includes the present visit');
});

test('chat and UPI id', async () => {
  const h = await makeHelper('Chat Chitra', ['Maid'], 300);
  const c = await signup('customer', 'Chat Customer');
  const o = await signup('customer', 'Outsider');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 16 * 60 }), c.token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.booking.id;

  // no chat before acceptance
  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: 'hi' }, c.token)).status, 400);
  await api('POST', `/api/bookings/${id}/accept`, {}, h.token);

  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: 'Hello' }, c.token)).status, 201);
  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: '   ' }, h.token)).status, 400);
  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: 'x'.repeat(501) }, h.token)).status, 400);
  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: 'Sure, coming at 4' }, h.token)).status, 201);
  assert.equal((await api('GET', `/api/bookings/${id}/messages`, null, o.token)).status, 404, 'outsider cannot read');
  assert.equal((await api('POST', `/api/bookings/${id}/messages`, { body: 'hey' }, o.token)).status, 404, 'outsider cannot write');
  const list = await api('GET', `/api/bookings/${id}/messages`, null, c.token);
  assert.equal(list.body.messages.length, 2);
  assert.equal(list.body.can_send, true);
  const inc = await api('GET', `/api/bookings/${id}/messages?after=${list.body.messages[0].id}`, null, c.token);
  assert.equal(inc.body.messages.length, 1);

  // blocking stops chat
  await api('POST', `/api/blocks/${h.id}`, {}, c.token);
  const blocked = await api('POST', `/api/bookings/${id}/messages`, { body: 'again' }, h.token);
  assert.ok([400, 403].includes(blocked.status));
  await api('DELETE', `/api/blocks/${h.id}`, null, c.token);

  // UPI id: validated, hidden from the helper's own view of the customer, shown to the customer after accept
  assert.equal((await api('PUT', '/api/helper/profile', { upi_id: 'not a upi' }, h.token)).status, 400);
  assert.equal((await api('PUT', '/api/helper/profile', { upi_id: 'chitra@okbank' }, h.token)).status, 200);
  const d = await api('GET', `/api/bookings/${id}`, null, c.token);
  assert.equal(d.body.booking.helper.upi_id, 'chitra@okbank');
  const dh = await api('GET', `/api/bookings/${id}`, null, h.token);
  assert.equal(dh.body.booking.helper.upi_id, null);
  const pub = await api('GET', `/api/helpers/${h.id}`, null, c.token);
  assert.ok(!JSON.stringify(pub.body).includes('chitra@okbank'), 'UPI id is not public');
  assert.equal((await api('PUT', '/api/helper/profile', { upi_id: '' }, h.token)).status, 200);
});

test('arrival code, days off, push subscription and salary reminders', async () => {
  const h = await makeHelper('Arrive Anita', ['Maid'], 300);
  const c = await signup('customer', 'Arrive Customer');
  const r = await api('POST', '/api/bookings', bookingBody(h, { start_min: 17 * 60 }), c.token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.booking.id;
  await api('POST', `/api/bookings/${id}/accept`, {}, h.token);
  db.prepare('UPDATE visits SET date = ? WHERE booking_id = ?').run(todayStr(), id);
  const vid = db.prepare('SELECT id FROM visits WHERE booking_id = ?').get(id).id;

  // helper cannot read the code; wrong code fails; right code marks present and confirmed
  assert.equal((await api('GET', `/api/visits/${vid}/arrival-code`, null, h.token)).status, 403);
  assert.equal((await api('POST', `/api/visits/${vid}/arrive`, { code: '1234' }, h.token)).status, 409, 'no code opened yet');
  const code = (await api('GET', `/api/visits/${vid}/arrival-code`, null, c.token)).body.code;
  assert.match(code, /^\d{4}$/);
  const again = (await api('GET', `/api/visits/${vid}/arrival-code`, null, c.token)).body.code;
  assert.equal(again, code, 'code is stable');
  const det = await api('GET', `/api/bookings/${id}`, null, h.token);
  assert.ok(!JSON.stringify(det.body).includes(`"arrival_code"`), 'code never leaks in visits');
  const wrong = code === '0000' ? '1111' : '0000';
  assert.equal((await api('POST', `/api/visits/${vid}/arrive`, { code: wrong }, h.token)).status, 400);
  const ok = await api('POST', `/api/visits/${vid}/arrive`, { code }, h.token);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.visit.status, 'present');
  assert.equal(ok.body.visit.confirm_state, 1);

  // lock after 5 wrong attempts
  const r2 = await api('POST', '/api/bookings', bookingBody(h, { start_min: 19 * 60 }), c.token);
  if (r2.status === 201) {
    const id2 = r2.body.booking.id;
    await api('POST', `/api/bookings/${id2}/accept`, {}, h.token);
    db.prepare('UPDATE visits SET date = ? WHERE booking_id = ?').run(todayStr(), id2);
    const v2 = db.prepare('SELECT id FROM visits WHERE booking_id = ?').get(id2).id;
    const c2 = (await api('GET', `/api/visits/${v2}/arrival-code`, null, c.token)).body.code;
    const bad = c2 === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) await api('POST', `/api/visits/${v2}/arrive`, { code: bad }, h.token);
    assert.equal((await api('POST', `/api/visits/${v2}/arrive`, { code: c2 }, h.token)).status, 429);
  }

  // days off block new bookings and show on the profile
  const off = addDays(todayStr(), 3);
  assert.equal((await api('PUT', '/api/helper/leaves', { dates: ['2020-01-01'] }, h.token)).status, 400);
  assert.equal((await api('PUT', '/api/helper/leaves', { dates: [off] }, c.token)).status, 403);
  assert.equal((await api('PUT', '/api/helper/leaves', { dates: [off] }, h.token)).status, 200);
  const prof = await api('GET', `/api/helpers/${h.id}`, null, c.token);
  assert.deepEqual(prof.body.helper.days_off, [off]);
  const blocked = await api('POST', '/api/bookings', bookingBody(h, { start_date: off, end_date: off, type: 'one_time', start_min: 10 * 60 }), c.token);
  assert.ok([400, 422].includes(blocked.status), `day off must block, got ${blocked.status} ${JSON.stringify(blocked.body)}`);
  assert.equal((await api('PUT', '/api/helper/leaves', { dates: [] }, h.token)).status, 200);

  // push subscription validation
  assert.equal((await api('POST', '/api/push/subscribe', { endpoint: 'http://x', keys: {} }, c.token)).status, 400);
  assert.equal((await api('POST', '/api/push/subscribe', { endpoint: 'https://push.example/abc', keys: { p256dh: 'a', auth: 'b' } }, c.token)).status, 200);
  assert.ok((await api('GET', '/api/push/key')).body.key.length > 40);
});
