#!/usr/bin/env python3
"""prepare_data.py - one script from raw records to the files the page loads (proposal Sections 4.4 and 4.7).

    python data-prep/prepare_data.py                 # reads PhysioNet records from data-prep/raw/ (WFDB format)
    python data-prep/prepare_data.py --download      # first downloads them from PhysioNet with wfdb (needs internet)

Writes, in data/:
  trace_simulation.csv, trace_observation.csv   the default record of each mode (schema "trace", one row per sample)
  ensemble_runs.csv                             one row per seed and design point (map grid and ECG runs; not committed, large)
  design_map.csv                                aggregated with DuckDB SQL (aggregate.sql): one row per map cell
  filter_response.csv                           one row per frequency bin, for the default designs
  ecg_excerpts.csv                              the 10 s excerpts the page mixes itself (committed, with attribution)
  provenance.csv                                one row per bundle, with seeds, records, git hash and script version
  nc5.json                                      check NC5: the mixer against the target SNR and against record 118e06
  bundle.js                                     the same CSV text wrapped for pages opened straight from disk
Raw PhysioNet records are not committed (data-prep/raw/ is ignored by git).
"""
import argparse, csv, datetime, io, json, os, shutil, subprocess, sys
import numpy as np
from scipy import signal

SCRIPT_VERSION = '1.0.0'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'data')
RAW = os.path.join(HERE, 'raw')

# ---------------------------------------------------------------- simulation model (Project 1, extended)
FS, N, FT, AT, FI, AI, SIG, TRIM = 8000, 8192, 440.0, 1.0, 1200.0, 0.6, 0.25, 512
SEED, SEEDS = 2026, list(range(3000, 3030))
GAPS = np.arange(0, 1001, 10)            # view 9 x-axis (Hz above the 440 Hz target)
CUTOFFS = np.arange(100, 2001, 20)       # view 9 y-axis (Hz)
MAP_ORDER = 4

# ---------------------------------------------------------------- observation mode (MIT-BIH, PhysioNet)
ECG_FS, EXCERPT_S, ECG_TRIM = 360, (330.0, 340.0), 360   # 10 s excerpt inside the first noisy segment of 118e06; 1 s edges
RECORDS, NOISES, SNRS = ['118', '119'], ['bw', 'em', 'ma'], [24, 18, 12, 6, 0, -6]
ECG_CUTOFFS = np.arange(5, 151, 5)
ECG_DEFAULT = dict(record='118', noise='em', snr=6, fc=700 * ECG_FS / FS, order=4)   # same filter shape as the simulation default


def mulberry32_normals(seed, n):
    """The page's noise generator (mulberry32 + Box-Muller, both outputs used), reproduced exactly."""
    a = seed & 0xFFFFFFFF
    out = np.empty(n)
    def rnd():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0
    for i in range(0, n, 2):
        u1 = max(rnd(), 1e-12); u2 = rnd()
        r, th = np.sqrt(-2.0 * np.log(u1)), 2.0 * np.pi * u2
        out[i] = r * np.cos(th)
        if i + 1 < n: out[i + 1] = r * np.sin(th)
    return out


def applied_gain(f, fc, order, fs):
    K = np.tan(np.pi * fc / fs)
    return 1.0 / (1.0 + (np.tan(np.pi * np.asarray(f) / fs) / K) ** (2 * order))


def expected_rmse(fc, fi, order=4, sigma=SIG, ft=FT, fs=FS, n=N, trim=TRIM):
    """Closed form (same as js/dsp.js expectedRMSE): tone error summed over the exact window plus filtered noise power."""
    m = np.arange(trim, n - trim)
    wt, wi = 2 * np.pi * ft / fs, 2 * np.pi * fi / fs
    e = (applied_gain(ft, fc, order, fs) - 1) * AT * np.sin(wt * m) + applied_gain(fi, fc, order, fs) * AI * np.sin(wi * m)
    w = np.linspace(0, np.pi, 4097)
    g2 = applied_gain(w * fs / (2 * np.pi), fc, order, fs) ** 2
    eta = (w[1] - w[0]) / 3 * (g2[0] + g2[-1] + 4 * g2[1:-1:2].sum() + 2 * g2[2:-1:2].sum()) / np.pi
    return float(np.sqrt(np.mean(e ** 2) + sigma ** 2 * eta))


