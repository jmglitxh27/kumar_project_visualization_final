/* model.js - what the views compute from the shared state, with caches, plus the Web Worker client.
 * Main thread: the default record (seed 2026, or the mixed ECG excerpt), filter curves, spectrogram, analytic map.
 * Web Worker: the 30-seed ensemble (view 3 band, view 8 metrics) and the Monte Carlo check of a map cell (view 9).
 */
(function () {
  'use strict';
  const D = window.DSP, S = window.N2S.store;
  const M = { ecg: null, bundle: null, worker: { mode: 'starting', jobs: 0 } };
  const eng = new D.Engine({ drift: false });
  const cache = new Map();
  function memo(key, f) { if (cache.has(key)) return cache.get(key); if (cache.size > 300) cache.clear(); const v = f(); cache.set(key, v); return v; }

  M.isObs = (st) => st.mode === 'observation';
  M.fs = (st) => S.FS[st.mode];
  M.N = (st) => M.isObs(st) ? M.ecg.n : D.DEFAULTS.N;
  M.trim = (st) => M.isObs(st) ? M.ecg.trim : D.DEFAULTS.trim;
  M.ms = (st, n) => n / M.fs(st) * 1000;
  M.dataKey = (st) => M.isObs(st) ? ['obs', st.ecgRecord, st.ecgNoise, st.snr].join('|') : ['sim', st.sigma, st.fI].join('|');
  M.filterKey = (st) => [st.family, st.fc, st.order, st.mode].join('|');
  M.sos = (st) => memo('sos|' + M.filterKey(st), () => D.designSOS(st.family, st.order, st.fc, M.fs(st)));
  M.mix = (st) => memo('mix|' + M.dataKey(st), () => D.mixAtSNR(M.ecg.ref[st.ecgRecord], M.ecg.noise[st.ecgNoise], st.snr));

  /** The record on screen: reference, interference (simulation only), noise, observed x and filtered y. */
  M.record = (st) => memo('rec|' + M.dataKey(st) + '|' + M.filterKey(st), () => {
    if (M.isObs(st)) {
      const m = M.mix(st), y = D.sosfiltfilt(M.sos(st), m.x);
      return { ref: M.ecg.ref[st.ecgRecord], i: null, n: m.noise, x: m.x, y, g: m.g, fs: 360 };
    }
    const r = eng.set({ sigma: st.sigma, fI: st.fI, fc: st.fc, order: st.order, drift: false }).defaultRecord();
    return { ref: r.s, i: r.i, n: r.n, x: r.x, y: r.y, fs: 8000 };
  });
  /** Signal-to-everything-else ratio of the record before filtering, over the scored samples (view 1). */
  M.snrIn = (st) => memo('snr|' + M.dataKey(st), () => {
    const r = M.record(st), i0 = M.trim(st), i1 = M.N(st) - i0; let ps = 0, pe = 0;
    const mref = M.isObs(st) ? D.mean(r.ref) : 0;
    for (let n = i0; n < i1; n++) { const a = r.ref[n] - mref, e = r.x[n] - r.ref[n]; ps += a * a; pe += e * e; }
    return pe > 0 ? 10 * Math.log10(ps / pe) : Infinity;
  });

  /** Filter curves over 0..fs/2: one pass |H|, applied |H|^2, causal group delay (ms). */
  M.curves = (st) => memo('curves|' + M.filterKey(st), () => {
    const fs = M.fs(st), step = M.isObs(st) ? 0.5 : 10, f = [], g1 = [], g2 = [], gd = [], sos = M.sos(st);
    for (let v = 0; v <= fs / 2 + 1e-9; v += step) {
      f.push(v); const a = D.appliedGain(v, st.fc, st.order, fs); g2.push(a); g1.push(Math.sqrt(a));
      gd.push(v >= fs / 2 ? NaN : 1000 * D.groupDelaySamples(sos, Math.max(v, 1e-3), fs) / fs);
    }
    return { f, g1, g2, gd, fs };
  });
  M.gain = (st, f) => D.appliedGain(f, st.fc, st.order, M.fs(st));
  M.gainDb = (st, f) => D.dB(M.gain(st, f));

  /** View 4 signal: in simulation it can carry the drifting interferer (illustrative, view 4 only). */
  M.spectrogram = (st) => memo('sg|' + M.dataKey(st) + '|' + st.drift + '|' + st.specWin, () => {
    let x;
    if (M.isObs(st)) x = M.record(st).x;
    else { const t = D.tones({ fI: st.fI, drift: st.drift }), n = D.gaussianNoise(D.DEFAULTS.N, D.DEFAULTS.seed); x = new Float64Array(t.s.length); for (let k = 0; k < x.length; k++) x[k] = t.s[k] + t.i[k] + st.sigma * n[k]; }
    const sg = D.spectrogram(x, st.specWin, st.specWin * 3 / 4); let mx = -Infinity;
    const db = sg.frames.map(fr => { const a = Array.from(fr, v => D.dB(v)); for (const v of a) if (v > mx) mx = v; return a; });
    const fs = M.fs(st);
    return { z: db.map(a => a.map(v => Math.max(-45, v - mx))), tS: Array.from(sg.sampleCentres, c => c / fs), fHz: Array.from({ length: st.specWin / 2 + 1 }, (_, k) => k * fs / st.specWin), df: fs / st.specWin, winMs: 1000 * st.specWin / fs };
  });

  /** View 9: analytic expected RMSE over gap (0..1000 Hz) x cutoff (100..2000 Hz) at order 4 and the current noise level. */
  M.GAPS = Array.from({ length: 101 }, (_, i) => i * 10);
  M.CUTS = Array.from({ length: 96 }, (_, j) => 100 + j * 20);
  // expected error^2 = (tone error)^2 + sigma^2 * (noise gain): the tone part and the noise gain do not depend on sigma,
  // so they are computed once and a new noise level only takes a square root per cell
  let mapParts = null;
  function parts() {
    if (mapParts) return mapParts;
    const tone = [], eta = [];
    for (const fc of M.CUTS) {
      eta.push(D.noiseGain(fc, 4, 8000));
      tone.push(M.GAPS.map(g => D.expectedRMSE({ sigma: 0, order: 4, fc, fI: 440 + g }) ** 2));
    }
    return (mapParts = { tone, eta });
  }
  M.map = (st) => memo('map|' + st.sigma, () => {
    const p = parts(), s2 = st.sigma * st.sigma, z = p.tone.map((row, j) => row.map(t => Math.sqrt(t + s2 * p.eta[j])));
    return { z, gaps: M.GAPS, cuts: M.CUTS };
  });
  M.expected = (st) => ({ before: D.expectedRMSEBefore({ sigma: st.sigma, fI: st.fI }), after: D.expectedRMSE({ sigma: st.sigma, fI: st.fI, fc: st.fc, order: st.order }) });
  M.expectedCell = (st, fc, gap) => D.expectedRMSE({ sigma: st.sigma, fI: 440 + gap, fc, order: 4 });
  /** The preparation script's Monte Carlo for a map cell (σ = 0.25, order 4), from design_map.csv. */
  M.bundleCell = (fc, gap) => {
    const dm = M.bundle && M.bundle.design_map; if (!dm) return null;
    const j = Math.round((fc - 100) / 20), i = Math.round(gap / 10), r = j * 101 + i;
    if (r < 0 || r >= dm.rows || dm.cols.cutoff_hz[r] !== fc || dm.cols.gap_hz[r] !== gap) return null;
    return { median: dm.cols.rmse_mc_median[r], q1: dm.cols.rmse_mc_q1[r], q3: dm.cols.rmse_mc_q3[r], n: dm.cols.n_seeds[r], expected: dm.cols.rmse_expected[r] };
  };

  /* ---------------- Web Worker client ---------------- */
  const results = { spec: new Map(), met: new Map(), mc: new Map() }, busy = {}, queued = {}, sent = {};
  let worker = null, inline = null, seq = 0;
  const specKey = (st) => M.dataKey(st);
  const metKey = (st) => M.dataKey(st) + '#' + M.filterKey(st);
  const mcKey = (st) => st.selCell ? [st.selCell.fc, st.selCell.gap, st.sigma].join('|') : null;
  const params = (st) => ({ mode: st.mode, sigma: st.sigma, fI: st.fI, family: st.family, fc: st.fc, order: st.order, ecgRecord: st.ecgRecord, ecgNoise: st.ecgNoise, snr: st.snr });
  const VERSION_KEY = { spec: 'ensSpec', met: 'ensMet', mc: 'mc' };

  function startWorker() {
    const ecg = M.ecg ? { fs: 360, trim: M.ecg.trim, ref: M.ecg.ref, noise: M.ecg.noise } : null;
    try {
      if (!window.Worker || !window.DSP_FACTORY) throw new Error('no Worker');
      const src = 'self.DSP = (' + window.DSP_FACTORY.toString() + ')();\n(' + N2SWorkerMain.toString() + ')(self);';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = (e) => done(e.data);
      worker.onerror = (e) => { M.worker.mode = 'failed: ' + (e.message || 'error') + '; running inline'; worker = null; inline = N2SWorkerMain({ DSP: D }); inline.handle({ type: 'init', ecg }); };
      worker.postMessage({ type: 'init', id: 0, ecg });
      M.worker.mode = 'Web Worker';
    } catch (err) {
      inline = N2SWorkerMain({ DSP: D }); inline.handle({ type: 'init', ecg }); M.worker.mode = 'inline (Web Worker unavailable)';
    }
  }
  function post(type, key, p) {
    busy[type] = true; sent[type] = { key, t: performance.now() }; const msg = { type, id: ++seq, key, params: p }; M.worker.jobs++;
    if (worker) worker.postMessage(msg);
    else setTimeout(() => { try { done({ id: msg.id, type, key, result: inline.handle(msg) }); } catch (err) { done({ id: msg.id, type, key, error: String(err) }); } }, 0);
  }
  function done(m) {
    if (m.id === 0) return;
    busy[m.type] = false;
    if (m.error) console.warn('worker job failed', m.type, m.error);
    else results[m.type].set(m.key, m.result);
    if (results[m.type].size > 60) results[m.type].delete(results[m.type].keys().next().value);
    const st = S.get(), now = { spec: specKey(st), met: metKey(st), mc: mcKey(st) }[m.type];
    if (m.key === now && !m.error) { S.stats.ensLatencies.push(performance.now() - sent[m.type].t); S.set({ [VERSION_KEY[m.type]]: st[VERSION_KEY[m.type]] + 1 }); }
    const q = queued[m.type]; queued[m.type] = null;
    if (q && !results[m.type].has(q.key)) post(m.type, q.key, q.p);
  }
  function want(type, key, p) {
    if (key === null || results[type].has(key)) return;
    if (busy[type]) { if (!sent[type] || sent[type].key !== key) queued[type] = { key, p }; return; }
    post(type, key, p);
  }
  /** Ask for whatever the current state needs; called after every state change. */
  M.request = (st) => {
    want('spec', specKey(st), params(st));
    want('met', metKey(st), params(st));
    if (st.selCell) want('mc', mcKey(st), { fc: st.selCell.fc, gap: st.selCell.gap, sigma: st.sigma });
  };
  /** Latest result for the current state, or the last one available with stale: true. */
  function get(type, key) {
    if (key === null) return null;
    if (results[type].has(key)) return Object.assign({ stale: false }, results[type].get(key));
    const last = [...results[type].values()].pop(); return last ? Object.assign({ stale: true }, last) : null;
  }
  M.ensSpec = (st) => { const r = get('spec', specKey(st)); return r && r.kind === (M.isObs(st) ? 'welch' : 'seeds') ? r : null; };
  M.ensMet = (st) => { const r = get('met', metKey(st)); return r && r.kind === (M.isObs(st) ? 'single' : 'seeds') ? r : null; };
  M.mc = (st) => { const k = mcKey(st); return k && results.mc.has(k) ? results.mc.get(k) : null; };
  M.idle = () => !busy.spec && !busy.met && !busy.mc && !queued.spec && !queued.met && !queued.mc && S.idle();

  /** Called once the data bundle is in: builds the ECG excerpts (mV) and starts the worker. */
  M.init = (bundle) => {
    M.bundle = bundle;
    const ex = bundle.ecg_excerpts;
    if (ex) {
      const col = (n) => Float64Array.from(ex.cols[n]);
      M.ecg = { fs: 360, n: ex.rows, trim: 360, t0: ex.cols.t_s[0], ref: { '118': col('rec_118_mv'), '119': col('rec_119_mv') }, noise: { bw: col('noise_bw_mv'), em: col('noise_em_mv'), ma: col('noise_ma_mv') } };
    }
    startWorker();
  };
  window.N2S.model = M;
})();
