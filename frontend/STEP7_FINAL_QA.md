# The Clear Path — Step 7 Final QA

## Final verification

| Area | Result | Evidence |
|---|---|---|
| Backend port 8000 | PASS | Health endpoint returned 200. |
| Frontend port 5173 | PASS | `http://localhost:5173` returned 200. |
| Active database | PASS | Live demo login/API access confirmed `theclearpath_demo`. |
| Real dashboard totals | PASS | Admin totals matched direct MongoDB status counts. |
| Dashboard groupings | PASS | Category, level, ageing, breach-rate, and average-resolution fields present; focused dashboard tests passed. |
| Contractor scope | PASS | Dashboard/list restricted to the contractor company. |
| Officer scope | PASS | Level 1 assigned queue/detail access passed. |
| Admin access | PASS | Users, companies, packages, routing, holidays, and test-clock GET endpoints returned 200. |
| Privacy | PASS | Contractor notes and internal attachments remained hidden/denied. |
| Test clock | PASS | Admin endpoint available; demo clock remains disabled. |

Demo database status counts at verification: Submitted 0, Acknowledged 0, Under Review 0, Awaiting Contractor 0, Resolved 0, Closed 1, Reopened 1. Existing QA records were not changed.

## Tests executed

- `node --test backend/test/dashboard.test.js`: 5 passed, 0 failed.
- Earlier focused verification: SLA/clock tests 9 passed; activity tests 8 passed.
- Live API smoke checks covered contractor, Level 1, and Admin login, dashboard, grievance list/detail, notifications, privacy, and admin endpoints.
- No Playwright or full-suite run was performed.

## Local run instructions

With MongoDB running on port 27017 and [backend/.env](../backend/.env) set to `theclearpath_demo`:

```powershell
npm start
```

This starts the backend on port 8000 and Vite on port 5173. Alternatively use `npm start --prefix backend` and `npm run dev --prefix frontend` in separate terminals. Open `http://localhost:5173`.

## Demo login and workflow

Use the existing ignored [DEMO_CREDENTIALS.md](../DEMO_CREDENTIALS.md) for Admin, Contractor, Level 1, Level 2, and Level 3 accounts. Never publish its passwords.

For escalation demonstration, submit or use an isolated grievance, set the Admin Test Clock beyond its persisted deadline, run the worker/server process once, and inspect the assigned officer, SLA history, audit records, and notifications. Verify Level 1 → Level 2 → Level 3 → Breached. Reset the clock immediately; production disables it.

## MongoDB Compass

Connect to `mongodb://127.0.0.1:27017`, select `theclearpath_demo`, and inspect `users`, `companies`, `packages`, `grievances`, `auditlogs`, `notificationoutboxes`, and `attachments`. Do not select or modify `theclearpath`.

## Readiness and limitations

The project is ready for the verified API-backed demo. Browser interaction was not repeated; the frontend smoke check and API integration passed. Level 2/Level 3/Admin login screens were not individually browser-tested in this pass, and no assignment variant was selected or implemented.
