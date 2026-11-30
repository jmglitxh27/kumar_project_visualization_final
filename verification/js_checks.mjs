// Step 1 of the verification: run the JavaScript DSP core and write everything verify.py needs to recompute.
// Usage: node verification/js_checks.mjs   (writes verification/js-out.json)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const D = require(path.join(HERE, '..', 'js', 'dsp.js'));
const arr = (a) => Array.from(a);
const out = { generated: new Date().toISOString(), node: process.version };
const P = D.DEFAULTS;

// ---- inputs shared with Python (identical samples go to both sides) ----
function record(p) {
  const t = D.tones(p), w = D.gaussianNoise(P.N, p.seed ?? P.seed);
  return { x: D.addAll(t.s, t.i, D.scaled(w, p.sigma ?? P.sigma)), s: t.s };
}
const sets = [
  { name: 'default (seed 2026, sigma .25, fi 1200)', p: { seed: 2026, sigma: 0.25, fI: 1200 } },
  { name: 'sigma .5, seed 3001', p: { seed: 3001, sigma: 0.5, fI: 1200 } },
  { name: 'fi 700, seed 3002', p: { seed: 3002, sigma: 0.25, fI: 700 } },
  { name: 'sigma 0 (no noise)', p: { seed: 3003, sigma: 0, fI: 1500 } },
];

// NC2 - Hann FFT amplitude
out.nc2 = sets.map(({ name, p }) => {
  const { x } = record(p); const w = D.hann(P.N);
  return { name, x: arr(x), amp: arr(D.amplitudeSpectrum(x, w)) };
});

// NC3 - spectrogram, 75% overlap
const x0 = record(sets[0].p).x;
out.nc3 = [64, 256, 1024].map((L) => {
  const sg = D.spectrogram(x0, L, L * 3 / 4);
  return { L, nframes: sg.frames.length, frames: sg.frames.map(arr), centres: sg.sampleCentres };
});

// NC4 - filters: orders 1..8, cutoffs 100, 700, 3000
const freqsHz = []; for (let f = 25; f < 3990; f += 97.5) freqsHz.push(f);
out.nc4 = { freqsHz, cases: [] };
for (let order = 1; order <= 8; order++) for (const fc of [100, 700, 3000]) {
  const sos = D.butterworthSOS(order, fc, P.fs);
  out.nc4.cases.push({
    order, fc,
    y: arr(D.sosfiltfilt(sos, x0)),
    poles: D.poles(sos, P.fs).map(q => [q.re, q.im]),
    gd: freqsHz.map(f => D.groupDelaySamples(sos, f, P.fs)),
    gainSq: freqsHz.map(f => D.appliedGain(f, fc, order, P.fs)),
    causal: arr(D.causalImpulse(sos, 512)),
    zero: arr(D.zeroPhaseImpulse(sos, 512)),
  });
}

// ---- NC1 - analytic expected RMSE against Monte Carlo (JS noise, JS filter) and analytic values for Python's own MC ----
const pilot = [
  { fT: 440, fI: 1200, fc: 700, order: 4 }, { fT: 440, fI: 440, fc: 700, order: 4 }, { fT: 440, fI: 500, fc: 700, order: 4 },
  { fT: 440, fI: 700, fc: 700, order: 4 }, { fT: 440, fI: 1200, fc: 200, order: 4 }, { fT: 440, fI: 1200, fc: 450, order: 2 },
  { fT: 440, fI: 1200, fc: 900, order: 6 }, { fT: 300, fI: 800, fc: 500, order: 3 },
];
const grid = []; for (const fc of [300, 500, 700, 900, 1200]) for (const gap of [0, 150, 400, 760, 1000]) grid.push({ fT: 440, fI: 440 + gap, fc, order: 4, gap });
function mc(c, nSeeds, seed0) {
  const full = Object.assign({}, P, c, { sigma: 0.25 });
  const t = D.tones(full), sos = D.butterworthSOS(full.order, full.fc, P.fs), d = D.addAll(t.s, t.i), Fd = D.sosfiltfilt(sos, d), r = [];
  for (let k = 0; k < nSeeds; k++) {
    const w = D.gaussianNoise(P.N, seed0 + k), x = new Float64Array(P.N);
    for (let n = 0; n < P.N; n++) x[n] = d[n] + full.sigma * w[n];
    const y = D.sosfiltfilt(sos, x);
    r.push(D.rmse(y, t.s, P.trim, P.N - P.trim));
  }
  return { median: D.quantile(r, 0.5), sd: Math.sqrt(r.reduce((a, b) => a + (b - r.reduce((u, v) => u + v, 0) / r.length) ** 2, 0) / (r.length - 1)) };
}
out.nc1 = { pilot: [], grid: [] };
for (const c of pilot) { const e = D.expectedRMSE(Object.assign({ sigma: 0.25 }, c)), m = mc(c, 60, 3000); out.nc1.pilot.push(Object.assign({}, c, { expected: e, mcMedian: m.median, mcSd: m.sd })); }
for (const c of grid) { const e = D.expectedRMSE(Object.assign({ sigma: 0.25 }, c)), m = mc(c, 60, 3000); out.nc1.grid.push(Object.assign({}, c, { expected: e, mcMedian: m.median, mcSd: m.sd })); }

