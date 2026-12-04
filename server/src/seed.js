// Loads demo data. WARNING: wipes all existing data first.   Run: npm run seed
const bcrypt = require('bcryptjs');
const db = require('./db');
const { LOCALITIES, SERVICES, todayStr, addDays, dowOf, slotsFor } = require('./util');
const { recomputeTrust } = require('./trust');

// small deterministic random generator so the demo data is the same every time
let seedState = 42;
const rnd = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const PASSWORD = 'demo123';
const hash = bcrypt.hashSync(PASSWORD, 8);

const TABLES = ['outbox', 'sos_events', 'notifications', 'favorites', 'blocks', 'complaints', 'reviews', 'payments', 'visits', 'bookings', 'availability', 'helper_services', 'helper_profiles', 'users'];
db.transaction(() => {
  for (const t of TABLES) db.prepare(`DELETE FROM ${t}`).run();
  db.prepare("DELETE FROM sqlite_sequence").run();
})();

const RATES = {
  Maid: [150, 300], Cook: [250, 500], Driver: [400, 700], Babysitter: [300, 500], 'Elder care': [400, 700],
  Cleaner: [200, 400], Gardener: [150, 300], Plumber: [300, 600], Electrician: [300, 600], Tutor: [300, 600],
};
const HELPER_NAMES = [
  'Sunita Devi', 'Kamla Bai', 'Meena Kumari', 'Radha Sharma', 'Geeta Meghwal', 'Lakshmi Yadav', 'Poonam Saini', 'Rekha Gurjar',
  'Savita Rawat', 'Babita Choudhary', 'Mohan Lal', 'Ramesh Prajapat', 'Suresh Kumawat', 'Dinesh Meena', 'Sanjay Soni', 'Vikram Singh',
  'Anita Verma', 'Pushpa Jangid', 'Seema Khan', 'Farida Begum', 'Ishwar Das', 'Kailash Nath', 'Rajesh Bairwa', 'Nisha Kanwar',
  'Hemlata Sen', 'Tara Devi', 'Bhanwar Lal', 'Govind Sharma', 'Shanti Bai', 'Kiran Gehlot',
];
const CUSTOMER_NAMES = ['Aarav Mehta', 'Priya Agarwal', 'Rohit Bansal', 'Neha Joshi', 'Vivek Khandelwal', 'Anjali Rathore', 'Kunal Mathur', 'Ishita Saxena', 'Manish Goyal', 'Deepa Nair'];
const BIOS = [
  'Honest, punctual and good with elderly family members.',
  'Ten years of experience in apartments and independent houses.',
  'Neat work, speaks Hindi and a little English. References available.',
  'Works with families in the colony since many years.',
  'Careful, hygienic and flexible with timings.',
  'Trained and professional. Can do daily or weekly visits.',
];
const COMMENTS = {
  5: ['Excellent work, very reliable.', 'Always on time and very honest.', 'Highly recommended!', 'Great with the kids and the house.'],
  4: ['Good work, comes on time.', 'Reliable, occasionally a little late.', 'Satisfied with the service.'],
  3: ['Average, needs a little supervision.', 'Okay work but irregular some weeks.'],
};
const CUST_COMMENTS = ['Respectful and pays on time.', 'Clear instructions, polite family.', 'Very cooperative.'];

