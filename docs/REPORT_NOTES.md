# Notes for your project report

Use these as raw material for the chapters in the JECRC format. Write the final text in your own words, add your own
screenshots, and add real literature citations (the literature review needs proper references that you have read).

## Problem statement
Households in Indian cities hire domestic help (maids, cooks, drivers, tutors) mostly through word of mouth. There is no
simple way to compare helpers, no record of attendance, advances or payments (so disputes are common), and no
structured way to build trust. Helpers also lose out because they have no verifiable track record.

## Objectives
1. Build a platform where customers can discover helpers and book them with clear availability.
2. Let helpers stay in control by accepting, declining or countering every request.
3. Track recurring work: attendance, advances and monthly dues, with confirmation from both sides.
4. Measure helper reliability with a transparent trust score.
5. Provide safety tools (block, report, SOS) without needing a central admin.
6. Guarantee that a helper is never double booked, even under many simultaneous requests.

## Scope
Web application (responsive) for customers and helpers. Out of scope: real payment processing, real SMS, identity
verification by an authority, native mobile apps.

## System requirements
- Software: Node.js 20+, a modern browser. Database: SQLite (embedded).
- Hardware: any laptop; no GPU.
- Libraries: Express, better-sqlite3, Socket.io, node-cron, jsonwebtoken, bcryptjs, multer, React, Vite, React Router.

## Architecture
Browser (React SPA) -> REST API (Express) -> SQLite. Socket.io pushes live notifications. A cron job runs every minute
(expire requests, activate/complete bookings, reminders). The server also serves the built React app, so one process
runs everything.

## Main modules
Authentication (OTP + JWT), Helper profile and availability, Search and ranking, Booking engine (state machine,
conflict detection), Attendance, Payments ledger, Reviews and trust score, Safety (block, report, SOS, auto-suspension),
Notifications.

## Database tables
users, helper_profiles, helper_services, availability, bookings, visits, payments, reviews, complaints, blocks,
favorites, notifications, sos_events, outbox. (See `server/src/db.js` for columns and constraints.)

## Algorithms worth explaining
- Slot generation for recurring bookings (dates between start and end that match chosen weekdays).
- Overlap test: two slots on the same date clash if `a.start < b.end AND a.end > b.start`.
- Atomic accept inside a transaction, then auto-decline of overlapping pending requests.
- Search ranking: `0.60 * trust/100 + 0.25 * proximity + 0.15 * price score`.
- Trust score formula with smoothing priors (see README).
- Haversine distance between localities.

## Testing
- 13 automated API tests (`npm test`) covering validation, full booking flow, counter-offers, expiry, attendance,
  payment arithmetic, reviews and trust, cancellation, safety, uploads and concurrency.
- Load test (`npm run loadtest`): see `docs/load-test-results.md` for latency percentiles and the double-booking check.
  Note that SQLite with one Node process serialises writes, so the double-booking guarantee comes from the transaction
  and the conflict check, which is what the test verifies.

## Results chapter ideas
- Table of test cases and outcomes.
- Load test table (copy from `docs/load-test-results.md`).
- Screenshots: search, helper profile, booking form, helper dashboard, booking detail (attendance and statement),
  notifications, SOS demo log.
- A small experiment: show how the trust score changes with reviews, cancellations and reports.

## Future scope
Admin verification panel, real SMS/payment integration, maps-based distance, mobile app, multilingual UI (Hindi),
PostgreSQL deployment, recommendation of helpers from past bookings.
