/*
 * Shared browser helpers, exposed as window.App:
 *   App.api     fetch wrapper for the JSON API: sends the CSRF token, parses the
 *               { success, data | error } envelope, throws an Error carrying the
 *               API error code on failure, and returns to /login when the
 *               session has expired.
 *   App.format  dates, times and numbers in the institution's time zone.
 *   App.dom     safe element building (text only, never HTML strings).
 */
(function () {
  'use strict';

  function meta(name) {
    var element = document.querySelector('meta[name="' + name + '"]');
    return element ? element.getAttribute('content') : '';
  }

  // ---- API ----

  async function request(method, url, body) {
    var options = {
      method: method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-CSRF-Token': meta('csrf-token') },
    };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    var response;
    try {
      response = await fetch(url, options);
    } catch (networkError) {
      var offline = new Error('The server could not be reached. Check the network connection.');
      offline.code = 'NETWORK_ERROR';
      offline.status = 0;
      throw offline;
    }

    var payload = null;
    try {
      payload = await response.json();
    } catch (ignored) {
      payload = null;
    }

    if (response.status === 401 && url.indexOf('/api/v1/auth/') !== 0) {
      // Session expired: sign in again and come back to this page.
      window.location.assign('/login');
    }

    if (!response.ok || !payload || payload.success !== true) {
      var info = (payload && payload.error) || {};
      var error = new Error(info.message || 'Request failed (' + response.status + ').');
      error.code = info.code || 'REQUEST_FAILED';
      error.status = response.status;
      error.details = info.details;
      throw error;
    }
    return payload;
  }

  // ---- Formatting (always in APP_TIMEZONE, never the browser's zone) ----

  var timeZone = meta('app-timezone') || 'UTC';
  var formatters = {
    time: new Intl.DateTimeFormat(undefined, { timeZone: timeZone, hour: '2-digit', minute: '2-digit' }),
    date: new Intl.DateTimeFormat(undefined, { timeZone: timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    dateTime: new Intl.DateTimeFormat(undefined, { timeZone: timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
    number: new Intl.NumberFormat(),
  };

  function toDate(value) {
    return value instanceof Date ? value : new Date(value);
  }

  var format = {
    timeZone: timeZone,
    time: function (value) { return formatters.time.format(toDate(value)); },
    date: function (value) { return formatters.date.format(toDate(value)); },
    dateTime: function (value) { return formatters.dateTime.format(toDate(value)); },
    number: function (value) { return formatters.number.format(value); },
    /** "just now", "4 min ago", "3 h ago", else a date and time. */
    relative: function (value) {
      var seconds = Math.round((Date.now() - toDate(value).getTime()) / 1000);
      if (seconds < 45) return 'just now';
      if (seconds < 3600) return Math.round(seconds / 60) + ' min ago';
      if (seconds < 86400) return Math.round(seconds / 3600) + ' h ago';
      return format.dateTime(value);
    },
    /** The YYYY-MM-DD calendar date of an instant in APP_TIMEZONE (for "is it today?"). */
    dayKey: function (value) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(toDate(value));
    },
    /** "10 Dec": a short label for a YYYY-MM-DD calendar date. */
    shortDate: function (isoDate) {
      var parts = isoDate.split('-').map(Number);
      return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short' })
        .format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
    },
    /** A YYYY-MM-DD calendar date, shown without any time-zone shift. */
    calendarDate: function (isoDate) {
      var parts = isoDate.split('-').map(Number);
      return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        .format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])));
    },
  };

  // ---- DOM ----

  /**
   * el('span', { className: 'badge', title: 'x' }, ['text', childNode])
   * Strings become text nodes, so data can never be interpreted as HTML.
   */
  function el(tag, attributes, children) {
    var element = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function (key) {
      var value = attributes[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'className') element.className = value;
      else if (key === 'dataset') Object.assign(element.dataset, value);
      else element.setAttribute(key, value === true ? '' : String(value));
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      element.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
    });
    return element;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /** An icon from the page's sprite (names: src/utils/icons.js). Decorative. */
  function icon(name, className) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', className ? 'icon ' + className : 'icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function replaceChildren(target, children) {
    target.replaceChildren.apply(target, (children || []).filter(Boolean));
  }

  /** The standard empty state: icon, title and one line of guidance. */
  function emptyState(iconName, title, text) {
    return el('div', { className: 'app-empty' }, [
      el('div', { className: 'app-empty-icon' }, [icon(iconName)]),
      el('p', { className: 'app-empty-title' }, [title]),
      text ? el('p', { className: 'app-empty-text' }, [text]) : null,
    ]);
  }

  // ---- Forms: disable submit buttons after the first submit ----

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form.hasAttribute('data-submit-once')) return;
    if (form.dataset.submitting === 'true') {
      event.preventDefault();
      return;
    }
    form.dataset.submitting = 'true';
    form.querySelectorAll('button[type="submit"]').forEach(function (button) {
      button.disabled = true;
      var spinner = button.querySelector('[data-submit-spinner]');
      if (spinner) spinner.hidden = false;
    });
  });

  // ---- Shell: mobile sidebar and the user menu (no UI framework) ----

  var sidebar = document.getElementById('appSidebar');
  var backdrop = document.querySelector('.app-backdrop');
  var openButton = document.querySelector('[data-sidebar-open]');

  function setSidebar(open) {
    if (!sidebar) return;
    document.body.classList.toggle('sidebar-open', open);
    if (backdrop) backdrop.hidden = !open;
    if (openButton) openButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      var first = sidebar.querySelector('a, button');
      if (first) first.focus();
    } else if (openButton && sidebar.contains(document.activeElement)) {
      openButton.focus();
    }
  }

  // Pop-up menus: a [data-menu-toggle] button controls the element named by its
  // aria-controls. Only one is open at a time; outside clicks and Escape close it.
  var openMenu = null; // { toggle, panel }

  function closeMenu(returnFocus) {
    if (!openMenu) return;
    openMenu.panel.hidden = true;
    openMenu.toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) openMenu.toggle.focus();
    openMenu = null;
  }

  function toggleMenu(toggle) {
    var panel = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!panel) return;
    var wasOpen = openMenu && openMenu.panel === panel;
    closeMenu(false);
    if (wasOpen) return;
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    openMenu = { toggle: toggle, panel: panel };
    panel.dispatchEvent(new CustomEvent('menu:open'));
    var item = panel.querySelector('button, a');
    if (item) item.focus();
  }

  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-sidebar-open]')) return setSidebar(true);
    if (event.target.closest('[data-sidebar-close]')) return setSidebar(false);
    var toggle = event.target.closest('[data-menu-toggle]');
    if (toggle) return toggleMenu(toggle);
    if (openMenu && !openMenu.panel.contains(event.target)) closeMenu(false);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (openMenu) {
      closeMenu(true);
    } else if (document.body.classList.contains('sidebar-open')) {
      setSidebar(false);
    }
  });

  // Leaving the mobile layout with the drawer open must not leave a stray backdrop.
  window.matchMedia('(min-width: 992px)').addEventListener('change', function (event) {
    if (event.matches) setSidebar(false);
  });

  // ---- Notification area (top bar) ----
  // Alerts are derived from live data on the server; refreshed every minute
  // and whenever the panel is opened.

  var notifyList = document.querySelector('[data-notify-list]');
  var notifyCount = document.querySelector('[data-notify-count]');
  var notifyMeta = document.querySelector('[data-notify-meta]');
  var SEVERITY_ICONS = { critical: 'wifi-off', warning: 'exclamation-triangle', info: 'broadcast' };

  async function loadNotifications() {
    if (!notifyList) return;
    try {
      var data = (await request('GET', '/api/v1/dashboard/notifications')).data;
      notifyCount.textContent = data.count > 9 ? '9+' : String(data.count);
      notifyCount.hidden = data.count === 0;
      notifyCount.parentElement.setAttribute('aria-label',
        data.count === 0 ? 'Notifications: none' : 'Notifications: ' + data.count);
      notifyMeta.textContent = data.count === 0 ? '' : data.count + (data.count === 1 ? ' alert' : ' alerts');
      if (data.count === 0) {
        replaceChildren(notifyList, [el('p', { className: 'app-notify-empty' }, [icon('check2-circle'), 'No alerts right now.'])]);
        return;
      }
      replaceChildren(notifyList, data.items.map(function (item) {
        return el('div', { className: 'app-notify-item app-notify-' + item.severity }, [
          el('span', { className: 'app-notify-icon' }, [icon(SEVERITY_ICONS[item.severity] || 'exclamation-circle')]),
          el('div', null, [
            el('div', { className: 'app-notify-title' }, [item.title]),
            el('div', { className: 'app-notify-detail' }, [item.detail]),
          ]),
        ]);
      }));
    } catch (error) {
      if (error.status === 401) return;
      replaceChildren(notifyList, [el('p', { className: 'app-notify-empty' }, ['Notifications could not be loaded. ' + error.message])]);
    }
  }

  if (notifyList) {
    loadNotifications();
    setInterval(function () {
      if (document.visibilityState === 'visible') loadNotifications();
    }, 60 * 1000);
    document.getElementById('notificationMenu').addEventListener('menu:open', loadNotifications);
  }

  window.App = {
    api: {
      get: function (url) { return request('GET', url); },
      post: function (url, body) { return request('POST', url, body); },
      put: function (url, body) { return request('PUT', url, body); },
      patch: function (url, body) { return request('PATCH', url, body); },
      delete: function (url) { return request('DELETE', url); },
    },
    format: format,
    dom: { el: el, icon: icon, replaceChildren: replaceChildren, emptyState: emptyState },
  };
})();
