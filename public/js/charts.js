/*
 * App.charts.line(container, options): a small, dependency-free SVG line
 * chart for one series of percentages over days.
 *
 * Follows docs/UI_CONVENTIONS.md (data visualisation): 2px line, 8px
 * markers with a 2px surface ring, hairline grid, one direct
 * label (the latest value), and a crosshair that snaps to the nearest day on
 * hover and on keyboard focus (arrow keys). Missing values (days without
 * sessions) break the line instead of being drawn as 0%.
 *
 * options:
 *   points:   [{ key, label, value|null }]  oldest first; value 0–100
 *   ariaLabel: summary for screen readers (the table view carries the detail)
 *   tooltip(point): array of DOM nodes / strings for the readout
 *   valueText(value): e.g. "87%"
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var HEIGHT = 240;
  var MARGIN = { top: 16, right: 44, bottom: 28, left: 40 };
  var TICKS = [0, 25, 50, 75, 100];
  var MIN_LABEL_SPACING = 56;

  function svg(tag, attributes) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (key) {
      node.setAttribute(key, attributes[key]);
    });
    return node;
  }

  /** Splits the points into runs of consecutive non-null values. */
  function segments(points) {
    var runs = [];
    var current = [];
    points.forEach(function (point, index) {
      if (point.value === null || point.value === undefined) {
        if (current.length) runs.push(current);
        current = [];
      } else {
        current.push(index);
      }
    });
    if (current.length) runs.push(current);
    return runs;
  }

  function line(container, options) {
    var points = options.points;
    var valueText = options.valueText || function (v) { return Math.round(v) + '%'; };
    var activeIndex = null;
    var tooltip = App.dom.el('div', { className: 'chart-tooltip', role: 'status' });
    tooltip.hidden = true;

    container.classList.add('chart');

    function render() {
      var width = Math.max(280, container.clientWidth);
      var plotWidth = width - MARGIN.left - MARGIN.right;
      var plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
      var n = points.length;

      function x(index) {
        return MARGIN.left + (n === 1 ? plotWidth / 2 : (index * plotWidth) / (n - 1));
      }
      function y(value) {
        return MARGIN.top + plotHeight * (1 - value / 100);
      }

      var root = svg('svg', {
        class: 'chart-svg',
        width: width,
        height: HEIGHT,
        viewBox: '0 0 ' + width + ' ' + HEIGHT,
        role: 'img',
        'aria-label': options.ariaLabel,
        tabindex: '0',
      });

      // Grid and y-axis labels: recessive hairlines.
      TICKS.forEach(function (tick) {
        root.appendChild(svg('line', {
          class: tick === 0 ? 'chart-baseline' : 'chart-grid',
          x1: MARGIN.left, x2: width - MARGIN.right, y1: y(tick), y2: y(tick),
        }));
        var label = svg('text', { class: 'chart-axis-label', x: MARGIN.left - 8, y: y(tick), 'text-anchor': 'end', 'dominant-baseline': 'middle' });
        label.textContent = tick + '%';
        root.appendChild(label);
      });

      // X-axis labels, anchored on the latest day and thinned to fit.
      var step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotWidth / MIN_LABEL_SPACING))));
      points.forEach(function (point, index) {
        if ((n - 1 - index) % step !== 0) return;
        var label = svg('text', { class: 'chart-axis-label', x: x(index), y: HEIGHT - 8, 'text-anchor': 'middle' });
        label.textContent = point.label;
        root.appendChild(label);
      });

      // The line, one path per run of consecutive values (gaps stay gaps).
      segments(points).forEach(function (run) {
        if (run.length < 2) return; // a lone value is shown by its marker
        var d = run.map(function (index, i) { return (i === 0 ? 'M' : 'L') + x(index) + ' ' + y(points[index].value); }).join(' ');
        root.appendChild(svg('path', { class: 'chart-line', d: d }));
      });

      // Crosshair (drawn under the markers).
      var crosshair = svg('line', { class: 'chart-crosshair', y1: MARGIN.top, y2: MARGIN.top + plotHeight, visibility: 'hidden' });
      root.appendChild(crosshair);

      // Markers: every value gets an 8px dot with a 2px surface ring.
      var markers = [];
      points.forEach(function (point, index) {
        if (point.value === null || point.value === undefined) return;
        var dot = svg('circle', { class: 'chart-dot', cx: x(index), cy: y(point.value), r: 4 });
        markers[index] = dot;
        root.appendChild(dot);
      });

      // One direct label: the latest value.
      var lastIndex = null;
      for (var i = n - 1; i >= 0; i -= 1) {
        if (points[i].value !== null && points[i].value !== undefined) { lastIndex = i; break; }
      }
      if (lastIndex !== null) {
        var endLabel = svg('text', { class: 'chart-end-label', x: x(lastIndex) + 9, y: y(points[lastIndex].value), 'dominant-baseline': 'middle' });
        endLabel.textContent = valueText(points[lastIndex].value);
        root.appendChild(endLabel);
      }

      // Hit layer: the whole plot, so the reader aims at a day, not a 2px line.
      var hit = svg('rect', { class: 'chart-hit', x: MARGIN.left - 12, y: 0, width: plotWidth + 24, height: HEIGHT - MARGIN.bottom });
      root.appendChild(hit);

      function show(index) {
        activeIndex = index;
        var point = points[index];
        crosshair.setAttribute('x1', x(index));
        crosshair.setAttribute('x2', x(index));
        crosshair.setAttribute('visibility', 'visible');
        markers.forEach(function (dot, i) {
          if (dot) dot.classList.toggle('is-active', i === index);
        });
        App.dom.replaceChildren(tooltip, options.tooltip(point));
        tooltip.hidden = false;
        // Position with CSSOM (allowed by the CSP); flip to the left near the right edge.
        var left = x(index) + 12;
        var tooltipWidth = tooltip.offsetWidth || 160;
        if (left + tooltipWidth > width) left = x(index) - 12 - tooltipWidth;
        tooltip.style.left = Math.max(0, left) + 'px';
        tooltip.style.top = MARGIN.top + 'px';
      }

      function hide() {
        activeIndex = null;
        crosshair.setAttribute('visibility', 'hidden');
        markers.forEach(function (dot) { if (dot) dot.classList.remove('is-active'); });
        tooltip.hidden = true;
      }

      function nearest(clientX) {
        var box = root.getBoundingClientRect();
        var px = clientX - box.left;
        if (n === 1) return 0;
        var index = Math.round(((px - MARGIN.left) / plotWidth) * (n - 1));
        return Math.min(n - 1, Math.max(0, index));
      }

      hit.addEventListener('pointermove', function (event) { show(nearest(event.clientX)); });
      hit.addEventListener('pointerleave', hide);
      root.addEventListener('focus', function () { show(activeIndex === null ? n - 1 : activeIndex); });
      root.addEventListener('blur', hide);
      root.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          var next = (activeIndex === null ? n - 1 : activeIndex) + (event.key === 'ArrowRight' ? 1 : -1);
          show(Math.min(n - 1, Math.max(0, next)));
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          show(event.key === 'Home' ? 0 : n - 1);
        }
      });

      App.dom.replaceChildren(container, [root, tooltip]);
    }

    render();

    // Redraw on width changes only (height is fixed).
    var lastWidth = container.clientWidth;
    var observer = new ResizeObserver(function () {
      if (container.clientWidth !== lastWidth) {
        lastWidth = container.clientWidth;
        render();
      }
    });
    observer.observe(container);

    return {
      destroy: function () { observer.disconnect(); },
    };
  }

  window.App = window.App || {};
  window.App.charts = { line: line };
})();