// ---- BC1 - BC4 ----
const finite = (a) => Array.from(a).every(Number.isFinite);
out.bc = {};
{ // BC1
  const res = [];
  for (const fc of [100, 0.99 * P.fs / 2]) {
    const sos = D.butterworthSOS(4, fc, P.fs), y = D.sosfiltfilt(sos, x0), pl = D.poles(sos, P.fs);
    const e = new D.Engine({ fc, order: 4 }); const m = e.metrics(); const sp = e.spectrumEnsemble();
    res.push({ fc, finiteOutput: finite(y), maxPoleRadius: Math.max(...pl.map(q => q.r)), metricsFinite: [m.after.med, m.after.q1, m.after.q3, m.gain.med].every(Number.isFinite), spectrumFinite: finite(sp.median),
      gainFinite: finite(freqsHz.map(f => D.appliedGain(f, fc, 4, P.fs))), expectedFinite: Number.isFinite(D.expectedRMSE({ fc, order: 4 })) });
  }
  out.bc.bc1 = res;
}
{ // BC2
  const r = {};
  for (const order of [1, 8]) { const sos = D.butterworthSOS(order, 700, P.fs); r['order' + order] = { finite: finite(D.sosfiltfilt(sos, x0)), maxPoleRadius: Math.max(...D.poles(sos, P.fs).map(q => q.r)), gainAt1200dB: D.dB(D.appliedGain(1200, 700, order, P.fs)) }; }
  let threw = false; try { D.butterworthSOS(9, 700, P.fs); } catch (e) { threw = e instanceof RangeError; }
  r.order9Refused = threw; let threw0 = false; try { D.butterworthSOS(0, 700, P.fs); } catch (e) { threw0 = e instanceof RangeError; } r.order0Refused = threw0;
  let threwN = false; try { D.butterworthSOS(4, 4000, P.fs); } catch (e) { threwN = e instanceof RangeError; } r.nyquistRefused = threwN;
  out.bc.bc2 = r;
}
{ // BC3 - sigma = 0
  const e = new D.Engine({ sigma: 0 }); const m = e.metrics(); const ex = e.expected();
  out.bc.bc3 = { afterMedian: m.after.med, afterSpread: m.after.max - m.after.min, expectedAfter: ex.after, beforeMedian: m.before.med, expectedBefore: ex.before, gainMedian: m.gain.med, allFinite: [m.after.med, m.before.med, m.gain.med, ex.after, ex.before].every(Number.isFinite) };
}
{ // BC4 - gap 0 and interferer exactly at the cutoff
  const cases = [{ fT: 440, fI: 440, fc: 700, order: 4, label: 'gap 0' }, { fT: 440, fI: 700, fc: 700, order: 4, label: 'interferer at cutoff' }, { fT: 440, fI: 440, fc: 440, order: 4, label: 'gap 0 and cutoff on the tone' }];
  out.bc.bc4 = cases.map(c => { const e = D.expectedRMSE(Object.assign({ sigma: 0.25 }, c)), m = mc(c, 60, 3000); return Object.assign({}, c, { expected: e, mcMedian: m.median, mcSd: m.sd }); });
}

// ---- Project 1 regression: the sample record row and the default RMSE / SNR quoted in the proposal ----
{
  const t = D.tones({}), w = D.gaussianNoise(P.N, 2026), x = D.addAll(t.s, t.i, D.scaled(w, 0.25)), sos = D.butterworthSOS(4, 700, P.fs), y = D.sosfiltfilt(sos, x);
  let ps = 0; for (let n = 512; n < P.N - 512; n++) ps += t.s[n] * t.s[n]; ps /= (P.N - 1024);
  const rb = D.rmse(x, t.s, 512, P.N - 512), ra = D.rmse(y, t.s, 512, P.N - 512);
  out.project1 = { index512: { t: 512 / P.fs, reference: t.s[512], interference: t.i[512], noise: 0.25 * w[512], observed: x[512], filtered: y[512] },
    rmseBefore: rb, rmseAfter: ra, snrBefore: 10 * Math.log10(ps / (rb * rb)), snrAfter: 10 * Math.log10(ps / (ra * ra)) };
}

