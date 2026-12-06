# The Clear Path

**Contractor Grievance Redressal System with SLA and Automatic Escalation**

A contractor waiting for a bill to clear and a package engineer waiting for a missing document have different versions of the same problem: who needs to act next, and by when? The Clear Path gives both sides one case record. It names the responsible officer, shows the deadline, and records why the deadline or the assignment changed.

This is a case-study implementation for **Rodic Consultants — Full Stack Developer Case Study, Assignment 2, Variant A**. See the [assignment brief](file%20assingment/Full%20Stack%20Developer%20Case%20Study%20Assignment.pdf) and [classroom demonstration guide](DEMO_GUIDE.md).

## The problem

A late drawing approval can hold up an inspection; a delayed inspection or RFI can, in turn, hold up payment. Land access and utility shifting may involve a different officer altogether. A chain of emails records the conversation, but rarely shows how many working days are left or whether someone has escalated a missed commitment. The assignment asks for more than a ticket register: package-specific ownership, a clock that stops while the contractor owes a reply, and escalation that happens even when nobody has the dashboard open.

## Who uses it

| Role | Objective, access and actions |
| --- | --- |
| Contractor | Submit against an authorized project package, track the company's cases, upload evidence, reply to requests, accept or dispute a resolution, and rate a closed case. Other companies' cases and internal notes are not part of this view. |
| Level 1 — package engineer | Acknowledge and investigate assigned cases. Ask for information, record a private note, attach a file or resolve with a written response. |
| Level 2 — project director | Handle assigned escalations and high-value cases routed directly to Level 2. The role does not grant access to every Level 1 case. |
| Level 3 — chief engineer | Handle cases assigned at the final escalation level. A further missed deadline is recorded as a breach, not sent to a fictional fourth level. |
| Administrator | Monitor cases across companies; manage companies, packages, users, routing rules and holidays; download management reports. Administrative visibility is not an assigned officer's permission to resolve cases or write private officer notes. |

## Working with a grievance

The submission form captures the package, category, subject and description, with optional amount, bill/RFI reference and attachment. The seven categories are payment delay, RFI or inspection delay, drawing approval delay, land or site hindrance, utility shifting, extension of time, and Other. Choosing Other requires an explanation.

1. The API checks the contractor's identity, company and package access. The package must be registered; typing a name is not registration.
2. The package/category pair must have a routing rule with three active officers in the correct roles. A missing rule needs an administrator's decision. There is no fallback assignment.
3. On submission, the service snapshots that route, selects the starting level using Variant A, and saves the assignment, deadlines and initial event. Editing the rule later does not redirect an existing case.
4. The assigned officer reviews the case. Requesting information pauses the clock; the contractor's reply resumes review. A missed deadline changes responsibility, not the identity of the case.
5. A written resolution goes back to the contractor. Acceptance closes the case; a timely dispute reopens it for review. With no response, the worker closes it after ten working days.

```mermaid
flowchart TD
    A[Contractor submits] --> B[Validate package and routing rule]
    B --> C{Amount above 25 lakh?}
    C -->|Yes| D[Assign Level 2]
    C -->|No| E[Assign Level 1]
    D --> F[Set SLA and begin officer workflow]
    E --> F
    F -->|Information needed| G[Awaiting contractor: pause]
    G -->|Contractor replies| F
    F -->|Deadline missed| H[Escalate or record final breach]
    H --> F
    F -->|Written resolution| I[Resolved]
    I -->|Accepted or auto-closed| J[Closed]
    I -->|Disputed in time| K[Reopened]
    K --> F
```

**Tracking:** New cases receive a year-based reference such as `TCP-2026-0001`. Legacy UUID-style references have a shorter display alias without changing the stored number or detail link. The register supports search by subject, reference or related reference, status and level filters, sorting and pagination. The detail screen brings together the public conversation, timeline, attachments and SLA history.

