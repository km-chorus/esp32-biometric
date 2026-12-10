'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { icon, ICONS, ICON_NAMES, ICON_SPRITE } = require('../../src/utils/icons');
const { buildNavigation } = require('../../src/utils/navigation');

test('every listed Bootstrap icon is loaded into the sprite', () => {
  for (const name of ICON_NAMES) {
    assert.match(ICON_SPRITE, new RegExp(`<symbol id="i-${name}" viewBox="0 0 16 16">`), name);
    assert.ok(ICONS[name].body.length > 0, name);
  }
});

test('icon() references a symbol in the sprite and is hidden from screen readers', () => {
  const markup = icon('people', 'extra');
  assert.match(markup, /<use href="#i-people">/);
  assert.match(markup, /class="icon extra"/);
  assert.match(markup, /aria-hidden="true"/);
});

test('unknown icon names fail loudly instead of rendering nothing', () => {
  assert.throws(() => icon('no-such-icon'), /Unknown icon/);
});

test('every navigation icon exists', () => {
  const nav = buildNavigation({ role: 'administrator' }, { currentPath: '/' });
  for (const item of nav.flatMap((s) => s.items)) {
    assert.ok(Object.hasOwn(ICONS, item.icon), `missing icon ${item.icon}`);
  }
});

test('icons used by the browser scripts exist', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const scripts = ['app.js', 'dashboard.js'].map((f) => fs.readFileSync(path.join(__dirname, '../../public/js', f), 'utf8')).join('\n');
  const names = new Set();
  for (const match of scripts.matchAll(/(?:icon|emptyState)\('([a-z0-9-]+)'/g)) names.add(match[1]);
  for (const match of scripts.matchAll(/:\s*'([a-z0-9-]+)'/g)) if (Object.hasOwn(ICONS, match[1])) names.add(match[1]);
  assert.ok(names.size > 3);
  for (const name of names) assert.ok(Object.hasOwn(ICONS, name), `script uses missing icon ${name}`);
});