// ---- values the proposal quotes for the default setting ----
{
  const sos = D.butterworthSOS(4, 700, P.fs), pl = D.poles(sos, P.fs).map(q => q.r).sort((a, b) => a - b), sos8 = D.butterworthSOS(8, 700, P.fs), pl8 = D.poles(sos8, P.fs).map(q => q.r);
  out.quoted = { gain440dB: D.dB(D.appliedGain(440, 700, 4, P.fs)), gain1200dB: D.dB(D.appliedGain(1200, 700, 4, P.fs)), poleRadii4: [...new Set(pl.map(v => +v.toFixed(2)))], maxPoleRadius8: Math.max(...pl8),
    groupDelay440ms: 1000 * D.groupDelaySamples(sos, 440, P.fs) / P.fs, expectedDefault: D.expectedRMSE({}), expected540: D.expectedRMSE({ fI: 540 }), expectedGap100Best: Math.min(...Array.from({ length: 191 }, (_, i) => D.expectedRMSE({ fI: 540, fc: 100 + 10 * i }))),
    expectedFc200: D.expectedRMSE({ fc: 200 }) };
  let best = { fc: 0, v: 1e9 }; for (let fc = 100; fc <= 2000; fc += 5) { const v = D.expectedRMSE({ fI: 540, fc }); if (v < best.v) best = { fc, v }; } out.quoted.bestCutoffGap100 = best;
}

// ---- ensemble engine timing (recompute cost of each kind of slider move), 15 repeats ----
{
  const e = new D.Engine({}); e.spectrumEnsemble(); e.metrics();
  const time = (fn, reps = 15) => { const t = []; for (let i = 0; i < reps; i++) { const a = performance.now(); fn(i); t.push(performance.now() - a); } t.sort((a, b) => a - b); return { median: t[t.length >> 1], max: t[t.length - 1] }; };
  out.timing = {
    sigmaChange: time((i) => { e.set({ sigma: 0.2 + 0.01 * (i + 1) }); e.spectrumEnsemble(); e.metrics(); e.defaultRecord(); }),
    cutoffChange: time((i) => { e.set({ fc: 500 + 20 * (i + 1) }); e.metrics(); e.defaultRecord(); }),
    interfererChange: time((i) => { e.set({ fI: 900 + 15 * (i + 1) }); e.spectrumEnsemble(); e.metrics(); e.defaultRecord(); }),
    mapRecompute: time((i) => { D.failureMap({ order: 4, sigma: 0.25 + 0.001 * i }, Array.from({ length: 51 }, (_, k) => k * 20), Array.from({ length: 39 }, (_, k) => 100 + k * 50)); }, 8),
  };
}
// ---- Project 2 additions: Monte Carlo of map cells, pulse delay, and the ECG mixer on the committed excerpts ----
{
  out.mcCells = [[700, 760], [500, 100], [200, 760], [1000, 300], [440, 0]].map(([fc, gap]) => { const r = D.mcCell({ fc, gap, sigma: 0.25, order: 4 }); return { fc, gap, median: r.median, q1: r.q1, q3: r.q3, perSeed: r.perSeed }; });
  const pulse = (fs, fc, width) => { const sos = D.butterworthSOS(4, fc, fs), sd = width / 2.3548, c0 = Math.max(40, Math.round(4 * sd + 10)), x = D.gaussPulse(2048, c0, sd), y = D.sosfilt(sos, x); return { fs, fc, width, c0, x: Array.from(x.slice(0, 400)), y: Array.from(y.slice(0, 400)), delayMs: (D.peakPos(y) - D.peakPos(x)) / fs * 1000 }; };
  out.pulse = [pulse(8000, 700, 12), pulse(360, 31.5, 12), pulse(8000, 700, 4)];
  const csv = path.join(HERE, '..', 'data', 'ecg_excerpts.csv');
  if (fs.existsSync(csv)) {
    const lines = fs.readFileSync(csv, 'utf8').trim().split('\n'), head = lines[0].split(','), col = (n) => Float64Array.from(lines.slice(1).map(l => +l.split(',')[head.indexOf(n)]));
    const ref = { '118': col('rec_118_mv'), '119': col('rec_119_mv') }, noise = { bw: col('noise_bw_mv'), em: col('noise_em_mv'), ma: col('noise_ma_mv') };
    out.ecg = { cases: [] };
    for (const r of ['118', '119']) for (const nz of ['bw', 'em', 'ma']) for (const snr of [24, 18, 12, 6, 0, -6]) {
      const m = D.mixAtSNR(ref[r], noise[nz], snr); out.ecg.cases.push({ record: r, noise: nz, snr, g: m.g, measured: D.measuredSNR(ref[r], m.noise), x: r === '118' && nz === 'em' && snr === 6 ? Array.from(m.x) : undefined });
    }
    const m = D.mixAtSNR(ref['118'], noise.em, 6), sos = D.butterworthSOS(4, 31.5, 360), y = D.sosfiltfilt(sos, m.x);
    out.ecg.defaultFiltered = Array.from(y); out.ecg.rmseBefore = D.rmse(m.x, ref['118'], 360, m.x.length - 360); out.ecg.rmseAfter = D.rmse(y, ref['118'], 360, m.x.length - 360);
    const wb = D.welchBand(m.x, 512, 0.5); out.ecg.welch = { K: wb.K, median: Array.from(wb.median), p10: Array.from(wb.p10), p90: Array.from(wb.p90) };
  }
}
fs.writeFileSync(path.join(HERE, 'js-out.json'), JSON.stringify(out));
console.log('wrote verification/js-out.json', (fs.statSync(path.join(HERE, 'js-out.json')).size / 1e6).toFixed(2), 'MB');