**Duplicate review:** When enabled, the API looks back 30 days for the same contractor, company, package and category. It compares sets of normalized subject words and flags an overlap score of at least 0.6. The contractor can inspect a match, link it, or continue without linking. Despite the configuration flag's name, this is a warning, not a blanket ban on similar submissions.

**Priority and notifications:** Priority badges use remaining SLA, amount and category to help officers choose what to inspect first. They do not change the route or deadline. Users have recipient-specific in-app notifications and can mark them read. The lifecycle worker also records near-deadline reminders.

## Variant A: where the case starts

| Amount involved | Starting officer | Resolution SLA |
| --- | --- | --- |
| Not supplied, or ₹20 lakh | Level 1 | 7 working days |
| ₹25,00,000 exactly | Level 1 | 7 working days |
| ₹25,00,001 | Level 2 | 5 working days |
| ₹5 crore | Level 2 | 5 working days |

The comparison is **strictly greater than ₹25 lakh**. A direct Level 2 assignment uses the configured Level 2 officer and has no Level 1 acknowledgement deadline. It is an initial assignment, not a missed-SLA escalation.

## How the SLA clock works

| Level | Acknowledgement | Resolution | On a missed applicable deadline |
| --- | --- | --- | --- |
| 1 | 2 working days | 7 working days | Assign Level 2 |
| 2 | No separate deadline | 5 working days | Assign Level 3 |
| 3 | No separate deadline | 5 working days | Mark breached |

- **Calendar:** Dates are evaluated in IST. Sundays, second and fourth Saturdays, and administrator-configured holidays do not count. The effective receipt date is day zero. A submission at 18:00 on a working day keeps that date; at 18:01 it starts counting from the next working date. Deadlines initially fall at 18:00 IST.
- **Pause and resume:** Awaiting Contractor records the start of a pause. On reply, the service shifts the current deadline by the working time paused, including fractional working days. The original deadline stays visible. Later holiday edits do not rewrite deadlines already stored.
- **Escalation:** A deadline must have passed, not merely been reached. A still-submitted Level 1 case can escalate for missing acknowledgement. After escalation the next deadline is calculated from the missed deadline, not from when an operator restarts the server.
- **Recovery:** A worker runs on startup after database connection and listening, then schedules its next check about 30 seconds after the last finishes. Updates match the stored version and case state before changing levels. A second worker cannot apply the same transition to the same version. Persisted deadlines allow overdue cases to catch up after downtime.
- **Disputes and closure use different clocks:** The contractor can dispute within ten **calendar** days of resolution. Automatic closure uses ten **working** days. Reopening preserves the existing SLA rather than granting a fresh period.

## Technology stack

| Technology | Use in this project |
| --- | --- |
| React.js 18, JavaScript and CSS | Role-specific screens, forms, tables and timelines; hash-based navigation and plain CSS. |
| Vite | Frontend development server, local API proxy and production asset build. |
| Node.js and Express.js | JSON API, input and role checks, file responses and the in-process lifecycle worker. |
| MongoDB and Mongoose | Persistent case records, relationships, unique indexes and conditional updates. |
| Node.js crypto | Salted scrypt password hashes and random opaque bearer sessions. **JWT is not used**; there is no JWT signing secret. |
| ExcelJS | Generates the administrator's XLSX workbooks. The backend generates the acknowledgement PDF and CSV separately. |
| dotenv, cors and concurrently | Load backend configuration, support cross-origin HTTP requests and launch both local servers from the root script. |

## System architecture

```mermaid
flowchart LR
    UI[React frontend] -->|HTTP /api| API[Express routes]
    API --> Auth[Authenticate and check role or scope]
    Auth --> Cases[Grievances and routing]
    Auth --> Admin[Admin management]
    Auth --> Reports[Reporting and analytics]
    Cases -->|Save case and event together| DB[(MongoDB)]
    Admin --> DB
    Reports -->|Read scoped records| DB
    Cases -->|Best effort after save| Delivery[Event delivery]
    Worker[SLA escalation and closure worker] -->|Check deadlines and update cases| DB
    Worker -->|Retry pending events| Delivery
    Delivery --> Audit[AuditLog]
    Delivery --> Outbox[NotificationOutbox]
    Audit --> DB
    Outbox --> DB
```

