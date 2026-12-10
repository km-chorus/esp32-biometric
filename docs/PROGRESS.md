# Development Progress

Last updated: 2026-12-10

## Stage 1: Project foundation — complete

Verified: `npm test` → 30 passed, 0 failed (MariaDB 10.4.32, Node 26). Server starts, connects to the database, serves the landing page, health endpoints and the Socket.IO client.

- [x] Node.js/Express 5 project, EJS views (Bootstrap later replaced by plain CSS in Stage 2)
- [x] Environment loading and validation (`src/config/environment.js`); refuses simulation in production
- [x] Database pool (UTC), `withTransaction`, duplicate/CHECK error helpers
- [x] Session management stored in MySQL, secure cookie settings
- [x] CSRF protection (synchroniser token), helmet security headers with strict CSP
- [x] Centralised error handling (JSON for API, HTML pages for browsers), request validation middleware
- [x] Authentication/authorization middleware (used from Stage 2/3)
- [x] Rate limiters defined (login, device, simulation)
- [x] Migration runner + 8 migrations covering the full schema; all reversible
- [x] `create-admin` script with hidden password prompt
- [x] Socket.IO server with session authentication (no events yet)
- [x] Tests: environment validation, migrations, database integrity constraints, app pipeline

## Stage 2: Dashboard UI foundation — complete

Verified at the time: `npm test` → 65 passed, 0 failed. Checked in headless Edge at 1440px and 390px, light and dark: sign-in (including the error state), dashboard with data, empty and error states, mobile drawer, user menu.

- [x] Two-column sign-in page and sign-out; session id rotated at login; safe return-to-page; generic message for wrong email or password; disabled accounts refused; logins, failed logins and sign-outs audited; `last_login_at` updated
- [x] JSON auth API: `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- [x] Responsive shell: fixed sidebar (drawer below 992px), top bar with user menu, skip link; role-aware navigation with unbuilt sections marked "Soon"
- [x] Dashboard: stat tiles, today's sessions with status bars, today's attendance breakdown, recent scans; all from live queries via `GET /api/v1/dashboard/summary`; loading, empty and error states; refreshes every minute
- [x] Light and dark themes (follow the operating system)
- [x] Bootstrap removed: plain CSS, plain JS (icons later moved to Bootstrap Icons as inline SVG)
- [x] `APP_TIMEZONE` validated at startup; "today" computed in that zone (DST-safe)
- [x] [UI_CONVENTIONS.md](UI_CONVENTIONS.md)

## Administrative dashboard milestone — complete

Verified: `npm test` → 76 passed, 0 failed. Checked in headless Edge with sample data (1440px and 390px): all panels, chart tooltip (keyboard), 7/14/30-day ranges, table view, notification panel, a single panel failing on its own, phone layout; sign-in page unchanged.

- [x] Sidebar: Overview, Students, Classes, Attendance, Examinations, Reports, Devices, Settings (unbuilt sections marked "Soon"; Settings administrator-only)
- [x] Top bar: page title, breadcrumbs (for sub-pages), notification bell with derived alerts, user menu with sign-out
- [x] Overview tiles: total students, total classes, present, absent, late, attendance rate (with the counting rules in ARCHITECTURE.md)
- [x] Attendance trend chart (7 / 14 / 30 days) with hover and keyboard readout and a table view
- [x] Device monitoring: status and last communication per device
- [x] Recent attendance: student, admission number, class, time, status, session
- [x] Backend: `dashboard` module routes → controller → service → repository; five validated, authenticated endpoints; empty results handled
- [x] Icons switched to Bootstrap Icons (inline SVG); no database changes were needed

## Later stages

- [ ] Stage 3: Student, class and user management; authorization rules
- [ ] Stage 4: Attendance sessions, rosters, examinations, attendance processing service, absence finalization
- [ ] Stage 5: Device registration and tokens, heartbeat, device API, simulator
- [ ] Stage 6: Live dashboard updates
- [ ] Stage 7: Reports, CSV export, security review
- [ ] Stage 8: ESP32 API contract, UART and Wokwi documentation

## Blocked / awaiting decisions

- Open questions 1–8 in [ARCHITECTURE.md](ARCHITECTURE.md#6-open-questions-current-defaults-in-brackets). Work proceeds on the stated defaults.

## Known issues / notes

- Development database runs as MariaDB `root` with no password (XAMPP default). Use a dedicated, password-protected database user outside local development.
- Deactivating a user does not end their existing session: the account is checked at sign-in only. Stage 3 (user management) should end the user's sessions when deactivating, or re-check `is_active` per request.
- Dashboard figures count sessions by the day they start on; a session's roster is only known once it opens, so scheduled sessions add nothing until then.
- Notifications have no read/unread state: they are current conditions, not stored messages.
- The device list shows the first 12 devices (active first); the Devices page (Stage 5) will list them all.
- The dark theme still follows the operating system setting; the dashboard was designed and verified in the light theme.
