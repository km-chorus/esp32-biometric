# UI conventions

How staff pages are built. Read this before adding a page. The dashboard (`views/dashboard/index.ejs`, `public/js/dashboard.js`) is the reference implementation.

## No framework

The interface is plain CSS and plain JavaScript: no CSS or JS framework, no CDN. Icons are Bootstrap Icons artwork, used as inline SVG (no Bootstrap CSS or JS).

| Piece | Where |
|---|---|
| All styles | `public/css/app.css` (sections numbered 1–10 at the top of the file) |
| Shared browser helpers | `public/js/app.js` → `window.App` (`api`, `format`, `dom`), mobile sidebar, pop-up menus, notification area, submit-once forms |
| Charts | `public/js/charts.js` → `App.charts.line` (SVG, no library) |
| Light/dark switch | `public/js/theme.js`, loaded in `<head>` so there is no flash |
| Icons | `src/utils/icons.js`: Bootstrap Icons read from `node_modules/bootstrap-icons` at startup, embedded once per page as an SVG sprite |

The CSP is `'self'` only, so: **no inline `<script>`, no `style="…"` attributes, no `on…=` handlers.** Set dynamic sizes from JS with `element.style.x = …` (CSSOM writes are allowed).

## Page structure

```ejs
<%- include('../partials/app-start', { pageDescription: '…', pageActions: '…' }) %>
  … page content …
<%- include('../partials/app-end') %>
```

