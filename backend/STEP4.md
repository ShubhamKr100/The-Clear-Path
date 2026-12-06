# The Clear Path — Step 4

## Setup

No dependency installation, database migration, new secret or port change is needed. Preserve the existing environment. Restart only your existing backend to load the changes; if none is running, use `npm start --prefix backend` from the project root. Do not start a duplicate server. Frontend changes are not part of this step.

The existing background worker now runs escalation, automatic closure and pending-event delivery on startup and roughly every 30 seconds. Authentication still uses real time. There is no admin test clock yet, and no assignment variant has been selected or implemented.

## Notifications and audit delivery

Submission, status changes, replies, resolution, reopening, acceptance, attachments, internal notes, escalation, breach and automatic closure persist events. Public grievance events notify the submitting contractor and currently assigned officer; escalations notify the new officer. Private notes and internal attachments notify only the assigned officer. Each recipient gets one in-app record and one email outbox record. Actual email delivery is intentionally not implemented. Other employees of a contractor company can view company grievances under the existing authorization policy but are not automatically notification recipients.

Events are stored atomically with the grievance mutation. Attachment events are stored with their attachment document. Delivery creates an AuditLog entry and NotificationOutbox entries using unique event keys, then marks the source event delivered. If delivery fails, the successful business mutation is not undone; the background worker retries it. Interruption after any partial delivery and concurrent workers cannot duplicate the same event's records. Immediate API delivery is best-effort; a notification or audit can briefly lag its successful action if MongoDB delivery fails.

Audit entries contain actor ID (null means the system worker), action, old/new values and timestamp. Escalation entries contain both officers, levels and deadlines. There are no normal application APIs to edit/delete audits or private notes. Event internals and note content are excluded from ordinary grievance responses. Private audit entries are excluded from contractor audit responses; generic private-event notifications never go to contractors. History recorded before Step 4 is not retrospectively reconstructed or migrated.

## New endpoints

All paths use the existing base `http://localhost:8000/api` and `Authorization: Bearer <existing session token>`.

| Method | Path | Permission |
| --- | --- | --- |
| GET | /notifications?page=1 | Own in-app records only; 50 per page |
| PATCH | /notifications/:id/read | Own in-app record; idempotent read timestamp |
| GET | /grievances/:id/audit?page=1 | Existing grievance scope; 50 per page, oldest first; private entries excluded for contractors |
| POST | /grievances/:id/notes | Currently assigned Level 1/2/3 officer |
| GET | /grievances/:id/notes | Currently assigned Level 1/2/3 officer |

Note request JSON:

```json
{"text":"Internal review observation."}
```

Notes require nonempty text up to 10000 characters; unexpected fields are rejected. They are separate from public replies. Admin can inspect authorized audit history but does not impersonate an officer through the notes endpoints.

### Existing attachment endpoints

- `POST /grievances/:id/attachments`
- `GET /grievances/:id/attachments`
- `GET /grievances/:id/attachments/:attachmentId`

An authorized officer uploads an internal attachment using:

```json
{"name":"review.pdf","mime":"application/pdf","base64":"<base64 file bytes>","internal":true}
```

Existing 1 MiB PDF/PNG/JPEG validation remains. Contractor uploads cannot set internal visibility, internal files are omitted from contractor lists, and direct downloads return 404 even if the contractor knows the attachment ID. Files are grievance-level; note-to-file linking is not introduced. Private attachment events and audits also stay private.

## Automatic closure

Resolving a grievance records `resolvedAt` and `closureDeadline` in the same atomic update. The closure deadline uses the existing IST working-day calculator with 10 working days, excluding Sundays, second/fourth Saturdays and database holidays. The established Step 3 effective-day and 18:00 boundary conventions remain unchanged. Exactly at the deadline the case remains Resolved; it becomes eligible just after the deadline.

Contractor acceptance closes the case immediately. The existing dispute period remains 10 calendar days, distinct from the assignment's 10-working-day automatic closure period. Reopening clears `closureDeadline`. A later resolution computes a fresh closure deadline. There is no Variant C restriction on reopening count.

The worker closes only a still-Resolved record with the expected version. A concurrent acceptance/dispute or another worker cannot duplicate closure. It records closure time, a persisted SLA closure event, a durable audit/notification event and the incremented version atomically. No browser needs to be open. Startup catch-up uses stored data.

For an older Resolved record with a resolution timestamp but no closureDeadline, the worker computes its due date on read without a backfill. Once overdue, normal automatic closure applies when the backend runs. Records without a resolution timestamp are skipped rather than inventing one. Existing application records were not processed during implementation/testing. Stored deadlines are not retroactively rewritten when holidays change.

## Manual checks

Use existing authenticated tokens in Postman or your API client. Do not print tokens or passwords in logs.

1. Submit a grievance as a contractor. GET `/notifications` as that contractor and its assigned officer; both should have a submission message. Another user must not see either user's notifications. Email-channel records are stored in MongoDB, not sent.
2. PATCH one returned notification ID at `/notifications/:id/read` with `{}`. Verify `readAt` is set and stable when repeated. Another user's token must receive 404 for the same ID.
3. Follow the Step 2 status/reply workflow, then GET `/grievances/:id/audit`. Verify action, actor, previous/new values and time for each action. No audit update/delete endpoint exists.
4. As assigned officer, POST a note using the JSON above and then GET notes. Contractor requests must return 403, and nonassigned officers must receive 404. Check contractor detail, list, audit and notifications responses: none may contain the note.
5. Upload an internal attachment as the officer. Verify authorized officer download works; contractor direct download returns 404 and its attachment list omits that file.
6. Resolve a case with a written reply. Inspect `resolvedAt` and `closureDeadline`. Contractor acceptance closes immediately; a timely dispute produces Reopened and clears the closure deadline.
7. For automatic expiry, leave a dedicated test grievance Resolved past its closure deadline and allow a worker tick. Verify one closure audit and one pair of channel records per recipient. Restart only your existing backend and verify no duplicate records. Do not backdate real application records to accelerate this check.
8. For fast historical-time, concurrent-worker and restart tests without waiting or touching real records, run the automated suite below. The suite passes explicit times to the same lifecycle service and exercises a fresh Node process plus the actual periodic worker.

## Automated verification

```powershell
npm test --prefix backend
```

Final result: **24 tests passed, 0 failed**. Tests verify MongoDB ping, existing authentication/grievance/SLA behavior, notification recipients and isolation, read idempotency, audit values, private-note protection, internal downloads, holiday-aware 10-day closure, reopened protection, concurrent closure/escalation, retry deduplication, partial-delivery recovery in a fresh Node process, and background processing without browser requests.

The new tests use uniquely prefixed `tcp_step4_test_<random>_` collections and delete only those exact test-created collections afterwards. No existing application data is deleted or migrated. Temporary HTTP listeners, worker timers, child processes and MongoDB connections are closed. No duplicate production server is started.

## Files

Created:
- `src/services/events.js`
- `src/services/closure.js`
- `src/routes/activity.js`
- `test/activity.test.js`
- `STEP4.md`

Modified:
- `src/models/index.js`
- `src/routes/grievances.js`
- `src/services/escalation.js`
- `src/app.js`

No known incomplete requirement within this step. Actual email sending, frontend notification pages, dashboards, the development clock interface and unselected variants remain outside scope. Step 5 requires approval.
