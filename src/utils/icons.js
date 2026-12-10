'use strict';

/**
 * Icons are Bootstrap Icons (the `bootstrap-icons` package, MIT licence),
 * used as inline SVG: only the icons listed below are read from
 * node_modules at startup and embedded once per page as a <symbol> sprite
 * (see partials/head). Pages then reference them with <use>, so there is no
 * icon font, no extra request and nothing for the CSP to block. Only the
 * icon artwork is used: no Bootstrap CSS or JavaScript.
 *
 * Views:   <%- icon('people') %>        Browser JS: App.dom.icon('people')
 * To add an icon, add its Bootstrap Icons name to ICON_NAMES.
 */

const fs = require('node:fs');
const path = require('node:path');

const ICON_DIRECTORY = path.join(path.dirname(require.resolve('bootstrap-icons/package.json')), 'icons');

const ICON_NAMES = Object.freeze([
  // Navigation
  'grid-1x2', 'people', 'collection', 'calendar-check', 'journal-text', 'bar-chart-line', 'cpu', 'gear',
  // Shell
  'fingerprint', 'list', 'x-lg', 'chevron-down', 'chevron-right', 'box-arrow-right', 'bell', 'cone-striped',
  // Dashboard and states
  'person-check', 'person-x', 'clock-history', 'percent', 'arrow-clockwise', 'graph-up', 'table',
  'wifi', 'wifi-off', 'broadcast', 'check2-circle', 'calendar3',
  'exclamation-circle', 'exclamation-triangle', 'cloud-slash', 'search', 'house',
]);

function readIcon(name) {
  const svg = fs.readFileSync(path.join(ICON_DIRECTORY, `${name}.svg`), 'utf8');
  const viewBox = /viewBox="([^"]+)"/.exec(svg)[1];
  const body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim();
  return { viewBox, body };
}

const ICONS = Object.freeze(Object.fromEntries(ICON_NAMES.map((name) => [name, readIcon(name)])));

const ICON_SPRITE =
  '<svg xmlns="http://www.w3.org/2000/svg" class="icon-sprite" aria-hidden="true" focusable="false">' +
  Object.entries(ICONS)
    .map(([name, { viewBox, body }]) => `<symbol id="i-${name}" viewBox="${viewBox}">${body}</symbol>`)
    .join('') +
  '</svg>';

/**
 * Markup for one icon. Decorative by default (hidden from screen readers):
 * put the meaning in visible text or an aria-label on the control.
 */
function icon(name, className = '') {
  if (!Object.prototype.hasOwnProperty.call(ICONS, name)) {
    throw new Error(`Unknown icon "${name}". Add it to ICON_NAMES in src/utils/icons.js.`);
  }
  const classes = className ? `icon ${className}` : 'icon';
  return `<svg class="${classes}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

module.exports = { ICONS, ICON_NAMES, ICON_SPRITE, icon };
