'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildNavigation } = require('../../src/utils/navigation');

const labels = (nav) => nav.flatMap((section) => section.items.map((item) => item.label));
const find = (nav, label) => nav.flatMap((s) => s.items).find((i) => i.label === label);

test('the sidebar lists the eight sections in order', () => {
  const nav = buildNavigation({ role: 'administrator' }, { currentPath: '/' });
  assert.deepEqual(labels(nav), ['Overview', 'Students', 'Classes', 'Attendance', 'Examinations', 'Reports', 'Devices', 'Settings']);
});

test('Settings is for administrators only', () => {
  assert.ok(!labels(buildNavigation({ role: 'attendance_operator' }, { currentPath: '/' })).includes('Settings'));
});

test('the current page is marked active; unbuilt pages are disabled and never active', () => {
  const nav = buildNavigation({ role: 'administrator' }, { currentPath: '/' });
  assert.equal(find(nav, 'Overview').active, true);
  assert.equal(find(nav, 'Students').disabled, true);
  assert.equal(find(nav, 'Students').active, false);
});
