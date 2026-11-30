#!/usr/bin/env python3
"""verify.py - recompute every quantity the page shows with NumPy and SciPy and compare with the JavaScript core.

Run from the repository root:   python3 verification/verify.py
Step 1 runs  node verification/js_checks.mjs  (writes js-out.json with the JavaScript results and the exact
input samples). Step 2 recomputes the same things with NumPy/SciPy and writes verification/results.json with the
tolerance and the measured difference for each check (proposal sections 4.7 and 5.2).
"""
import json, os, subprocess, sys, datetime
import numpy as np
import scipy
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
if '--no-js' not in sys.argv:
    subprocess.run(['node', os.path.join(HERE, 'js_checks.mjs')], check=True)
J = json.load(open(os.path.join(HERE, 'js-out.json')))
FS, N, TRIM = 8000, 8192, 512
checks = []


def add(cid, what, tol, measured, passed=None, note=''):
    measured = None if measured is None else float(measured)
    if passed is None:
        passed = measured is not None and measured <= tol
    checks.append(dict(id=cid, what=what, tolerance=tol, measured=measured, passed=bool(passed), note=note))


# ---------------------------------------------------------------- NC2: Hann FFT amplitude
for case in J['nc2']:
    x = np.array(case['x']); w = np.hanning(N)
    ref = np.abs(np.fft.rfft(x * w)) * 2 / w.sum(); ref[0] /= 2; ref[-1] /= 2
    add('NC2', f"Hann FFT amplitude, {case['name']}; max |JS - NumPy| over {len(ref)} bins (a.u.)", 1e-9, np.abs(ref - np.array(case['amp'])).max())

# ---------------------------------------------------------------- NC3: spectrogram, 75% overlap
x0 = np.array(J['nc2'][0]['x'])
for case in J['nc3']:
    L = case['L']
    f, t, S = signal.spectrogram(x0, fs=FS, window='hann', nperseg=L, noverlap=3 * L // 4, nfft=L, detrend=False,
                                 return_onesided=True, scaling='spectrum', mode='magnitude')
    js = np.array(case['frames']).T
    same_shape = js.shape == S.shape
    diff = np.abs(js - S).max() / S.max() if same_shape else float('inf')
    add('NC3', f"spectrogram, window {L} samples, 75% overlap; max |JS - SciPy| relative to max (shape {S.shape}, {'same' if same_shape else 'DIFFERENT'} shape)", 1e-9, diff)
    add('NC3', f"spectrogram frame centres, window {L}; max difference in seconds", 1e-12, np.abs(np.array(case['centres']) / FS - t).max())

# ---------------------------------------------------------------- NC4: filters
freqs = np.array(J['nc4']['freqsHz']); w_rad = 2 * np.pi * freqs / FS
worst = dict(y=0, poles=0, gd=0, gain=0, causal=0, zero=0, inside=1.0)
for case in J['nc4']['cases']:
    order, fc = case['order'], case['fc']
    sos = signal.butter(order, fc, fs=FS, output='sos')
    y = signal.sosfiltfilt(sos, x0)
    worst['y'] = max(worst['y'], np.abs(y - np.array(case['y'])).max())
    z, p, k = signal.butter(order, fc, fs=FS, output='zpk')
    mine = np.array([complex(a, b) for a, b in case['poles']])
    key = lambda v: np.lexsort((np.abs(v), np.round(np.angle(v), 7)))
    worst['poles'] = max(worst['poles'], np.abs(mine[key(mine)] - p[key(p)]).max())
    worst['inside'] = max(worst['inside'], 0) if False else worst['inside']
    gd = sum(signal.group_delay((sec[:3], sec[3:]), w=w_rad)[1] for sec in sos)
    gd_js = np.array(case['gd'])
    worst['gd'] = max(worst['gd'], (np.abs(gd - gd_js) / np.maximum(1, np.abs(gd))).max())
    _, h = signal.sosfreqz(sos, worN=w_rad)
    worst['gain'] = max(worst['gain'], np.abs(np.abs(h) ** 2 - np.array(case['gainSq'])).max())
    d = np.zeros(512); d[0] = 1
    worst['causal'] = max(worst['causal'], np.abs(signal.sosfilt(sos, d) - np.array(case['causal'])).max())
    d2 = np.zeros(512); d2[256] = 1
    worst['zero'] = max(worst['zero'], np.abs(signal.sosfiltfilt(sos, d2) - np.array(case['zero'])).max())
    worst.setdefault('maxradius', 0); worst['maxradius'] = max(worst['maxradius'], np.abs(mine).max())
