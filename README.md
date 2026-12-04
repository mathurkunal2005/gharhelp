# GharHelp

A platform to find, book and manage trusted local household help (maids, cooks, drivers, tutors and more).
Helpers accept or decline every request themselves. Recurring bookings, daily attendance, advances and
monthly statements are tracked in one place. Quality is measured by a **trust score** built from real activity.

B.Tech CSE Major Project (BCO519A). No admin panel and no payment gateway by design: verification is by phone OTP
plus an optional ID upload badge, and payments (cash/UPI) are *recorded*, not processed.

## Run it (2 minutes)

You need **Node.js 20 or newer** (check with `node -v`; download from https://nodejs.org if needed). Nothing else:
the database is a single SQLite file created automatically.

```bash
cd gharhelp
npm run demo
```

That installs everything, builds the UI, loads demo data and starts the app at **http://localhost:4000**.

Next time, just run `npm start`. (`npm run seed` wipes the database and reloads the demo data.)

### Demo logins (password `demo123`)

| Role | Phone | Name |
|---|---|---|
| Customer | `9000000001` | Demo Customer |
| Helper | `9000000101` | Sunita Devi |

The login page also has one-click demo buttons. Open the app in two browser windows (one customer, one helper) to
see live notifications.

**OTP:** this is a demo, so no SMS is sent. The OTP appears on screen and in the terminal. Everything the platform
"sends" (SMS/email, SOS to your emergency contact) is logged on the **Demo SMS and email log** page (Account page).

### Things to try
1. As the helper: accept the *Cook* request from Priya. The overlapping request from Rohit is declined automatically.
2. As the helper: suggest a different time on a request (counter-offer). As the customer: accept it.
3. As the customer: open the ongoing *Maid* booking, mark a visit present, record an advance and a salary payment.
   As the helper: confirm the visit and the payment. Watch the monthly statement change.
4. Report a helper from three different customer accounts: the profile is suspended automatically; the helper can appeal.
5. Press SOS on a running booking and check the demo SMS log.

## Features

- Phone-OTP signup and login, customer and helper roles, JWT sessions
- Helper profile: services, rate, localities, weekly availability, ID badge, on/off switch
- Search with filters (service, locality, day, price, rating) and ranking by trust, closeness and price
- Booking: one-time or recurring, validated against availability, **no double booking**
- Helper decisions: accept, decline, counter-offer; requests expire after 24 hours
- Auto-decline of overlapping pending requests when one is accepted
- Attendance per visit (present / absent / leave) with confirm or dispute by the other side
- Advances and monthly statements (earned, advances, paid, due), payment confirmation by the helper
- Two-way reviews, trusted-helpers list, block, report, SOS with emergency contact
- Trust score and automatic suspension after reports from 3 different customers (appeal after a cooling-off period)
- Live notifications (Socket.io), reminders for tomorrow's visits, demo SMS/email log
- Privacy: phone numbers and full addresses stay hidden until a request is accepted

## How it works

**Booking states:** `REQUESTED → ACCEPTED / DECLINED / EXPIRED / COUNTERED → ACTIVE → COMPLETED` (or `CANCELLED`).
A scheduled job (every minute) expires old requests, activates and completes bookings and sends reminders.

**No double booking:** accepting a booking runs inside one SQLite transaction that re-checks the helper's visits for
overlaps and then inserts the new visits. Requests that clash with already accepted visits are rejected up front.

**Trust score (0-100)**

```
score = 100 * ( 0.50 * rating/5 + 0.20 * completion + 0.20 * response + 0.10 * attendance ) - report_penalty
```

Each part is smoothed with a prior so new helpers start around 75 and one review cannot swing the score.
`completion` = accepted jobs not cancelled by the helper, `response` = requests answered in time,
`attendance` = visits attended vs no-shows, `report_penalty` = 10 per distinct open reporter (max 30).

**Statement for a month:** `earned = counted visits × rate`; `due = earned - advances - salary paid`.
Visits marked present and not disputed are counted.

## Tests

```bash
npm test          # 13 API tests: auth, validation, booking flow, counter-offers, jobs, attendance, payments, trust, safety, concurrency
npm run loadtest  # 3,000 helpers, 400 concurrent users; writes docs/load-test-results.md
```

Tests use a throwaway in-memory database, so your data is never touched.
See `docs/load-test-results.md` for the numbers to quote in your report, and `docs/REPORT_NOTES.md` for chapter-wise notes.

## Project layout

```
server/   Express + SQLite (better-sqlite3) API, background jobs, tests, seed data
  src/app.js, index.js          app setup, server start
  src/db.js                     schema (SQLite)
  src/bookingService.js         availability, conflict detection, accept, statements
  src/trust.js                  trust score and auto-suspension
  src/jobs.js                   expiry, activation, completion, reminders
  src/routes/                   auth, helpers (search/profile), bookings, social (favorites/blocks/reports/SOS/notifications)
  test/                         api.test.js, load.test.js
client/   React (Vite) single-page app
  src/pages/                    Search, HelperProfile, Bookings, BookingDetail, Dashboard, Ledger, MyProfile, ...
docs/     load-test results and report notes
```

## Development mode (optional)

Two terminals, with live reload for the UI at http://localhost:5173:

```bash
npm run dev:server
npm run dev:client
```

## Settings (environment variables, all optional)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Server port |
| `JWT_SECRET` | dev value | Set this to any long random string if you deploy |
| `OTP_MODE` | shown | `hidden` stops the API from returning the OTP (use if you hook up a real SMS provider) |
| `APPEAL_COOLDOWN_DAYS` | `7` | Days a suspended helper must wait before appealing |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | unset | If set, important alerts are also emailed |
| `DB_PATH` | `server/data/gharhelp.db` | Database file location |

## Limits (good for the "Future scope" chapter)

- IDs are not verified (an admin verification panel could be added)
- OTP, SMS and payments are simulated; a real SMS provider and a payment gateway could be integrated
- Distance uses approximate locality coordinates instead of a maps API
- Single-server SQLite; a larger deployment would move to PostgreSQL


## Deploy online (Render, free)

1. Push this folder to a GitHub repository.
2. On render.com: **New > Blueprint**, pick the repo. `render.yaml` sets everything up (build, start, health check, a generated `JWT_SECRET`).
3. When the deploy finishes you get a public `https://gharhelp-xxxx.onrender.com` URL.

Notes: the free plan sleeps after ~15 min idle (first load takes ~30 s) and its disk is temporary, so the database is re-seeded with demo data on each restart (`SEED_ON_EMPTY=true`). For permanent data, attach a Render disk and set `DB_PATH` and `UPLOAD_DIR` to paths on it.
