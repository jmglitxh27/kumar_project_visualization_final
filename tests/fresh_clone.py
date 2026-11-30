#!/usr/bin/env python3
"""fresh_clone.py - the fresh-clone check of proposal Sections 4.7 and 5.3, as far as it can run without internet.

Clones the repository into an empty temporary folder, checks that the committed bundle is complete, serves the clone
with a local static server and opens it in a clean browser profile, then reruns the preparation script inside the
clone (from the raw records, since --download needs internet) and compares what it writes with the committed files.
    python3 tests/fresh_clone.py [repository URL or path]     (default: the GitHub repository)
Environment: RAW_RECORDS (folder with the WFDB records), DUCKDB_CLI, PYTHONPATH as for prepare_data.py.
"""
import filecmp, json, os, pathlib, shutil, subprocess, sys, tempfile, threading, time
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
SRC = sys.argv[1] if len(sys.argv) > 1 else 'https://github.com/jmglitxh27/kumar_project_visualization_final.git'
RAW = os.environ.get('RAW_RECORDS', str(HERE.parent / 'data-prep' / 'raw'))
steps = []
def step(what, ok, note=''): steps.append({'what': what, 'passed': None if ok is None else bool(ok), 'note': note}); print(('NOT RUN ' if ok is None else 'PASS ' if ok else 'FAIL ') + what + (' | ' + note if note else ''))

tmp = pathlib.Path(tempfile.mkdtemp(prefix='n2s-fresh-')); dst = tmp / 'clone'
r = subprocess.run(['git', 'clone', '--depth', '1', SRC, str(dst)], capture_output=True, text=True)
step(f'git clone into an empty folder ({SRC})', r.returncode == 0, r.stderr.strip().splitlines()[-1] if r.returncode else '')
need = ['index.html', 'vendor/plotly-3.1.2.min.js', 'data/bundle.js', 'data/design_map.csv', 'data/ecg_excerpts.csv', 'data/manifest.json', 'data-prep/prepare_data.py', 'data-prep/requirements.txt', 'README.md']
missing = [f for f in need if not (dst / f).exists()]
step('the clone has the page, the vendored Plotly, the data bundle, the preparation script and the pinned requirements', not missing, f'missing {missing}' if missing else '')
step('raw PhysioNet records and the 20 MB per-seed runs are not committed', not (dst / 'data-prep' / 'raw').exists() and not (dst / 'data' / 'ensemble_runs.csv').exists())

httpd = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(dst)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(f'http://127.0.0.1:{httpd.server_port}/'); pg.wait_for_function('() => window.__n2s && window.__n2s.ready', timeout=20000); pg.wait_for_timeout(1500)
    info = pg.evaluate("() => ({heads: [...document.querySelectorAll('.view h3')].map(h => h.textContent), worker: window.__n2s.model.worker.mode, panel: document.getElementById('datapanel').textContent})")
    step('served by a local static server and opened in a clean browser profile: nine views drawn, Web Worker running, CSV files fetched, no errors',
         len(info['heads']) == 9 and info['worker'] == 'Web Worker' and 'fetched the CSV files' in info['panel'] and not errs, '; '.join(errs[:2]))
    pg.evaluate("() => window.N2S.setMode('observation')"); pg.wait_for_timeout(1200)
    step('observation mode works in the clone (the committed ECG excerpt)', pg.evaluate("() => window.__n2s.store.get().mode") == 'observation' and 'distance to the reference' in pg.locator('#v8-met').inner_text() and not errs)
    b.close()
httpd.shutdown()

if pathlib.Path(RAW).exists():
    shutil.copytree(RAW, dst / 'data-prep' / 'raw')
    keep = {f: (dst / 'data' / f).read_bytes() for f in os.listdir(dst / 'data')}
    env = dict(os.environ)
    t0 = time.time(); r = subprocess.run([sys.executable, 'data-prep/prepare_data.py'], cwd=dst, capture_output=True, text=True, env=env)
    step(f'prepare_data.py runs in the clone from the raw records ({time.time() - t0:.0f} s)', r.returncode == 0, r.stderr.strip().splitlines()[-1] if r.returncode else '')
    import csv, io
    def prov(b):   # provenance without the columns that record when and from which commit it was written
        rows = list(csv.DictReader(io.StringIO(b.decode())))
        return [{k: v for k, v in r.items() if k not in ('created_utc', 'git_hash')} for r in rows]
    same, diff = [], []
    for f, old in keep.items():
        new = (dst / 'data' / f).read_bytes()
        if f == 'bundle.js': continue                      # the CSV files below, wrapped; it carries provenance too
        ok = prov(old) == prov(new) if f == 'provenance.csv' else old == new
        (same if ok else diff).append(f)
    step('the files it writes are identical to the committed ones (provenance apart from its time and commit columns)', not diff, f"identical: {', '.join(sorted(same))}" + (f'; different: {diff}' if diff else ''))
else:
    step('rerun of prepare_data.py', False, f'no raw records at {RAW}')
step('pip install -r data-prep/requirements.txt and prepare_data.py --download', None, 'they need internet, which this workspace does not have')
json.dump({'generated': time.strftime('%Y-%m-%dT%H:%M:%S'), 'source': SRC, 'steps': steps}, open(HERE / 'fresh_clone.json', 'w'), indent=1)
shutil.rmtree(tmp, ignore_errors=True)
print(f"{sum(1 for s in steps if s['passed'])} passed, {sum(1 for s in steps if s['passed'] is None)} not run, {sum(1 for s in steps if s['passed'] is False)} failed")