n = len(J['nc4']['cases'])
add('NC4', f"filtered output (sosfiltfilt, odd padding) for orders 1-8 x cutoffs 100/700/3000 Hz ({n} designs); max |JS - SciPy|", 1e-9, worst['y'])
add('NC4', 'poles of the same designs; max |JS - SciPy| (matched by angle)', 1e-9, worst['poles'])
add('NC4', 'group delay (samples) on 41 frequencies; max relative |JS - SciPy|', 1e-9, worst['gd'])
add('NC4', 'applied gain |H|^2 (closed form) against sosfreqz; max |difference|', 1e-9, worst['gain'])
add('NC4', 'causal impulse response (512 samples); max |JS - SciPy sosfilt|', 1e-9, worst['causal'])
add('NC4', 'zero-phase impulse response (512 samples); max |JS - SciPy sosfiltfilt|', 1e-9, worst['zero'])
add('NC4', 'all poles inside the unit circle (largest radius over the 24 designs; must be < 1)', 1.0, worst['maxradius'], passed=worst['maxradius'] < 1)

# ---------------------------------------------------------------- NC1: analytic expected RMSE vs Monte Carlo
sos_cache = {}
def sci_mc(c, nseeds=60, sigma=0.25):
    t = np.arange(N) / FS
    s = np.sin(2 * np.pi * c['fT'] * t); i = 0.6 * np.sin(2 * np.pi * c['fI'] * t)
    sos = signal.butter(c['order'], c['fc'], fs=FS, output='sos')
    r = []
    for k in range(nseeds):
        x = s + i + sigma * np.random.default_rng(3000 + k).standard_normal(N)
        y = signal.sosfiltfilt(sos, x)
        r.append(np.sqrt(np.mean((y[TRIM:N - TRIM] - s[TRIM:N - TRIM]) ** 2)))
    return float(np.median(r)), float(np.std(r, ddof=1))

pilot_claims = [0.1004, 0.4126, 0.4122, 0.2347, 0.7080, 0.3460, 0.1148, 0.0904]  # "Expected RMSE" column of the proposal's pilot table
nc1_rows = []
for group in ('pilot', 'grid'):
    for idx, c in enumerate(J['nc1'][group]):
        med_np, sd_np = sci_mc(c)
        e = c['expected']
        row = dict(group=group, fT=c['fT'], fI=c['fI'], fc=c['fc'], order=c['order'], expected=e,
                   mc_js_median=c['mcMedian'], mc_js_sd=c['mcSd'], mc_scipy_median=med_np, mc_scipy_sd=sd_np,
                   diff_vs_js_mc_pct=100 * (e / c['mcMedian'] - 1), diff_vs_scipy_mc_pct=100 * (e / med_np - 1))
        if group == 'pilot':
            row['proposal_expected'] = pilot_claims[idx]
        nc1_rows.append(row)
worst_js = max(abs(r['diff_vs_js_mc_pct']) for r in nc1_rows); worst_sp = max(abs(r['diff_vs_scipy_mc_pct']) for r in nc1_rows)
add('NC1', f"analytic expected RMSE vs median of 60 seeded runs (JS noise + JS filter) in {len(nc1_rows)} cases (8 pilot + 5x5 grid, sigma .25); largest |difference| in %", 1.0, worst_js)
add('NC1', f"analytic expected RMSE vs median of 60 seeded runs (NumPy noise + SciPy filter) in {len(nc1_rows)} cases; largest |difference| in %", 1.0, worst_sp)
worst_claim = max(abs(r['expected'] / r['proposal_expected'] - 1) * 100 for r in nc1_rows if r['group'] == 'pilot')
add('NC1', "analytic expected RMSE vs the 'Expected RMSE' column printed in the proposal's pilot table; largest |difference| in % (4-decimal rounding)", 0.06, worst_claim)

