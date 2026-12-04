// Load / concurrency test. Run: npm run loadtest
// Builds a big throwaway in-memory database, fires concurrent HTTP requests at the real server,
// prints a results table and writes docs/load-test-results.md (use it in your report's Results chapter).
process.env.DB_PATH = ':memory:';
process.env.BCRYPT_ROUNDS = '4';
process.env.OTP_LOG = '0';

const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../src/db');
const { createApp } = require('../src/app');
const { LOCALITIES, SERVICES, todayStr, addDays } = require('../src/util');

const SECRET = process.env.JWT_SECRET || 'gharhelp-dev-secret-change-me';
const token = (id, role) => jwt.sign({ id, role }, SECRET, { expiresIn: '1h' });
const HELPERS = 3000;
const CUSTOMERS = 400;

function pct(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
async function runConcurrent(total, concurrency, makeReq) {
  const lat = [];
  const statuses = {};
  let i = 0;
  const t0 = performance.now();
  async function worker() {
    while (true) {
      const n = i++;
      if (n >= total) return;
      const s = performance.now();
      const res = await makeReq(n);
      lat.push(performance.now() - s);
      statuses[res.status] = (statuses[res.status] || 0) + 1;
      await res.arrayBuffer?.().catch(() => {});
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const secs = (performance.now() - t0) / 1000;
  lat.sort((a, b) => a - b);
  return {
    total, concurrency, seconds: secs, rps: total / secs, statuses,
    avg: lat.reduce((a, b) => a + b, 0) / lat.length, p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99),
  };
}

(async () => {
  const { server } = createApp();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const hash = bcrypt.hashSync('x', 4);
  const locs = Object.keys(LOCALITIES);

  // --- bulk-seed directly in SQL (fast) ---
  db.transaction(() => {
    const u = db.prepare('INSERT INTO users (role, name, phone, password_hash, locality, address, phone_verified) VALUES (?,?,?,?,?,?,1)');
    const hp = db.prepare('INSERT INTO helper_profiles (user_id, bio, rate_per_visit, experience_years, areas, trust_score) VALUES (?,?,?,?,?,?)');
    const sv = db.prepare('INSERT INTO helper_services (helper_id, service) VALUES (?,?)');
    const av = db.prepare('INSERT INTO availability (helper_id, dow, start_min, end_min) VALUES (?,?,?,?)');
    for (let i = 0; i < HELPERS; i++) {
      const loc = locs[i % locs.length];
      const id = u.run('helper', `Helper ${i}`, String(8000000000 + i), hash, loc, null).lastInsertRowid;
      hp.run(id, 'load test', 150 + (i % 40) * 10, i % 15, JSON.stringify([loc]), 60 + (i % 40));
      sv.run(id, SERVICES[i % SERVICES.length]);
      for (let d = 0; d < 7; d++) av.run(id, d, 360, 1200);
    }
    for (let i = 0; i < CUSTOMERS; i++) {
      u.run('customer', `Customer ${i}`, String(7000000000 + i), hash, locs[i % locs.length], `${i} Load Test Road, ${locs[i % locs.length]}`);
    }
  })();
  const helperIds = db.prepare("SELECT id FROM users WHERE role = 'helper'").all().map((r) => r.id);
  const custIds = db.prepare("SELECT id FROM users WHERE role = 'customer'").all().map((r) => r.id);
  const ctok = custIds.map((id) => token(id, 'customer'));
  const results = [];
  const auth = (t) => ({ Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });

  // 1. Search under load
  const search = await runConcurrent(2000, 50, (n) =>
    fetch(`${base}/api/helpers?service=${encodeURIComponent(SERVICES[n % SERVICES.length])}&locality=${encodeURIComponent(locs[n % locs.length])}`, { headers: auth(ctok[n % ctok.length]) })
  );
  results.push({ name: `Helper search (${HELPERS} helpers in database)`, ...search });

  // 2. Many different customers booking many different helpers at once
  const date = addDays(todayStr(), 2);
  const bookings = await runConcurrent(CUSTOMERS, 50, (n) =>
    fetch(`${base}/api/bookings`, {
      method: 'POST', headers: auth(ctok[n]),
      body: JSON.stringify({
        helper_id: helperIds[(n * 7) % HELPERS], service: SERVICES[((n * 7) % HELPERS) % SERVICES.length], type: 'one_time',
        start_date: date, start_min: 600, duration_min: 60, address: `${n} Load Test Road`,
      }),
    })
  );
  results.push({ name: 'Create booking requests (distinct helpers)', ...bookings });

  // 3. Contention: every customer asks the SAME helper for the SAME slot, helper accepts all at once
  const target = helperIds[5];
  const tService = SERVICES[5 % SERVICES.length];
  const contendDate = addDays(todayStr(), 3);
  const reqIds = [];
  const reqs = await runConcurrent(CUSTOMERS, 50, async (n) => {
    const res = await fetch(`${base}/api/bookings`, {
      method: 'POST', headers: auth(ctok[n]),
      body: JSON.stringify({ helper_id: target, service: tService, type: 'one_time', start_date: contendDate, start_min: 720, duration_min: 60, address: `${n} Contention Road` }),
    });
    const clone = res.clone();
    const j = await clone.json();
    if (j.booking) reqIds.push(j.booking.id);
    return res;
  });
  results.push({ name: 'Contended slot: simultaneous requests for one helper', ...reqs });
  const htok = token(target, 'helper');
  const accepts = await runConcurrent(reqIds.length, 50, (n) =>
    fetch(`${base}/api/bookings/${reqIds[n]}/accept`, { method: 'POST', headers: auth(htok), body: '{}' })
  );
  results.push({ name: 'Contended slot: accept all at once (only 1 may succeed)', ...accepts });

  // --- invariants ---
  const visits = db.prepare("SELECT helper_id, date, start_min, end_min FROM visits WHERE status != 'cancelled'").all();
  const seen = new Map();
  let overlaps = 0;
  for (const v of visits) {
    const k = `${v.helper_id}|${v.date}`;
    const list = seen.get(k) || [];
    if (list.some((x) => x.start_min < v.end_min && x.end_min > v.start_min)) overlaps++;
    list.push(v);
    seen.set(k, list);
  }
  const wins = accepts.statuses[200] || 0;
  const contendedVisits = db.prepare("SELECT COUNT(*) AS n FROM visits WHERE helper_id = ? AND date = ? AND status != 'cancelled'").get(target, contendDate).n;

  // --- report ---
  const f = (x) => x.toFixed(1);
  let md = '# GharHelp load test results\n\n';
  md += `Run on ${new Date().toISOString().slice(0, 10)}, Node ${process.version}, SQLite (better-sqlite3), single process.\n`;
  md += `Dataset: ${HELPERS} helpers, ${CUSTOMERS} customers.\n\n`;
  md += '| Scenario | Requests | Concurrency | Req/s | Avg ms | p50 ms | p95 ms | p99 ms | Status codes |\n|---|---|---|---|---|---|---|---|---|\n';
  for (const r of results) {
    md += `| ${r.name} | ${r.total} | ${r.concurrency} | ${f(r.rps)} | ${f(r.avg)} | ${f(r.p50)} | ${f(r.p95)} | ${f(r.p99)} | ${JSON.stringify(r.statuses)} |\n`;
  }
  md += `\n**Double-booking check**\n\n- Overlapping visit pairs found across the whole database: **${overlaps}**\n`;
  md += `- Accepts that succeeded for the contended slot: **${wins}** (expected 1)\n`;
  md += `- Visits stored for that helper at that slot: **${contendedVisits}** (expected 1)\n`;
  console.log('\n' + md);
  const out = path.join(__dirname, '..', '..', 'docs');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'load-test-results.md'), md);
  console.log(`Saved to ${path.join('docs', 'load-test-results.md')}`);
  server.close();
  process.exit(overlaps === 0 && wins === 1 && contendedVisits === 1 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
