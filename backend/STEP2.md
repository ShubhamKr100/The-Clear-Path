# The Clear Path — Step 2 backend

This step implements common Assignment 2 requirements only. No variant is selected. All new grievances begin at Level 1 regardless of amount. SLA calculation, automatic closure, escalation, test-clock integration, notifications, dashboards and private-note authoring remain deferred. Existing connection settings, ports, branding and UI are unchanged.

## Authentication and authorization

Use the existing login API and `Authorization: Bearer <token>`. Contractors can read their company's grievances; officers can read only currently assigned cases. Admins can inspect grievances and manage routing, but cannot impersonate officers for status actions. Contractors cannot choose another company, package outside company membership, assigned officer or status on submission. Unknown input fields are rejected.

Package records must already have authorized Company IDs in `companies`. Routing requires active users with matching level1/level2/level3 roles. Company/package administration is not added in this step; provisioning those records is a prerequisite. Do not modify existing records merely to run tests.

## Endpoints

All paths below are relative to `http://localhost:8000/api`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /grievance-options | Authorized packages, company ID and category names |
| GET | /admin/routing-rules | Admin routing list (maximum 500) |
| PUT | /admin/routing-rules | Admin upsert by package/category; does not change existing grievance snapshots |
| POST | /grievances/duplicates | Contractor duplicate preview |
| POST | /grievances | Contractor submission; returns grievance and possible duplicates |
| GET | /grievances?page=1 | Scoped list, 50 records per page |
| GET | /grievances/:id | Scoped detail and public conversation/history |
| PATCH | /grievances/:id/status | Authorized status transition |
| POST | /grievances/:id/replies | Contractor reply or assigned officer response |
| POST | /grievances/:id/reopen | Contractor disputes resolution with reason |
| POST | /grievances/:id/attachments | Upload JSON/base64 file |
| GET | /grievances/:id/attachments | Scoped attachment metadata |
| GET | /grievances/:id/attachments/:attachmentId | Authorized binary download |

## Request examples

Use your login token in a client such as Postman. Do not print it in logs or commit it. Every request containing JSON uses `Content-Type: application/json`.

Admin routing PUT:

```json
{"package":"<package ID>","category":"Payment delay","level1":"<officer ID>","level2":"<officer ID>","level3":"<officer ID>"}
```

Contractor submission POST:

```json
{"title":"Running bill unpaid","description":"Bill remains unpaid after submission.","package":"<authorized package ID>","category":"Payment delay","amount":150000,"relatedReference":"BILL-42"}
```

`subject` is accepted instead of `title`, but not together. `company` is optional and must match the authenticated account. The server supplies contractor, company, unique `TCP-<UUID>` number, timestamps and routing. Use the returned `_id` in URL paths.

Duplicate-preview POST:

```json
{"package":"<package ID>","category":"Payment delay","subject":"Running bill unpaid"}
```

Duplicate matching is limited to the same contractor, company, package and category within the preceding 30 elapsed days. Subjects are Unicode-normalized and compared using case-insensitive word-set Jaccard similarity, threshold 0.6. Submit with optional `linkedGrievance` set to a returned candidate ID to link it; submission is never automatically deleted or blocked merely because duplicates exist. Users may inspect the earlier case instead of submitting another.

Status PATCH examples:

```json
{"status":"Acknowledged"}
```

```json
{"status":"Under Review"}
```

```json
{"status":"Awaiting Contractor","text":"Please provide the invoice."}
```

Contractor reply POST:

```json
{"text":"The invoice is attached."}
```

The reply returns Awaiting Contractor to Under Review. Officer resolution PATCH requires a written response:

```json
{"status":"Resolved","text":"Payment was released; reference PAY-42."}
```

Contractors accept with `{"status":"Closed"}` or POST `{"text":"Payment has not arrived."}` to `/reopen`. Reopened returns to Under Review through the assigned officer. The common rule allows disputes within 10 elapsed calendar days of resolution, including the exact boundary; the PDF separately specifies *working* days for automatic closure. No Variant C reopening cap is imposed. Replies to Resolved/Closed are rejected; use acceptance/dispute. Version-checked atomic updates persist status, message and history together; racing changes return 409.

Attachment POST:

```json
{"name":"invoice.pdf","mime":"application/pdf","base64":"<base64 file bytes>","internal":false}
```

Allowed formats: PDF, PNG, JPEG; maximum 1 MiB decoded per file. Filename extension, declared MIME and leading file signature must agree. JSON upload avoids a new multipart dependency. Files are stored in MongoDB with data excluded by default; no static directory exposes them. Downloads are forced attachments with nosniff and a sandbox policy. This is type/signature validation, not antivirus scanning or full document decoding. Internal files are officer-only uploads and excluded from contractor listings and direct downloads. Grievance responses use explicit public-field projection so future private-note fields will not leak. Private-note creation is deferred to Step 5; no private-note API is exposed.

## Manual verification

1. Use existing accounts and package/company membership. Admin configures the three officer routes.
2. Log in as contractor, GET options, preview duplicates, submit and record returned ID.
3. Confirm a different company and nonassigned officer receive 404 for that ID. Anonymous requests receive 401.
4. As assigned officer, acknowledge, start review and request information. Contractor replies; verify Under Review and conversation/history.
5. Resolve with written text, then test contractor dispute or acceptance. Invalid transitions return 409; wrong roles return 403.
6. Change routing as admin. Verify old case keeps its officer and snapshot; new case uses new routing.
7. Upload a public attachment and an officer internal attachment. Contractor sees only the public one; direct internal download returns 404.

## Automated verification

Run `npm test --prefix backend`. All 9 tests passed, including Step 1 tests, MongoDB ping, authentication, submission, role validation, ownership, immutable routing snapshots, duplicate links/window, state transitions, concurrent acknowledgement, contractor replies, dispute expiry, uploads and download privacy.

Tests use an ephemeral local HTTP port, not 8000 or 5173, and close it afterwards. Database writes use unique test-only collection prefixes in the configured database. Cleanup drops only those exact test-created collections, never application data. No server needs to be started and no existing process is stopped.

Files changed: `src/app.js`, `src/models/index.js`. Files added: `src/routes/grievances.js`, `test/grievances.test.js`, this document. No dependencies were installed.

Stop here. Step 3 and all variant-specific logic require further user direction.
