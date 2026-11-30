#!/usr/bin/env python3
"""Writes README.md. Every number in the result tables is copied from verification/results.json,
tests/results.json, verification/comparison.json and tests/fresh_clone.json, never typed by hand.
    python3 tools/make_readme.py
"""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
V = json.load(open(ROOT / 'verification/results.json'))
T = json.load(open(ROOT / 'tests/results.json'))
C = json.load(open(ROOT / 'verification/comparison.json'))
F = json.load(open(ROOT / 'tests/fresh_clone.json')) if (ROOT / 'tests/fresh_clone.json').exists() else None
N5 = json.load(open(ROOT / 'data/nc5.json')) if (ROOT / 'data/nc5.json').exists() else None
R = V['reference_values']

NAMES = {
 'NC1': 'Closed-form expected error against the median of 60 seeded runs (8 pilot cases + 5x5 grid), in %',
 'NC2': 'Hann FFT amplitude against NumPy (4 parameter sets)',
 'NC3': 'Spectrogram against scipy.signal.spectrogram (windows 64, 256, 1,024; frame times)',
 'NC4': 'Butterworth sosfiltfilt output, poles, group delay, gain and impulse responses against SciPy (24 designs)',
 'NC5': 'ECG mixer: SNR in 36 cases, page against NumPy, Welch band, filtered record; 118e06 difference reported',
 'BC1': 'Cutoffs 100 Hz and 3,960 Hz: everything finite, poles inside the unit circle',
 'BC2': 'Orders 1 and 8 work; order 9, order 0 and a cutoff at Nyquist are refused',
 'BC3': 'σ = 0: error after filtering equals the deterministic error; nothing infinite',
 'BC4': 'Gap 0, interferer at the cutoff, both: formula against Monte Carlo, in %',
 'P1': 'Project 1 reproduction: the sample row at index 512, RMSE and SNR printed in Project 1',
 'QUOTE': 'Numbers quoted in the proposal, recomputed (incl. the 0.62 ms pulse delay)',
 'MC-CELL': 'Monte Carlo of a map cell: the Web Worker code against SciPy, same seeds',
 'BUNDLE': 'Data bundle written by the preparation script, recomputed independently',
 'PULSE': 'View 7 pulse through the one-pass filter against scipy.signal.sosfilt',
 'SPEED-core': 'Core recompute time per control change, ms (target: whole page under 100 ms)',
}

def share(c):
    if c['measured'] is None or not c['tolerance'] or c['what'].startswith('all poles inside'): return None
    return c['measured'] / c['tolerance']
groups = {}
for c in V['checks']: groups.setdefault(c['id'], []).append(c)
vrows = []
for k in ['NC1', 'NC2', 'NC3', 'NC4', 'NC5', 'BC1', 'BC2', 'BC3', 'BC4', 'P1', 'QUOTE', 'MC-CELL', 'BUNDLE', 'PULSE', 'SPEED-core']:
    if k not in groups: continue
    cs = groups[k]; sh = [x for x in (share(c) for c in cs) if x is not None]
    vrows.append(f"| {k} | {NAMES[k]} | {len(cs)} | {f'{100 * max(sh):.1f}%' if sh else 'pass/fail'} | {'pass' if all(c['passed'] for c in cs) else 'FAIL'} |")
trows = '\n'.join(f"| {c['id']} | {c['what'].replace('|', '/')} | {'pass' if c['passed'] else 'FAIL'} |" for c in T['checks'])
crows = '\n'.join(f"| {r['what']} | {r['page']} | {r['reference']:.6g} | {r['tolerance']:.2g} | {'pass' if r['passed'] else 'FAIL'} |" for r in C['rows'])
nc5 = ''
if N5:
    v = N5['vs_118e06']
    nc5 = (f"The page builds the observation mixtures itself (x = c + g (v - mean v)). In all {len(N5['cases'])} cases the measured SNR equals the target "
           f"(largest error {N5['max_snr_error_db']:.1e} dB). Against the published record 118e06 (118 + em at \"6 dB\", seconds {v['excerpt_s'][0]:g} to {v['excerpt_s'][1]:g}) "
           f"the largest difference is {v['max_abs_difference_uv']:.0f} µV, far above one quantization step (5 µV), so the page says **\"{N5['verdict']}\"**, as NC5 requires. "
           f"The reason is the noise level, not the mixing: 118e06 equals 118 + {v['nst_gain_least_squares']:.4f} x em within {v['nst_fit_residual_rms_uv']:.1f} µV RMS "
           f"(largest {v['nst_fit_residual_max_uv']:.1f} µV), while the proposal's formula gives a gain of {v['mixer_gain']:.4f} for 6 dB: the database's own mixing program "
           f"defines the noise level differently ({v['nst_gain_ratio_db']:.1f} dB more noise).")
