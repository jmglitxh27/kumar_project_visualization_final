/* dsp.js - signal-processing core for "From Noise to Signal" (Project 2).
 * Pure functions, no DOM. Works in the browser (window.DSP) and in Node (require).
 * Extends the Project 1 core: seeded Box-Muller noise, Butterworth sections, zero-phase filtering,
 * radix-2 FFT. New in Project 2: SciPy-compatible sosfiltfilt padding, spectrogram, poles,
 * group delay, impulse responses, analytic expected RMSE, and a cached ensemble engine.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.DSP = factory(); root.DSP_FACTORY = factory; } // the factory is also used to build the Web Worker
})(typeof self !== 'undefined' ? self : this, function DSPFactory() {
  'use strict';

  const DEFAULTS = Object.freeze({
    fs: 8000, N: 8192, fT: 440, aT: 1.0, fI: 1200, aI: 0.6, sigma: 0.25,
    order: 4, fc: 700, trim: 512, seed: 2026, K: 30, seed0: 3000, driftEnd: 700,
  });

  /* ---------- random numbers (seeded, reproducible) ---------- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** Standard-normal noise by Box-Muller, both outputs of each pair used. This is the Project 1 generator:
   *  seed 2026 reproduces the sample record row of Project 1 (noise -0.201129 at index 512, sigma 0.25). */
  function gaussianNoise(N, seed) {
    const rnd = mulberry32(seed), out = new Float64Array(N);
    for (let i = 0; i < N; i += 2) {
      let u1 = rnd(); if (u1 < 1e-12) u1 = 1e-12;
      const u2 = rnd(), r = Math.sqrt(-2 * Math.log(u1)), th = 2 * Math.PI * u2;
      out[i] = r * Math.cos(th);
      if (i + 1 < N) out[i + 1] = r * Math.sin(th);
    }
    return out;
  }

  /* ---------- signal model ---------- */
  /** Wanted tone s and unwanted tone i. With drift, the interferer slides linearly from fI to driftEnd. */
  function tones(p) {
    p = Object.assign({}, DEFAULTS, p);
    const s = new Float64Array(p.N), i = new Float64Array(p.N);
    const T = p.N / p.fs, k = (p.driftEnd - p.fI) / T;
    for (let n = 0; n < p.N; n++) {
      const t = n / p.fs;
      s[n] = p.aT * Math.sin(2 * Math.PI * p.fT * t);
      i[n] = p.aI * Math.sin(p.drift ? 2 * Math.PI * (p.fI * t + 0.5 * k * t * t) : 2 * Math.PI * p.fI * t);
    }
    return { s, i };
  }
  function interfererFreqAt(p, t) {
    p = Object.assign({}, DEFAULTS, p);
    if (!p.drift) return p.fI;
    return p.fI + (p.driftEnd - p.fI) * (t / (p.N / p.fs));
  }
  function addAll(...arrs) { const o = new Float64Array(arrs[0].length); for (const a of arrs) for (let n = 0; n < o.length; n++) o[n] += a[n]; return o; }
  function scaled(a, k) { const o = new Float64Array(a.length); for (let n = 0; n < o.length; n++) o[n] = a[n] * k; return o; }

  /* ---------- Butterworth low-pass in second-order sections ---------- */
  function butterworthSOS(order, fc, fs) {
    if (!Number.isInteger(order) || order < 1 || order > 8) throw new RangeError('order must be an integer from 1 to 8');
    if (!(fc > 0 && fc < fs / 2)) throw new RangeError('cutoff must be between 0 and Nyquist');
    const K = Math.tan(Math.PI * fc / fs), sections = [];
    if (order % 2) { const b = K / (1 + K); sections.push([b, b, 0, 1, (K - 1) / (K + 1), 0]); }
    const qs = Array.from({ length: Math.floor(order / 2) },
      (_, k) => 1 / (2 * Math.sin(Math.PI * (2 * k + 1) / (2 * order)))).sort((a, b) => a - b);
    for (const Q of qs) {
      const norm = 1 / (1 + K / Q + K * K), b = K * K * norm;
      sections.push([b, 2 * b, b, 1, 2 * (K * K - 1) * norm, (1 - K / Q + K * K) * norm]);
    }
    return sections;
  }

  /** Applied amplitude gain of the zero-phase (forward-backward) filter, |H|^2, in closed form. */
  function appliedGain(f, fc, order, fs) {
    const K = Math.tan(Math.PI * fc / fs), r = Math.tan(Math.PI * f / fs) / K;
    return 1 / (1 + Math.pow(r, 2 * order));
  }
  /** Single-pass amplitude gain |H| in closed form. */
  function singlePassGain(f, fc, order, fs) { return Math.sqrt(appliedGain(f, fc, order, fs)); }

  /* ---------- filtering (SciPy-compatible) ---------- */
  function sosfiltZi(sos) {
    const zi = []; let scale = 1;
    for (const [b0, b1, b2, a0, a1, a2] of sos) {
      const B0 = b1 - a1 * b0, B1 = b2 - a2 * b0, det = 1 + a1 + a2;
      zi.push([scale * (B0 + B1) / det, scale * ((1 + a1) * B1 - a2 * B0) / det]);
      scale *= (b0 + b1 + b2) / (a0 + a1 + a2);
    }
    return zi;
  }
  /** Direct-form II transposed cascade. zi is optional initial state per section. */
  function sosfilt(sos, x, zi) {
    let y = Float64Array.from(x);
    for (let s = 0; s < sos.length; s++) {
      const [b0, b1, b2, , a1, a2] = sos[s];
      let z0 = zi ? zi[s][0] : 0, z1 = zi ? zi[s][1] : 0;
      for (let n = 0; n < y.length; n++) {
        const xn = y[n], yn = b0 * xn + z0;
        z0 = b1 * xn - a1 * yn + z1;
        z1 = b2 * xn - a2 * yn;
        y[n] = yn;
      }
    }
    return y;
  }
  function padLength(sos) {
    let z2 = 0, p2 = 0;
    for (const r of sos) { if (r[2] === 0) z2++; if (r[5] === 0) p2++; }
    return 3 * (2 * sos.length + 1 - Math.min(z2, p2));
  }
  /** Forward-backward filtering with SciPy's default odd extension and steady-state initial state. */
  function sosfiltfilt(sos, x) {
    const N = x.length, edge = padLength(sos);
    if (N <= edge) throw new RangeError('signal shorter than the padding length');
    const ext = new Float64Array(N + 2 * edge);
    for (let j = 0; j < edge; j++) ext[j] = 2 * x[0] - x[edge - j];
    ext.set(x, edge);
    for (let j = 0; j < edge; j++) ext[edge + N + j] = 2 * x[N - 1] - x[N - 2 - j];
    const zi = sosfiltZi(sos);
    const zi1 = zi.map(z => [z[0] * ext[0], z[1] * ext[0]]);
    let y = sosfilt(sos, ext, zi1);
    const y0 = y[y.length - 1];
    y.reverse();
    const zi2 = zi.map(z => [z[0] * y0, z[1] * y0]);
    y = sosfilt(sos, y, zi2);
    y.reverse();
    return y.slice(edge, edge + N);
  }

  /* ---------- frequency-domain tools ---------- */
  function fft(re, im) { // in place, radix-2
    const N = re.length;
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= N; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < N; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  /** Symmetric Hann window (same as numpy.hanning). */
  function hann(N) { const w = new Float64Array(N); for (let n = 0; n < N; n++) w[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (N - 1)); return w; }
  /** Periodic Hann window (same as scipy.signal.get_window('hann', N)). */
  function hannPeriodic(N) { const w = new Float64Array(N); for (let n = 0; n < N; n++) w[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N); return w; }
  /** Complex spectrum of a real signal times a window; returns {re, im} for bins 0..N/2. */
  function rfftWindowed(x, w) {
    const N = x.length, re = new Float64Array(N), im = new Float64Array(N);
    for (let n = 0; n < N; n++) re[n] = x[n] * w[n];
    fft(re, im);
    return { re: re.subarray(0, N / 2 + 1), im: im.subarray(0, N / 2 + 1) };
  }
  /** Single-sided amplitude spectrum: 2|X|/sum(w) (1 at DC and Nyquist). */
  function ampFromComplex(re, im, sumW, N) {
    const K = N / 2 + 1, a = new Float64Array(K);
    for (let k = 0; k < K; k++) a[k] = Math.hypot(re[k], im[k]) * ((k === 0 || k === K - 1) ? 1 : 2) / sumW;
    return a;
  }
  function amplitudeSpectrum(x, w) {
    const sp = rfftWindowed(x, w); let sw = 0; for (let n = 0; n < w.length; n++) sw += w[n];
    return ampFromComplex(sp.re, sp.im, sw, x.length);
  }
  /** Magnitude spectrogram, scipy.signal.spectrogram(mode='magnitude', scaling='spectrum', detrend=False, periodic Hann). */
  function spectrogram(x, L, overlap) {
    const hop = L - overlap, w = hannPeriodic(L); let sw = 0; for (let n = 0; n < L; n++) sw += w[n];
    const frames = [], times = [];
    for (let start = 0; start + L <= x.length; start += hop) {
      const re = new Float64Array(L), im = new Float64Array(L);
      for (let n = 0; n < L; n++) re[n] = x[start + n] * w[n];
      fft(re, im);
      const m = new Float64Array(L / 2 + 1);
      for (let k = 0; k <= L / 2; k++) m[k] = Math.hypot(re[k], im[k]) / sw;
      frames.push(m); times.push(start + L / 2);
    }
    return { frames, sampleCentres: times, hop, L };
  }

  /* ---------- filter response, poles, delay ---------- */
  function sectionResponse(sec, w) {
    const [b0, b1, b2, , a1, a2] = sec, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
    const den = dr * dr + di * di;
    return [(nr * dr + ni * di) / den, (ni * dr - nr * di) / den];
  }
  /** Complex single-pass response H at frequency f (Hz). */
  function response(sos, f, fs) {
    const w = 2 * Math.PI * f / fs; let re = 1, im = 0;
    for (const sec of sos) { const [r, i] = sectionResponse(sec, w); const t = re * r - im * i; im = re * i + im * r; re = t; }
    return [re, im];
  }
  /** Group delay in samples for one pass (positive = late). Undefined exactly at Nyquist. */
  function groupDelaySamples(sos, f, fs) {
    const w = 2 * Math.PI * f / fs; let tau = 0;
    for (const sec of sos) {
      const [b0, b1, b2, , a1, a2] = sec;
      const term = (c0, c1, c2) => {
        const e1r = Math.cos(w), e1i = -Math.sin(w), e2r = Math.cos(2 * w), e2i = -Math.sin(2 * w);
        const Pr = c0 + c1 * e1r + c2 * e2r, Pi = c1 * e1i + c2 * e2i;
        const Qr = c1 * e1r + 2 * c2 * e2r, Qi = c1 * e1i + 2 * c2 * e2i;
        const d = Pr * Pr + Pi * Pi;
        return (Qr * Pr + Qi * Pi) / d;
      };
      tau += term(b0, b1, b2) - term(1, a1, a2);
    }
    return tau;
  }
  /** Poles (complex, with radius, angle and frequency in Hz). Zeros of a Butterworth low-pass all sit at z = -1. */
  function poles(sos, fs) {
    const out = [];
    for (const [, , , , a1, a2] of sos) {
      if (a2 === 0) { out.push({ re: -a1, im: 0 }); continue; }
      const disc = a1 * a1 - 4 * a2;
      if (disc < 0) { const im = Math.sqrt(-disc) / 2; out.push({ re: -a1 / 2, im }, { re: -a1 / 2, im: -im }); }
      else { const sq = Math.sqrt(disc); out.push({ re: (-a1 + sq) / 2, im: 0 }, { re: (-a1 - sq) / 2, im: 0 }); }
    }
    for (const p of out) { p.r = Math.hypot(p.re, p.im); p.theta = Math.atan2(p.im, p.re); p.hz = Math.abs(p.theta) * fs / (2 * Math.PI); }
    return out;
  }
  function impulse(L, at) { const x = new Float64Array(L); x[at === undefined ? 0 : at] = 1; return x; }
  function causalImpulse(sos, L) { return sosfilt(sos, impulse(L)); }
  function zeroPhaseImpulse(sos, L) { return sosfiltfilt(sos, impulse(L, L >> 1)); }

  /* ---------- statistics ---------- */
  /** Linear-interpolation quantile of an unsorted array (same rule as numpy.quantile / DuckDB quantile_cont). */
  function quantile(arr, q) {
    const a = Float64Array.from(arr).sort(), p = q * (a.length - 1), i = Math.floor(p), f = p - i;
    return i + 1 < a.length ? a[i] * (1 - f) + a[i + 1] * f : a[i];
  }
  function rmse(a, b, i0, i1) { let s = 0; for (let n = i0; n < i1; n++) { const d = a[n] - b[n]; s += d * d; } return Math.sqrt(s / (i1 - i0)); }
  function dB(a) { return 20 * Math.log10(Math.max(a, 1e-300)); }

  /** Peak of a Hann-windowed amplitude spectrum given in dB. With r = (larger neighbour)/(peak bin), the tone sits
   *  delta = (2r - 1)/(r + 1) bins from the peak bin, and the true amplitude is the bin value divided by the Hann
   *  kernel sinc(delta)/(1 - delta^2). Exact for a single tone; returns {f, db}. */
  function interpolatePeak(db, k, binHz) {
    if (k <= 0 || k >= db.length - 1) return { f: k * binHz, db: db[k] };
    const a0 = Math.pow(10, db[k] / 20), am = Math.pow(10, db[k - 1] / 20), ap = Math.pow(10, db[k + 1] / 20);
    const sign = ap >= am ? 1 : -1, r = (sign > 0 ? ap : am) / a0, delta = (2 * r - 1) / (r + 1);
    const d = Math.min(0.5, Math.max(0, delta)), kern = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d) / (1 - d * d);
    return { f: (k + sign * d) * binHz, db: 20 * Math.log10(a0 / kern) };
  }

  /* ---------- analytic expected RMSE ---------- */
  function cosMean(theta, n0, M) { // mean over n in [n0, n0+M) of cos(theta*n)
    const s = Math.sin(theta / 2);
    if (Math.abs(s) < 1e-12) return 1;
    return Math.sin(M * theta / 2) / (M * s) * Math.cos(theta * (n0 + (M - 1) / 2));
  }
  function sinProdMean(w1, w2, n0, M) { return 0.5 * (cosMean(w1 - w2, n0, M) - cosMean(w1 + w2, n0, M)); }
  const _etaCache = new Map();
  /** Noise-power gain of the zero-phase filter for white noise: (1/pi) * integral over 0..pi of G(w)^2. */
  function noiseGain(fc, order, fs) {
    const key = fc + '|' + order + '|' + fs;
    if (_etaCache.has(key)) return _etaCache.get(key);
    const M = 4096, h = Math.PI / M; let sum = 0;
    for (let m = 0; m <= M; m++) {
      const w = m * h, g = appliedGain(w * fs / (2 * Math.PI), fc, order, fs);
      sum += (m === 0 || m === M ? 1 : (m % 2 ? 4 : 2)) * g * g;
    }
    const eta = sum * h / 3 / Math.PI;
    if (_etaCache.size > 4000) _etaCache.clear();
    _etaCache.set(key, eta); return eta;
  }
  /** Expected RMSE after zero-phase filtering over the trimmed window, in closed form.
   *  Tone error is summed over the exact window so tones that coincide add coherently. */
  function expectedRMSE(o) {
    o = Object.assign({}, DEFAULTS, o);
    const M = o.N - 2 * o.trim, n0 = o.trim;
    const wT = 2 * Math.PI * o.fT / o.fs, wI = 2 * Math.PI * o.fI / o.fs;
    const a = (appliedGain(o.fT, o.fc, o.order, o.fs) - 1) * o.aT, b = appliedGain(o.fI, o.fc, o.order, o.fs) * o.aI;
    const det = a * a * sinProdMean(wT, wT, n0, M) + b * b * sinProdMean(wI, wI, n0, M) + 2 * a * b * sinProdMean(wT, wI, n0, M);
    return Math.sqrt(Math.max(0, det) + o.sigma * o.sigma * noiseGain(o.fc, o.order, o.fs));
  }
  /** Expected RMSE before filtering: interferer plus noise. */
  function expectedRMSEBefore(o) {
    o = Object.assign({}, DEFAULTS, o);
    const M = o.N - 2 * o.trim, n0 = o.trim, wI = 2 * Math.PI * o.fI / o.fs;
    return Math.sqrt(o.aI * o.aI * sinProdMean(wI, wI, n0, M) + o.sigma * o.sigma);
  }

  /* ---------- ensemble engine with caches ---------- */
  /** Holds K noise realisations and the work that depends on them, so sliders only redo what changed.
   *  The filter is linear, so F(s+i+sigma*w) = F(s+i) + sigma*F(w); F(w) is cached per filter design. */
  class Engine {
    constructor(opts) {
      this.p = Object.assign({}, DEFAULTS, opts);
      const { N, K, seed0, seed } = this.p;
      this.win = hann(N); this.sumW = this.win.reduce((a, b) => a + b, 0);
      this.unit = []; this.unitSpec = [];
      for (let k = 0; k < K; k++) {
        const w = gaussianNoise(N, seed0 + k); this.unit.push(w);
        this.unitSpec.push(rfftWindowed(w, this.win));
        this.unitSpec[k] = { re: Float64Array.from(this.unitSpec[k].re), im: Float64Array.from(this.unitSpec[k].im) };
      }
      this.def = gaussianNoise(N, seed);
      this.freqs = new Float64Array(N / 2 + 1); for (let k = 0; k <= N / 2; k++) this.freqs[k] = k * this.p.fs / N;
      this._tonesKey = null; this._specKey = null; this._filtKey = null; this._metKey = null;
    }
    set(params) { Object.assign(this.p, params); return this; }
    tonesNow() {
      const key = [this.p.fI, this.p.drift ? 1 : 0, this.p.fT, this.p.aT, this.p.aI].join('|');
      if (key !== this._tonesKey) { this._t = tones(this.p); this._d = addAll(this._t.s, this._t.i); this._tonesKey = key; this._specKey = null; this._filtKey = null; this._metKey = null; }
      return this._t;
    }
    /** Seed-2026 record: s, i, n, x, y. */
    defaultRecord() {
      const t = this.tonesNow(), sigma = this.p.sigma;
      const n = scaled(this.def, sigma), x = addAll(t.s, t.i, n);
      const sos = butterworthSOS(this.p.order, this.p.fc, this.p.fs);
      return { s: t.s, i: t.i, n, x, y: sosfiltfilt(sos, x), sos };
    }
    /** Median and 10-90 percentile band over K noise seeds, in dB re 1 a.u. */
    spectrumEnsemble() {
      this.tonesNow();
      const key = [this._tonesKey, this.p.sigma].join('#');
      if (key === this._specKey) return this._spec;
      const { N, K } = this.p, B = N / 2 + 1;
      if (!this._dSpec) this._dSpec = null;
      const dSp = rfftWindowed(this._d, this.win), sigma = this.p.sigma;
      const med = new Float64Array(B), lo = new Float64Array(B), hi = new Float64Array(B), buf = new Float64Array(K);
      for (let k0 = 0; k0 < B; k0++) {
        for (let k = 0; k < K; k++) {
          const re = dSp.re[k0] + sigma * this.unitSpec[k].re[k0], im = dSp.im[k0] + sigma * this.unitSpec[k].im[k0];
          buf[k] = Math.hypot(re, im) * ((k0 === 0 || k0 === B - 1) ? 1 : 2) / this.sumW;
        }
        buf.sort();
        const q = (p) => { const pos = p * (K - 1), i = Math.floor(pos), f = pos - i; return i + 1 < K ? buf[i] * (1 - f) + buf[i + 1] * f : buf[i]; };
        med[k0] = dB(q(0.5)); lo[k0] = dB(q(0.1)); hi[k0] = dB(q(0.9));
      }
      const seed = amplitudeSpectrum(addAll(this._t.s, this._t.i, scaled(this.def, sigma)), this.win).map(dB);
      this._spec = { freqs: this.freqs, median: med, p10: lo, p90: hi, seedDb: seed, K };
      this._specKey = key; return this._spec;
    }
    _filtered() {
      this.tonesNow();
      const key = [this._tonesKey, this.p.fc, this.p.order].join('#');
      if (key === this._filtKey) return;
      const sos = butterworthSOS(this.p.order, this.p.fc, this.p.fs);
      this._sos = sos; this._Fd = sosfiltfilt(sos, this._d);
      this._Fw = this.unit.map(w => sosfiltfilt(sos, w));
      this._Fdef = sosfiltfilt(sos, this.def);
      this._filtKey = key; this._metKey = null;
    }
    /** RMSE before/after over the trimmed window for each seed; median and quartiles. */
    metrics() {
      this._filtered();
      const key = [this._filtKey, this.p.sigma].join('@');
      if (key === this._metKey) return this._met;
      const { N, K, trim } = this.p, sigma = this.p.sigma, i0 = trim, i1 = N - trim, M = i1 - i0;
      const before = new Float64Array(K), after = new Float64Array(K), gain = new Float64Array(K);
      const s = this._t.s, i = this._t.i, Fd = this._Fd;
      for (let k = 0; k < K; k++) {
        const w = this.unit[k], Fw = this._Fw[k]; let sb = 0, sa = 0;
        for (let n = i0; n < i1; n++) {
          const eb = i[n] + sigma * w[n], ea = Fd[n] + sigma * Fw[n] - s[n];
          sb += eb * eb; sa += ea * ea;
        }
        before[k] = Math.sqrt(sb / M); after[k] = Math.sqrt(sa / M);
        gain[k] = after[k] > 0 ? 20 * Math.log10(before[k] / after[k]) : NaN;
      }
      const stat = (a) => ({ med: quantile(a, 0.5), q1: quantile(a, 0.25), q3: quantile(a, 0.75), min: Math.min(...a), max: Math.max(...a) });
      this._met = { before: stat(before), after: stat(after), gain: stat(gain), perSeed: { before, after, gain }, K, M };
      this._metKey = key; return this._met;
    }
    expected() {
      return { before: expectedRMSEBefore(Object.assign({}, this.p)), after: expectedRMSE(Object.assign({}, this.p)) };
    }
  }

  /** Expected-RMSE map over interferer gap (Hz above the target) and cutoff (Hz). */
  function failureMap(o, gaps, cutoffs) {
    const grid = new Float32Array(gaps.length * cutoffs.length);
    for (let r = 0; r < cutoffs.length; r++) for (let c = 0; c < gaps.length; c++)
      grid[r * gaps.length + c] = expectedRMSE(Object.assign({}, o, { fc: cutoffs[r], fI: (o.fT !== undefined ? o.fT : DEFAULTS.fT) + gaps[c] }));
    return grid;
  }

  /* ---------- filter families ---------- */
  /** Only the Butterworth family is in this release (proposal Section 4.4, limitation 3); the selector exists so
   *  a family can be added without changing the views. */
  const FAMILIES = Object.freeze({ butterworth: 'Butterworth' });
  function designSOS(family, order, fc, fs) {
    if (family && family !== 'butterworth') throw new RangeError('filter family "' + family + '" is not in this release');
    return butterworthSOS(order, fc, fs);
  }

  /* ---------- observation mode: the ECG mixer (proposal Section 4.4) ---------- */
  function mean(a, i0, i1) { i0 = i0 || 0; i1 = i1 === undefined ? a.length : i1; let m = 0; for (let n = i0; n < i1; n++) m += a[n]; return m / (i1 - i0); }
  function power(a, m) { let p = 0; for (let n = 0; n < a.length; n++) { const d = a[n] - m; p += d * d; } return p / a.length; }
  /** x = c + g (v - mean v), g = sqrt(Pc / (Pv 10^(SNR/10))), with Pc and Pv the mean-removed powers over the excerpt. */
  function mixAtSNR(c, v, snrDb) {
    const mv = mean(v), vz = new Float64Array(v.length); for (let n = 0; n < v.length; n++) vz[n] = v[n] - mv;
    const Pc = power(c, mean(c)), Pv = power(vz, 0), g = Math.sqrt(Pc / (Pv * Math.pow(10, snrDb / 10)));
    const noise = new Float64Array(v.length), x = new Float64Array(v.length);
    for (let n = 0; n < v.length; n++) { noise[n] = g * vz[n]; x[n] = c[n] + noise[n]; }
    return { x, noise, g, Pc, Pv };
  }
  function measuredSNR(c, noise) { return 10 * Math.log10(power(c, mean(c)) / power(noise, mean(noise))); }

  /** Welch segments: Hann-windowed amplitude spectrum of each segment (50% overlap), in dB, with the
   *  median and 10th/90th percentiles across segments. Used for the band in observation mode. */
  function welchBand(x, L, overlap) {
    const hop = Math.max(1, Math.round(L * (1 - (overlap === undefined ? 0.5 : overlap)))), w = hann(L), segs = [];
    for (let i0 = 0; i0 + L <= x.length; i0 += hop) { const seg = Float64Array.from(x.subarray(i0, i0 + L)), m = mean(seg); for (let n = 0; n < L; n++) seg[n] -= m; segs.push(amplitudeSpectrum(seg, w)); }
    const B = L / 2 + 1, K = segs.length, buf = new Float64Array(K), med = new Float64Array(B), lo = new Float64Array(B), hi = new Float64Array(B);
    for (let k0 = 0; k0 < B; k0++) {
      for (let k = 0; k < K; k++) buf[k] = segs[k][k0];
      const srt = Float64Array.from(buf).sort();
      const q = (p) => { const pos = p * (K - 1), i = Math.floor(pos), f = pos - i; return i + 1 < K ? srt[i] * (1 - f) + srt[i + 1] * f : srt[i]; };
      med[k0] = dB(q(0.5)); lo[k0] = dB(q(0.1)); hi[k0] = dB(q(0.9));
    }
    return { median: med, p10: lo, p90: hi, K, L };
  }

  /* ---------- view 7: a pulse through the filter ---------- */
  /** Gaussian pulse of standard deviation sd (samples) centred at c. */
  function gaussPulse(L, c, sd) { const x = new Float64Array(L); for (let n = 0; n < L; n++) x[n] = Math.exp(-0.5 * Math.pow((n - c) / sd, 2)); return x; }
  /** Peak position with parabolic refinement (samples). */
  function peakPos(y) { let k = 0; for (let n = 1; n < y.length; n++) if (y[n] > y[k]) k = n; if (k === 0 || k === y.length - 1) return k; const a = y[k - 1], b = y[k], c = y[k + 1], d = a - 2 * b + c; return d === 0 ? k : k + 0.5 * (a - c) / d; }

  /* ---------- Monte Carlo check of one map cell (view 9) ---------- */
  function mcCell(o) {
    o = Object.assign({}, DEFAULTS, o);
    const eng = new Engine(Object.assign({}, o, { drift: false }));
    const m = eng.set({ fc: o.fc, fI: o.fT + o.gap, order: o.order, sigma: o.sigma }).metrics();
    return { median: m.after.med, q1: m.after.q1, q3: m.after.q3, K: m.K, perSeed: Array.from(m.perSeed.after) };
  }

  return {
    FAMILIES, designSOS, mean, mixAtSNR, measuredSNR, welchBand, gaussPulse, peakPos, mcCell,
    DEFAULTS, mulberry32, gaussianNoise, tones, interfererFreqAt, addAll, scaled, butterworthSOS, appliedGain, singlePassGain,
    sosfiltZi, sosfilt, sosfiltfilt, padLength, fft, hann, hannPeriodic, rfftWindowed, amplitudeSpectrum, ampFromComplex, spectrogram,
    response, groupDelaySamples, poles, impulse, causalImpulse, zeroPhaseImpulse, quantile, rmse, dB, interpolatePeak,
    noiseGain, expectedRMSE, expectedRMSEBefore, failureMap, Engine,
  };
});
