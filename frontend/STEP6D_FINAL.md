# The Clear Path — Step 6D Final QA

## Completed features

- Demo backend uses `theclearpath_demo` after loading [../backend/.env](../backend/.env).
- Contractor ownership and Level 1 assignment checks passed.
- Valid acknowledgement, review, awaiting-contractor reply, resolution, closure, and dispute/reopen workflows passed.
- Notifications and audit records persisted in MongoDB with no duplicate event keys observed.
- Contractor privacy and authorized officer private-note access passed.
- Cross-company grievance access was denied with an isolated QA fixture.

## Verified workflows and results

- Existing QA grievance remains `Reopened`.
- Isolated closure QA grievance remains `Closed`.
- SLA deadlines, level, and assigned officer remained present and consistent.
- Invalid contractor/officer status transitions were rejected.
- Contractor detail, audit, notification, and attachment-list responses contained no private-note data.
- Internal attachment protection passed: an isolated PDF fixture was persisted on the authorized grievance; the assigned officer could list and download it, while the contractor could neither list nor download it.

## Focused test results

All focused API/database checks passed. The frontend smoke check returned HTTP 200 on `http://localhost:5173`. No full test suite or Playwright run was performed.

## Remaining limitations

- No known security verification blockers remain for the tested demo workflows. The internal attachment fixture remains as QA data in `theclearpath_demo`.
- Demo credentials remain in the ignored root `DEMO_CREDENTIALS.md`; never commit or publish that file.

## MongoDB demo setup

Start local MongoDB on port 27017. The backend environment must use `theclearpath_demo`; do not use the original `theclearpath` database for QA.

## Run locally

From the project root, with MongoDB running:

```powershell
npm start --prefix backend
npm run dev --prefix frontend
```

Use `http://localhost:5173`; the Vite `/api` proxy targets backend port 8000.

## Role testing

Use the existing ignored demo credentials for Contractor, Level 1, Level 2, Level 3, and Admin. Verify each role only through its authorized dashboard, grievance scope, notifications, and administrative actions. Do not expose passwords or tokens.


