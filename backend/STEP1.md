# The Clear Path — Step 1

Implemented: core MongoDB schemas, password hashing, opaque bearer sessions, login/logout/current-user API, admin user creation/listing and reusable authorization policies. No grievance workflow, SLA worker, variant or UI has been implemented in this step.

## Security and persistence

- Passwords use salted Node.js scrypt. Password length is 12–128 characters.
- Random 256-bit session tokens expire after eight hours. Only SHA-256 token hashes are persisted. Logout revokes the session immediately. Disabled users are denied even with an existing token.
- Authentication uses real time, never the future development SLA clock.
- Return tokens only over HTTPS outside local development. The future React client should keep tokens in memory, not persistent browser storage.
- Login throttling allows ten attempts per IP in fifteen minutes per process. Shared multi-instance rate limiting is not yet implemented.
- Users cannot self-register or select a role through a public endpoint. Only admins create accounts. Contractor accounts require an existing company.
- Company/assignee scoping and officer-only middleware are provided for subsequent grievance routes; no grievance/file routes are exposed yet.
- Audit creation exists for user provisioning; full workflow auditing is deferred to later steps. There are no audit update/delete APIs.
- Models: Company, User, Session, Package, RoutingRule, Holiday, Grievance, AuditLog, NotificationOutbox, DevelopmentTestClock. Non-auth models are foundations, not operational workflow services. Application-level reference and transition checks will be added with their respective services.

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

The script loads the existing backend environment. Creating contractor accounts requires a Company record; company-management screens/APIs are not part of this authentication step. Other officer/admin accounts can be created now.

## API and manual verification

Base URL: `http://localhost:8000`. Keep the existing frontend at port 5173 and MongoDB configuration unchanged. If servers are already running, do not start duplicates; restart only your own backend when ready to load changes.

| Method | Endpoint | Authorization |
| --- | --- | --- |
| GET | /api/health | Public; unchanged |
| POST | /api/auth/login | Public; email and password |
| GET | /api/auth/me | Bearer session |
| POST | /api/auth/logout | Bearer session |
| GET | /api/admin/users | Admin; first 100 users |
| POST | /api/admin/users | Admin |

Login without placing credentials in command history:

```powershell
$loginEmail = Read-Host 'Email'
$loginSecret = Read-Host 'Password' -AsSecureString
$loginCredential = [System.Net.NetworkCredential]::new('', $loginSecret)
$loginBody = @{ email = $loginEmail; password = $loginCredential.Password } | ConvertTo-Json
$session = Invoke-RestMethod http://localhost:8000/api/auth/login -Method Post -ContentType 'application/json' -Body $loginBody
$headers = @{ Authorization = 'Bearer ' + $session.token }
Remove-Variable loginSecret,loginCredential,loginBody
Invoke-RestMethod http://localhost:8000/api/auth/me -Headers $headers
Invoke-RestMethod http://localhost:8000/api/admin/users -Headers $headers
```

Create-user JSON example (replace placeholders; do not use a real password in shell history):

```json
{ "name": "Package Engineer", "email": "engineer@example.test", "password": "<12–128 character password>", "role": "level1" }
```

POST that JSON to `/api/admin/users` using the admin bearer header. Roles are `contractor`, `level1`, `level2`, `level3`, `admin`. Contractors additionally need `company`, an existing MongoDB Company ID.

Check unauthenticated `/api/auth/me` returns 401; officer `/api/admin/users` returns 403; logout returns 204 and subsequent reuse of that token returns 401. Wrong passwords return 401 without revealing account existence. Password hashes are excluded from responses.

## Tests

`npm test --prefix backend`

Tests require the configured MongoDB to be available. They use a separate connection to that same database and unique `tcp_step1_test_<random>_` collections, never existing application collections. Only the collections created by that test run are dropped during cleanup. A temporary HTTP listener uses an OS-assigned local port and is closed after testing; production ports are not occupied.

Verified: salted hashes; password validation; five-role login; anonymous access denial; admin permissions; required contractor company; unique email; company-scoped database reads; officer-only private-resource policy via a test-only route; safe account responses; creation audit; logout; expiration; disabled users. Grievance endpoint security and download privacy require later end-to-end tests after those endpoints exist.

## Next step

Step 2 requires approval. No assignment variant is selected; implement common requirements first and ask which variant Rodic assigned before variant-specific work.
