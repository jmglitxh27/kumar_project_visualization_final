/* worker.js - the Web Worker that runs the ensemble and the Monte Carlo checks (proposal Sections 4.6 and 4.7),
 * so sliders stay responsive. The worker is built from a Blob (DSP core + this function), so it also starts
 * when the page is opened straight from disk. If a Worker cannot start, model.js runs the same code inline.
 */
function N2SWorkerMain(scope) {
  'use strict';
  const D = scope.DSP;
  let eng = null, ecg = null;
  const obsCache = new Map();
  function engine(p) { if (!eng) eng = new D.Engine({ drift: false }); return eng.set({ sigma: p.sigma, fI: p.fI, fc: p.fc, order: p.order, drift: false }); }
  function obsMix(p) {
    const key = [p.ecgRecord, p.ecgNoise, p.snr].join('|');
    if (!obsCache.has(key)) { if (obsCache.size > 40) obsCache.clear(); obsCache.set(key, D.mixAtSNR(ecg.ref[p.ecgRecord], ecg.noise[p.ecgNoise], p.snr)); }
    return obsCache.get(key);
  }
  function handle(msg) {
    const p = msg.params || {};
    if (msg.type === 'init') { ecg = msg.ecg; return { ok: true }; }
    if (msg.type === 'spec') {
      if (p.mode === 'observation') {
        const L = 512, w = D.welchBand(obsMix(p).x, L, 0.5);
        return { kind: 'welch', K: w.K, L, binHz: ecg.fs / L, median: w.median, p10: w.p10, p90: w.p90 };
      }
      const s = engine(p).spectrumEnsemble();
      return { kind: 'seeds', K: s.K, binHz: D.DEFAULTS.fs / D.DEFAULTS.N, median: s.median, p10: s.p10, p90: s.p90, seedDb: s.seedDb };
    }
    if (msg.type === 'met') {
      if (p.mode === 'observation') {
        const m = obsMix(p), c = ecg.ref[p.ecgRecord], sos = D.designSOS(p.family, p.order, p.fc, ecg.fs), y = D.sosfiltfilt(sos, m.x);
        const i0 = ecg.trim, i1 = c.length - ecg.trim, before = D.rmse(m.x, c, i0, i1), after = D.rmse(y, c, i0, i1);
        const one = (v) => ({ med: v, q1: v, q3: v, min: v, max: v });
        return { kind: 'single', K: 1, before: one(before), after: one(after), gain: one(20 * Math.log10(before / after)), perSeed: { after: [after] } };
      }
      const m = engine(p).metrics();
      return { kind: 'seeds', K: m.K, before: m.before, after: m.after, gain: m.gain, perSeed: { after: Array.from(m.perSeed.after), before: Array.from(m.perSeed.before) } };
    }
    if (msg.type === 'mc') {
      const r = D.mcCell({ fc: p.fc, gap: p.gap, sigma: p.sigma, order: 4 });
      return { kind: 'mc', median: r.median, q1: r.q1, q3: r.q3, K: r.K, perSeed: r.perSeed };
    }
    throw new Error('unknown job ' + msg.type);
  }
  if (scope.postMessage && typeof scope.importScripts === 'function') {
    scope.onmessage = (e) => {
      const t0 = Date.now();
      try { scope.postMessage({ id: e.data.id, type: e.data.type, key: e.data.key, result: handle(e.data), ms: Date.now() - t0 }); }
      catch (err) { scope.postMessage({ id: e.data.id, type: e.data.type, key: e.data.key, error: String(err && err.message || err) }); }
    };
  }
  return { handle };
}
