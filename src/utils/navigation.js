'use strict';

/**
 * Sidebar navigation. Items whose module is not built yet carry `stage` and
 * are shown disabled ("Soon"), so the shell shows where features will appear
 * without linking to pages that do not exist. Remove `stage` from an item
 * when its pages ship.
 */

const { ROLES } = require('./constants');

const NAVIGATION = Object.freeze([
  {
    heading: null,
    items: [{ label: 'Overview', href: '/', icon: 'grid-1x2' }],
  },
  {
    heading: 'Records',
    items: [
      { label: 'Students', href: '/students', icon: 'people', stage: 3 },
      { label: 'Classes', href: '/classes', icon: 'collection', stage: 3 },
    ],
  },
  {
    heading: 'Attendance',
    items: [
      { label: 'Attendance', href: '/attendance', icon: 'calendar-check', stage: 4 },
      { label: 'Examinations', href: '/examinations', icon: 'journal-text', stage: 4 },
      { label: 'Reports', href: '/reports', icon: 'bar-chart-line', stage: 7 },
    ],
  },
  {
    heading: 'System',
    items: [
      { label: 'Devices', href: '/devices', icon: 'cpu', stage: 5 },
      { label: 'Settings', href: '/settings', icon: 'gear', stage: 3, roles: [ROLES.ADMINISTRATOR] },
    ],
  },
]);

/** True if `href` is the current page or a parent of it. */
function isActive(href, currentPath) {
  if (href === '/') return currentPath === '/';
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

/**
 * The navigation visible to `user`, with `active` and `disabled` resolved.
 * @param {{ role: string } | null} user
 * @param {{ currentPath: string }} context
 */
function buildNavigation(user, { currentPath }) {
  return NAVIGATION.map((section) => ({
    heading: section.heading,
    items: section.items
      .filter((item) => !item.roles || (user && item.roles.includes(user.role)))
      .map((item) => ({
        label: item.label,
        href: item.href,
        icon: item.icon,
        disabled: Boolean(item.stage),
        stage: item.stage || null,
        active: !item.stage && isActive(item.href, currentPath),
      })),
  })).filter((section) => section.items.length > 0);
}

module.exports = { buildNavigation };
