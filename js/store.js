/* store.js - the one shared state (proposal Section 4.7, Architecture).
 * Views never talk to each other. A view reads the state, draws, and sends an action to set().
 * DEPS is the coordination table of Section 4.5: for each part of the state, the views that re-render when it
 * changes. tests/browser_tests.py drives the page and checks this table row by row.
 */
(function () {
  'use strict';
  const FS = { simulation: 8000, observation: 360 };
  const DEFAULTS = Object.freeze({
    mode: 'simulation',                       // 'simulation' | 'observation'
    sigma: 0.25, fI: 1200,                    // simulation data parameters
    ecgRecord: '118', ecgNoise: 'em', snr: 6, // observation data parameters
    family: 'butterworth', fc: 700, order: 4,
    wc: 700 / 8000,                           // cutoff as a share of the sampling rate (derived; the digital filter itself)
    W: [512, 712],                            // window brushed in view 1 (sample indices): 64.0 to 89.0 ms
    B: null,                                  // band brushed in view 3 (Hz)
    cursor: null,                             // cursor sample (views 2 and 8)
    drift: true, specWin: 256,                // view 4: drifting interferer (illustrative) and window length
    gainScale: 'share', poleHz: null,         // view 5: % or dB; pole frequency hovered in view 6
    pulseWidth: 12, pulseMode: 'both',        // view 7: pulse width at half height in samples (12 = 1.5 ms at 8,000 Hz); causal / zero-phase / both
    layers: { ref: true, obs: true, fil: true }, compare: 'both', // view 8
    selCell: null,                            // view 9: { fc, gap }
    playing: false, reduced: false,
    ensSpec: 0, ensMet: 0, mc: 0,             // versions of the Web Worker results
  });
  const DATA = [1, 2, 3, 4, 5, 8, 9];
  const DEPS = {
    mode: [1, 2, 3, 4, 5, 7, 8, 9],           // view 7 too: its time axis is in ms, and the sampling rate changes
    sigma: DATA, fI: DATA, ecgRecord: DATA, ecgNoise: DATA, snr: DATA,
    family: [5, 6, 7, 8, 9], fc: [5, 8, 9], wc: [6, 7], order: [5, 6, 7, 8, 9],
    W: [1, 2, 4, 8], cursor: [2, 4, 8], B: [3, 4, 5],
    drift: [4], specWin: [4], gainScale: [5], poleHz: [5],
    pulseWidth: [7], pulseMode: [7], layers: [8], compare: [8], selCell: [9],
    ensSpec: [3, 5], ensMet: [8], mc: [9],
    reduced: [2, 5, 6, 7], playing: [],
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  let state = clone(DEFAULTS);
  const views = {}, listeners = { flush: [], change: [] };
  const stats = { renders: {}, flushes: 0, latencies: [], fullLatencies: [], ensLatencies: [] };
  const visible = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);   // views on screen (app.js keeps this up to date)
  let deferred = new Set(), dRaf = null, dKeys = new Set(), dT0 = null;
  for (let n = 1; n <= 9; n++) stats.renders[n] = 0;
  let pending = new Set(), changedKeys = new Set(), raf = null, t0 = null;

  function defaultsFor(mode) {
    const d = clone(DEFAULTS);
    if (mode === 'observation') { d.mode = 'observation'; d.W = [720, 1440]; }
    return d;
  }
  function set(patch, opts) {
    const changed = [];
    for (const k of Object.keys(patch)) {
      if (!(k in DEPS)) throw new Error('unknown state key ' + k);
      if (!same(state[k], patch[k])) { state[k] = clone(patch[k]); changed.push(k); }
    }
    if (!changed.length) return [];
    if (t0 === null) t0 = performance.now();
    for (const k of changed) { changedKeys.add(k); for (const v of DEPS[k]) pending.add(v); }
    listeners.change.forEach(f => f(changed, state));
    if (opts && opts.sync) flushNow(); else if (raf === null) raf = requestAnimationFrame(flushNow);
    return changed;
  }
  /** Views on screen are drawn at once; views scrolled out of sight are drawn in the next frame, so the visible
   *  update is not held up by them (proposal Section 4.6: a visible update within 100 ms). */
  function flushNow(opts) {
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
    const all = opts && opts.all, todo = [...pending].sort((a, b) => a - b), keys = new Set(changedKeys);
    pending = new Set(); changedKeys = new Set();
    const now = todo.filter(n => all || visible.has(n)), later = todo.filter(n => !now.includes(n));
    for (const n of now) if (views[n]) { deferred.delete(n); views[n](state, keys); stats.renders[n]++; }
    stats.flushes++;
    if (t0 !== null) { stats.latencies.push(performance.now() - t0); if (stats.latencies.length > 2000) stats.latencies.shift(); }
    if (later.length) { later.forEach(n => deferred.add(n)); keys.forEach(k => dKeys.add(k)); if (dT0 === null) dT0 = t0; if (dRaf === null) dRaf = requestAnimationFrame(flushDeferred); }
    else if (t0 !== null && !deferred.size) stats.fullLatencies.push(performance.now() - t0);
    t0 = null;
    listeners.flush.forEach(f => f(now, keys));
  }
  function flushDeferred() {
    dRaf = null; const todo = [...deferred].sort((a, b) => a - b), keys = new Set(dKeys); deferred = new Set(); dKeys = new Set();
    for (const n of todo) if (views[n]) { views[n](state, keys); stats.renders[n]++; }
    if (dT0 !== null) { stats.fullLatencies.push(performance.now() - dT0); dT0 = null; }
    listeners.flush.forEach(f => f(todo, keys));
  }
  window.N2S = window.N2S || {};
  window.N2S.store = {
    FS, DEFAULTS, DEPS, defaultsFor, stats,
    get: () => state,
    set, flushNow, visible, idle: () => !pending.size && !deferred.size && raf === null && dRaf === null,
    register: (n, fn) => { views[n] = fn; },
    on: (ev, fn) => listeners[ev].push(fn),
    /** Reset: all state back to the defaults (simulation mode, seed 2026, paused). Reduce motion is an access
     *  setting and is kept. Every view re-renders. */
    reset() { const keep = state.reduced, v = { ensSpec: state.ensSpec, ensMet: state.ensMet, mc: state.mc }; state = clone(DEFAULTS); state.reduced = keep; Object.assign(state, v); for (let n = 1; n <= 9; n++) pending.add(n); for (const k of Object.keys(DEPS)) changedKeys.add(k); if (t0 === null) t0 = performance.now(); listeners.change.forEach(f => f(Object.keys(DEPS), state)); flushNow({ all: true }); },
  };
})();
