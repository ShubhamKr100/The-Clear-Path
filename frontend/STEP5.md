# The Clear Path — Step 5

## Scope and startup

Step 5 connects the React frontend to the existing authentication, grievance, SLA, audit and notification APIs. No assignment variant or Step 6 feature was implemented.

From the project root, with the existing dependencies installed and MongoDB running on port 27017:

```powershell
npm start
```

Open http://localhost:5173. The backend remains at http://localhost:8000. Do not run this command if those application servers are already running. Alternatively, run these commands in separate terminals:

```powershell
npm start --prefix backend
npm run dev --prefix frontend
```

Keep the existing backend environment and MongoDB database unchanged. Vite proxies `/api` to the backend. Production hosting must also route `/api` to the backend; a successful static build alone does not configure deployment.

## Signing in

Use an existing administrator-provided email and password. There is no public signup or production demo account. For the first administrator only, follow the secure provisioning procedure in [STEP1.md](../backend/STEP1.md). An administrator can create officer accounts and contractor accounts through Users. Contractors require an existing company ID and an authorized package membership.

Supported roles are contractor, level1, level2, level3 and admin. Session tokens stay in memory, not URLs or browser storage. Refreshing the browser requires signing in again; Sign out revokes the server session. Never publish real credentials or environment files.

## Pages and features

- Login and role-specific navigation with desktop/mobile layouts.
- Overview: real authorized totals, open counts by category/level, working-day ageing, final SLA breaches, officer breach rates and average resolution time.
- My/Assigned/All Grievances: server pagination and explicitly page-local search/status filters.
- Submit Grievance: authorized packages, category, subject, description, optional amount/reference, duplicate preview/linking and attachments.
- Grievance Details: conversation, status actions, SLA deadlines/history, public attachments, resolution acceptance/dispute, and authorized audit history.
- Private officer notes and internal attachments are only presented to officers; backend permissions still enforce access.
- Notifications: current user's inbox and mark-as-read actions.
- Admin Users: create/list accounts; Packages & Companies: available package information and explicit API limitations; Routing Rules: create/update assignments for new cases; Holidays: add/edit/remove.

New backend endpoint: authenticated `GET /api/dashboard`. Contractors are company-scoped, officers assignment-scoped, and administrators see the authorized project-wide data. No private note content is returned.

Dashboard definitions: open excludes Resolved/Closed; escalated counts cases above Level 1 or with escalation history; overall breaches count persisted final Level 3 breaches. Ageing uses the existing working-day service with MongoDB holidays and fractional durations; values above 7, 15 and 30 enter the next bucket. Average resolution includes waiting periods and currently resolved/closed cases with resolution timestamps. Officer rates count distinct missed-deadline cases divided by distinct handled cases, within the viewer's scope.

## Verification results collected

Automated backend suite: **29 passed, 0 failed**. Frontend Vite production build: **passed**. These successful runs preceded the last two frontend fixes (refresh-state preservation and keyboard skip navigation). Per the user's instruction, passed tests/build were not repeated after those fixes. Browser checks exercised the fixes successfully; a post-fix production build remains unverified.

Browser checks passed against real Express APIs and MongoDB-backed isolated fixtures:

- Login/logout for contractor, Level 1, Level 2, Level 3 and admin; invalid-password error.
- Contractor submission, unique case detail, duplicate preview and linking.
- Level 1 acknowledgement, review, information request, contractor reply and SLA pause/resume display.
- Written resolution, contractor dispute/reopen, renewed review/resolution, and contractor acceptance/closure.
- Notification display and mark-as-read.
- Private note creation/display for the officer, with absence from contractor detail/audit views.
- Internal attachment upload and authenticated download; contractor attachment list excluded the internal file.
- Admin account creation, routing edit/save, holiday creation/edit/removal, package display and admin navigation.
- Level 2/3 login, dashboard, notifications and empty assigned lists. An unassigned Level 3 detail request displayed the backend's access-denial response.
- Dashboard totals changed with the real case lifecycle; mobile navigation at 390px had no document-level horizontal overflow; keyboard skip link retained the current route.