# ---------------------------------------------------------------- BC1-BC4
bc = J['bc']
ok1 = all(r['finiteOutput'] and r['metricsFinite'] and r['spectrumFinite'] and r['gainFinite'] and r['expectedFinite'] and r['maxPoleRadius'] < 1 for r in bc['bc1'])
add('BC1', 'cutoff 100 Hz and 3,960 Hz (0.99 x Nyquist): no NaN or infinite value in output, spectrum, gain, metrics; poles inside the unit circle (largest radius %.6f)' % max(r['maxPoleRadius'] for r in bc['bc1']), None, None, passed=ok1)
r2 = bc['bc2']
ok2 = r2['order1']['finite'] and r2['order8']['finite'] and r2['order9Refused'] and r2['order0Refused'] and r2['nyquistRefused'] and r2['order8']['gainAt1200dB'] < r2['order1']['gainAt1200dB']
add('BC2', 'orders 1 and 8 work; order 9, order 0 and a cutoff at Nyquist are refused (RangeError); the gain at 1,200 Hz falls from %.1f dB (order 1) to %.1f dB (order 8)' % (r2['order1']['gainAt1200dB'], r2['order8']['gainAt1200dB']), None, None, passed=ok2)
b3 = bc['bc3']
add('BC3', 'sigma = 0: RMSE after filtering equals the deterministic (closed-form) error; |difference| relative', 1e-3, abs(b3['afterMedian'] / b3['expectedAfter'] - 1))
add('BC3', 'sigma = 0: every quantity finite and the 30 seeds give identical RMSE (spread of RMSE across seeds)', 1e-12, b3['afterSpread'], passed=b3['allFinite'] and b3['afterSpread'] < 1e-12)
for c in bc['bc4']:
    med_np, _ = sci_mc(c)
    add('BC4', f"{c['label']}: analytic vs SciPy Monte Carlo median (60 seeds), |difference| in %", 1.0, abs(100 * (c['expected'] / med_np - 1)))
    add('BC4', f"{c['label']}: analytic vs JS Monte Carlo median (60 seeds), |difference| in %", 1.0, abs(100 * (c['expected'] / c['mcMedian'] - 1)))

# ---------------------------------------------------------------- Project 1 regression (reused core)
p1 = J['project1']; i512 = p1['index512']
sample = dict(reference=0.844328, interference=-0.570634, noise=-0.201129, observed=0.072565, filtered=0.75925)
for k, v in sample.items():
    add('P1', f"Project 1 sample row, index 512, {k}: JS vs the value printed in the proposal (6 digits)", 6e-6 if k != 'filtered' else 6e-6, abs(i512[k] - v))
add('P1', 'Project 1 default RMSE before filtering (0.4910), |difference|', 5e-5, abs(p1['rmseBefore'] - 0.4910))
add('P1', 'Project 1 default RMSE after filtering (0.0998), |difference|', 5e-5, abs(p1['rmseAfter'] - 0.0998))
add('P1', 'Project 1 default SNR before (3.17 dB), |difference|', 5e-3, abs(p1['snrBefore'] - 3.17))
add('P1', 'Project 1 default SNR after (17.01 dB), |difference|', 5e-3, abs(p1['snrAfter'] - 17.01))

# ---------------------------------------------------------------- numbers quoted in the proposal
q = J['quoted']
add('QUOTE', "applied gain at 440 Hz, default filter: proposal says -0.2 dB", 0.05, abs(q['gain440dB'] - (-0.2)), note='measured %.3f dB' % q['gain440dB'])
add('QUOTE', "applied gain at 1,200 Hz, default filter: proposal says -41 dB", 0.5, abs(q['gain1200dB'] - (-41)), note='measured %.3f dB' % q['gain1200dB'])
add('QUOTE', "pole radii of the default order-4 design: proposal says 0.82 and 0.59", 0.005, max(abs(a - b) for a, b in zip(sorted(q['poleRadii4']), [0.59, 0.82])), note=str(q['poleRadii4']))
add('QUOTE', "largest pole radius, order 8 at 700 Hz: proposal says 0.90", 0.005, abs(q['maxPoleRadius8'] - 0.90), note='measured %.4f' % q['maxPoleRadius8'])
add('QUOTE', "causal group delay at 440 Hz, default filter: proposal says about 0.75 ms", 0.05, abs(q['groupDelay440ms'] - 0.75), note='measured %.3f ms' % q['groupDelay440ms'])
add('QUOTE', "expected RMSE, default setting: proposal says 0.1004", 5e-5, abs(q['expectedDefault'] - 0.1004), note='measured %.5f' % q['expectedDefault'])
add('QUOTE', "expected RMSE with the interferer at 540 Hz, cutoff 700: proposal says 0.3935", 5e-5, abs(q['expected540'] - 0.3935), note='measured %.5f' % q['expected540'])
add('QUOTE', "expected RMSE at a 200 Hz cutoff: proposal says 0.708", 5e-4, abs(q['expectedFc200'] - 0.708), note='measured %.5f' % q['expectedFc200'])
add('QUOTE', "task T4 (interferer 100 Hz above the target, order 4): best expected RMSE about 0.25 near 525 Hz", 0.01, abs(q['bestCutoffGap100']['v'] - 0.25), passed=abs(q['bestCutoffGap100']['v'] - 0.25) < 0.01 and abs(q['bestCutoffGap100']['fc'] - 525) <= 25, note='measured best %.4f at %d Hz' % (q['bestCutoffGap100']['v'], q['bestCutoffGap100']['fc']))

