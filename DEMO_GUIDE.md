# The Clear Path - classroom demonstration guide

Use only the ignored local credentials in [DEMO_CREDENTIALS.md](DEMO_CREDENTIALS.md). Never display or publish the passwords.

## Start

1. Start MongoDB on port 27017.
2. Confirm `backend/.env` points to `theclearpath_demo` and keeps `PORT=8000`.
3. Run `npm start` from the project root.
4. Open `http://localhost:5173`.

## Walkthrough

1. **Contractor:** sign in, open the dashboard, select package `DEMO-01`, submit a grievance in category `Other`, inspect its number/deadlines, open its detail, and view notifications.
2. **Level 1:** sign in, open the assigned grievance, acknowledge it, move it to Under Review, optionally request information, add a private note, and resolve it with a written response.
3. **Contractor:** reply when requested, then accept the resolution to close it or dispute within the permitted window to reopen it. Confirm private notes and internal attachments are not visible.
4. **Variant A / Level 2 and Level 3:** submit an isolated grievance with an amount above ₹25 lakh and confirm it starts with the configured Level 2 officer and a five-working-day SLA. For the normal escalation demonstration, use a separate isolated grievance whose deadline has been exceeded; confirm assignment and SLA history after each escalation. Do not alter existing QA records.
5. **Admin:** view users, routing, holidays, dashboards and the development Test Clock. Configure a holiday, set a simulated time beyond a deadline, observe worker escalation, then reset the clock.

## Evidence to show

Show the grievance timeline, original/current SLA deadlines, assigned level, notifications, audit history, dashboard counts, and the contractor privacy denial. Use MongoDB Compass at `mongodb://127.0.0.1:27017`, select `theclearpath_demo`, and inspect `users`, `companies`, `packages`, `grievances`, `auditlogs`, `notificationoutboxes` and `attachments`. Do not select or modify `theclearpath`.

## Notes

Variant A is selected: only amounts strictly above ₹25,00,000 skip Level 1. Variants B, C and D are not implemented. Reset the test clock immediately after any escalation demonstration and do not create duplicate QA records.