Submitting a case and getting its reference is a synchronous API operation. Sending the browser away does not stop escalation: the worker runs inside the backend process. Actions store an event with the business change; delivery writes audit and notification records using unique event keys. A delivery failure can briefly delay the timeline or inbox without undoing the case change. Reports read persisted records; opening a dashboard is not what advances the clock.

## Database design

The [Mongoose model definitions](backend/src/models/index.js) describe the following records:

| Model | What it stores or connects |
| --- | --- |
| User, Company, Package | A contractor belongs to a company. Packages can be assigned to companies, and users can have explicit package assignments. |
| Session | Token hash, user and expiry; logout removes the session. |
| RoutingRule | One package/category combination with Level 1, 2 and 3 user references. |
| Grievance | Contractor, company, package, amount, status, assigned officer, routing snapshot, deadlines, pauses and history. Messages, private notes and the optional rating belong to the case. A linked grievance points to another case. |
| GrievanceCounter | Persistent annual counter for new grievance numbers. |
| Attachment | Case, uploader, metadata, file bytes and an internal visibility flag. |
| Holiday | Named nonworking date used in SLA calculations. |
| AuditLog | Actor, action, affected entity, timestamp and previous/new values; internal events can be filtered from contractor views. |
| NotificationOutbox | Recipient, case, channel, message, event key and read timestamp. |
| DevelopmentTestClock | Persisted simulated time, enabled state and the user who updated it. |

## Reports and analytics

The dashboard shows open cases by category and level, ageing buckets (0–7, 8–15, 16–30 and over 30 working days), overdue and paused work, breach rates and average resolution time. Monthly submission/resolution trends, package counts, disputed amounts and officer performance give management a wider view. Officer SLA compliance is a reporting metric; it does not override the case deadline.

| Download | Scope and contents |
| --- | --- |
| Acknowledgement PDF | One accessible grievance: reference, contractor, package, dates and deadlines. |
| Grievance register CSV | The signed-in user's authorized cases. This is an Excel-compatible CSV, not an XLSX workbook. |
| Admin XLSX reports | Grievance register, submissions for a selected month, pending payment-delay cases excluding Resolved and Closed, and officer performance. |

## Repository layout

```text
frontend/
  src/             React screens, shared UI, API client and styles
  test/            Frontend regression test and browser fixture
  vite.config.js   Development server and API proxy
backend/
  src/
    app.js         Express application and route registration
    server.js      HTTP listener and lifecycle worker startup
    security.js    Password, session and authorization helpers
    config/        MongoDB connection
    models/        Mongoose definitions
    routes/        Authentication, cases, activity and administration
    services/      Calendar, lifecycle, events, references and reporting
  scripts/         First-admin provisioning and isolated demo seed
  test/            Node.js tests
file assingment/   Case-study and role PDFs
.env.example       Commented local configuration template
package.json       Combined start and verification scripts
DEMO_GUIDE.md      Role-by-role classroom walkthrough
README.md
```

## Run locally on Windows

Install Node.js 22 or later with npm, Git and a running MongoDB instance. From CMD or PowerShell:

```shell
git clone https://github.com/ShubhamKr100/The-Clear-Path.git
cd The-Clear-Path
npm ci
npm ci --prefix backend
npm ci --prefix frontend
```

On a **fresh checkout**, copy the template without overwriting any existing configuration:

```powershell
# PowerShell
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
```

```bat
:: CMD alternative
if not exist backend\.env copy .env.example backend\.env
```

The template lines are comments. For a fresh local demo, enable these two settings in the backend environment file and start MongoDB on port 27017:

```dotenv
PORT=8000
MONGODB_URI=mongodb://127.0.0.1:27017/theclearpath_demo
```

From the root, run `npm start`. Open [the frontend](http://localhost:5173) and check [API health](http://localhost:8000/api/health), including its database state. For separate terminals, use `npm run start --prefix backend` and `npm run dev --prefix frontend`. Vite proxies `/api` to port 8000; the backend's standalone fallback is 5000, so do set the port for this setup.

### Environment variables

| Variable | Required? | Purpose |
| --- | --- | --- |
| MONGODB_URI | For a functional portal | MongoDB connection URI and database name. |
| PORT | For the supplied local proxy | Set to 8000 for the backend. |
| NODE_ENV | Optional | Production disables the test clock. Test and production enable duplicate checks by default; ordinary local development does not. |
| ENABLE_DUPLICATE_GRIEVANCE_BLOCKING | Optional | Explicitly set to `true` to enable duplicate review or `false` to disable it, overriding the environment default. |
| SEED_DEMO_PASSWORD | Optional, seed only | Private seed account password (at least 12 characters); the seed can generate one instead. |

The backend environment file is ignored by Git. Never commit it, passwords, bearer tokens or generated credential files.

### Demo databases and accounts

| Database | Intended use |
| --- | --- |
| theclearpath | Original database name in the commented template. Do not use it for demos or QA. |
| theclearpath_demo | Classroom walkthrough database. Selecting this name does **not** provision companies, users or routing rules. |
| theclearpath_seed_test | Isolated dataset created by the [demo seed script](backend/scripts/seed-demo.js). The script replaces the database name in its connection URI and verifies this target before writing. |

For a populated local trial, run `npm run seed:demo --prefix backend` **only when you intend to create or update the isolated seed data**. It provisions role accounts, companies, packages, category routes and sample cases. The script writes sign-in details to an ignored local file; do not publish it. To view those cases, configure the local backend to use **theclearpath_seed_test** and restart it. Seeding does not populate the classroom database.

For a fresh, unseeded demo database, provision its first administrator from the root in PowerShell. The [bootstrap script](backend/scripts/create-admin.js) reads JSON from standard input rather than taking a password on the command line:

```powershell
$adminName = Read-Host 'Administrator name'
$adminEmail = Read-Host 'Administrator email'
$adminSecret = Read-Host 'Password (12–128 characters)' -AsSecureString
$adminCredential = [System.Net.NetworkCredential]::new('', $adminSecret)
@{name=$adminName; email=$adminEmail; password=$adminCredential.Password} | ConvertTo-Json -Compress | node backend/scripts/create-admin.js
Remove-Variable adminSecret,adminCredential
```

Sign in as Admin to create the company, package, contractor and active officers. Assign the package to the company or contractor, then configure the three officers for each category you want to demonstrate. Package registration alone does not create routing rules.

## API overview

Paths below are relative to `/api`. **Scoped** means the backend applies company, officer assignment or admin visibility before returning the record.

| Method | Path | Purpose | Access |
| --- | --- | --- | --- |
| GET | /health | Service and database state | Public |
| POST | /auth/login | Exchange credentials for a session | Public |
| GET / POST | /auth/me · /auth/logout | Read identity / end session | Signed in |
| GET | /grievance-options | Authorized packages and categories | Signed in |
| POST | /grievances/duplicates · /grievances | Review possible matches / submit | Contractor |
| GET | /grievances · /grievances/:id | Search register / open detail | Scoped |
| PATCH | /grievances/:id/status | Workflow transition or acceptance | Assigned officer or contractor, by transition |
| POST | /grievances/:id/replies · /grievances/:id/reopen | Add a reply / dispute resolution | Contractor or assigned officer for replies; contractor only for disputes |
| GET / POST | /grievances/:id/notes | Read / add private notes | Assigned officer |
| GET | /grievances/:id/audit | Case timeline | Scoped; internal entries filtered for contractors |
| GET / PATCH | /notifications · /notifications/:id/read | Read inbox / mark read | Recipient |
| GET | /grievances/:id/acknowledgement.pdf · /grievances/export.csv | PDF / CSV download | Scoped |
| GET | /dashboard | Aggregate metrics | Scoped |
| GET / PUT | /admin/routing-rules | List / configure routes | Admin |
| GET / POST | /admin/users · /admin/companies · /admin/packages | List / provision records | Admin |
| GET / POST | /admin/holidays | List / add holidays | Admin |
| GET | /admin/reports/register.xlsx · /admin/reports/monthly.xlsx?month=YYYY-MM | Register / monthly workbook | Admin |
| GET | /admin/reports/pending-payment.xlsx · /admin/reports/officer-performance.xlsx | Payment backlog / officer metrics | Admin |
| GET / PUT / DELETE | /admin/test-clock | Inspect / set / reset simulated time | Admin, outside production |

## Security and privacy

The API uses **opaque sessions, not JWTs**. Passwords are salted and hashed with scrypt. Login returns a random 32-byte bearer token, stores its digest in MongoDB and sets an eight-hour expiry. Protected requests check the session and active user. Logout revokes the session; the frontend keeps the token in memory, so refreshing requires signing in again. Login throttling is per process, not a distributed rate limit.

The backend enforces permissions independently of the screen. It validates identifiers, allowed request fields, state transitions and routing roles. Officers can add internal notes and internal attachments; contractors cannot list or download internal files. Supported uploads are PDF, PNG or JPEG up to 1 MiB. Report endpoints apply their own scope and do not include private note text or attachment bytes.

## Testing and verification

Use a disposable MongoDB environment, not the original database. Integration tests require MongoDB; many create unique collections in the configured database and clean up their own fixtures. From the repository root:

```shell
node --test backend/test/auth.test.js backend/test/grievances.test.js
node --test backend/test/variant-a.test.js backend/test/sla.test.js
node --test backend/test/activity.test.js backend/test/dashboard.test.js
node --test frontend/test/grievance-detail.test.mjs
```

The [backend tests](backend/test) exercise authentication, role and company isolation, routing, duplicate detection, protected downloads, threshold boundaries, working-day arithmetic, pause/resume, escalation, event delivery, reporting and closure. The [frontend regression test](frontend/test/grievance-detail.test.mjs) checks that audit actors render as names rather than crashing the detail page. For the complete backend test command use `npm test --prefix backend`; for a production frontend build use `npm run build --prefix frontend`. Root `npm test` runs those two tasks in sequence, not the standalone frontend test.

For a walkthrough, use the non-production Admin Test Clock rather than changing the computer clock. Try a Friday submission before 18:00 with a Monday holiday, then request information, advance time and reply. Compare the original and current deadlines. Reset simulated time afterwards; authentication expiry always uses real time.

## Assumptions and limitations

- The calendar counts working **days**, not office hours. Variants B, C and D are not implemented.
- The lifecycle worker needs a running backend and MongoDB. Persisted state permits catch-up; it does not mean notifications run while the server is offline.
- In-app notifications are usable. Email-channel records are persisted in the outbox, but there is no SMTP or SMS delivery integration.
- The test clock is for demonstrations and testing, not production. It changes business time for the connected database rather than for just one browser.
- These instructions describe a local deployment. They do not establish a hosted service, production capacity, high availability or an external security certification.

## Future improvements

A production deployment could separate worker monitoring from HTTP health checks, add centralized logs and alerts, and connect the outbox to a delivery provider with delivery receipts. Field testing on mobile devices and analytics by package and recurring delay cause would be useful next steps. These are extensions, not features required to run this version.

## Conclusion

A contractor should not have to chase three people to learn who owns a delayed payment. The Clear Path makes ownership, the applicable deadline and the reason for each handoff visible in one record. That gives the site team something concrete to act on and management a history it can review after the issue is closed.
