# From Noise to Signal: why filters work, and when they cannot

Project 2 of Dynamic Scientific Storytelling (solo project by Alejandro Chavez-Mayoral, extending Project 1): nine linked views on one shared state that ask *can we get the wanted tone back out of the noise?*, built as the proposal describes, with a simulation mode (the Project 1 model, extended) and an observation mode (real heartbeat recordings from PhysioNet with real noise).

**Results in one line:** 64 of 64 numerical checks against NumPy/SciPy pass; 97 of 97 browser checks pass; 8 of 8 numbers read off the page agree with SciPy to the digits shown. No person has used the page yet (see "Not done").

## Run it

The steps of the proposal (Section 4.7), in order:

```
git clone https://github.com/jmglitxh27/kumar_project_visualization_final.git
cd kumar_project_visualization_final
python3 -m venv .venv && . .venv/bin/activate          # Windows: .venv\Scripts\activate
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

**Observation.** Ten seconds (330 to 340 s) of MIT-BIH Arrhythmia Database records 118 and 119, mixed with baseline wander (bw), electrode motion (em) or muscle (ma) noise from the MIT-BIH Noise Stress Test Database at 24, 18, 12, 6, 0 or -6 dB. The "clean" trace is the recorded reference, so errors are "distance to the reference record". The first and last second are not scored; the slowest zero-phase filter (5 Hz, order 8) settles within 0.97 s. Attribution and licence: `data/ATTRIBUTION.md` (ODC-By 1.0).

The page builds the observation mixtures itself (x = c + g (v - mean v)). In all 36 cases the measured SNR equals the target (largest error 1.8e-15 dB). Against the published record 118e06 (118 + em at "6 dB", seconds 330 to 340) the largest difference is 3008 µV, far above one quantization step (5 µV), so the page says **"approximates"**, as NC5 requires. The reason is the noise level, not the mixing: 118e06 equals 118 + 1.4831 x em within 2.0 µV RMS (largest 6.1 µV), while the proposal's formula gives a gain of 0.2029 for 6 dB: the database's own mixing program defines the noise level differently (17.3 dB more noise).

**Preparation.** `data-prep/prepare_data.py` reads the records with wfdb, builds the mixtures, runs the 30-seed Monte Carlo over all 9,696 map cells and the ECG cutoff sweep (`ensemble_runs.csv`, not committed), aggregates it with the DuckDB SQL in `data-prep/aggregate.sql` into `design_map.csv`, and writes `trace_*.csv`, `filter_response.csv`, `ecg_excerpts.csv`, `provenance.csv` (seeds, records, git hash, script version) and `nc5.json`. The page loads these files.

## Checks that were run

### Numerical checks: `python3 verification/verify.py`

NumPy 2.5.3, SciPy 1.18.1, Python 3.13.18, Node v22.23.5; run 2026-11-30. **64 of 64 pass.** "Worst use of tolerance" is the largest measured value as a share of its own tolerance in the group (100% would be the limit); every check, with its tolerance and measured value, is in `verification/results.json`.

| ID | What | Checks | Worst use of tolerance | Result |
|---|---|---|---|---|
| NC1 | Closed-form expected error against the median of 60 seeded runs (8 pilot cases + 5x5 grid), in % | 3 | 79.5% | pass |
| NC2 | Hann FFT amplitude against NumPy (4 parameter sets) | 4 | 0.0% | pass |
| NC3 | Spectrogram against scipy.signal.spectrogram (windows 64, 256, 1,024; frame times) | 6 | 0.0% | pass |
| NC4 | Butterworth sosfiltfilt output, poles, group delay, gain and impulse responses against SciPy (24 designs) | 7 | 0.1% | pass |
| NC5 | ECG mixer: SNR in 36 cases, page against NumPy, Welch band, filtered record; 118e06 difference reported | 5 | 2.1% | pass |
| BC1 | Cutoffs 100 Hz and 3,960 Hz: everything finite, poles inside the unit circle | 1 | pass/fail | pass |
| BC2 | Orders 1 and 8 work; order 9, order 0 and a cutoff at Nyquist are refused | 1 | pass/fail | pass |
| BC3 | σ = 0: error after filtering equals the deterministic error; nothing infinite | 2 | 0.0% | pass |
| BC4 | Gap 0, interferer at the cutoff, both: formula against Monte Carlo, in % | 6 | 26.6% | pass |
| P1 | Project 1 reproduction: the sample row at index 512, RMSE and SNR printed in Project 1 | 9 | 90.7% | pass |
| QUOTE | Numbers quoted in the proposal, recomputed (incl. the 0.62 ms pulse delay) | 10 | 62.4% | pass |
| MC-CELL | Monte Carlo of a map cell: the Web Worker code against SciPy, same seeds | 1 | 0.0% | pass |
| BUNDLE | Data bundle written by the preparation script, recomputed independently | 4 | 44.3% | pass |
| PULSE | View 7 pulse through the one-pass filter against scipy.signal.sosfilt | 1 | 0.0% | pass |
| SPEED-core | Core recompute time per control change, ms (target: whole page under 100 ms) | 4 | 18.1% | pass |

The NC5 row about 118e06 is reported, not pass/fail: the check is that the page says "approximates" unless the difference is below 5 µV.

### Browser checks: `python3 tests/browser_tests.py`

Chromium (Playwright, headless), run 2026-11-30. **97 of 97 pass.** Real mouse and keyboard input on the real page; where a check sets state through the page's test hook it says so (R1 to set four things before pressing Reset, BC5e because a band narrower than one spectrum bin cannot be drawn with a mouse). Screenshots: `tests/screenshots/`.

| ID | What | Result |
|---|---|---|
| W0 | the ensemble and Monte Carlo runs start in a Web Worker (from a Blob, so it works from disk too) | pass |
| C1 | COORD brush a time window (view 1) -> 2, 4, 8 (view 1 redraws its own brush) | pass |
| C1b | the brushed window is stored and is at least 16 samples | pass |
| C2 | COORD move the cursor in view 2 -> 2, 4, 8 | pass |
| C2b | COORD move the cursor in view 8 -> 2, 4, 8 | pass |
| C3 | COORD brush a frequency band (view 3) -> 3, 4, 5 | pass |
| C3b | the brushed band is stored (about 300 to 900 Hz) | pass |
| C4 | COORD type a new cutoff -> 5, 6, 7, 8, 9 (9: the marker) | pass |
| C4b | COORD drag the cutoff line in view 5 -> 5, 6, 7, 8, 9 | pass |
| C4c | dragging the cutoff line moved the cutoff to about 1,500 Hz | pass |
| C4d | COORD change the order -> 5, 6, 7, 8, 9 | pass |
| C4e | COORD move the cutoff slider with the keyboard -> 5, 6, 7, 8, 9 | pass |
| C5 | COORD type a new noise level -> 1, 2, 3, 4, 5, 8, 9 | pass |
| C5b | COORD type a new unwanted-tone gap -> 1, 2, 3, 4, 5, 8, 9 | pass |
| C5c | COORD move the noise-level slider in view 1 -> 1, 2, 3, 4, 5, 8, 9 | pass |
| C5d | COORD switch to the real heartbeat (data mode) -> 1, 2, 3, 4, 5, 8, 9 and view 7; view 6 does not change | pass |
| C5e | the same filter in observation mode: the cutoff keeps its share of the sampling rate (700/8000 = 31.5/360) | pass |
| C5f | COORD change the SNR in observation mode -> 1, 2, 3, 4, 5, 8, 9 (view 9 re-renders but keeps the tone-model map) | pass |
| C5g | COORD change the noise record (em -> ma) in observation mode -> 1, 2, 3, 4, 5, 8, 9 (view 9 keeps the tone-model map) | pass |
| C6 | COORD click a map cell (view 9) -> cutoff and gap change everywhere: all nine views | pass |
| C6b | the clicked cell sets the cutoff near 1,000 Hz and the unwanted tone near 740 Hz | pass |
| C6c | the clicked cell gets its own 30-run Monte Carlo check in the side panel, next to the preparation script's value | pass |
| C7 | COORD window length (view 4) -> view 4 only | pass |
| C7b | COORD drifting tone on/off (view 4) -> view 4 only | pass |
| C7c | COORD gain scale % / dB (view 5) -> view 5 only | pass |
| C7d | COORD pulse width (view 7) -> view 7 only | pass |
| C7e | COORD causal / zero-phase toggle (view 7) -> view 7 only | pass |
| C7f | COORD hide a layer (view 8) -> view 8 only | pass |
| C7g | COORD before/after compare (view 8) -> view 8 only | pass |
| C7h | COORD hover a pole (view 6) -> its angle is marked on view 5's pitch axis (view 6 shows the reading) | pass |
| C7i | COORD Reduce motion -> the animated views 2, 5, 6, 7 re-render | pass |
| C8 | Play animates views 2, 5 and 7 only (waves scroll, sieve, pulse), as local loops that are not store renders | pass |
| C8b | Pause stops every animation | pass |
| C8c | Step advances views 2, 5 and 7 by one frame and nothing else | pass |
| C8d | pole glide: a change of order tweens the poles over several frames (motion on) | pass |
| R1 | Reset returns the whole shared state to defaults.json (simulation mode, seed 2026, paused) | pass |
| R1b | Reset re-renders all nine views | pass |
| R1c | Reset also restores every control on the page | pass |
| BC5a | view 1: dragging a handle until the window would be under 16 samples is refused; the last valid window stays, no view ever receives a shorter one, and a message appears | pass |
| BC5b | view 1: a zero-width brush (a click) keeps the previous window and says "no samples in selection" | pass |
| BC5c | view 1 by keyboard: the window shrinks to no fewer than 16 samples, then a message appears | pass |
| BC5d | view 3: a zero-width brush keeps the previous band and says "no samples in selection" | pass |
| BC5e | a band with no spectrum bin inside reads "no samples in selection (n/a)" in view 3 and nothing breaks (set through the store: one pixel is 7 Hz, a bin 1 Hz) | pass |
| BC1a | cutoff just below Nyquist (3,960 Hz = 0.99 x 4,000) is accepted: poles inside the unit circle and no NaN or Infinity on the page | pass |
| BC1b | a cutoff at Nyquist is refused with a message that names the limit; the last valid value stays | pass |
| BC1c | the lowest cutoff, 100 Hz, is accepted | pass |
| BC1d | a cutoff of 99 Hz is refused and the last valid value stays | pass |
| BC2a | orders 1 and 8 work and the slope in view 5 changes with the order (gain at 2,000 Hz) | pass |
| BC2b | order 9 is refused with a message; order 8 stays | pass |
| BC2c | order 0 is refused | pass |
| BC3a | σ = 0: no NaN, Infinity or "undefined" in any text or path, and the SNR reads "no noise" | pass |
| BC3b | σ = 0: the error after filtering equals the deterministic error (formula) | pass |
| BC4a | cutoff 700 Hz, gap 0 Hz: the map cell formula is within 1% of the 30-run Monte Carlo median (NC1 tolerance); the coincident-tones note appears | pass |
| BC4b | cutoff 1200 Hz, gap 760 Hz: the map cell formula is within 1% of the 30-run Monte Carlo median (NC1 tolerance) | pass |
| I1 text | cutoff field given text ('abc'): rejected, last valid value stays, a message names the limit | pass |
| I1 a negative number | cutoff field given a negative number ('-5'): rejected, last valid value stays, a message names the limit | pass |
| I1 empty | cutoff field given empty (''): rejected, last valid value stays, a message names the limit | pass |
| I1 an overflowing number | cutoff field given an overflowing number ('1e999'): rejected, last valid value stays, a message names the limit | pass |
| I1 a decimal comma | cutoff field given a decimal comma ('12,5'): rejected, last valid value stays, a message names the limit | pass |
| I2 | a thousands comma is accepted: 1,200 -> 1,200 Hz | pass |
| I3 | noise 0.9 (above 0.8) is refused with a message | pass |
| I4 | gap 2,000 Hz (above 1,500) is refused with a message | pass |
| I5 | no console error or warning during the boundary and invalid-input checks | pass |
| V1 | page values read for the comparison with SciPy | pass |
| K1 | Tab reaches every global control and the controls inside the views | pass |
| K1b | Tab reaches the interactive plots of views 1, 2, 3, 5, 8, 9 and the poles of view 6 | pass |
| T1 | T1 by keyboard: expected error 0.1004 with the unwanted tone at 1,200 Hz and 0.3935 at 540 Hz (700 Hz cutoff) | pass |
| T2 | T2: view 5 states the gain at 1,200 Hz (about -41 dB; within 5 dB of the answer key) | pass |
| T2b | view 5 by keyboard: arrows move the cutoff 10 Hz, Shift+arrow 100 Hz (700 -> 820 Hz) | pass |
| T3 | T3 by keyboard: view 7 shows the real-time version alone and says a live monitor can use it; its picture says the two-pass version needs the future | pass |
| T4a | T4: with the tones 100 Hz apart no cutoff gets the expected error below 0.15; the best is about 0.25 near 525 Hz | pass |
| T4b | T4 by keyboard: arrows move over the map and Enter applies the cell (gap 100 Hz, cutoff 520 Hz) and runs its Monte Carlo check | pass |
| T5 | T5: in observation mode view 8 says the error is measured against the recorded reference, not the true heartbeat | pass |
| T5b | observation mode: views 1-5, 7 and 8 carry the Observation badge; view 6 (the same filter in both modes) says so; view 9 (the tone-model map) keeps Simulation | pass |
| T5c | observation mode: view 3 band comes from Welch segments, is hatched and says so | pass |
| A1 | every role colour has at least 4.5:1 against white (so lines also pass the 3:1 rule) | pass |
| A2 | all 304 HTML text elements have enough contrast against their own background | pass |
| A3 | text drawn in the hand-made figures with an explicit colour (86 labels) has at least 4.5:1 against white | pass |
| O1 | offline: every control works and the page makes no network request after load | pass |
| E1 | Download CSV from every view: rectangular tables with a header, no NaN | pass |
| E2 | the "show data as table" toggle opens and closes a real table | pass |
| E3 | every layer toggle in view 8 is reversible | pass |
| S1 | dragging the cutoff line with the 30-run ensemble on: p95 time from the change to the views on screen redrawn is at most 100 ms | pass |
| S1b | same drag: p95 time for the Web Worker to return the 30-run metrics and view 8 to redraw is at most 100 ms | pass |
| S2 | a new noise level: the views on screen redraw within 100 ms (the rest follow in the next frame, the ensemble from the worker) | pass |
| S3 | first draw of all nine views in under 1 s | pass |
| M1 | with prefers-reduced-motion the page starts with Reduce motion on and Play disabled | pass |
| M2 | Space does not start any motion; a message points to Step | pass |
| M3 | nothing moves by itself (all nine views identical after 0.9 s) | pass |
| M4 | changing the order moves the poles in one step (no glide) | pass |
| M5 | Step replaces Play with reduced motion: waves (2) and pulse (7) advance one frame; the sieve (5) keeps its static fallback, as Section 4.6 says | pass |
| M6 | no console errors with reduced motion | pass |
| L1 | 390 px: all nine views are inside the screen width, with no sideways scroll | pass |
| L2 | 390 px: buttons, fields and selects are at least 24 x 24 px (WCAG 2.2 target size) | pass |
| L3 | 390 px: the smallest text in the figures is at least 10 px | pass |
| L4 | no console errors at 390 px | pass |
| H1 | served over http (python -m http.server): the page fetches the CSV files in data/, works, and requests nothing after load | pass |

### Page against SciPy: `python3 tools/compare_results.py`

The browser test reads these numbers off the page; `verify.py` recomputes them with NumPy/SciPy. Tolerance: half the last digit the page prints.

| Quantity | Page | SciPy | Tolerance | Result |
|---|---|---|---|---|
| applied gain at 440 Hz, dB (view 5) | -0.2 | -0.184822 | 0.05 | pass |
| applied gain at 1,200 Hz, dB (view 5) | -41.2 | -41.1757 | 0.05 | pass |
| pulse delay, ms (view 7) | 0.62 | 0.620998 | 0.005 | pass |
| expected error at the default, formula (view 9) | 0.1004 | 0.100423 | 5e-05 | pass |
| median average error before filtering, 30 runs (view 8) | 0.494 | 0.493903 | 0.0005 | pass |
| median average error after filtering, 30 runs (view 8) | 0.1006 | 0.100587 | 5e-05 | pass |
| largest pole radius, order 4 (view 6) | 0.82 | 0.816538 | 0.005 | pass |
| wanted tone above the rest, dB (view 1) | 3.2 | 3.17066 | 0.05 | pass |

### Fresh clone

`tests/fresh_clone.py`, run 2026-11-30 on a clone of https://github.com/jmglitxh27/kumar_project_visualization_final.git:

- **pass**: git clone into an empty folder (https://github.com/jmglitxh27/kumar_project_visualization_final.git)
- **pass**: the clone has the page, the vendored Plotly, the data bundle, the preparation script and the pinned requirements
- **pass**: raw PhysioNet records and the 20 MB per-seed runs are not committed
- **pass**: served by a local static server and opened in a clean browser profile: nine views drawn, Web Worker running, CSV files fetched, no errors
- **pass**: observation mode works in the clone (the committed ECG excerpt)
- **pass**: prepare_data.py runs in the clone from the raw records (19 s)
- **pass**: the files it writes are identical to the committed ones (provenance apart from its time and commit columns) (identical: ATTRIBUTION.md, design_map.csv, ecg_excerpts.csv, filter_response.csv, manifest.json, nc5.json, provenance.csv, trace_observation.csv, trace_simulation.csv)
- **not run**: pip install -r data-prep/requirements.txt and prepare_data.py --download (they need internet, which this workspace does not have)

## Where the build differs from the proposal, and what is not done

**Differences (each one deliberate, and the reason):**
- **Plotly version.** Plotly.js 3.1.2 is vendored in `vendor/`. The proposal says "reused from Project 1"; the Project 1 package was not available here, so its exact version is unknown. Plotly draws views 1, 3, 4, 8 and 9; views 2, 5, 6 and 7 and all pictures are hand-drawn SVG, as the proposal allows for motion.
- **How the ECG records arrived.** The build workspace could not reach physionet.org, so the stored samples of the six excerpts were read from PhysioNet's LightWAVE server in a browser and checked by sum and hash; `prepare_data.py --download` (wfdb) is the normal path but could not be run here. See `data/ATTRIBUTION.md`.
- **DuckDB and wfdb in this workspace.** No package index was reachable, so the aggregation ran with the DuckDB 1.5.6 command-line program built from source, and wfdb 5.8.0 ran from its source; `prepare_data.py` uses the Python packages pinned in `data-prep/requirements.txt` when they are installed.
- **Text against storyboard.** Where Section 4.5's text and Figure 1 disagree, both are kept when possible: view 5 shows "share that gets through" in % (Figure 1) with the gain in dB alongside and a dB switch (text); view 4 uses cividis with a labelled colour bar (text), so "brighter = louder" instead of Figure 1's grey "darker = louder"; view 8 draws the recorded trace in navy (the colour rule) where Figure 6 said grey; view 6's ghost shows order 8 first (Figures 1 and 5) and your previous setting after a change (text); views 3 and 5 span 0 to 3,000 Hz like Figure 1, and view 5 widens to 4,000 Hz when the cutoff goes above 2,800 Hz.
- **Pilot numbers.** The proposal's pilot used NumPy's generator; the app uses Project 1's, as the proposal planned ("these are pilot numbers and the final app will recompute them"). Over the 30 runs at the default the median error is 0.4939 before and 0.1006 after, middle half 0.0989 to 0.1028 (pilot: 0.4931, 0.1004, 0.0997 to 0.1020). View 8's storyboard text "30 noise runs agree: 0.100 to 0.102" therefore reads 0.099 to 0.103 on the page. The formula value 0.1004 is unchanged.
- **Additions.** The illustrated picture in each view (peer feedback F5: images most people can interpret) and the `#glance-N` mode for the first-glance check. The "How to read this" strips use the figures' wording without the sentences that compare with Project 1.

**Not done (only you can do these, or they need a step I could not take here):**
- No participant sessions: tasks T1 to T5 with at least five people, the first-glance check, the feedback form, clarity ratings and the two revision cycles. `docs/evaluation/` has the task sheet, a results template and a change-log template.
- Peer comments F1 to F4 and F6 are still placeholders in your proposal; F5 is the one this build responds to.
- No timed rehearsals and no backup screen recording.
- Tested in Chromium only (headless); Firefox and Safari were not tried.
- The `pip install` and `--download` steps of the fresh-clone path need internet and were not run here (see "Fresh clone").
- The live deployment is set up from your Vercel account (import this repository; `vercel.json` makes it a static site). Put its address in this README and in `report/main.tex` (the `\site` macro).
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