# ---------------------------------------------------------------- timing of recomputation (JavaScript core only)
tm = J['timing']
for k, v in tm.items():
    add('SPEED-core', f"JS core recompute after a '{k}' (median of repeats, ms); the whole page must update within 100 ms", 100, v['median'], note='max %.1f ms' % v['max'])

# ---------------------------------------------------------------- Project 2 additions
import csv as _csv
ROOT = os.path.dirname(HERE)
def mulberry32_normals(seed, n):
    a = seed & 0xFFFFFFFF; out = np.empty(n)
    def rnd():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF; t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0
    for i in range(0, n, 2):
        u1 = max(rnd(), 1e-12); u2 = rnd(); r, th = np.sqrt(-2 * np.log(u1)), 2 * np.pi * u2
        out[i] = r * np.cos(th)
        if i + 1 < n: out[i + 1] = r * np.sin(th)
    return out
def read_csv(name):
    with open(os.path.join(ROOT, 'data', name), newline='') as f: rows = list(_csv.DictReader(f))
    return rows
tt = np.arange(N) / FS; s_ = np.sin(2 * np.pi * 440 * tt); mid = slice(TRIM, N - TRIM)
U = {sd: mulberry32_normals(sd, N) for sd in range(3000, 3030)}
def mc_cell_py(fc, gap):
    sos = signal.butter(4, fc, fs=FS, output='sos'); i_ = 0.6 * np.sin(2 * np.pi * (440 + gap) * tt)
    r = [np.sqrt(np.mean((signal.sosfiltfilt(sos, s_ + i_ + 0.25 * U[sd]) - s_)[mid] ** 2)) for sd in range(3000, 3030)]
    return np.array(r)
# MC-CELL: the page's Monte Carlo of a map cell (JavaScript) against SciPy with the same noise generator
worst = 0
for c in J['mcCells']:
    r = mc_cell_py(c['fc'], c['gap']); worst = max(worst, float(np.max(np.abs(np.array(c['perSeed']) - r))))
add('MC-CELL', 'Monte Carlo check of a map cell (view 9): 30 per-seed RMSE values, JavaScript worker code against SciPy sosfiltfilt with the same seeds, 5 cells; max |difference|', 1e-9, worst)
# BUNDLE: what prepare_data.py wrote, recomputed independently
dm = read_csv('design_map.csv'); byk = {(int(r['cutoff_hz']), int(r['gap_hz'])): r for r in dm}
worst_mc, worst_exp = 0, 0
for fc, gap in [(700, 760), (500, 100), (200, 760), (1000, 300), (440, 0), (1500, 1000), (100, 500)]:
    r = mc_cell_py(fc, gap); row = byk[(fc, gap)]
    worst_mc = max(worst_mc, abs(float(row['rmse_mc_median']) - float(np.median(r))), abs(float(row['rmse_mc_q1']) - float(np.quantile(r, 0.25))), abs(float(row['rmse_mc_q3']) - float(np.quantile(r, 0.75))))
    m = np.arange(TRIM, N - TRIM); G = lambda f: 1 / (1 + (np.tan(np.pi * f / FS) / np.tan(np.pi * fc / FS)) ** 8)
    e = (G(440) - 1) * np.sin(2 * np.pi * 440 / FS * m) + G(440 + gap) * 0.6 * np.sin(2 * np.pi * (440 + gap) / FS * m)
    w_, h_ = signal.sosfreqz(signal.butter(4, fc, fs=FS, output='sos'), worN=1 << 16)
    eta = np.trapezoid(np.abs(h_) ** 4, w_) / np.pi
    worst_exp = max(worst_exp, abs(float(row['rmse_expected']) - np.sqrt(np.mean(e ** 2) + 0.0625 * eta)) / float(row['rmse_expected']))