- `title` and `breadcrumbs` come from the controller: `res.render('students/show', { title: 'Amina Otieno', breadcrumbs: [{ label: 'Students', href: '/students' }, { label: 'Amina Otieno' }], pageScripts: ['/static/js/students.js'] })`. Top-level pages pass no breadcrumbs.
- `app-start` renders the sidebar and the top bar (breadcrumbs, page title as the page's only `<h1>`, notification bell, user menu), then an optional row with `pageDescription` and `pageActions` (trusted HTML for buttons).
- The notification bell is on every signed-in page. Alerts come from `GET /api/v1/dashboard/notifications`, are derived from live data (offline devices, pending registrations, rejected scans) and disappear when the cause is fixed; nothing is stored.
- Every page route except `/login` and `/health` uses `requireAuth`. API routes answer 401 JSON; page routes redirect to `/login` and come back afterwards.
- Add sidebar items in `src/utils/navigation.js`. An item with `stage: N` shows as disabled ("Soon") until its pages exist; remove `stage` when they ship. Use `roles` for administrator-only items.

## Tokens

Use the CSS custom properties in section 1 of `app.css`, never raw colours. Dark mode redefines the same tokens under `[data-theme="dark"]`, so a component written with tokens works in both themes without extra rules.

| Need | Token |
|---|---|
| Page / card / subtle surface | `--app-bg`, `--app-surface`, `--app-surface-muted` |
| Text | `--app-text`, `--app-text-muted` |
| Lines | `--app-border`, `--app-border-strong` |
| Links, active state, focus | `--app-accent`, `--app-accent-soft` |
| Filled buttons | `--app-accent-strong` with `--app-on-accent` |
| Status text on a tint (badges, alerts) | `--app-success` / `--app-warning` / `--app-danger` with their `-soft` |
| Status **marks** (bars, dots) | `--app-status-good` / `--app-status-warning` / `--app-status-critical` / `--app-status-none` |

Status mark colours are reserved for attendance status and never reused for anything else. They are always accompanied by a text label (legend, list or tooltip): colour never carries meaning alone. The amber is below 3:1 on white by design, which is why the label is required.

## Components

| Component | Classes |
|---|---|
| Card | `.app-card`, `.app-card-header`, `.app-card-title`, `.app-card-meta`, `.app-card-body`, `.app-card-footnote` |
| Buttons | `.btn` + `.btn-primary` / `.btn-secondary` / `.btn-danger-outline`; sizes `.btn-sm`, `.btn-lg`; `.btn-block`; `.btn-icon` for icon-only (needs `aria-label`) |
| Form field | `.field` > `.field-label` + `.input` (`aria-invalid="true"` shows the error border) |
| Alert | `.alert .alert-success|warning|danger`; `.alert-block` for a page-level message with an action |
| Badge | `.app-badge .app-badge-success|warning|danger|neutral|muted` |
| Stat tile | `.app-stat` with `-head`, `-label`, `-icon`, `-value`, `-detail` |
| Table | `.table-scroll` > `table.app-table` |
| Meter (one ratio) | `.app-meter` > `.app-meter-fill` (width set from JS) |
| Segmented control | `.segmented` > `button.segmented-option[aria-pressed]` |
| Status dot | `.status-dot.app-tone-success|warning|danger|neutral|muted`, always beside a text label |
| Panel error | built by the page script: message + "Try again", inside the card that failed |
| Empty state | `App.dom.emptyState(icon, title, text)` |
| Loading | `.skeleton` (`-lg`, `-w30`…`-w90`) in the shape of the content |

Icons: `<%- icon('people') %>` in views, `App.dom.icon('people')` in scripts, using Bootstrap Icons names (icons.getbootstrap.com). Add each new name to `ICON_NAMES` in `src/utils/icons.js`; an unknown name throws, and a test checks every name the scripts use. Icons are decorative (`aria-hidden`); put meaning in visible text or an `aria-label`. No emoji as icons.

## Data on a page: loading, empty, error

Pages that show live data render a shell, then fetch JSON from `/api/v1` with `App.api`. Split a page into **panels** (`data-panel`), each with its own endpoint and states, so one failing query never blanks the page (see `public/js/dashboard.js`):

1. **Loading**: the shell ships with skeletons; the container has `data-state="loading"` and `aria-busy="true"`.
2. **Ready**: render with `App.dom.el` (text only: never build HTML strings from data, never use `innerHTML`).
3. **Empty**: every list or chart has its own empty state that says what will appear and when.
4. **Error**: show an `.alert-block` with the server's message and a "Try again" button. If nothing has loaded yet, replace skeletons with "Unavailable" so nothing spins forever. Keep showing the last good data if a later refresh fails.

`App.api` sends the CSRF token, unwraps the `{ success, data | error }` envelope, throws an `Error` with `.code` and `.status`, and returns to `/login` when the session has expired.

## Charts

Use `App.charts.line` for a single percentage series over days; follow its rules for any new chart:

- Pick the form from the data's job: a trend over time is a line; one current number is a stat tile, not a chart.
- One axis only. Missing data breaks the line (a gap), never a fake 0.
- 2px line, 8px markers with a 2px surface ring, hairline grid, one direct label (the latest value); no legend for one series.
- Hover and keyboard (arrow keys) show the same readout; every value is also reachable in a table view.
- Marks carry colour; all text uses text tokens.

## Dates, times and numbers

The server sends ISO-8601 UTC. Display with `App.format` (`time`, `date`, `dateTime`, `relative`, `calendarDate`, `number`), which always uses the institution's `APP_TIMEZONE`, never the browser's. "Today" is computed on the server with `zonedDayRange()` (`src/utils/time.js`).

## Responsive breakpoints

| Width | Layout |
|---|---|
| < 576px | Phone: single column; `.hide-xs` / `.show-xs` swap table columns for inline badges |
| < 992px | Sidebar becomes a drawer behind the menu button; sign-in page is one column |
| ≥ 992px | Fixed sidebar; two-column sign-in |
| ≥ 1200px | Dashboard: four stat tiles in a row; 2 : 1 content grid |

## Accessibility checklist

- One `<h1>` per page (from `app-start`); card titles are `<h2>`.
- Every control has a visible label or `aria-label`; focus is always visible (`:focus-visible` outline).
- Skip link to `#main`; the drawer and user menu close on Escape and return focus.
- Charts and bars have an accessible name (`role="img"` + `aria-label`) and their figures in text.
- Motion respects `prefers-reduced-motion`.
