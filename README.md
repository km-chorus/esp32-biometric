# Attendance Management System

Fingerprint attendance for classes and examinations. Staff use a web dashboard; ESP32 devices with fingerprint sensors submit scan events to the backend over HTTP. A development-only simulator lets the full workflow be tested before hardware is connected.

**Status:** Stage 2 (dashboard UI foundation) complete. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Requirements

- Node.js 20 or later
- MySQL 8.0.16+ or MariaDB 10.4+ (developed against MariaDB 10.4.32 from XAMPP)

## Setup

```bash
npm install
cp .env.example .env          # then edit DB_* and SESSION_SECRET
npm run db:create             # creates the database named in DB_NAME
npm run migrate               # creates all tables
npm run create-admin          # first administrator account (interactive)
npm run dev                   # http://localhost:3000, restarts on file changes
```

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Scripts

| Command | Purpose |
|---|---|
| `npm start` | Run the server |
| `npm run dev` | Run with automatic restart on changes |
| `npm test` | Run all tests (uses the separate `attendance_system_test` database) |
| `npm run db:create` | Create the configured database if missing |
| `npm run migrate` | Apply pending migrations |
| `npm run migrate:down [n]` | Revert the last n migrations (default 1) |
| `npm run migrate:reset` | Revert all migrations |
| `npm run migrate:status` | Show applied and pending migrations |
| `npm run create-admin` | Create an administrator account |

## Tests

`npm test` creates and rebuilds `attendance_system_test` (override with `TEST_DB_NAME`, which must end in `_test`). The database user needs permission to create that database.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): architecture, data model, API contract, attendance workflow
- [docs/UI_CONVENTIONS.md](docs/UI_CONVENTIONS.md): how pages, styles, icons and data states are built
- [docs/PROGRESS.md](docs/PROGRESS.md): completed, pending and blocked work