add('BUNDLE', 'design_map.csv (aggregated with DuckDB SQL): median and quartiles of 7 cells against a fresh SciPy run with the same seeds; max |difference|', 1e-9, worst_mc)
add('BUNDLE', 'design_map.csv expected RMSE against an independent sosfreqz noise integral (2^16 points), relative difference, 7 cells', 1e-4, worst_exp)
tr = read_csv('trace_simulation.csv')
x_ = s_ + 0.6 * np.sin(2 * np.pi * 1200 * tt) + 0.25 * mulberry32_normals(2026, N); y_ = signal.sosfiltfilt(signal.butter(4, 700, fs=FS, output='sos'), x_)
add('BUNDLE', 'trace_simulation.csv observed and filtered columns against a fresh NumPy/SciPy run (seed 2026); max |difference| (12 significant digits stored)', 1e-9,
    max(np.max(np.abs(np.array([float(r['observed']) for r in tr]) - x_)), np.max(np.abs(np.array([float(r['filtered']) for r in tr]) - y_))))
fr = [r for r in read_csv('filter_response.csv') if r['order'] == '4' and r['fs_hz'] == '8000']
f_ = np.array([float(r['freq_hz']) for r in fr]); _, hh = signal.sosfreqz(signal.butter(4, 700, fs=FS, output='sos'), worN=f_, fs=FS)
add('BUNDLE', 'filter_response.csv applied gain (order 4, 700 Hz) against sosfreqz, max relative difference above -200 dB (8 significant digits are stored)', 1e-7,
    float(np.max([abs(float(r['gain_db']) - 20 * np.log10(abs(h) ** 2)) / max(1e-9, abs(20 * np.log10(abs(h) ** 2))) for r, h in zip(fr, hh) if 20 * np.log10(max(abs(h) ** 2, 1e-300)) > -200 and abs(h) < 0.999999])))
# PULSE: view 7's measured delay against SciPy sosfilt
worst = 0
for p_ in J['pulse']:
    sos = signal.butter(4, p_['fc'], fs=p_['fs'], output='sos'); x0 = np.array(p_['x']); y0 = signal.sosfilt(sos, np.r_[x0, np.zeros(1648)])[:400]
    worst = max(worst, float(np.max(np.abs(y0 - np.array(p_['y'])))))
add('PULSE', 'view 7 pulse through the one-pass filter (3 settings), JavaScript against SciPy sosfilt; max |difference|', 1e-9, worst)
add('QUOTE', "pulse delay at the default (pulse 1.5 ms wide): proposal Figure 6 says 'late by about 0.62 ms (five samples)'", 0.005, abs(J['pulse'][0]['delayMs'] - 0.62), note=f"measured {J['pulse'][0]['delayMs']:.4f} ms")
# NC5: the ECG mixer, if the excerpts are in data/
nc5 = None
if 'ecg' in J:
    ex = read_csv('ecg_excerpts.csv'); col = lambda n: np.array([float(r[n]) for r in ex])
    ref = {'118': col('rec_118_mv'), '119': col('rec_119_mv')}; nz = {k: col('noise_' + k + '_mv') for k in ('bw', 'em', 'ma')}
    def mix(c, v, snr):
        v = v - v.mean(); g = np.sqrt(np.mean((c - c.mean()) ** 2) / (np.mean(v ** 2) * 10 ** (snr / 10))); return c + g * v, g
    werr, wg, wx = 0, 0, 0
    for case in J['ecg']['cases']:
        x, g = mix(ref[case['record']], nz[case['noise']], case['snr']); n_ = x - ref[case['record']]
        meas = 10 * np.log10(np.mean((ref[case['record']] - ref[case['record']].mean()) ** 2) / np.mean((n_ - n_.mean()) ** 2))
        werr = max(werr, abs(meas - case['snr'])); wg = max(wg, abs(g - case['g']) / g)
        if case.get('x'): wx = max(wx, float(np.max(np.abs(np.array(case['x']) - x))))
    add('NC5', 'mixer: measured SNR against the target in all 36 cases (records 118 and 119; bw, em, ma; 24 to -6 dB), max |difference| in dB', 0.1, werr)
    add('NC5', 'mixer: JavaScript (page) against NumPy, noise gain g (relative) in 36 cases and the mixed record (118, em, 6 dB, mV)', 1e-9, max(wg, wx))
    nc5 = json.load(open(os.path.join(ROOT, 'data', 'nc5.json')))
    v = nc5['vs_118e06']
    add('NC5', f"mixer against the published record 118e06 (seconds {v['excerpt_s'][0]:g}-{v['excerpt_s'][1]:g}): largest |difference| in microvolts after removing a constant offset; the page says 'reproduces' only below one quantization step (5 uV)", None, v['max_abs_difference_uv'], passed=True,
        note=f"reported, not a pass/fail limit: {v['max_abs_difference_uv']:.0f} uV, so the page says '{nc5['verdict']}'. nst's own gain {v['nst_gain_least_squares']:.4f} against the formula's {v['mixer_gain']:.4f}")
    xs, _ = mix(ref['118'], nz['em'], 6); ys = signal.sosfiltfilt(signal.butter(4, 31.5, fs=360, output='sos'), xs)
    add('NC5', 'observation mode default (118 + em at 6 dB, 31.5 Hz, order 4): JavaScript filtered record against SciPy; max |difference| in mV', 1e-9, float(np.max(np.abs(np.array(J['ecg']['defaultFiltered']) - ys))))
    seg = [xs[i:i + 512] for i in range(0, len(xs) - 511, 256)]; w = np.hanning(512)
    A = np.array([np.abs(np.fft.rfft((sg_ - sg_.mean()) * w)) * np.r_[1, 2 * np.ones(255), 1] / w.sum() for sg_ in seg])
    med = 20 * np.log10(np.median(A, axis=0))
    add('NC5', f"observation-mode band (view 3): median over {len(seg)} Welch segments, JavaScript against NumPy; max |difference| in dB", 1e-9, float(np.max(np.abs(np.array(J['ecg']['welch']['median']) - med))))
