# Architecture

## 1. Overview

A **modular monolith**: one Node.js/Express process, with responsibilities split into modules under `src/modules/`. Each module uses the same layers:

```
routes → controller (HTTP only) → service (business rules, transactions) → repository (SQL only)
```

- Server-rendered EJS pages and the JSON API (`/api/v1`) call the **same services**.
- Repository functions take an `executor` (the pool or a transaction connection) as their first argument, so they work inside and outside transactions.
- `withTransaction()` in `src/config/database.js` is the only way to open a transaction.

### Authentication contexts

| Context | Used by | Mechanism |
|---|---|---|
| Staff | Dashboard pages and `/api/v1/*` | Cookie session stored in `http_sessions`; CSRF token required for state-changing requests |
| Device | `/api/v1/device/*` | `X-Device-Id` + `Authorization: Bearer <token>`; token stored as SHA-256 hash; mounted before session/CSRF |
| Simulation | `/api/v1/simulation/*` | Staff session + `SIMULATION_ENABLED=true`; startup refuses this flag in production |

### Request pipeline (`src/app.js`)

security headers (helmet, CSP) → static files (the app's own CSS, JS, icons) → body parsers → **device routes** → session → CSRF → page/API routes → 404 → central error handler

### Real-time

Socket.IO shares the staff session (anonymous sockets are rejected). Services broadcast through `src/sockets/emitters.js` **only after their transaction commits**. Events are signals: the browser re-fetches authoritative data over HTTP, so the dashboard stays correct if sockets drop.

### Background jobs (Stage 4–6)

In-process timers in `src/jobs/`: closing ended sessions (and writing absences), and device online/offline transition detection. This assumes **a single server instance**.

## 2. Key decisions

| Decision | Reason |
|---|---|
| MySQL 8 **and** MariaDB 10.4 compatible SQL | Development machine runs XAMPP MariaDB 10.4.32. CHECK violations differ (errno 3819 vs 4025), handled by `isCheckViolation()`. JSON columns are LONGTEXT on MariaDB: parse JSON in repositories if it arrives as a string. |
| Plain-SQL migrations with a small runner | No ORM dependency; schema is explicit and reviewable. DDL auto-commits, so keep migrations small and reversible. |
| All timestamps in UTC | Connections set `time_zone='+00:00'`; conversion to `APP_TIMEZONE` happens only for display and for "today" boundaries. |
| `bcryptjs` (cost 12) | bcrypt without a native build on Windows. |
| EJS partials (`partials/head`, `partials/foot`) instead of a layout library | One fewer dependency. |
| No UI framework: plain CSS, plain JS; Bootstrap Icons artwork as an inline SVG sprite | No external assets: works on a LAN without internet, fits the strict CSP (`'self'` only), nothing to keep patched. See [UI_CONVENTIONS.md](UI_CONVENTIONS.md). |
| Dashboard pages render a shell, then load JSON per panel | One data path (the API) for pages and future live updates; each panel has its own loading, empty and error state. |
| Notifications are derived, not stored | Alerts (offline devices, pending registrations, rejected scans) are computed from live data on request, so they can never go stale. A stored, per-user read/unread model can come later if needed. |
| "Today" computed in `APP_TIMEZONE` on the server | `zonedDayRange()` handles DST; the browser formats every time in the same zone, never its own. |
| Login limiter counts failed attempts only | A shared staff-room computer is not locked out by normal sign-ins. |
| `csrf-sync` synchroniser tokens | Maintained replacement for the deprecated `csurf`. |
| `express-mysql-session` with the shared pool | Its bundled mysql2 had known vulnerabilities; `overrides` in package.json forces the project's patched version. |
| Heartbeat at `POST /api/v1/device/heartbeat` (brief proposed `/devices/:id/heartbeat`) | Keeps device-token routes separate from admin routes; the device is identified by its credentials. |
| Device API under `/api/v1/device/*` (the ESP32 brief suggested `/api/v1/devices/*`) | `/devices` is the staff-only admin resource; device-credential routes stay under a separate prefix so the two auth contexts never mix. |
| Device tokens: 256-bit random, SHA-256 hash stored, shown once | High-entropy tokens don't need bcrypt; comparison is constant-time. Issued by `npm run device:register`; reissuing revokes the old token. |
| Unauthenticated device requests are refused with 401 and **not** stored as `unknown_device` events | Storing unauthenticated input would let anyone fill the event log; failures are logged instead. Unknown id and wrong token get the same answer. |
| Scans older than `DEVICE_MAX_EVENT_AGE_HOURS` are rejected (`outside_window`), not re-dated to the receive time | Re-dating would count an old scan as attendance "now". A device clock ahead of the server is clamped to the receive time. |
| Malformed events get 400 and are not stored | Without a valid event id there is nothing to key idempotency on; the device drops them. |

## 3. Data model

Migrations: `src/database/migrations/`. Integrity rules enforced **by the database**, not only by code:

| Rule | Mechanism |
|---|---|
| Unique admission numbers | `uq_students_admission_number` |
| One current class per student, history kept | generated `current_flag` + `uq_student_classes_current` |
| One attendance record per student per session | `uq_attendance_session_student` |
| A device event is processed once | `uq_device_events_uid (reported_device_uid, event_uid)` |
| A sensor slot maps to one active enrollment; revoking frees it | generated `active_flag` + `uq_enrollments_device_slot` |
| Class/exam sessions reference their class/exam | `chk_sessions_class_ref`, `chk_sessions_exam_ref` |
| Scan-sourced attendance links to its device event | `chk_attendance_scan_has_event` |
| Corrections change the status and give a reason | `chk_adjustments_changes`, `chk_adjustments_reason` |
| Active devices have a credential | `chk_devices_active_has_token` |

Relationships:

```
roles 1─* users
classes 1─* student_classes *─1 students
students 1─* fingerprint_enrollments *─1 devices     (slot numbers are local to each sensor)
examinations 1─* examination_classes *─1 classes
examinations 1─* examination_students *─1 students
examinations 1─* attendance_sessions ; classes 1─* attendance_sessions
attendance_sessions 1─* session_roster *─1 students   (expected-student snapshot)
attendance_sessions 1─* attendance_records *─1 students
attendance_records 1─* attendance_adjustments
devices 1─* device_events ; device_events 1─0..1 attendance_records
devices *─0..1 attendance_sessions (current_session_id)
```

**No biometric data is stored.** `fingerprint_enrollments.sensor_template_id` is the slot number on the sensor; matching happens on the sensor.

**Absence** is determined from `session_roster`: while a session is open, "absent so far" = roster minus records; when it closes, `absent` rows are written in one transaction.

## 4. Attendance processing workflow

`processScanEvent()` is the single implementation, used by real devices and the simulator alike:

1. Validate payload → `invalid_payload`
2. In a transaction, insert `device_events` (`outcome='processing'`). Duplicate key → return the stored outcome as `duplicate_event`
3. Device authentication (middleware, before any storage): bad credentials → 401; disabled → 403
4. Active enrollment for (device, slot) → else `unknown_fingerprint`
5. Student inactive → `inactive_student`
6. Effective time = `scanned_at`; a device clock ahead of the server, or no `scanned_at`, → server receive time; older than `DEVICE_MAX_EVENT_AGE_HOURS` → `outside_window`
7. Session = device's bound session, else open sessions whose check-in window contains the time and whose roster includes the student. 0 → `no_active_session`/`outside_window`; 2+ → `ambiguous_session`
8. Student not on roster → `not_eligible`
9. Late if `late_after_minutes` set and time > `starts_at + late_after_minutes`
10. Insert attendance record; existing (session, student) → `already_recorded`
11. Update event outcome and `devices.last_seen_at`; commit (business rejections commit too, for auditing)
12. After commit: broadcast `attendance:recorded`

### Dashboard counting rules

Implemented in `src/modules/dashboard/dashboard.service.js`:

- A session counts towards the day it **starts** on, in `APP_TIMEZONE`. Cancelled sessions are ignored.
- Figures count **attendance marks** (one per student per session): a student with three sessions today contributes three.
- **Absent** = recorded absences (written when a session closes) **plus** roster students with no record once that session's check-in window has closed. Students whose window is still open are **awaiting**, never absent.
- **Attendance rate** = (present + late) ÷ (present + late + absent), one decimal. With nothing decided the rate is `null` (shown as "—"), not 0%.
- A device is **online** if registered and heard from within `DEVICE_ONLINE_TIMEOUT_SECONDS`; otherwise offline, never connected, awaiting registration or disabled.

## 5. API contract (`/api/v1`)

Envelope: `{ "success": true, "data": …, "meta"?: … }` or `{ "success": false, "error": { "code", "message", "details"? } }`.

| Group | Endpoints |
|---|---|
| Health | `GET /health` (DB readiness) — also `GET /health` at the root for liveness |
| Auth | `POST /auth/login` (returns the new session's CSRF token) · `POST /auth/logout` · `GET /auth/me` |
| Dashboard | `GET /dashboard/overview` · `GET /dashboard/recent-attendance?limit=1–50` · `GET /dashboard/attendance-trend?days=7|14|30` · `GET /dashboard/devices` · `GET /dashboard/notifications` |
| Users | `GET/POST /users` · `GET/PUT /users/:id` · `PATCH /users/:id/status` |
| Students | `GET/POST /students` · `GET/PUT /students/:id` · `PATCH /students/:id/status` · `PUT /students/:id/class` · `GET /students/:id/attendance` |
| Enrollments | `GET/POST /students/:id/fingerprints` · `DELETE /students/:id/fingerprints/:enrollmentId` (revoke) |
| Classes | `GET/POST /classes` · `GET/PUT /classes/:id` · `GET /classes/:id/students` |
| Sessions | `GET/POST /attendance-sessions` · `GET/PUT /attendance-sessions/:id` · `POST …/:id/open` `/close` `/cancel` · `GET …/:id/roster` |
| Attendance | `GET /attendance` · `GET /attendance/summary` · `GET /attendance/:id` · `PATCH /attendance/:id` (correction with reason) |
| Examinations | `GET/POST /examinations` · `GET/PUT /examinations/:id` · `PUT …/:id/classes` · `GET/POST/PATCH …/:id/students` · `POST …/:id/sessions` |
| Devices (admin) | `GET/POST /devices` · `GET/PUT /devices/:id` · `POST /devices/:id/token` · `PUT /devices/:id/session` · `GET /devices/:id/events` |
| Device API | `POST /device/heartbeat` · `GET /device/config` · `POST /device/attendance-events` |
| Simulation | `POST /simulation/fingerprint-scan` · `GET /simulation/scenarios` |
| Reports | `GET /reports/daily` · `/class/:id` · `/student/:id` · `/examination/:id` with `?from=&to=&format=json|csv` |

Device attendance event:

```http
POST /api/v1/device/attendance-events
X-Device-Id: ESP32-A4CF12...
Authorization: Bearer <device token>

{ "eventId": "uuid-v4", "sensorTemplateId": 17, "matchScore": 142,
  "scannedAt": "2026-12-10T08:02:11Z", "firmwareVersion": "0.1.0" }
```

Responses: `201 recorded` · `200 duplicate_event` (with `originalOutcome`) · `200 already_recorded` · `422 <OUTCOME>` with the outcome in `error.details` · `400` malformed (not stored) · `401` bad credentials · `403` device disabled.

Heartbeat: `POST /device/heartbeat` with optional `{ firmwareVersion, uptimeSeconds, wifiRssi, queuedEvents, freeHeap }` → `{ serverTime, serverEpochMs, heartbeatIntervalSeconds, device }`. Firmware and Wokwi setup: [firmware/README.md](../firmware/README.md).

## 6. Open questions (current defaults in brackets)

1. Multiple devices: enroll on each sensor, or sync templates? [enroll per device]
2. One class per student, or many (course units)? [one current class]
3. Recurring timetable vs one-off sessions? [one-off, auto open/close by window]
4. Default windows [opens 15 min early, late after 10 min, exam check-in closes 30 min after start]
5. Offline buffering on ESP32? [yes, ≤24 h, NTP required]
6. Deployment, timezone, HTTPS? [LAN, `APP_TIMEZONE`, HTTPS in production]
7. Operator permissions [view/search, open/close sessions, view reports, corrections with reason]
8. "Excused" status? [not yet]
9. Database: MariaDB 10.4 reached end of life in June 2024; upgrading to MariaDB 10.11/11.4 LTS or MySQL 8.4 is recommended before production.