Initial browser checks exposed refresh-driven loss of newly entered form text and the skip link changing the hash route. Both were fixed and the affected interactions checked again. Some browser automation attempts timed out during navigation/hot reload; they are not additional backend test failures.

Not fully verified in the browser:

- The final public attachment upload/download, list search/filter and linked-case navigation sequence was interrupted; do not count it as passed.
- Every possible button/state, multi-page pagination, every responsive screen size, and full Level 2/3 escalated-case action workflows were not exhaustively exercised.
- Long-running restart/escalation/closure behavior was covered by backend tests, not repeated as browser waiting scenarios.
- No full cross-browser or deployment-environment certification was performed.

## Temporary QA data and cleanup

[browser-fixture.cjs](test/browser-fixture.cjs) uses uniquely prefixed `tcp_step5_browser_<random>_` collections in the configured database and temporary OS-assigned listener ports. It does not change application ports or production collections, and starts no lifecycle worker. Its `stop` command and 20-minute timer are designed to close listeners and drop only that run's collections.

The browser run was interrupted. A subsequent stop attempt returned `Unknown process id`, so process termination and automatic cleanup cannot be positively confirmed from that result. Earlier inspection found these QA-only prefixes:

- `tcp_step5_browser_ad8b8ecfca08aec3_`
- `tcp_step5_browser_c377bd45d10d643c_`
- `tcp_step5_browser_f774edfc068a85e2_`

Their company/user records were verified as browser fixtures. No bulk cleanup was performed during finalization, and existing application records were not modified. Cleanup verification remains outstanding; do not use a database-wide drop or broad deletion command.

## Known limitations / assignment gaps

- Existing APIs do not provide company CRUD, package CRUD/membership management, user editing/deactivation, or user pagination beyond the first 100. The UI reports these limitations rather than simulating them.
- Officer/company identities appear as IDs where safe name lookup APIs are unavailable.
- There is no development test-clock frontend in Step 5. The assignment's full test-clock panel scenario remains outside this delivery.
- No assigned variant has been confirmed; variants A–D remain unimplemented. Optional PDF acknowledgement, satisfaction rating and Excel export are not included.
- Browser session restoration is intentionally not implemented; page refresh requires login.
- This delivery is not a claim that every assignment requirement is complete.

## Manual checks for a future run

1. Sign in as a contractor; submit a case for an authorized package/category with configured routing. Check its number, deadlines and notification.
2. Sign out and sign in as the assigned officer. Acknowledge, start review, request information with a written response, and add a private note/internal file.
3. Sign in as the contractor. Confirm private resources are absent, reply, and verify Under Review and the revised deadline.
4. Resolve as the officer, then accept or dispute as the contractor. Check audit history, notifications and dashboard counts.
5. As admin, create an account with an existing company where required; update routing; add/edit/remove a deliberately created test holiday. Existing case assignments should not change.
6. Check mobile navigation, failed login, inaccessible case errors and file restrictions (PDF/PNG/JPEG, maximum 1 MiB).

For future verification only (not rerun during finalization):

```powershell
npm test --prefix backend
npm run build --prefix frontend
```

## Step 5 file inventory

Created:

- [src/App.jsx](src/App.jsx)
- [src/api.js](src/api.js)
- [src/ui.jsx](src/ui.jsx)
- [src/pages.jsx](src/pages.jsx)
- [src/admin.jsx](src/admin.jsx)
- [test/browser-fixture.cjs](test/browser-fixture.cjs)
- [STEP5.md](STEP5.md)
- [backend/src/routes/dashboard.js](../backend/src/routes/dashboard.js)
- [backend/src/services/dashboard.js](../backend/src/services/dashboard.js)
- [backend/test/dashboard.test.js](../backend/test/dashboard.test.js)

Modified:

- [src/main.jsx](src/main.jsx)
- [src/styles.css](src/styles.css)
- [backend/src/app.js](../backend/src/app.js)

The production build also generated output under `frontend/dist`. No package names, database names, application ports, assignment PDFs or existing branding were changed. Step 6 has not started.
