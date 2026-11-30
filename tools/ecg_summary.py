#!/usr/bin/env python3
"""ecg_summary.py - what the low-pass filter does to each real noise type (observation mode), for the final report.

Reads the committed excerpt data/ecg_excerpts.csv (MIT-BIH 118 and 119, NSTDB bw/em/ma, seconds 330-340, 360 Hz),
builds each mixture exactly as the page does (x = c + g (v - mean v), g from the target SNR), filters it with the
page's default observation filter (Butterworth order 4, 31.5 Hz, forward and backward), and measures the distance to
the reference record over the scored part (first and last second excluded). It also finds the cutoff between 5 and
150 Hz (1 Hz steps, order 4) with the smallest distance, and the share of each noise record's power below 31.5 Hz.
Writes verification/ecg_summary.json and verification/ecg_summary.csv.
    python3 tools/ecg_summary.py
"""
import csv, json, pathlib
import numpy as np
from scipy import signal

ROOT = pathlib.Path(__file__).resolve().parent.parent
FS, TRIM, FC, ORDER = 360, 360, 31.5, 4
rows = list(csv.DictReader(open(ROOT / 'data' / 'ecg_excerpts.csv')))
col = lambda k: np.array([float(r[k]) for r in rows])
ref = {'118': col('rec_118_mv'), '119': col('rec_119_mv')}
noise = {k: col(f'noise_{k}_mv') for k in ('bw', 'em', 'ma')}
mid = slice(TRIM, len(rows) - TRIM)

def mix(c, v, snr):
    vz = v - v.mean(); g = np.sqrt(np.mean((c - c.mean()) ** 2) / (np.mean(vz ** 2) * 10 ** (snr / 10)))
    return c + g * vz, g

def rmse(y, c): return float(np.sqrt(np.mean((y[mid] - c[mid]) ** 2)))
def filt(x, fc, order=ORDER): return signal.sosfiltfilt(signal.butter(order, fc, fs=FS, output='sos'), x)

# share of each noise record's power below the default cutoff (Welch, 2 s segments, mean removed)
share = {}
for k, v in noise.items():
    f, p = signal.welch(v - v.mean(), fs=FS, nperseg=720)
    share[k] = float(p[f <= FC].sum() / p.sum())

out, cutoffs = [], np.arange(5, 151, 1.0)
for rec, c in ref.items():
    for k, v in noise.items():
        for snr in (24, 18, 12, 6, 0, -6):
            x, g = mix(c, v, snr)
            before, after = rmse(x, c), rmse(filt(x, FC), c)
            errs = [rmse(filt(x, fc), c) for fc in cutoffs]
            i = int(np.argmin(errs))
            out.append(dict(record=rec, noise=k, snr_db=snr, gain=g, rmse_before_mv=before, rmse_after_mv=after,
                            change_pct=100 * (after - before) / before, best_cutoff_hz=float(cutoffs[i]), best_rmse_mv=float(errs[i])))

res = dict(filter=dict(family='butterworth', order=ORDER, cutoff_hz=FC, fs_hz=FS, applied='forward and backward (zero-phase)'),
           scored_samples=[TRIM, len(rows) - TRIM], noise_power_share_below_cutoff=share, cases=out)
json.dump(res, open(ROOT / 'verification' / 'ecg_summary.json', 'w'), indent=1)
with open(ROOT / 'verification' / 'ecg_summary.csv', 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=list(out[0])); w.writeheader(); w.writerows(out)
for r in out:
    if r['snr_db'] == 6: print(r['record'], r['noise'], f"{r['rmse_before_mv']:.3f} -> {r['rmse_after_mv']:.3f} mV ({r['change_pct']:+.0f}%), best {r['best_cutoff_hz']:.0f} Hz {r['best_rmse_mv']:.3f}")
print('noise power below 31.5 Hz:', {k: round(v, 3) for k, v in share.items()})
