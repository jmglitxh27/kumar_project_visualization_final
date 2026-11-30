#!/usr/bin/env python3
"""report_data.py - small data files for the plots and tables of the final report (report/), from committed results.
Writes report/figs/data/map_slices.csv (expected error and Monte Carlo median/IQR against cutoff at three gaps) and
report/figs/data/map_agreement.json (formula against the 30-run Monte Carlo median over every cell of design_map.csv)."""
import csv, json, pathlib
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'report' / 'figs' / 'data'; OUT.mkdir(parents=True, exist_ok=True)
rows = list(csv.DictReader(open(ROOT / 'data' / 'design_map.csv')))
cut = np.array([float(r['cutoff_hz']) for r in rows]); gap = np.array([float(r['gap_hz']) for r in rows])
ex = np.array([float(r['rmse_expected']) for r in rows]); mc = np.array([float(r['rmse_mc_median']) for r in rows])
q1 = np.array([float(r['rmse_mc_q1']) for r in rows]); q3 = np.array([float(r['rmse_mc_q3']) for r in rows])
rel = 100 * (ex - mc) / mc
inside = (rel.__abs__() <= 1.0)
w = int(np.argmax(np.abs(rel)))
agree = dict(cells=len(rows), within_1pct=int(inside.sum()), share_within_1pct=float(inside.mean()),
             median_abs_pct=float(np.median(np.abs(rel))), p95_abs_pct=float(np.percentile(np.abs(rel), 95)),
             max_abs_pct=float(np.abs(rel).max()), share_formula_inside_mc_iqr=float(((ex >= q1) & (ex <= q3)).mean()),
             outside_1pct_formula_inside_iqr=int((((ex >= q1) & (ex <= q3)) & ~inside).sum()), outside_1pct_cutoffs_hz=[float(c) for c in sorted(set(cut[~inside]))],
             outside_1pct_gap_range_hz=[float(gap[~inside].min()), float(gap[~inside].max())], worst_cell=dict(cutoff_hz=float(cut[w]), gap_hz=float(gap[w]), expected=float(ex[w]), mc_median=float(mc[w])),
             cells_outside_1pct=[dict(cutoff_hz=float(cut[i]), gap_hz=float(gap[i]), pct=float(rel[i])) for i in np.where(~inside)[0][:40]])
json.dump(agree, open(OUT / 'map_agreement.json', 'w'), indent=1)
with open(OUT / 'map_slices.csv', 'w', newline='') as fh:
    wr = csv.writer(fh); wr.writerow(['cutoff_hz'] + [f'{k}_{g}' for g in (100, 300, 760) for k in ('ex', 'mc', 'q1', 'q3')])
    for c in sorted(set(cut)):
        line = [int(c)]
        for g in (100, 300, 760):
            i = np.where((cut == c) & (gap == g))[0][0]; line += [round(ex[i], 5), round(mc[i], 5), round(q1[i], 5), round(q3[i], 5)]
        wr.writerow(line)
print({k: v for k, v in agree.items() if k != 'cells_outside_1pct'})
print(len(agree['cells_outside_1pct']), agree['cells_outside_1pct'][:10])
