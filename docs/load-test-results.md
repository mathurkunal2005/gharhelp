# GharHelp load test results

Run on 2026-12-03, Node v22.23.5, SQLite (better-sqlite3), single process.
Dataset: 3000 helpers, 400 customers.

| Scenario | Requests | Concurrency | Req/s | Avg ms | p50 ms | p95 ms | p99 ms | Status codes |
|---|---|---|---|---|---|---|---|---|
| Helper search (3000 helpers in database) | 2000 | 50 | 394.5 | 125.5 | 116.7 | 131.2 | 1054.0 | {"200":2000} |
| Create booking requests (distinct helpers) | 400 | 50 | 773.7 | 62.1 | 46.7 | 124.9 | 441.9 | {"201":400} |
| Contended slot: simultaneous requests for one helper | 400 | 50 | 731.1 | 67.5 | 71.2 | 87.9 | 88.3 | {"201":400} |
| Contended slot: accept all at once (only 1 may succeed) | 400 | 50 | 1346.1 | 36.9 | 35.7 | 55.6 | 56.6 | {"200":1,"409":399} |

**Double-booking check**

- Overlapping visit pairs found across the whole database: **0**
- Accepts that succeeded for the contended slot: **1** (expected 1)
- Visits stored for that helper at that slot: **1** (expected 1)
