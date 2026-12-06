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

The recorded project verification includes 29 backend tests, a passing frontend production build, focused dashboard/SLA/activity checks, and the isolated Step 16 tests for PDF acknowledgement, rating authorization/duplicate rejection and company-scoped CSV export. The latest full suite is not rerun as part of submission documentation.

## Security and repository hygiene

Do not commit passwords, tokens or environment files. `.gitignore` excludes `backend/.env`, frontend environment files, `DEMO_CREDENTIALS.md`, dependencies, build output and logs. Use the ignored demo credentials only for local QA and never publish them.

For the classroom walkthrough, see [DEMO_GUIDE.md](DEMO_GUIDE.md). Step-specific implementation notes are in [backend/STEP1.md](backend/STEP1.md), [backend/STEP2.md](backend/STEP2.md), [backend/STEP3.md](backend/STEP3.md), [backend/STEP4.md](backend/STEP4.md), [frontend/STEP5.md](frontend/STEP5.md), [frontend/STEP6D_FINAL.md](frontend/STEP6D_FINAL.md) and [frontend/STEP7_FINAL_QA.md](frontend/STEP7_FINAL_QA.md).