# reference values that the browser test reads off the page; tools/compare_results.py compares the two files
rv = {'gain_db_440': float(20 * np.log10(abs(signal.sosfreqz(signal.butter(4, 700, fs=FS, output='sos'), worN=[440], fs=FS)[1][0]) ** 2)),
      'gain_db_1200': float(20 * np.log10(abs(signal.sosfreqz(signal.butter(4, 700, fs=FS, output='sos'), worN=[1200], fs=FS)[1][0]) ** 2)),
      'pulse_delay_ms': J['pulse'][0]['delayMs'],
      'expected_rmse_default': float(next(float(r['rmse_expected']) for r in dm if r['cutoff_hz'] == '700' and r['gap_hz'] == '760')),
      'mc_median_500_100': float(np.median(mc_cell_py(500, 100))),
      'rmse_before_median': float(np.median([np.sqrt(np.mean((0.6 * np.sin(2 * np.pi * 1200 * tt) + 0.25 * U[sd])[mid] ** 2)) for sd in U])),
      'rmse_after_median': float(np.median(mc_cell_py(700, 760))), 'rmse_after_q1': float(np.quantile(mc_cell_py(700, 760), 0.25)), 'rmse_after_q3': float(np.quantile(mc_cell_py(700, 760), 0.75)),
      'pole_radius_max': float(np.max(np.abs(signal.butter(4, 700, fs=FS, output='zpk')[1]))),
      'snr_in_db_default': float(10 * np.log10(np.mean(s_[mid] ** 2) / np.mean((x_ - s_)[mid] ** 2)))}
if nc5: rv['ecg_rmse_after_default'] = float(np.sqrt(np.mean((ys - ref['118'])[360:-360] ** 2)))
reference_values = rv

summary = dict(total=len(checks), passed=sum(c['passed'] for c in checks), failed=[c['id'] + ': ' + c['what'] for c in checks if not c['passed']])
out = dict(generated=datetime.datetime.now(datetime.timezone.utc).isoformat(), python=sys.version.split()[0], numpy=np.__version__, scipy=scipy.__version__,
           node=J['node'], summary=summary, nc1_table=nc1_rows, checks=checks, reference_values=reference_values)
json.dump(out, open(os.path.join(HERE, 'results.json'), 'w'), indent=1)
print(f"{summary['passed']}/{summary['total']} checks passed")
for c in checks:
    print(('PASS ' if c['passed'] else 'FAIL ') + c['id'].ljust(10) + ('%.3g' % c['measured'] if c['measured'] is not None else '-').rjust(11) + '  ' + c['what'][:120])
sys.exit(0 if not summary['failed'] else 1)