const localities = Object.keys(LOCALITIES);
const ins = {
  user: db.prepare('INSERT INTO users (role, name, phone, email, password_hash, locality, address, phone_verified, emergency_name, emergency_phone) VALUES (?,?,?,?,?,?,?,1,?,?)'),
  hp: db.prepare('INSERT INTO helper_profiles (user_id, bio, rate_per_visit, experience_years, areas, id_submitted, id_doc) VALUES (?,?,?,?,?,?,?)'),
  svc: db.prepare('INSERT INTO helper_services (helper_id, service) VALUES (?,?)'),
  av: db.prepare('INSERT INTO availability (helper_id, dow, start_min, end_min) VALUES (?,?,?,?)'),
  booking: db.prepare(`INSERT INTO bookings (customer_id, helper_id, service, type, start_date, end_date, dows, start_min, duration_min, locality, address, notes, rate, status, counter_json, decline_reason, cancelled_by, expires_at, responded_at, created_at, updated_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
  visit: db.prepare('INSERT INTO visits (booking_id, helper_id, customer_id, date, start_min, end_min, status, marked_by, marked_at, confirm_state) VALUES (?,?,?,?,?,?,?,?,?,?)'),
  review: db.prepare('INSERT INTO reviews (booking_id, reviewer_id, reviewee_id, rating, comment) VALUES (?,?,?,?,?)'),
  payment: db.prepare('INSERT INTO payments (booking_id, type, period, amount, method, note, status, confirmed_at) VALUES (?,?,?,?,?,?,?,?)'),
};

const today = todayStr();
const helpers = [];
const customers = [];

function addHelper(name, phone, locality, services, rate, opts = {}) {
  const email = null;
  const uid = ins.user.run('helper', name, phone, email, hash, locality, null, null, null).lastInsertRowid;
  const nearby = localities.filter((l) => l === locality || rnd() < 0.25).slice(0, 4);
  const idSub = opts.idSubmitted ?? rnd() < 0.7 ? 1 : 0;
  ins.hp.run(uid, opts.bio || pick(BIOS), rate, opts.experience ?? between(1, 15), JSON.stringify(nearby), idSub, idSub ? 'seed-id.png' : null);
  for (const s of services) ins.svc.run(uid, s);
  const days = opts.days || [1, 2, 3, 4, 5, 6].filter(() => rnd() < 0.85);
  const startH = opts.start ?? pick([6, 7, 8]);
  const endH = opts.end ?? pick([17, 18, 20]);
  for (const d of days.length ? days : [1, 2, 3, 4, 5]) ins.av.run(uid, d, startH * 60, endH * 60);
  const h = { id: uid, name, services, rate, locality };
  helpers.push(h);
  return h;
}

function addCustomer(name, phone, locality) {
  const address = `${between(1, 250)}, ${pick(['Shyam Vihar', 'Gandhi Path', 'Ashok Marg', 'Lal Kothi Colony', 'Sector 4'])}, ${locality}`;
  const uid = ins.user.run('customer', name, phone, null, hash, locality, address, 'Parent', '9876500000').lastInsertRowid;
  const c = { id: uid, name, locality, address };
  customers.push(c);
  return c;
}

// --- Demo accounts you can log in with (password for everyone: demo123) ---
const demoHelper = addHelper('Sunita Devi', '9000000101', 'Malviya Nagar', ['Maid', 'Cook'], 250, {
  bio: 'Ten years of experience cooking and cleaning in Malviya Nagar homes. Punctual and honest.',
  experience: 10, idSubmitted: true, days: [1, 2, 3, 4, 5, 6], start: 6, end: 20,
});
const demoCustomer = addCustomer('Demo Customer', '9000000001', 'Malviya Nagar');

// --- Everyone else ---
const phoneOf = (i) => String(9100000000 + i);
for (let i = 0; i < HELPER_NAMES.length; i++) {
  const name = HELPER_NAMES[i];
  if (name === 'Sunita Devi') continue;
  const primary = SERVICES[i % SERVICES.length];
  const services = [primary];
  if (rnd() < 0.4) services.push(pick(SERVICES.filter((s) => s !== primary)));
  const [lo, hi] = RATES[primary];
  addHelper(name, phoneOf(i), localities[i % localities.length], services, Math.round(between(lo, hi) / 10) * 10);
}
for (let i = 0; i < CUSTOMER_NAMES.length; i++) addCustomer(CUSTOMER_NAMES[i], phoneOf(100 + i), localities[(i * 3) % localities.length]);

// --- Helpers for creating bookings with visits ---
function createBooking(c, h, o) {
  const dows = o.dows || [];
  const fields = { type: o.type, start_date: o.start, end_date: o.end, dows, start_min: o.start_min, duration_min: o.duration };
  const created = o.created || addDays(o.start, -2) + ' 10:00:00';
  const id = ins.booking.run(
    c.id, h.id, o.service, o.type, o.start, o.end, JSON.stringify(dows), o.start_min, o.duration, c.locality, c.address,
    o.notes || '', h.rate, o.status, o.counter ? JSON.stringify(o.counter) : null, o.decline_reason || null, o.cancelled_by || null,
    o.expires || null, o.responded ? created : null, created, created
  ).lastInsertRowid;
  const slots = slotsFor(fields);
  if (o.visits) {
    slots.forEach((s, i) => {
      let status = 'scheduled', markedBy = null, conf = 0;
      if (s.date < today) {
        status = o.visitMix ? o.visitMix(i, s) : 'present';
        markedBy = 'customer';
        conf = status === 'present' ? (o.unconfirmedTail && i >= slots.filter((x) => x.date < today).length - 2 ? 0 : 1) : 0;
        if (status === 'leave') markedBy = 'helper';
      }
      ins.visit.run(id, h.id, c.id, s.date, s.start_min, s.end_min, status, markedBy, markedBy ? `${s.date} 20:00:00` : null, conf);
    });
  }
  return { id, slots };
}

// Order-history: completed bookings with reviews (gives trust scores real data)
for (const h of helpers) {
  const n = h === demoHelper ? 3 : between(1, 5);
  for (let k = 0; k < n; k++) {
    const c = pick(customers.filter((x) => x.id !== demoCustomer.id));
    const type = rnd() < 0.5 ? 'recurring' : 'one_time';
    const start = addDays(today, -(70 - k * 12 + between(0, 4)));
    const end = type === 'recurring' ? addDays(start, between(6, 12)) : start;
    const hr = 6 + k * 2; // distinct hours per history entry; history is in the past anyway
    const b = createBooking(c, h, {
      service: pick(h.services), type, start, end, dows: [0, 1, 2, 3, 4, 5, 6], start_min: hr * 60, duration: 60,
      status: 'COMPLETED', visits: true, responded: true,
      visitMix: (i) => (rnd() < 0.06 ? 'absent' : 'present'),
    });
    const r = rnd();
    const rating = r < 0.55 ? 5 : r < 0.85 ? 4 : 3;
    ins.review.run(b.id, c.id, h.id, rating, pick(COMMENTS[rating]));
    if (rnd() < 0.6) ins.review.run(b.id, h.id, c.id, between(4, 5), pick(CUST_COMMENTS));
  }
}

// A few helpers have cancelled or missed requests so trust varies
for (const h of helpers.slice(3, 9)) {
  const c = pick(customers);
  createBooking(c, h, { service: pick(h.services), type: 'one_time', start: addDays(today, -20), end: addDays(today, -20), start_min: 15 * 60, duration: 60, status: 'CANCELLED', cancelled_by: 'helper', visits: false, responded: true, decline_reason: 'Unwell' });
  createBooking(c, h, { service: pick(h.services), type: 'one_time', start: addDays(today, -25), end: addDays(today, -25), start_min: 16 * 60, duration: 60, status: 'EXPIRED', visits: false, responded: false });
}

// --- The demo story: Demo Customer <-> Sunita Devi (demo helper) ---
// 1. An ongoing daily maid booking that started 12 days ago, with attendance + an advance.
const start = addDays(today, -12);
const end = addDays(today, 18);
const ongoing = createBooking(demoCustomer, demoHelper, {
  service: 'Maid', type: 'recurring', start, end, dows: [1, 2, 3, 4, 5, 6], start_min: 8 * 60, duration: 90,
  status: 'ACTIVE', visits: true, responded: true, notes: 'Sweeping, mopping and utensils.', unconfirmedTail: true,
  visitMix: (i, s) => (i === 3 ? 'leave' : i === 6 ? 'absent' : 'present'),
});
ins.payment.run(ongoing.id, 'advance', today.slice(0, 7), 500, 'cash', 'Advance for festival week', 'confirmed', `${today} 09:00:00`);
// 2. A one-time cooking request from another customer waiting for Sunita to answer (try accept / counter / decline).
const other1 = customers.find((c) => c.name === 'Priya Agarwal');
const cookReq = createBooking(other1, demoHelper, {
  service: 'Cook', type: 'one_time', start: addDays(today, 3), end: addDays(today, 3), start_min: 18 * 60, duration: 120,
  status: 'REQUESTED', visits: false, notes: 'Dinner for 8 guests, North Indian veg menu.',
  expires: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
});
// 3. A second pending request that overlaps the first: accepting one auto-declines the other.
const other2 = customers.find((c) => c.name === 'Rohit Bansal');
createBooking(other2, demoHelper, {
  service: 'Cook', type: 'one_time', start: addDays(today, 3), end: addDays(today, 3), start_min: 18 * 60 + 30, duration: 90,
  status: 'REQUESTED', visits: false, notes: 'Small family dinner.',
  expires: new Date(Date.now() + 22 * 3600 * 1000).toISOString(),
});
// 4. Demo Customer has asked another helper, who countered with a different time.
const cookHelper = helpers.find((h) => h !== demoHelper && h.services.some((s) => s === 'Cook' || s === 'Cleaner')) || helpers[1];
const svcName = cookHelper.services.includes('Cook') ? 'Cook' : cookHelper.services[0];
const cStart = addDays(today, 5);
createBooking(demoCustomer, cookHelper, {
  service: svcName, type: 'one_time', start: cStart, end: cStart, start_min: 11 * 60, duration: 60,
  status: 'COUNTERED', visits: false, responded: true, counter: { type: 'one_time', start_date: cStart, end_date: cStart, dows: [], start_min: 12 * 60, duration_min: 60 },
  expires: new Date(Date.now() + 18 * 3600 * 1000).toISOString(),
});
// 5. A finished booking Demo Customer can still review.
const old = createBooking(demoCustomer, helpers.find((h) => h.services.includes('Cleaner')) || helpers[2], {
  service: 'Cleaner', type: 'one_time', start: addDays(today, -6), end: addDays(today, -6), start_min: 14 * 60, duration: 120,
  status: 'COMPLETED', visits: true, responded: true,
});
// favourite + notifications for the demo accounts
db.prepare('INSERT OR IGNORE INTO favorites (customer_id, helper_id) VALUES (?,?)').run(demoCustomer.id, demoHelper.id);
const note = db.prepare('INSERT INTO notifications (user_id, type, title, body, link) VALUES (?,?,?,?,?)');
note.run(demoHelper.id, 'booking_request', 'New Cook request', 'Priya Agarwal - 1 visit, dinner for 8 guests', `/bookings/${cookReq.id}`);
note.run(demoHelper.id, 'attendance', 'Visit marked present', 'Demo Customer marked yesterday\'s visit. Please confirm.', `/bookings/${ongoing.id}`);
note.run(demoCustomer.id, 'booking_countered', 'Counter-offer received', 'A helper suggests a different time for your request.', '/bookings');

for (const h of helpers) recomputeTrust(h.id);

const counts = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
console.log('\nDemo data loaded:');
console.log(`  ${counts('users')} users, ${counts('bookings')} bookings, ${counts('visits')} visits, ${counts('reviews')} reviews`);
console.log('\nLog in with password "demo123":');
console.log('  Customer:  9000000001  (Demo Customer)');
console.log('  Helper:    9000000101  (Sunita Devi)\n');
