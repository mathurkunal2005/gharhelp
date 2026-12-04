// SQLite database (single file, zero setup). Set DB_PATH=:memory: for tests.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'gharhelp.db');
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('customer','helper')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  password_hash TEXT NOT NULL,
  locality TEXT,
  address TEXT,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  otp_code TEXT,
  otp_expires INTEGER,
  emergency_name TEXT,
  emergency_phone TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS helper_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio TEXT DEFAULT '',
  rate_per_visit INTEGER NOT NULL DEFAULT 0,
  experience_years INTEGER NOT NULL DEFAULT 0,
  areas TEXT NOT NULL DEFAULT '[]',
  id_doc TEXT,
  id_submitted INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  trust_score REAL NOT NULL DEFAULT 75,
  rating_avg REAL,
  rating_count INTEGER NOT NULL DEFAULT 0,
  suspended INTEGER NOT NULL DEFAULT 0,
  suspended_at TEXT,
  last_appeal_at TEXT
);

CREATE TABLE IF NOT EXISTS helper_services (
  helper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service TEXT NOT NULL,
  PRIMARY KEY (helper_id, service)
);

CREATE TABLE IF NOT EXISTS availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  helper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dow INTEGER NOT NULL CHECK (dow BETWEEN 0 AND 6),
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_availability_helper ON availability(helper_id, dow);
CREATE INDEX IF NOT EXISTS idx_helper_services_service ON helper_services(service, helper_id);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  helper_id INTEGER NOT NULL REFERENCES users(id),
  service TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('one_time','recurring')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  dows TEXT NOT NULL DEFAULT '[]',
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  locality TEXT,
  address TEXT,
  notes TEXT DEFAULT '',
  rate INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED',
  counter_json TEXT,
  decline_reason TEXT,
  cancelled_by TEXT,
  expires_at TEXT,
  responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_helper ON bookings(helper_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id, status);

CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  helper_id INTEGER NOT NULL,
  customer_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','present','absent','leave','cancelled')),
  marked_by TEXT,
  marked_at TEXT,
  confirm_state INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  reminded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_visits_helper_date ON visits(helper_id, date);
CREATE INDEX IF NOT EXISTS idx_visits_booking ON visits(booking_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('salary','advance')),
  period TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','confirmed','disputed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  reviewee_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (booking_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews(reviewee_id);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  target_id INTEGER NOT NULL REFERENCES users(id),
  booking_id INTEGER,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_complaints_target ON complaints(target_id, status);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  helper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (customer_id, helper_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  link TEXT DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read);

CREATE TABLE IF NOT EXISTS sos_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  booking_id INTEGER,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Demo delivery log: every "SMS" / "email" the platform would send.
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  channel TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migration for databases created before the rating columns existed.
const cols = db.prepare('PRAGMA table_info(helper_profiles)').all().map((c) => c.name);
if (!cols.includes('rating_avg')) db.exec('ALTER TABLE helper_profiles ADD COLUMN rating_avg REAL');
if (!cols.includes('rating_count')) db.exec('ALTER TABLE helper_profiles ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0');

function addCol(table, col, def) {
  const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!have.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addCol('visits', 'live', 'TEXT');
addCol('visits', 'live_at', 'TEXT');
addCol('bookings', 'share_token', 'TEXT');
addCol('reviews', 'tags', "TEXT NOT NULL DEFAULT '[]'");
db.exec('CREATE INDEX IF NOT EXISTS idx_bookings_share ON bookings(share_token)');
addCol('helper_profiles', 'upi_id', 'TEXT');
addCol('visits', 'arrival_code', 'TEXT');
addCol('visits', 'arrival_tries', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS helper_leaves (
  helper_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  PRIMARY KEY (helper_id, date)
);
CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS due_reminders (
  booking_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (booking_id, period, day)
);`);
db.exec(`CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_booking ON messages(booking_id, id);`);

module.exports = db;
