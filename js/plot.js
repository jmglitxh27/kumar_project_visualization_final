/* plot.js - shared drawing helpers: SVG (scales, axes, paths, dragging, lettered callouts) for the views drawn by hand
 * (2, 5, 6, 7 and the pictures), and a thin Plotly.js wrapper for views 1, 3, 4, 8 and 9 (proposal Section 4.7). */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // One colour per role in every view (proposal 4.5). Contrast against the white card is checked in tests/browser_tests.py.
  const COLOR = { want: '#1d5fbf', unwant: '#b85000', noise: '#6b7280', obs: '#14213d', filt: '#177a42', filter: '#a8157a', grid: '#d7dce3', text: '#1b2430', muted: '#4b5563', bg: '#ffffff', warn: '#8a1c1c' };

  function el(tag, attrs, parent, text) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function scale(d0, d1, r0, r1) {
    const m = (r1 - r0) / (d1 - d0);
    const f = (v) => r0 + (v - d0) * m;
    f.invert = (p) => d0 + (p - r0) / m; f.domain = [d0, d1]; f.range = [r0, r1];
    return f;
  }
  function niceStep(span, count) {
    const raw = span / Math.max(1, count), pow = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }
  function ticks(a, b, count) {
    const lo = Math.min(a, b), hi = Math.max(a, b), step = niceStep(hi - lo, count), out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toFixed(10));
    return out;
  }
  const fmt = (v, d) => { if (!Number.isFinite(v)) return 'n/a'; const s = v.toFixed(d === undefined ? 2 : d); return s === '-0.00' || s === '-0.0' || s === '-0' ? s.slice(1) : s; };
  const thousands = (v) => Math.round(v).toLocaleString('en-US');

  /** Draw axes. o: {x, y (scales), left, right, top, bottom (px), xt, yt (tick arrays), xfmt, yfmt, xlabel, ylabel, grid} */
  function axes(g, o) {
    const gx = el('g', { class: 'axes', 'aria-hidden': 'true' }, g);
    if (o.grid !== false) {
      (o.xt || []).forEach(v => el('line', { x1: o.x(v), x2: o.x(v), y1: o.top, y2: o.bottom, stroke: COLOR.grid, 'stroke-width': 1 }, gx));
      (o.yt || []).forEach(v => el('line', { x1: o.left, x2: o.right, y1: o.y(v), y2: o.y(v), stroke: COLOR.grid, 'stroke-width': 1 }, gx));
    }
    el('line', { x1: o.left, x2: o.right, y1: o.bottom, y2: o.bottom, stroke: COLOR.muted }, gx);
    el('line', { x1: o.left, x2: o.left, y1: o.top, y2: o.bottom, stroke: COLOR.muted }, gx);
    (o.xt || []).forEach(v => el('text', { x: o.x(v), y: o.bottom + 14, 'text-anchor': 'middle', class: 'tick' }, gx, (o.xfmt || String)(v)));
    (o.yt || []).forEach(v => el('text', { x: o.left - 5, y: o.y(v) + 4, 'text-anchor': 'end', class: 'tick' }, gx, (o.yfmt || String)(v)));
    if (o.xlabel) el('text', { x: (o.left + o.right) / 2, y: o.bottom + 28, 'text-anchor': 'middle', class: 'axlabel' }, gx, o.xlabel);
    if (o.ylabel) el('text', { transform: `translate(11,${(o.top + o.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'axlabel' }, gx, o.ylabel);
    return gx;
  }
  /** Polyline path from sample arrays; skips non-finite points. */
  function path(xs, ys, sx, sy, i0, i1) {
    let d = '', pen = false;
    for (let i = i0 === undefined ? 0 : i0; i < (i1 === undefined ? xs.length : i1); i++) {
      const X = sx(xs[i]), Y = sy(ys[i]);
      if (!Number.isFinite(X) || !Number.isFinite(Y)) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + X.toFixed(1) + ' ' + Y.toFixed(1); pen = true;
    }
    return d;
  }
  /** Min/max envelope of y over x (sorted, indexable) into pixel columns; returns [{x, lo, hi}]. */
  function envelope(y, i0, i1, sx, sy) {
    const out = [], px0 = Math.floor(sx(i0)), px1 = Math.ceil(sx(i1));
    const cols = Math.max(1, px1 - px0), per = (i1 - i0) / cols;
    for (let c = 0; c < cols; c++) {
      const a = Math.floor(i0 + c * per), b = Math.max(a + 1, Math.floor(i0 + (c + 1) * per));
      let lo = Infinity, hi = -Infinity;
      for (let n = a; n < b && n < i1; n++) { const v = y[n]; if (v < lo) lo = v; if (v > hi) hi = v; }
      out.push({ x: px0 + c + 0.5, lo: sy(lo), hi: sy(hi) });
    }
    return out;
  }
  function envelopePath(env) {
    if (!env.length) return '';
    let d = 'M' + env[0].x + ' ' + env[0].hi.toFixed(1);
    for (const e of env) d += 'L' + e.x + ' ' + e.hi.toFixed(1);
    for (let i = env.length - 1; i >= 0; i--) d += 'L' + env[i].x + ' ' + env[i].lo.toFixed(1);
    return d + 'Z';
  }
  function hatchDefs(svg, id, color) {
    const defs = el('defs', null, svg);
    const p = el('pattern', { id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: color || COLOR.muted, 'stroke-width': 1.6 }, p);
    return defs;
  }
  /** Pointer drag with capture. Handlers receive (x, y) in the element's own pixel space. */
  function drag(target, svg, h) {
    let active = false;
    const pos = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    target.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      active = true; try { target.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
      const [x, y] = pos(e); h.start && h.start(x, y, e); e.preventDefault();
    });
    target.addEventListener('pointermove', (e) => { if (!active) return; const [x, y] = pos(e); h.move && h.move(x, y, e); });
    const end = (e) => { if (!active) return; active = false; const [x, y] = pos(e); h.end && h.end(x, y, e); };
    target.addEventListener('pointerup', end); target.addEventListener('pointercancel', end);
  }
  function pointer(svg, e) { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /** WCAG relative luminance contrast ratio between two #rrggbb colours. */
  function contrast(a, b) {
    const L = (hex) => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const [hi, lo] = [L(a), L(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05);
  }

  /** Lettered callout (the "reading guide inside each figure" of proposal Section 4.5): a dark disc with a letter. */
  function callout(g, x, y, letter, fill) {
    const c = el('g', { class: 'callout', 'aria-hidden': 'true' }, g);
    el('circle', { cx: x, cy: y, r: 9, fill: fill || '#1b2a41', stroke: '#fff', 'stroke-width': 1.5 }, c);
    el('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'callout-t' }, c, letter);
    return c;
  }
  /** Text with a white halo so it stays readable over lines. */
  function label(g, x, y, text, attrs) {
    return el('text', Object.assign({ x, y, class: 'dlabel', stroke: '#fff', 'stroke-width': 3.5, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, attrs || {}), g, text);
  }
  function arrowDefs(svg, id, color) {
    const defs = el('defs', null, svg), m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
    el('path', { d: 'M0 0L10 5L0 10z', fill: color || COLOR.text }, m); return defs;
  }

  /* ---------- Plotly wrapper ---------- */
  const FONT = { family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', size: 12, color: COLOR.text };
  /** Layout with fixed size and margins, so the plot area is known without Plotly internals: the views put their
   *  own pointer layer over it for brushing, hover and clicks (Plotly runs as a static plot). */
  function plotlyLayout(w, h, m, extra) {
    const L = Object.assign({ width: w, height: h, margin: Object.assign({ l: 52, r: 14, t: 10, b: 40, pad: 0 }, m || {}), font: FONT,
      paper_bgcolor: '#fff', plot_bgcolor: '#fff', showlegend: false, hovermode: false, dragmode: false }, extra || {});
    return L;
  }
  function axis(o) {
    return Object.assign({ showgrid: true, gridcolor: COLOR.grid, zeroline: false, linecolor: COLOR.muted, showline: true, ticks: 'outside', ticklen: 4,
      tickcolor: COLOR.muted, tickfont: { size: 11, color: COLOR.muted }, title: { font: { size: 12, color: COLOR.text } }, fixedrange: true }, o);
  }
  /** Plot area in CSS pixels inside the plot div. */
  function plotArea(layout, xr, yr, yaxis2) {
    const m = layout.margin, l = m.l, t = m.t, w = layout.width - m.l - m.r, h = layout.height - m.t - m.b;
    return { l, t, w, h, x: (v) => l + (v - xr[0]) / (xr[1] - xr[0]) * w, xi: (p) => xr[0] + (p - l) / w * (xr[1] - xr[0]),
      y: (v) => t + (1 - (v - yr[0]) / (yr[1] - yr[0])) * h, yi: (p) => yr[0] + (1 - (p - t) / h) * (yr[1] - yr[0]) };
  }
  const PLOTLY_CONFIG = { staticPlot: true, responsive: false, displayModeBar: false };
  function plotly(div, data, layout) {
    if (!window.Plotly) { div.textContent = 'Plotly.js did not load (vendor/plotly-3.1.2.min.js).'; return; }
    window.Plotly.react(div, data, layout, PLOTLY_CONFIG);
  }
  /** Plotly annotation styled as a lettered callout. */
  function plotlyCallout(x, y, letter, xref, yref, color) {
    return { x, y, xref: xref || 'x', yref: yref || 'y', text: '<b>' + letter + '</b>', showarrow: false, font: { color: '#fff', size: 12 },
      bgcolor: color || '#1b2a41', bordercolor: '#fff', borderwidth: 1.5, borderpad: 3 };
  }
  function plotlyLabel(x, y, text, color, o) {
    return Object.assign({ x, y, xref: 'x', yref: 'y', text, showarrow: false, font: { color: color || COLOR.text, size: 12 }, bgcolor: 'rgba(255,255,255,0.85)', borderpad: 1 }, o || {});
  }

  window.N2S = window.N2S || {};
  window.N2S.plot = { NS, COLOR, el, scale, ticks, fmt, thousands, axes, path, envelope, envelopePath, hatchDefs, drag, pointer, clamp, contrast,
    callout, label, arrowDefs, plotlyLayout, axis, plotArea, plotly, plotlyCallout, plotlyLabel, FONT };
})();
