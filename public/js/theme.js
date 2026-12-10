/*
 * Loaded in <head>, before the page paints, so there is no light flash in
 * dark mode. Follows the operating system's light/dark setting and keeps
 * following it if it changes while the page is open.
 */
(function () {
  'use strict';
  var query = window.matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    document.documentElement.setAttribute('data-theme', query.matches ? 'dark' : 'light');
  }
  apply();
  if (query.addEventListener) query.addEventListener('change', apply);
})();
