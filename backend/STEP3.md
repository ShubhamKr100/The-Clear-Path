# The Clear Path — Step 3

## Scope and setup

This step adds the common working-day SLA rules, pause/resume, automatic escalation and admin holiday management. No variant is selected. No frontend, branding, database connection, port, package-name or dependency changes are required. Keep the existing environment and MongoDB service.

Restart only your existing backend when ready to load the new code. If no backend is running, run `npm start --prefix backend` from the project root. Do not start another copy on port 8000. The worker starts only after MongoDB connects and the HTTP listener starts successfully; it checks immediately and approximately every 30 seconds thereafter. It does not depend on browser traffic. Tests import the application without starting this worker against application collections.

## Exact assignment values

| Obligation | Working days |
| --- | --- |
| Level 1 acknowledgement | 2 |
| Level 1 resolution | 7 |
| Level 2 resolution | 5 |
| Level 3 resolution | 5 |

The calendar uses fixed IST (UTC+05:30), excludes Sundays and second/fourth Saturdays, and excludes holiday date strings in MongoDB. First, third and fifth Saturdays are working days. Dates are persisted as UTC instants and serialized as ISO strings; display them in Asia/Kolkata for comparison.

### Explicit boundary conventions

The PDF gives the durations but not every boundary rule. This implementation uses these documented conventions without changing the assigned durations:

- The effective receipt date is day zero. The deadline is 18:00 IST after the specified number of subsequent working days.
- A receipt strictly after 18:00 shifts day zero to the next working date. Exactly 18:00 does not. Nonworking receipt dates also move to the next working date.
- A deadline is missed only when current time is strictly later than it.
- A missed Level 1 acknowledgement deadline escalates a still-Submitted case. Once acknowledged, the resolution deadline applies. Level 2/3 have only the five-day resolution deadline.
- On escalation, the missed deadline is the effective transition instant; the next five-day deadline is based on that instant, not when the worker happens to recover. Several overdue levels may be caught up in one check after prolonged downtime.
- Reopening preserves the existing SLA/deadline rather than inventing a new duration. A reopened overdue case is eligible for the next escalation. Variant C is not implemented.
- Holiday edits do not retroactively rewrite already stored deadlines. New calculations, resumed pauses and later-level deadlines use the current holiday list.

## Persisted state and concurrency

New submissions store `acknowledgementDeadline`, `originalDeadline`, `currentDeadline` and a `slaHistory` start event. Routing changes do not modify these fields or the stored routing snapshot.

Awaiting Contractor stores `pauseStartedAt`. Contractor replies return the case to Under Review, clear the active pause, append a completed pause and extend the current deadline. The original deadline remains unchanged. Pause time counts only portions of working IST dates; fractions of a 24-hour working date are preserved, avoiding loss from repeated short pauses. This is not Variant B's 09:30–18:00 working-hour calculation. Fractional pauses can move the revised deadline away from 18:00. The history records both deadlines and the exact working-day fraction.

Each escalation atomically updates the level, assigned officer, deadline, reason, version and embedded SLA history in the same grievance document. Compare-and-set on the stored version and eligibility prevents two workers from recording the same transition. API state changes also increment the version, protecting races with replies, resolutions and pauses. MongoDB transactions/replica-set conversion are not required.

Officers come from the original routing snapshot, not the current routing table. Level 3 expiry sets `breached: true`, records the reason and keeps the workflow status available for eventual resolution. It is not repeatedly escalated. Resolved, Closed and Awaiting Contractor cases are excluded, as are active pauses. History contains old/new officers, deadlines, levels, effective expiry time and processing time.

No legacy migration runs. Existing grievances without `currentDeadline` are intentionally excluded and remain unchanged; extending SLA coverage to them would require a separately approved backfill. A missing next officer in a malformed legacy snapshot is skipped rather than inventing routing.

## New APIs

All require an existing admin bearer token:

| Method | Endpoint | Body |
| --- | --- | --- |
| GET | /api/admin/holidays | None |
| POST | /api/admin/holidays | Complete date and name |
| PUT | /api/admin/holidays/:id | Complete replacement date and name |
| DELETE | /api/admin/holidays/:id | None |

Create/update example:

```json
{"date":"2026-01-12","name":"Project holiday"}
```

Dates must be real `YYYY-MM-DD` calendar dates; impossible dates are rejected. Duplicate dates return 409. Invalid input returns 400, anonymous access 401, non-admin access 403 and absent records 404. DELETE removes only the explicitly requested holiday. No existing holiday was deleted during implementation.

The existing grievance submission/detail/list/status/reply APIs now return SLA fields, completed pauses, escalation reason, breach flag and public SLA history. There is no unauthenticated trigger or arbitrary-date production escalation endpoint.

## Manual verification

1. Log in using Step 1. As admin, add a test holiday, list it, update its name and delete only that test holiday. Verify the same actions with an officer or contractor token return 403.
2. Submit a new grievance using Step 2. Inspect its returned acknowledgement, original and current deadlines. Convert UTC output to IST.
3. As assigned officer, acknowledge, enter Under Review and request information. Inspect `pauseStartedAt` and the `paused` history event.
4. Reply as the contractor. Inspect Under Review, cleared pause start, completed pause duration, revised deadline and unchanged original deadline. Repeat to verify cumulative pauses.
5. Leave a new test grievance pending past its actual deadline and allow up to one worker interval. Inspect the next level, officer, deadline and history. Stop/restart only your backend and verify no duplicate transition.
6. For fast deterministic historical-date and restart checks without editing application data or waiting days, run `npm test --prefix backend`. It creates isolated test records and uses the same escalation service with supplied test times. It also starts a fresh Node process with only persisted state to prove recovery, then exits it.

Calendar example used in the tests: Friday 9 January 2026 at 17:00 IST, with Monday 12 January a holiday. The second Saturday and Sunday are excluded. Acknowledgement is due Wednesday 14 January at 18:00; resolution is due Tuesday 20 January at 18:00. A pause from Friday 9 January at 17:00 to Wednesday 14 January at 17:00 spans exactly two working days. The test verifies that adding this duration moves an existing deadline by exactly two working days.

## Verification and remaining scope

Final run: **16 tests passed, 0 failed**. Coverage includes existing Step 1/2 APIs and authentication, MongoDB ping, calendar/holiday/cutoff/year boundaries, fractional/repeated pauses, actual pause/reply endpoints, all escalation levels, Level 3 breach, concurrent independent database clients, a fresh Node process after persisted escalation, terminal/paused exclusions, exact expiry boundaries and holiday authorization/CRUD.

Tests use unique `tcp_step3_test_<random>_` collections in the configured database and remove only those test-created collections. No existing user/grievance records are migrated, deleted or updated by the verification process. Temporary test listeners use OS-assigned ports and are closed. No duplicate production server was started.

The development test-clock interface, automatic resolution closure, notifications, dashboards and private-note authoring are not part of this requested step. The historical panel scenario is covered by service-level test times, not yet by an admin clock API/UI. Authentication continues using real time. No variant-specific behavior is included.

## File inventory

Created:
- `src/services/sla.js`
- `src/services/escalation.js`
- `src/routes/holidays.js`
- `test/sla.test.js`
- `STEP3.md`

Modified:
- `src/models/index.js`
- `src/routes/grievances.js`
- `src/app.js`
- `src/server.js`

Step 4 requires approval. No frontend or workspace settings changes were made.
