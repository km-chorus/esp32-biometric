/*
 * Administrative dashboard. Four panels, each loaded from its own endpoint
 * with its own loading, empty and error state:
 *
 *   overview  GET /api/v1/dashboard/overview             six stat tiles
 *   trend     GET /api/v1/dashboard/attendance-trend     line chart + table view
 *   devices   GET /api/v1/dashboard/devices              device status list
 *   recent    GET /api/v1/dashboard/recent-attendance    latest records
 *
 * Refreshes every minute while the tab is visible. Everything is rendered
 * with App.dom (text nodes only), never HTML strings.
 */
(function () {
  'use strict';

  var REFRESH_MS = 60 * 1000;
  var el = App.dom.el;
  var fmt = App.format;

  var STATUS = {
    present: { label: 'Present', tone: 'success' },
    late: { label: 'Late', tone: 'warning' },
    absent: { label: 'Absent', tone: 'danger' },
  };

  function badge(label, tone) {
    return el('span', { className: 'app-badge app-badge-' + tone }, [label]);
  }

  function plural(count, singular, pluralForm) {
    return fmt.number(count) + ' ' + (count === 1 ? singular : pluralForm || singular + 's');
  }

  function percentText(value) {
    return value === null ? '—' : (Math.round(value * 10) / 10) + '%';
  }

  /** "08:02" today, "9 Dec, 08:02" on other days. */
  function whenText(iso) {
    return fmt.dayKey(iso) === fmt.dayKey(new Date()) ? fmt.time(iso) : fmt.dateTime(iso);
  }

  // ---- Panel plumbing: loading → ready | empty | error, per panel ----

  function panel(name) {
    var root = document.querySelector('[data-panel="' + name + '"]');
    return {
      root: root,
      body: root.querySelector('[data-panel-body]'),
      meta: root.querySelector('[data-panel-meta]'),
      loaded: false,
      busy: false,
    };
  }

  function errorBlock(message, retry) {
    var button = el('button', { type: 'button', className: 'btn btn-danger-outline btn-sm' }, ['Try again']);
    button.addEventListener('click', retry);
    return el('div', { className: 'panel-error', role: 'alert' }, [
      App.dom.icon('exclamation-circle', 'panel-error-icon'),
      el('div', { className: 'panel-error-text' }, [
        el('div', { className: 'panel-error-title' }, ['This panel could not be loaded.']),
        el('div', null, [message]),
      ]),
      button,
    ]);
  }

  async function run(p, url, render, retry) {
    if (p.busy) return;
    p.busy = true;
    p.root.setAttribute('aria-busy', 'true');
    try {
      var payload = await App.api.get(url);
      render(payload.data);
      p.loaded = true;
      return true;
    } catch (error) {
      // Keep the last good data on screen if a later refresh fails.
      if (!p.loaded) p.onError(error, retry);
      return false;
    } finally {
      p.busy = false;
      p.root.setAttribute('aria-busy', 'false');
    }
  }

  // ---- Overview: six stat tiles ----

  var overview = panel('overview');
  var overviewError = overview.root.querySelector('[data-panel-error]');

  function setStat(key, value, detail, extra) {
    var tile = overview.root.querySelector('[data-stat="' + key + '"]');
    App.dom.replaceChildren(tile.querySelector('[data-stat-value]'), [value]);
    App.dom.replaceChildren(tile.querySelector('[data-stat-detail]'), [detail]);
    var meter = tile.querySelector('.app-meter');
    if (meter) meter.remove();
    if (extra) tile.appendChild(extra);
  }

  function meter(value) {
    var fill = el('span', { className: 'app-meter-fill' });
    fill.style.width = Math.max(0, Math.min(100, value)) + '%'; // CSSOM: allowed by the CSP
    return el('div', { className: 'app-meter', role: 'img', 'aria-label': 'Attendance rate ' + percentText(value) }, [fill]);
  }

  function renderOverview(data) {
    var t = data.today;
    overviewError.hidden = true;
    setStat('students', fmt.number(data.totals.students), 'Active students');
    setStat('classes', fmt.number(data.totals.classes), 'Active classes');

    if (t.sessions === 0) {
      ['present', 'absent', 'late'].forEach(function (key) { setStat(key, '0', 'No sessions today'); });
      setStat('rate', '—', 'No sessions today');
      return;
    }

    var across = 'Across ' + plural(t.sessions, 'session');
    setStat('present', fmt.number(t.present), 'On time · ' + across.toLowerCase());
    setStat('absent', fmt.number(t.absent), t.awaiting > 0 ? fmt.number(t.awaiting) + ' still to check in' : 'Check-in closed without a scan');
    setStat('late', fmt.number(t.late), 'Arrived after the late threshold');
    if (t.attendanceRate === null) {
      setStat('rate', '—', 'Nothing decided yet today');
    } else {
      setStat('rate', percentText(t.attendanceRate), 'Present or late', meter(t.attendanceRate));
    }
  }

  overview.onError = function (error, retry) {
    App.dom.replaceChildren(overviewError, [errorBlock(error.message, retry)]);
    overviewError.hidden = false;
    overview.root.querySelectorAll('[data-stat]').forEach(function (tile) {
      App.dom.replaceChildren(tile.querySelector('[data-stat-value]'), ['—']);
      App.dom.replaceChildren(tile.querySelector('[data-stat-detail]'), ['Unavailable']);
    });
  };

  function loadOverview() {
    return run(overview, '/api/v1/dashboard/overview', renderOverview, loadOverview);
  }

  // ---- Trend: line chart with range control and table view ----

  var trend = panel('trend');
  var trendDays = 14;
  var trendTable = false;
  var trendData = null;
  var chart = null;
  var viewButton = trend.root.querySelector('[data-trend-view]');
  var subtitle = document.getElementById('trendSubtitle');

  function trendTooltip(point) {
    var p = point.source;
    var rows = [el('div', { className: 'chart-tooltip-date' }, [fmt.calendarDate(p.date)])];
    if (p.sessions === 0) {
      rows.push(el('div', { className: 'chart-tooltip-muted' }, ['No sessions']));
      return rows;
    }
    rows.push(el('div', { className: 'chart-tooltip-value' }, [
      el('strong', null, [percentText(p.attendanceRate)]), ' attendance rate',
    ]));
    rows.push(el('div', { className: 'chart-tooltip-muted' }, [
      p.present + ' present · ' + p.late + ' late · ' + p.absent + ' absent',
    ]));
    if (p.awaiting > 0) rows.push(el('div', { className: 'chart-tooltip-muted' }, [p.awaiting + ' still to check in']));
    rows.push(el('div', { className: 'chart-tooltip-muted' }, [plural(p.sessions, 'session')]));
    return rows;
  }

  function trendTableView(data) {
    var rows = data.points.slice().reverse().map(function (p) {
      return el('tr', null, [
        el('th', { scope: 'row' }, [fmt.calendarDate(p.date)]),
        el('td', { className: 'num' }, [String(p.sessions)]),
        el('td', { className: 'num' }, [String(p.present)]),
        el('td', { className: 'num' }, [String(p.late)]),
        el('td', { className: 'num' }, [String(p.absent)]),
        el('td', { className: 'num' }, [p.sessions === 0 ? '—' : percentText(p.attendanceRate)]),
      ]);
    });
    return el('div', { className: 'table-scroll trend-table' }, [
      el('table', { className: 'app-table app-table-compact' }, [
        el('caption', { className: 'visually-hidden' }, ['Attendance by day, newest first']),
        el('thead', null, [el('tr', null, ['Date', 'Sessions', 'Present', 'Late', 'Absent', 'Rate'].map(function (h, i) {
          return el('th', { scope: 'col', className: i > 0 ? 'num' : null }, [h]);
        }))]),
        el('tbody', null, rows),
      ]),
    ]);
  }

  function drawTrend() {
    var data = trendData;
    if (chart) { chart.destroy(); chart = null; }
    if (data.daysWithSessions === 0) {
      App.dom.replaceChildren(trend.body, [App.dom.emptyState('graph-up', 'No attendance in this period',
        'The chart fills in as sessions run and students check in.')]);
      return;
    }
    if (trendTable) {
      App.dom.replaceChildren(trend.body, [trendTableView(data)]);
      return;
    }
    var holder = el('div', { className: 'chart-holder' });
    App.dom.replaceChildren(trend.body, [holder]);
    chart = App.charts.line(holder, {
      ariaLabel: 'Attendance rate by day, last ' + data.days + ' days. Overall ' + percentText(data.attendanceRate) +
        '. Use the table view for each day\'s figures.',
      points: data.points.map(function (p) {
        return { key: p.date, label: fmt.shortDate(p.date), value: p.sessions === 0 ? null : p.attendanceRate, source: p };
      }),
      valueText: percentText,
      tooltip: trendTooltip,
    });
  }

  function renderTrend(data) {
    trendData = data;
    subtitle.textContent = data.attendanceRate === null
      ? 'Present or late, as a share of decided attendance'
      : percentText(data.attendanceRate) + ' over the last ' + data.days + ' days · ' +
        plural(data.daysWithSessions, 'day') + ' with sessions';
    drawTrend();
  }

  trend.onError = function (error, retry) {
    App.dom.replaceChildren(trend.body, [errorBlock(error.message, retry)]);
  };

  function loadTrend() {
    return run(trend, '/api/v1/dashboard/attendance-trend?days=' + trendDays, renderTrend, loadTrend);
  }

  trend.root.querySelectorAll('[data-trend-days]').forEach(function (button) {
    button.addEventListener('click', function () {
      var days = Number(button.getAttribute('data-trend-days'));
      if (days === trendDays) return;
      trendDays = days;
      trend.root.querySelectorAll('[data-trend-days]').forEach(function (b) {
        b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
      });
      trend.loaded = false; // a new range: show loading, not the old range's data
      App.dom.replaceChildren(trend.body, [el('div', { className: 'skeleton-chart', 'aria-hidden': 'true' })]);
      loadTrend();
    });
  });

  viewButton.addEventListener('click', function () {
    trendTable = !trendTable;
    viewButton.setAttribute('aria-pressed', trendTable ? 'true' : 'false');
    viewButton.querySelector('span').textContent = trendTable ? 'Chart' : 'Table';
    if (trendData) drawTrend();
  });

  // ---- Devices ----

  var devices = panel('devices');

  function renderDevices(data) {
    var c = data.counts;
    App.dom.replaceChildren(devices.meta, [c.active > 0 ? fmt.number(c.online) + ' of ' + fmt.number(c.active) + ' online' : '']);

    if (data.items.length === 0) {
      App.dom.replaceChildren(devices.body, [App.dom.emptyState('cpu', 'No devices registered',
        'ESP32 readers appear here once they contact the server.')]);
      return;
    }

    var items = data.items.map(function (d) {
      var where = [d.uid !== d.name ? d.uid : null, d.location].filter(Boolean).join(' · ');
      var seen = d.lastSeenAt
        ? el('time', { datetime: d.lastSeenAt, title: fmt.dateTime(d.lastSeenAt) }, [fmt.relative(d.lastSeenAt)])
        : el('span', null, ['Never']);
      return el('li', { className: 'device-item' }, [
        el('span', { className: 'status-dot app-tone-' + d.tone, 'aria-hidden': 'true' }),
        el('div', { className: 'device-main' }, [
          el('div', { className: 'device-name' }, [d.name || d.uid, d.simulated ? ' ' : null, d.simulated ? badge('Simulated', 'warning') : null]),
          where ? el('div', { className: 'device-meta' }, [where]) : null,
          d.lastError && d.status !== 'online' ? el('div', { className: 'device-error' }, [d.lastError.message]) : null,
        ]),
        el('div', { className: 'device-side' }, [
          el('div', { className: 'device-status' }, [d.statusLabel]),
          el('div', { className: 'device-seen' }, ['Last seen ', seen]),
        ]),
      ]);
    });
    var children = [el('ul', { className: 'device-list' }, items)];
    var note = 'Online means heard from in the last ' + data.onlineTimeoutSeconds + ' seconds.';
    if (data.truncated) note = 'Showing ' + data.items.length + ' of ' + c.total + ' devices. ' + note;
    children.push(el('p', { className: 'app-card-footnote' }, [note]));
    App.dom.replaceChildren(devices.body, children);
  }

  devices.onError = function (error, retry) {
    App.dom.replaceChildren(devices.body, [errorBlock(error.message, retry)]);
  };

  function loadDevices() {
    return run(devices, '/api/v1/dashboard/devices', renderDevices, loadDevices);
  }

  // ---- Recent attendance ----

  var recent = panel('recent');

  function renderRecent(data) {
    App.dom.replaceChildren(recent.meta, [data.items.length ? 'Latest ' + data.items.length + ' records' : '']);
    if (data.items.length === 0) {
      App.dom.replaceChildren(recent.body, [App.dom.emptyState('calendar-check', 'No attendance recorded yet',
        'Records appear here as students check in.')]);
      return;
    }
    var rows = data.items.map(function (r) {
      var status = STATUS[r.status] || { label: r.status, tone: 'muted' };
      return el('tr', null, [
        el('td', null, [el('span', { className: 'cell-strong' }, [r.student.name])]),
        el('td', { className: 'cell-mono' }, [r.student.admissionNumber]),
        el('td', null, [r.className || el('span', { className: 'text-muted' }, ['—'])]),
        el('td', { className: 'nowrap' }, [el('time', { datetime: r.recordedAt, title: fmt.dateTime(r.recordedAt) }, [whenText(r.recordedAt)])]),
        el('td', null, [badge(status.label, status.tone)]),
        el('td', null, [r.session.title]),
      ]);
    });
    App.dom.replaceChildren(recent.body, [el('div', { className: 'table-scroll' }, [
      el('table', { className: 'app-table app-table-nowrap' }, [
        el('caption', { className: 'visually-hidden' }, ['Most recent attendance records']),
        el('thead', null, [el('tr', null, ['Student', 'Admission no.', 'Class', 'Time', 'Status', 'Session'].map(function (h) {
          return el('th', { scope: 'col' }, [h]);
        }))]),
        el('tbody', null, rows),
      ]),
    ])]);
  }

  recent.onError = function (error, retry) {
    App.dom.replaceChildren(recent.body, [errorBlock(error.message, retry)]);
  };

  function loadRecent() {
    return run(recent, '/api/v1/dashboard/recent-attendance?limit=10', renderRecent, loadRecent);
  }

  // ---- Refresh ----

  var refreshButton = document.getElementById('dashboardRefresh');
  var updated = document.getElementById('dashboardUpdated');

  async function loadAll() {
    refreshButton.disabled = true;
    var results = await Promise.all([loadOverview(), loadTrend(), loadDevices(), loadRecent()]);
    refreshButton.disabled = false;
    var failed = results.filter(function (ok) { return ok === false; }).length;
    updated.textContent = failed
      ? failed + (failed === 1 ? ' panel' : ' panels') + ' could not be updated'
      : 'Updated ' + fmt.time(new Date());
  }

  refreshButton.addEventListener('click', loadAll);
  setInterval(function () {
    if (document.visibilityState === 'visible') loadAll();
  }, REFRESH_MS);

  loadAll();
})();