fresh = ''
if F:
    fresh = f"`tests/fresh_clone.py`, run {F['generated'][:10]} on a clone of {F['source']}:\n\n" + '\n'.join(f"- **{'not run' if s['passed'] is None else 'pass' if s['passed'] else 'FAIL'}**: {s['what']}" + (f" ({s['note']})" if s['note'] else '') for s in F['steps'])

md = f"""# From Noise to Signal: why filters work, and when they cannot

Project 2 of Dynamic Scientific Storytelling (solo project by Alejandro Chavez-Mayoral, extending Project 1): nine linked views on one shared state that ask *can we get the wanted tone back out of the noise?*, built as the proposal describes, with a simulation mode (the Project 1 model, extended) and an observation mode (real heartbeat recordings from PhysioNet with real noise).

**Results in one line:** {V['summary']['passed']} of {V['summary']['total']} numerical checks against NumPy/SciPy pass; {T['summary']['passed']} of {T['summary']['total']} browser checks pass; {C['summary']['passed']} of {C['summary']['total']} numbers read off the page agree with SciPy to the digits shown. No person has used the page yet (see "Not done").

## Run it

The steps of the proposal (Section 4.7), in order:

```
git clone https://github.com/jmglitxh27/kumar_project_visualization_final.git
cd kumar_project_visualization_final
python3 -m venv .venv && . .venv/bin/activate          # Windows: .venv\\Scripts\\activate
pip install -r data-prep/requirements.txt             # numpy, scipy, pandas, wfdb, duckdb (pinned)
python data-prep/prepare_data.py --download            # downloads the PhysioNet records with wfdb, writes data/
python -m http.server 8000                             # a local static server
# open http://localhost:8000/
```

The data bundle in `data/` is committed, so the page also runs without the first four steps: serve the folder, or open `index.html` straight from disk (it then reads `data/bundle.js`, the same CSV text). After loading, the page makes no network request.

Hosted copy: the page is a static site, deployed on Vercel from this repository. `vercel.json` selects no framework and no install step; its build step only copies the page (`index.html`, `css/`, `js/`, `vendor/`, `data/`) into `public/`, which Vercel serves. `.vercelignore` leaves the Python preparation and check code out of the upload. GitHub Pages (branch `main`, folder `/`) works the same way. The release that matches this README is tag `v1.0.0`.

Final report (LaTeX, IEEE format, Overleaf-ready): `report/main.tex` with its figures in `report/figs/`; `tools/report_data.py` and `tools/ecg_summary.py` write the extra numbers it quotes.

## The nine views

Each view has a headline that states the takeaway, a "Look for" line, an illustrated picture that explains the idea in everyday terms, the chart the proposal specifies with lettered callouts, a "How to read this" strip, a live readout, a one-sentence text summary, a data table, CSV download, and its fidelity statement and parameter-mapping audit. Colours: blue the wanted tone, orange the unwanted tone, grey the noise, navy what the sensor records, green the result after filtering, magenta the filter.

| # | Step | View (headline) | Chart | Picture above it | You can |
|---|---|---|---|---|---|
| 1 | What you start with | Record explorer: *The wanted tone is buried in noise.* | Plotly: whole record + zoomed window against the true tone | three sources feeding one sensor | switch mode (a), drag a window (b), noise-level slider |
| 2 | | Waves add: *A recording is three waves added up.* | SVG: four lanes with + and =, scrolling | tip-to-tail addition on a number line at the cursor | Play/Step, move the cursor |
| 3 | | Spectrum with ensemble band: *In pitch view, the tones are spikes.* | Plotly: median + 10-90% band over 30 runs (Welch segments, hatched, in observation) | a prism that splits the recording into pitches | drag a band, read linear amplitude on hover |
| 4 | How the filter works | Spectrogram: *The unwanted tone slides down in pitch.* | Plotly heat map (cividis, -45 to 0 dB), true paths dashed, Δf bar | the time × pitch box of each reading | window length 64-1,024, drifting tone on/off |
| 5 | | Filter response: *The filter is a gate on pitch.* | SVG: spectrum / share that gets through (% or dB) / delay on one pitch axis | the sieve: tones fall through the gate (animated) | drag the cutoff line, arrow keys |
| 6 | | Pole-zero plane: *Inside the circle, the filter is stable.* | SVG: poles glide, zeros at -1, ghost (order 8, then your previous setting) | each × as a bell that rings longer near the edge | hover or Tab to a pole (its angle shows in view 5) |
| 7 | What it costs, and when it fails | Delay and ringing: *One pass runs late; two passes do not.* | SVG: impulse responses with the "before the kick" region, a pulse through both filters (animated) | what a live monitor can and cannot see | pulse width, causal / zero-phase / both |
| 8 | | Reconstruction: *After filtering, error drops about 5x.* (the headline follows the numbers) | Plotly: truth, recorded, filtered over the window; error strip with the median-error band | the average error as a count of squares; the 30 runs as dots | layers, before/after compare, shared cursor |
| 9 | | Failure map: *The cutoff must sit between the tones.* | Plotly: expected error over gap × cutoff (order 4), contours 0.1/0.3/0.5, guide lines, pilot squares, current diamond | a pitch ruler that says where your cutoff sits | click a cell (or arrows + Enter): sets cutoff and gap everywhere and runs a 30-run Monte Carlo check in the Web Worker |

Global controls: Play, Pause, Step, Reset (Space, arrow keys, R); filter family (Butterworth; Chebyshev and elliptic are listed as not in this release), cutoff, order, noise level, gap of the unwanted tone, Reduce motion. Animations start paused. `index.html#glance-1`, `#glance-5` and `#glance-9` show one view for ten seconds for the first-glance check (`docs/evaluation/`).

## How the views are linked

`js/store.js` holds one state object; `DEPS` in that file is the coordination table of Section 4.5. Views never talk to each other: a view reads the state, draws, and sends an action. The ensemble (30 noise runs) and the Monte Carlo check run in a Web Worker (`js/worker.js`, started from a Blob so it also works from disk); their results arrive as new state versions that redraw only the views that use them. `tests/browser_tests.py` checks each row of the table with real mouse and keyboard input: the listed views re-render, every other view's DOM stays byte-identical.

Two readings of the table, both tested: the view where an action starts redraws itself (view 1 for a window brush, view 3 for a band brush, view 6 shows the hovered pole's reading); and **switching the data mode also re-renders view 7**, which the table lists among the views that must not change. The mode switch keeps the same filter (the cutoff keeps its share of the sampling rate: 700 Hz at 8,000 Hz becomes 31.5 Hz at 360 Hz, so the poles in view 6 do not move and view 6 does not change), but view 7's time axis is in milliseconds and one sample lasts 22 times longer at 360 Hz, so its picture must change.

## Data and model

**Simulation.** x[n] = s[n] + i[n] + noise[n] at 8,000 Hz, 8,192 samples: s a 440 Hz sine of amplitude 1, i an unwanted sine of amplitude 0.6 (1,200 Hz by default), white Gaussian noise of spread 0.25. Default trace: seed 2026 (Project 1's generator, mulberry32 + Box-Muller, which reproduces Project 1's printed numbers); ensemble: seeds 3000 to 3029. Butterworth low-pass in second-order sections, applied forward and backward. The first and last 512 samples are not scored (hatched).

**Observation.** Ten seconds (330 to 340 s) of MIT-BIH Arrhythmia Database records 118 and 119, mixed with baseline wander (bw), electrode motion (em) or muscle (ma) noise from the MIT-BIH Noise Stress Test Database at 24, 18, 12, 6, 0 or -6 dB. The "clean" trace is the recorded reference, so errors are "distance to the reference record". The first and last second are not scored; the slowest zero-phase filter (5 Hz, order 8) settles within {N5['settling']['slowest'][1]['half_length_s'] if N5 else 'n/a':.2f} s. Attribution and licence: `data/ATTRIBUTION.md` (ODC-By 1.0).

{nc5}

**Preparation.** `data-prep/prepare_data.py` reads the records with wfdb, builds the mixtures, runs the 30-seed Monte Carlo over all 9,696 map cells and the ECG cutoff sweep (`ensemble_runs.csv`, not committed), aggregates it with the DuckDB SQL in `data-prep/aggregate.sql` into `design_map.csv`, and writes `trace_*.csv`, `filter_response.csv`, `ecg_excerpts.csv`, `provenance.csv` (seeds, records, git hash, script version) and `nc5.json`. The page loads these files.

## Checks that were run

### Numerical checks: `python3 verification/verify.py`

NumPy {V['numpy']}, SciPy {V['scipy']}, Python {V['python']}, Node {V['node']}; run {V['generated'][:10]}. **{V['summary']['passed']} of {V['summary']['total']} pass.** "Worst use of tolerance" is the largest measured value as a share of its own tolerance in the group (100% would be the limit); every check, with its tolerance and measured value, is in `verification/results.json`.

| ID | What | Checks | Worst use of tolerance | Result |
|---|---|---|---|---|
{chr(10).join(vrows)}

The NC5 row about 118e06 is reported, not pass/fail: the check is that the page says "approximates" unless the difference is below 5 µV.

### Browser checks: `python3 tests/browser_tests.py`

{T['browser']}, run {T['generated'][:10]}. **{T['summary']['passed']} of {T['summary']['total']} pass.** Real mouse and keyboard input on the real page; where a check sets state through the page's test hook it says so (R1 to set four things before pressing Reset, BC5e because a band narrower than one spectrum bin cannot be drawn with a mouse). Screenshots: `tests/screenshots/`.

| ID | What | Result |
|---|---|---|
{trows}

### Page against SciPy: `python3 tools/compare_results.py`

The browser test reads these numbers off the page; `verify.py` recomputes them with NumPy/SciPy. Tolerance: half the last digit the page prints.

| Quantity | Page | SciPy | Tolerance | Result |
|---|---|---|---|---|
{crows}

### Fresh clone

{fresh or 'Not run.'}

## Where the build differs from the proposal, and what is not done

**Differences (each one deliberate, and the reason):**
- **Plotly version.** Plotly.js 3.1.2 is vendored in `vendor/`. The proposal says "reused from Project 1"; the Project 1 package was not available here, so its exact version is unknown. Plotly draws views 1, 3, 4, 8 and 9; views 2, 5, 6 and 7 and all pictures are hand-drawn SVG, as the proposal allows for motion.
- **How the ECG records arrived.** The build workspace could not reach physionet.org, so the stored samples of the six excerpts were read from PhysioNet's LightWAVE server in a browser and checked by sum and hash; `prepare_data.py --download` (wfdb) is the normal path but could not be run here. See `data/ATTRIBUTION.md`.
- **DuckDB and wfdb in this workspace.** No package index was reachable, so the aggregation ran with the DuckDB 1.5.6 command-line program built from source, and wfdb 5.8.0 ran from its source; `prepare_data.py` uses the Python packages pinned in `data-prep/requirements.txt` when they are installed.
- **Text against storyboard.** Where Section 4.5's text and Figure 1 disagree, both are kept when possible: view 5 shows "share that gets through" in % (Figure 1) with the gain in dB alongside and a dB switch (text); view 4 uses cividis with a labelled colour bar (text), so "brighter = louder" instead of Figure 1's grey "darker = louder"; view 8 draws the recorded trace in navy (the colour rule) where Figure 6 said grey; view 6's ghost shows order 8 first (Figures 1 and 5) and your previous setting after a change (text); views 3 and 5 span 0 to 3,000 Hz like Figure 1, and view 5 widens to 4,000 Hz when the cutoff goes above 2,800 Hz.
- **Pilot numbers.** The proposal's pilot used NumPy's generator; the app uses Project 1's, as the proposal planned ("these are pilot numbers and the final app will recompute them"). Over the 30 runs at the default the median error is {R['rmse_before_median']:.4f} before and {R['rmse_after_median']:.4f} after, middle half {R['rmse_after_q1']:.4f} to {R['rmse_after_q3']:.4f} (pilot: 0.4931, 0.1004, 0.0997 to 0.1020). View 8's storyboard text "30 noise runs agree: 0.100 to 0.102" therefore reads {R['rmse_after_q1']:.3f} to {R['rmse_after_q3']:.3f} on the page. The formula value 0.1004 is unchanged.
- **Additions.** The illustrated picture in each view (peer feedback F5: images most people can interpret) and the `#glance-N` mode for the first-glance check. The "How to read this" strips use the figures' wording without the sentences that compare with Project 1.

**Not done (only you can do these, or they need a step I could not take here):**
- No participant sessions: tasks T1 to T5 with at least five people, the first-glance check, the feedback form, clarity ratings and the two revision cycles. `docs/evaluation/` has the task sheet, a results template and a change-log template.
- Peer comments F1 to F4 and F6 are still placeholders in your proposal; F5 is the one this build responds to.
- No timed rehearsals and no backup screen recording.
- Tested in Chromium only (headless); Firefox and Safari were not tried.
- The `pip install` and `--download` steps of the fresh-clone path need internet and were not run here (see "Fresh clone").
- The live deployment is set up from your Vercel account (import this repository; `vercel.json` makes it a static site). Put its address in this README and in `report/main.tex` (the `\\site` macro).
- The release tag `v1.0.0` is not on GitHub yet (this workspace may push branches but not tags): Releases, "Draft a new release", choose a tag, type `v1.0.0`, target `main`, Publish.

## Files

```
index.html, css/style.css          page shell and styles
js/dsp.js                          signal processing (pure functions; also builds the Web Worker)
js/worker.js                       the Web Worker: 30-run ensemble and Monte Carlo checks
js/store.js                        the shared state and the coordination table (DEPS)
js/data.js, js/model.js            data bundle loader; cached model and worker client
js/plot.js, js/colormaps.js        drawing helpers, Plotly wrapper, callouts; cividis and YlOrRd
js/views_a.js, _b.js, _c.js        views 1-3, 4-6, 7-9
js/pictures.js                     the illustrated picture of each view
js/app.js                          page assembly, controls, playback, keyboard, data panel, first-glance mode
vendor/                            Plotly.js 3.1.2 (MIT licence)
data/                              the data bundle (CSV + bundle.js + nc5.json + ATTRIBUTION.md)
data-prep/                         prepare_data.py, aggregate.sql (DuckDB), lightwave_to_wfdb.py, requirements.txt
verification/                      verify.py, js_checks.mjs, results.json, comparison.json, ecg_summary.json/.csv
tests/                             browser_tests.py, fresh_clone.py, results.json, fresh_clone.json, screenshots/
tools/                             compare_results.py, make_readme.py, ecg_summary.py, report_data.py
docs/evaluation/                   first-glance and task sheets, results and change-log templates
defaults.json                      the default state Reset must restore
vercel.json, .vercelignore         static deployment on Vercel (copies the page into public/)
report/                            final report: main.tex (IEEEtran, Overleaf), figs/ (screenshots, plot data)
```

## Reproduce the checks

```
python3 verification/verify.py      # numpy, scipy, node
python3 tests/browser_tests.py      # playwright with Chromium
python3 tools/compare_results.py
python3 tests/fresh_clone.py        # clone into a temporary folder and rebuild the data there
python3 tools/make_readme.py        # rewrites this file from the results files
```

## Credits and AI statement

Plotly.js (MIT licence); colour maps cividis and YlOrRd from Matplotlib; ECG data from PhysioNet (see `data/ATTRIBUTION.md`). An AI assistant (Claude, by Anthropic) helped write and review the code and the text. Its numerical work is checked against NumPy and SciPy as listed above; a claim in this README is only as good as the check behind it.
"""
(ROOT / 'README.md').write_text(md, encoding='utf-8')
print('README.md', len(md), 'chars')