def git_hash():
    try:
        return subprocess.run(['git', '-C', ROOT, 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return 'uncommitted'


def write_csv(name, header, rows):
    path = os.path.join(OUT, name)
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, lineterminator='\n'); w.writerow(header); w.writerows(rows)
    return path


def fmt(v, d=8):
    if v is None or (isinstance(v, float) and not np.isfinite(v)): return ''
    if isinstance(v, (bool, np.bool_)): return 'true' if v else 'false'
    if isinstance(v, (int, np.integer)): return str(int(v))
    return f'{v:.{d}g}'


# ---------------------------------------------------------------- simulation
def simulation():
    t = np.arange(N) / FS
    s = AT * np.sin(2 * np.pi * FT * t)
    i_def = AI * np.sin(2 * np.pi * FI * t)
    mid = slice(TRIM, N - TRIM)
    n_def = SIG * mulberry32_normals(SEED, N)
    sos = signal.butter(4, 700, fs=FS, output='sos')
    x = s + i_def + n_def
    y = signal.sosfiltfilt(sos, x)
    used = np.zeros(N, bool); used[mid] = True
    write_csv('trace_simulation.csv', ['index', 't_s', 'reference', 'interference', 'noise', 'observed', 'filtered', 'used_in_metrics'],
              [[k, fmt(t[k], 10), fmt(s[k], 12), fmt(i_def[k], 12), fmt(n_def[k], 12), fmt(x[k], 12), fmt(y[k], 12), fmt(bool(used[k]))] for k in range(N)])

    # ensemble over the map grid: the filter is linear, so F(s + i + n) = F(s) + F(i) + F(n)
    W = np.stack([mulberry32_normals(sd, N) for sd in SEEDS])          # unit noise, 30 x N
    rows = []
    Ps = np.mean(s[mid] ** 2)
    for fc in CUTOFFS:
        sos = signal.butter(MAP_ORDER, fc, fs=FS, output='sos')
        Fs = signal.sosfiltfilt(sos, s)
        Fw = signal.sosfiltfilt(sos, W, axis=1)[:, mid] * SIG
        nW = W[:, mid] * SIG
        for gap in GAPS:
            i = AI * np.sin(2 * np.pi * (FT + gap) * t)
            Fi = signal.sosfiltfilt(sos, i)
            e_after = (Fs + Fi - s)[mid][None, :] + Fw           # 30 x M
            e_before = i[mid][None, :] + nW
            ra = np.sqrt(np.mean(e_after ** 2, axis=1)); rb = np.sqrt(np.mean(e_before ** 2, axis=1))
            for k, sd in enumerate(SEEDS):
                rows.append(['simulation', sd, int(fc), MAP_ORDER, int(gap), fmt(10 * np.log10(Ps / rb[k] ** 2), 6),
                             fmt(rb[k], 10), fmt(ra[k], 10), fmt(10 * np.log10(Ps / ra[k] ** 2), 6), '', ''])
    expected = [[int(fc), int(g), fmt(expected_rmse(fc, FT + g), 10)] for fc in CUTOFFS for g in GAPS]
    write_csv('_expected.csv', ['cutoff_hz', 'gap_hz', 'rmse_expected'], expected)
    return rows


# ---------------------------------------------------------------- observation (ECG)
def read_records(download):
    import wfdb
    if download:
        os.makedirs(RAW, exist_ok=True)
        wfdb.dl_database('mitdb', RAW, records=RECORDS)
        wfdb.dl_database('nstdb', RAW, records=NOISES + ['118e06'])
    s0, s1 = int(EXCERPT_S[0] * ECG_FS), int(EXCERPT_S[1] * ECG_FS)
    out, report = {}, []
    for name in RECORDS + NOISES + ['118e06']:
        path = os.path.join(RAW, name)
        if not os.path.exists(path + '.hea'):
            report.append(f'{name}: missing'); continue
        hdr = wfdb.rdheader(path)
        first = getattr(hdr, 'first_sample', 0) or 0       # local excerpt records carry their start in the header comments
        for c in (hdr.comments or []):
            if c.startswith('first_sample='): first = int(c.split('=')[1])
        rec = wfdb.rdrecord(path, sampfrom=s0 - first, sampto=s1 - first, channels=[0])
        sig = rec.p_signal[:, 0].astype(float)
        out[name] = dict(fs=rec.fs, n=len(sig), sig=sig, units=rec.units[0], name=rec.sig_name[0])
    return out, report


def observation(download):
    recs, missing = read_records(download)
    if len([k for k in RECORDS + NOISES if k in recs]) < len(RECORDS + NOISES):
        print('observation mode skipped: records missing:', missing); return None
    # loader rules (proposal Section 4.4): same sampling rate and length; drop excerpts with NaN or infinite values
    dropped, used = [], {}
    for k, r in recs.items():
        if r['fs'] != ECG_FS or r['n'] != recs['118']['n']: raise SystemExit(f'record {k}: sampling rate or length differs; refused')
        if not np.all(np.isfinite(r['sig'])): dropped.append(k); continue
        used[k] = r['sig']
    n = len(used['118']); t = np.arange(n) / ECG_FS
    cols = ['index', 't_s'] + [f'rec_{k}_mv' for k in RECORDS] + [f'noise_{k}_mv' for k in NOISES] + (['nst_118e06_mv'] if '118e06' in used else [])
    keys = RECORDS + NOISES + (['118e06'] if '118e06' in used else [])
    write_csv('ecg_excerpts.csv', cols, [[k, fmt(t[k] + EXCERPT_S[0], 8)] + [fmt(used[r][k], 8) for r in keys] for k in range(n)])

    def mix(c, v, snr):
        v = v - v.mean()
        g = np.sqrt(np.mean((c - c.mean()) ** 2) / (np.mean(v ** 2) * 10 ** (snr / 10)))
        return c + g * v, g

    rows, nc5 = [], {'cases': []}
    mid = slice(ECG_TRIM, n - ECG_TRIM)
    for r in RECORDS:
        c = used[r]
        for nz in NOISES:
            v = used[nz]
            for snr in SNRS:
                x, g = mix(c, v, snr)
                noise = x - c
                measured = 10 * np.log10(np.mean((c - c.mean()) ** 2) / np.mean((noise - noise.mean()) ** 2))
                nc5['cases'].append(dict(record=r, noise=nz, target_db=snr, measured_db=float(measured), error_db=float(measured - snr), gain=float(g)))
                Pc = np.mean((c[mid] - c[mid].mean()) ** 2)
                rb = float(np.sqrt(np.mean((x[mid] - c[mid]) ** 2)))
                for fc in ECG_CUTOFFS:
                    y = signal.sosfiltfilt(signal.butter(4, fc, fs=ECG_FS, output='sos'), x)
                    ra = float(np.sqrt(np.mean((y[mid] - c[mid]) ** 2)))
                    rows.append(['observation', '', int(fc), 4, '', snr, fmt(rb, 10), fmt(ra, 10), fmt(10 * np.log10(Pc / ra ** 2), 6), r, nz])
    nc5['max_snr_error_db'] = max(abs(c['error_db']) for c in nc5['cases'])
    nc5['snr_within_0_1_db'] = nc5['max_snr_error_db'] <= 0.1
    if '118e06' in used:
        x, g = mix(used['118'], used['em'], 6)
        pub = used['118e06']
        d = pub - x
        offset = float(np.median(d))
        # least-squares gain nst actually used: (pub - c - offset) = g_nst * (v - mean v)
        v = used['em'] - used['em'].mean(); c = used['118']
        A = np.stack([v, np.ones_like(v)], 1); coef, *_ = np.linalg.lstsq(A, pub - c, rcond=None); res = pub - c - A @ coef
        nc5['vs_118e06'] = dict(excerpt_s=list(EXCERPT_S), constant_offset_mv=offset, max_abs_difference_uv=float(np.max(np.abs(d - offset)) * 1000),
                               rms_difference_uv=float(np.sqrt(np.mean((d - offset) ** 2)) * 1000), quantization_step_uv=5.0,
                               mixer_gain=float(g), nst_gain_least_squares=float(coef[0]), nst_fit_residual_rms_uv=float(np.sqrt(np.mean(res ** 2)) * 1000),
                               nst_fit_residual_max_uv=float(np.max(np.abs(res)) * 1000), nst_gain_ratio_db=float(20 * np.log10(coef[0] / g)))
        nc5['verdict'] = 'reproduces' if nc5['vs_118e06']['max_abs_difference_uv'] <= 5.0 else 'approximates'
    nc5['dropped_excerpts'] = dropped
    # settling: the zero-phase impulse response of the slowest design must fit inside the 1 s edge trim
    worst = []
    for order in (4, 8):
        h = signal.sosfiltfilt(signal.butter(order, 5, fs=ECG_FS, output='sos'), np.eye(1, 2001, 1000)[0])
        idx = np.where(np.abs(h) > 1e-3 * np.abs(h).max())[0]
        worst.append(dict(order=order, cutoff_hz=5, half_length_s=float(max(1000 - idx[0], idx[-1] - 1000) / ECG_FS)))
    nc5['settling'] = dict(trim_s=ECG_TRIM / ECG_FS, slowest=worst)
    json.dump(nc5, open(os.path.join(OUT, 'nc5.json'), 'w'), indent=1)

    # default observation trace
    d = ECG_DEFAULT
    x, g = mix(used[d['record']], used[d['noise']], d['snr'])
    y = signal.sosfiltfilt(signal.butter(d['order'], d['fc'], fs=ECG_FS, output='sos'), x)
    used_m = np.zeros(n, bool); used_m[mid] = True
    c = used[d['record']]
    write_csv('trace_observation.csv', ['index', 't_s', 'reference', 'interference', 'noise', 'observed', 'filtered', 'used_in_metrics'],
              [[k, fmt(t[k] + EXCERPT_S[0], 10), fmt(c[k], 10), '', fmt(x[k] - c[k], 10), fmt(x[k], 10), fmt(y[k], 10), fmt(bool(used_m[k]))] for k in range(n)])
    return dict(rows=rows, n=n, dropped=dropped, nc5=nc5)


# ---------------------------------------------------------------- DuckDB aggregation
def aggregate():
    sql = open(os.path.join(HERE, 'aggregate.sql')).read()
    runs, exp, out = (os.path.join(OUT, f) for f in ('ensemble_runs.csv', '_expected.csv', 'design_map.csv'))
    sql = sql.replace('{runs}', runs.replace('\\', '/')).replace('{expected}', exp.replace('\\', '/')).replace('{out}', out.replace('\\', '/'))
    try:
        import duckdb
        duckdb.sql(sql) if hasattr(duckdb, 'sql') else duckdb.connect().execute(sql)
        engine = 'duckdb ' + duckdb.__version__ + ' (Python)'
    except ImportError:
        cli = os.environ.get('DUCKDB_CLI') or shutil.which('duckdb')
        if not cli: raise SystemExit('DuckDB is needed for the aggregation: pip install -r data-prep/requirements.txt')
        subprocess.run([cli, '-c', sql], check=True)
        engine = subprocess.run([cli, '-version'], capture_output=True, text=True).stdout.strip() + ' (command line)'
    os.remove(exp)
    return engine


def bundle_js():
    files = ['trace_simulation.csv', 'trace_observation.csv', 'design_map.csv', 'filter_response.csv', 'ecg_excerpts.csv', 'provenance.csv']
    payload = {f: open(os.path.join(OUT, f), encoding='utf-8').read() for f in files if os.path.exists(os.path.join(OUT, f))}
    nc5 = os.path.join(OUT, 'nc5.json')
    if os.path.exists(nc5): payload['nc5.json'] = open(nc5, encoding='utf-8').read()
    with open(os.path.join(OUT, 'bundle.js'), 'w', encoding='utf-8') as f:
        f.write('/* Generated by data-prep/prepare_data.py: the CSV files of this folder, unchanged, for pages opened from disk. */\n')
        f.write('window.N2S_BUNDLE = ' + json.dumps({'files': payload}) + ';\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--download', action='store_true', help='download the PhysioNet records with wfdb first (needs internet)')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    print('simulation ...'); sim_rows = simulation()
    print('observation ...'); obs = observation(a.download)
    header = ['mode', 'seed', 'cutoff_hz', 'order', 'gap_hz', 'snr_in_db', 'rmse_before', 'rmse_after', 'snr_out_db', 'record', 'noise_record']
    write_csv('ensemble_runs.csv', header, sim_rows + (obs['rows'] if obs else []))
    print('aggregation (DuckDB SQL) ...'); engine = aggregate()

    fr = []
    for fs, fc, grid in ((FS, 700, np.arange(0, FS / 2 + 1, 10)), (ECG_FS, ECG_DEFAULT['fc'], np.arange(0, ECG_FS / 2 + 0.5, 1))):
        for order in range(1, 9):
            sos = signal.butter(order, fc, fs=fs, output='sos')
            _, h = signal.sosfreqz(sos, worN=grid, fs=fs)
            gd = []
            for f in grid:   # group delay of the causal (one-pass) filter, summed over sections
                tot = 0.0
                for sec in sos:
                    _, g = signal.group_delay((sec[:3], sec[3:]), w=[max(f, 1e-6)], fs=fs); tot += g[0]
                gd.append(tot / fs * 1000)
            for f, hh, d in zip(grid, h, gd):
                fr.append(['butterworth', order, fmt(fc, 6), fmt(f, 6), fmt(20 * np.log10(max(abs(hh) ** 2, 1e-300)), 8), fmt(d, 8), fs])
    write_csv('filter_response.csv', ['family', 'order', 'cutoff_hz', 'freq_hz', 'gain_db', 'group_delay_ms', 'fs_hz'], fr)

    gh, now = git_hash(), datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
    prov = [['simulation', 'model: 440 Hz + 1,200 Hz tones + white noise', '', '', FS, N, gh, SCRIPT_VERSION,
             f'default 2026; ensemble {SEEDS[0]}-{SEEDS[-1]}', 'Project 1 model, extended', '', now, engine]]
    if obs:
        for r in RECORDS:
            for nz in NOISES:
                for snr in SNRS:
                    prov.append(['observation', f'mitdb/{r} MLII, {EXCERPT_S[0]:g}-{EXCERPT_S[1]:g} s', f'nstdb/{nz} noise1', snr, ECG_FS, obs['n'], gh, SCRIPT_VERSION,
                                 '', 'MIT-BIH Arrhythmia Database and MIT-BIH Noise Stress Test Database, PhysioNet',
                                 'Open Data Commons Attribution License v1.0', now, engine])
    write_csv('provenance.csv', ['mode', 'record', 'noise_record', 'snr_db', 'fs_hz', 'n_samples', 'git_hash', 'script_version',
                                 'seeds', 'source', 'license', 'created_utc', 'aggregation'], prov)
    json.dump({'files': sorted(f for f in os.listdir(OUT) if f.endswith(('.csv', '.json')) and f not in ('manifest.json', 'ensemble_runs.csv'))}, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    bundle_js()
    print('done:', ', '.join(sorted(f for f in os.listdir(OUT))))


if __name__ == '__main__':
    main()
