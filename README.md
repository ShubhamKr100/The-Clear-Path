# The Clear Path

The Clear Path is a contractor grievance redressal portal for Rodic Consultants. Contractors submit project grievances, officers process them through a controlled workflow, and overdue cases escalate automatically with SLA, audit, notification and privacy controls.

## Technology and architecture

- React 18, Vite and plain CSS frontend
- Node.js and Express backend
- MongoDB with Mongoose persistence
- Opaque bearer sessions with scrypt password hashing
- Vite `/api` proxy to the Express API

The frontend runs on port 5173, the backend on port 8000, and MongoDB on port 27017. The backend loads its connection from `backend/.env`; the demo environment uses `theclearpath_demo`. Never replace an existing environment file or point QA at the original `theclearpath` database.

## Roles

- Contractor: submit and track only the contractor company's grievances, reply to information requests, accept or dispute resolutions, rate closed cases, download permitted acknowledgements and export permitted records.
- Level 1 officer: handle assigned package grievances, acknowledge, review, request information, resolve, add private notes and internal attachments.
- Level 2 and Level 3 officers: handle grievances assigned after escalation.
- Admin: manage users, packages/companies where supported, routing rules, holidays, dashboard monitoring and the development-only test clock.

## Workflow and SLA

`Submitted -> Acknowledged -> Under Review <-> Awaiting Contractor -> Resolved -> Closed`

Contractors may dispute a resolution within the common 10-day window; automatic closure occurs after 10 working days without a contractor response. SLA deadlines use IST, skip Sundays, second/fourth Saturdays and MongoDB holidays, and use the after-18:00 submission rule. Level 1 acknowledgement is 2 working days, Level 1 resolution is 7, and Level 2/3 resolution is 5. Missed deadlines escalate Level 1 -> Level 2 -> Level 3 -> Breached. Pauses and revised deadlines are persisted, and worker processing is restart- and concurrency-safe.

Selected Assignment 2 variant: **Variant A**. A grievance amount strictly greater than ₹25,00,000 starts at the configured Level 2 officer and receives the Level 2 five-working-day SLA. Amounts at or below the threshold, and grievances without an amount, use normal Level 1 routing. Variants B, C and D are not implemented.

The effective receipt date is day zero. Exactly 18:00 IST keeps that working date; later or nonworking receipts move to the next working date. A deadline is missed only after it passes. Escalations use the missed deadline, not the worker restart time. Reopening retains the deadline; holiday edits do not rewrite existing deadlines. Contractor waits extend the current deadline by the working-day fraction paused, preserving the original deadline.

The background worker runs independently of browser requests. Business changes persist their audit and notification events with the source record; retries use unique event keys to avoid duplicate deliveries. Email notifications are recorded in the outbox, not sent by SMTP.

## Local setup

1. Install Node.js 22+, npm and MongoDB.
2. Start MongoDB on port 27017.
3. Preserve the existing `backend/.env` with `PORT=8000` and the intended `MONGODB_URI`.
4. Install dependencies only when needed:

```powershell
npm install
npm install --prefix backend
npm install --prefix frontend
```

5. Start both applications from the project root:

```powershell
npm start
```

Open `http://localhost:5173`. The API health check is `GET http://localhost:8000/api/health`.

For separate terminals, use `npm run start --prefix backend` and `npm run dev --prefix frontend`. Do not start duplicate processes on ports 8000 or 5173.

## First administrator

From the project root, run this PowerShell sequence. It prompts without echoing the password and does not put it in command history. It creates a new admin only; it never replaces an existing user. No demo credentials or admin accounts are created automatically.

```powershell
$adminName = Read-Host 'Administrator name'
$adminEmail = Read-Host 'Administrator email'
$adminSecret = Read-Host 'Password (12–128 characters)' -AsSecureString
$adminCredential = [System.Net.NetworkCredential]::new('', $adminSecret)
@{ name = $adminName; email = $adminEmail; password = $adminCredential.Password } | ConvertTo-Json -Compress | node backend/scripts/create-admin.js
Remove-Variable adminSecret,adminCredential
```

## Main API areas

All protected routes use `Authorization: Bearer <session token>`.

- Authentication: `/api/auth/login`, `/api/auth/me`, `/api/auth/logout`
- Grievances: `/api/grievances`, `/api/grievances/:id`, status, replies, reopen, attachments and duplicates
- Routing and administration: `/api/admin/users`, `/api/admin/routing-rules`, `/api/admin/holidays`
- Operations: notifications, audit history, private notes, internal attachments and `/api/dashboard`
- Submission extras: `/api/grievances/:id/acknowledgement.pdf`, `/api/grievances/:id/rating`, `/api/grievances/export.csv`

The backend applies company, assignment and role authorization. Private notes and internal attachments are excluded from contractor responses and exports.

## Development test clock

Only in development, an admin can view, set, advance and reset the persisted test clock through the Admin Test Clock screen/API. SLA, escalation and automatic closure use it when enabled. Reset it after a demonstration; production disables this feature.

## Verification evidence

With MongoDB running, use `npm test --prefix backend` for backend checks and `npm run build --prefix frontend` for the production build. The optional browser fixture uses temporary ports and per-run collections; enter `stop` in its terminal for targeted cleanup. Never drop a shared database to remove test data.


The recorded project verification includes 29 backend tests, a passing frontend production build, focused dashboard/SLA/activity checks, and the isolated Step 16 tests for PDF acknowledgement, rating authorization/duplicate rejection and company-scoped CSV export. The latest full suite is not rerun as part of submission documentation.

## Security and repository hygiene

Do not commit passwords, tokens or environment files. `.gitignore` excludes `backend/.env`, frontend environment files, `DEMO_CREDENTIALS.md`, dependencies, build output and logs. Use the ignored demo credentials only for local QA and never publish them.

For the classroom walkthrough, see [DEMO_GUIDE.md](DEMO_GUIDE.md).
