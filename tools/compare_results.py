#!/usr/bin/env python3
"""compare_results.py - the final comparison of proposal Section 4.7: the numbers the browser test read off the page
(tests/results.json, page_values) against the same quantities recomputed with NumPy/SciPy (verification/results.json,
reference_values). Each tolerance is half the last digit the page prints. Writes verification/comparison.json.
    python3 tools/compare_results.py
"""
import json, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
V = json.load(open(ROOT / 'verification' / 'results.json'))
T = json.load(open(ROOT / 'tests' / 'results.json'))
ref, page = V['reference_values'], T['page_values']
SPEC = {  # key: (what, decimals the page prints)
    'gain_db_440': ('applied gain at 440 Hz, dB (view 5)', 1), 'gain_db_1200': ('applied gain at 1,200 Hz, dB (view 5)', 1),
    'pulse_delay_ms': ('pulse delay, ms (view 7)', 2), 'expected_rmse_default': ('expected error at the default, formula (view 9)', 4),
    'rmse_before_median': ('median average error before filtering, 30 runs (view 8)', 3), 'rmse_after_median': ('median average error after filtering, 30 runs (view 8)', 4),
    'pole_radius_max': ('largest pole radius, order 4 (view 6)', 2), 'snr_in_db_default': ('wanted tone above the rest, dB (view 1)', 1)}
rows, ok = [], True
for k, (what, d) in SPEC.items():
    tol = 0.5 * 10 ** -d + 1e-12; diff = abs(page[k] - ref[k]); good = diff <= tol; ok &= good
    rows.append(dict(key=k, what=what, page=page[k], reference=ref[k], tolerance=tol, difference=diff, passed=good))
    print(('PASS ' if good else 'FAIL ') + f'{what}: page {page[k]} vs SciPy {ref[k]:.6g} (|diff| {diff:.2g}, tolerance {tol:.2g})')
summary = dict(total=len(rows), passed=sum(r['passed'] for r in rows), verification_checks=V['summary'], browser_checks=T['summary'])
json.dump(dict(summary=summary, rows=rows), open(ROOT / 'verification' / 'comparison.json', 'w'), indent=1)
print(f"{summary['passed']}/{summary['total']} page values agree with SciPy; verification {V['summary']['passed']}/{V['summary']['total']}; browser {T['summary']['passed']}/{T['summary']['total']}")
sys.exit(0 if ok else 1)
