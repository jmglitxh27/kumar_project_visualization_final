#!/usr/bin/env python3
"""Browser tests for From Noise to Signal (Project 2): the coordination table, BC1-BC5, the reliability list,
audience tasks by keyboard, reduced motion, offline use, export, contrast, speed and the 390 px layout.

Runs the real page in headless Chromium with real mouse and keyboard input and writes tests/results.json in the
same shape as verification/results.json (proposal Section 4.7), plus the numbers it read off the page, which
tools/compare_results.py checks against the NumPy/SciPy reference values.
    python3 tests/browser_tests.py            # from the repository root
"""
import csv, io, json, os, pathlib, re, statistics, subprocess, sys, threading, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'index.html').as_uri()
OUT = pathlib.Path(__file__).resolve().parent
SHOTS = OUT / 'screenshots'; SHOTS.mkdir(exist_ok=True)
DEFAULTS = json.load(open(ROOT / 'defaults.json'))
ALL = set(range(1, 10))
checks, page_values = [], {}


def rec(id_, what, ok, detail='', measured=None, tol=None):
    checks.append({'id': id_, 'what': what, 'tolerance': tol, 'measured': measured, 'passed': bool(ok), 'note': detail})
    print(('PASS ' if ok else 'FAIL ') + id_ + ' | ' + what + (' | ' + str(detail) if detail and not ok else ''))


HASH = """() => { const h = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return x; };
  const o = {}; for (let n = 1; n <= 9; n++) { const c = window.__n2s.cards[n]; o[n] = h(c.root.innerHTML); } return o; }"""
def renders(pg): return pg.evaluate("() => Object.assign({}, window.__n2s.stats.renders)")
def doms(pg): return pg.evaluate(HASH)
def state(pg): return pg.evaluate("() => JSON.parse(JSON.stringify(window.__n2s.store.get()))")
def idle(pg, ms=150):
    pg.wait_for_function("() => window.__n2s.model.idle()", timeout=15000); pg.wait_for_timeout(ms); pg.wait_for_function("() => window.__n2s.model.idle()", timeout=15000)
def fresh(pg):
    pg.evaluate("() => window.__n2s.reset()"); pg.mouse.move(1, 1); idle(pg, 600); pg.evaluate("() => document.getElementById('msg').textContent = ''")
def msg(pg): return pg.locator('#msg').inner_text().strip()
def box(pg, sel): return pg.locator(sel).bounding_box()
def area(pg, n): return pg.evaluate(f"() => {{ const a = window.__n2s.cards[{n}].area; return {{l: a.l, t: a.t, w: a.w, h: a.h}}; }}")
def set_field(pg, fid, text):
    f = pg.locator('#' + fid); f.click(); f.fill(text); f.press('Enter')


def coord(pg, id_, label, action, updated, origin=None, scroll=None, visible=True, prep=None):
    fresh(pg)
    if prep: prep(); idle(pg)
    if scroll: pg.locator(scroll).scroll_into_view_if_needed()
    r0, d0 = renders(pg), doms(pg)
    action(); idle(pg, 300)
    r1, d1 = renders(pg), doms(pg)
    got = {n for n in ALL if r1[str(n)] > r0[str(n)]}
    must_not = ALL - updated - ({origin} if origin else set())
    bad = sorted(n for n in must_not if d1[str(n)] != d0[str(n)])
    still = sorted(n for n in updated if d1[str(n)] == d0[str(n)]) if visible else []
    ok = got - ({origin} if origin else set()) == updated - ({origin} if origin else set()) and not bad and not still
    rec(id_, 'COORD ' + label, ok, f'rendered {sorted(got)}, expected {sorted(updated)}; changed although not listed {bad}; listed but unchanged {still}')


def drag(pg, x0, y0, x1, y1, steps=8):
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=steps); pg.mouse.move(x1, y1, steps=steps); pg.mouse.up()


def main():
    console = []
    has_ecg = (ROOT / 'data' / 'ecg_excerpts.csv').exists()
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
        pg = ctx.new_page()
        pg.on('console', lambda m: console.append(m.text) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: console.append('pageerror: ' + str(e)))
        requests = []
        pg.goto(URL); pg.wait_for_function("() => window.__n2s && window.__n2s.ready", timeout=20000); idle(pg, 600)
        pg.on('request', lambda r: requests.append(r.url))
        rec('W0', 'the ensemble and Monte Carlo runs start in a Web Worker (from a Blob, so it works from disk too)', pg.evaluate("() => window.__n2s.model.worker.mode") == 'Web Worker', pg.evaluate("() => window.__n2s.model.worker.mode"))

        # ------------------------------------------------------------ COORDINATION TABLE (proposal Section 4.5)
        def brush_w():
            a = area(pg, 1); bx = box(pg, '#view-1 .layer'); y = bx['y'] + a['h'] / 2
            drag(pg, bx['x'] + a['w'] * 0.4, y, bx['x'] + a['w'] * 0.55, y)
        coord(pg, 'C1', 'brush a time window (view 1) -> 2, 4, 8 (view 1 redraws its own brush)', brush_w, {1, 2, 4, 8}, origin=1, scroll='#view-1')
        w = state(pg)['W']; rec('C1b', 'the brushed window is stored and is at least 16 samples', w[1] - w[0] >= 16 and w != DEFAULTS['W'], f'W={w}')
        def cur2():
            bx = box(pg, '#view-2 svg.plotsvg'); pg.mouse.move(bx['x'] + bx['width'] * 0.5, bx['y'] + 120); pg.mouse.move(bx['x'] + bx['width'] * 0.6, bx['y'] + 130, steps=4)
        coord(pg, 'C2', 'move the cursor in view 2 -> 2, 4, 8', cur2, {2, 4, 8}, scroll='#view-2')
        def cur8():
            bx = box(pg, '#view-8 .layer'); pg.mouse.move(bx['x'] + bx['width'] * 0.3, bx['y'] + 40); pg.mouse.move(bx['x'] + bx['width'] * 0.45, bx['y'] + 50, steps=4)
        coord(pg, 'C2b', 'move the cursor in view 8 -> 2, 4, 8', cur8, {2, 4, 8}, scroll='#view-8')
        def band():
            a = area(pg, 3); bx = box(pg, '#view-3 .layer'); y = bx['y'] + a['h'] * 0.7
            drag(pg, bx['x'] + a['w'] * 300 / 3000, y, bx['x'] + a['w'] * 900 / 3000, y)
        coord(pg, 'C3', 'brush a frequency band (view 3) -> 3, 4, 5', band, {3, 4, 5}, origin=3, scroll='#view-3')
        bnd = state(pg)['B']; rec('C3b', 'the brushed band is stored (about 300 to 900 Hz)', bnd is not None and 250 < bnd[0] < 350 and 850 < bnd[1] < 950, f'B={bnd}')
        FILTER = {5, 6, 7, 8, 9}; DATA = {1, 2, 3, 4, 5, 8, 9}
        coord(pg, 'C4', 'type a new cutoff -> 5, 6, 7, 8, 9 (9: the marker)', lambda: set_field(pg, 'f-fc', '900'), FILTER)
        def drag_fc():
            bx = box(pg, '#view-5 svg.plotsvg'); x0 = pg.evaluate("() => window.__n2s.cards[5].geo.sx(700)"); x1 = pg.evaluate("() => window.__n2s.cards[5].geo.sx(1500)")
            drag(pg, bx['x'] + x0, bx['y'] + 160, bx['x'] + x1, bx['y'] + 160)
        coord(pg, 'C4b', 'drag the cutoff line in view 5 -> 5, 6, 7, 8, 9', drag_fc, FILTER, scroll='#view-5')
        rec('C4c', 'dragging the cutoff line moved the cutoff to about 1,500 Hz', abs(state(pg)['fc'] - 1500) <= 30, f"fc={state(pg)['fc']}")
        coord(pg, 'C4d', 'change the order -> 5, 6, 7, 8, 9', lambda: set_field(pg, 'f-order', '6'), FILTER)
        def slider():
            s = pg.locator('#params input[type=range]').first; s.focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight')
        coord(pg, 'C4e', 'move the cutoff slider with the keyboard -> 5, 6, 7, 8, 9', slider, FILTER)
        coord(pg, 'C5', 'type a new noise level -> 1, 2, 3, 4, 5, 8, 9', lambda: set_field(pg, 'f-sigma', '0.4'), DATA)
        coord(pg, 'C5b', 'type a new unwanted-tone gap -> 1, 2, 3, 4, 5, 8, 9', lambda: set_field(pg, 'f-gap', '300'), DATA)
        def snr1():
            s = pg.locator('#v1-sigma'); s.focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight')
        coord(pg, 'C5c', 'move the noise-level slider in view 1 -> 1, 2, 3, 4, 5, 8, 9', snr1, DATA, scroll='#view-1')
        if has_ecg:
            coord(pg, 'C5d', 'switch to the real heartbeat (data mode) -> 1, 2, 3, 4, 5, 8, 9 and view 7; view 6 does not change', lambda: pg.locator('#view-1 input[name=mode1][value=observation]').check(), DATA | {7}, scroll='#view-1')
            st = state(pg); rec('C5e', 'the same filter in observation mode: the cutoff keeps its share of the sampling rate (700/8000 = 31.5/360)', st['mode'] == 'observation' and abs(st['fc'] - 31.5) < 1e-9 and abs(st['wc'] - 700 / 8000) < 1e-12, f"fc={st['fc']} wc={st['wc']}")
            def snr_obs():
                s = pg.locator('#v1-snr'); s.focus(); pg.keyboard.press('ArrowRight')
            coord(pg, 'C5f', 'change the SNR in observation mode -> 1, 2, 3, 4, 5, 8, 9 (view 9 re-renders but keeps the tone-model map)', snr_obs, DATA, visible=False, prep=lambda: pg.evaluate("() => window.N2S.setMode('observation')"), scroll='#view-1')
            coord(pg, 'C5g', 'change the noise record (em -> ma) in observation mode -> 1, 2, 3, 4, 5, 8, 9 (view 9 keeps the tone-model map)', lambda: pg.select_option('#v1-noise', 'ma'), DATA, visible=False, prep=lambda: pg.evaluate("() => window.N2S.setMode('observation')"), scroll='#view-1')
        def cell():
            a = area(pg, 9); bx = box(pg, '#view-9 .layer')
            pg.mouse.click(bx['x'] + (300 + 5) / 1010 * a['w'], bx['y'] + (1 - (1000 - 90) / 1920) * a['h'])
        coord(pg, 'C6', 'click a map cell (view 9) -> cutoff and gap change everywhere: all nine views', cell, ALL, scroll='#view-9')
        st = state(pg); rec('C6b', 'the clicked cell sets the cutoff near 1,000 Hz and the unwanted tone near 740 Hz', abs(st['fc'] - 1000) <= 20 and abs(st['fI'] - 740) <= 10, f"fc={st['fc']} fI={st['fI']}")
        mc = pg.locator('#v9-side').inner_text(); rec('C6c', "the clicked cell gets its own 30-run Monte Carlo check in the side panel, next to the preparation script's value", 'Monte Carlo, 30 noise runs' in mc and 'median' in mc and 'Preparation script' in mc, mc.replace('\n', ' | ')[:200])
        # controls that belong to one view
        coord(pg, 'C7', 'window length (view 4) -> view 4 only', lambda: (pg.locator('#v4-win').focus(), pg.keyboard.press('ArrowRight')), {4}, scroll='#view-4')
        coord(pg, 'C7b', 'drifting tone on/off (view 4) -> view 4 only', lambda: pg.locator('#v4-drift').uncheck(), {4}, scroll='#view-4')
        coord(pg, 'C7c', 'gain scale % / dB (view 5) -> view 5 only', lambda: pg.locator('#view-5 input[name=v5-scale][value=db]').check(), {5}, scroll='#view-5')
        coord(pg, 'C7d', 'pulse width (view 7) -> view 7 only', lambda: (pg.locator('#v7-pw').focus(), pg.keyboard.press('ArrowRight')), {7}, scroll='#view-7')
        coord(pg, 'C7e', 'causal / zero-phase toggle (view 7) -> view 7 only', lambda: pg.locator('#view-7 input[name=v7-mode][value=zero]').check(), {7}, scroll='#view-7')
        coord(pg, 'C7f', 'hide a layer (view 8) -> view 8 only', lambda: pg.locator('#view-8 input[data-l=ref]').uncheck(), {8}, scroll='#view-8')
        coord(pg, 'C7g', 'before/after compare (view 8) -> view 8 only', lambda: pg.locator('#view-8 input[name=v8-cmp][value=before]').check(), {8}, scroll='#view-8')
        def pole():
            bx = pg.locator('#view-6 g.pole').first.bounding_box(); pg.mouse.move(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2)
        coord(pg, 'C7h', "hover a pole (view 6) -> its angle is marked on view 5's pitch axis (view 6 shows the reading)", pole, {5}, origin=6, scroll='#view-6')
        coord(pg, 'C7i', 'Reduce motion -> the animated views 2, 5, 6, 7 re-render', lambda: pg.locator('#reduce').check(), {2, 5, 6, 7}, visible=False)
        pg.locator('#reduce').uncheck(); idle(pg)
        # playback
        fresh(pg); r0, d0 = renders(pg), doms(pg)
        pg.locator('#btn-play').click(); pg.wait_for_timeout(800); dplay = doms(pg); pg.locator('#btn-play').click(); pg.wait_for_timeout(200); r1 = renders(pg)
        moved = {n for n in ALL if dplay[str(n)] != d0[str(n)]}
        rec('C8', 'Play animates views 2, 5 and 7 only (waves scroll, sieve, pulse), as local loops that are not store renders', moved == {2, 5, 7} and r1 == r0, f'moved {sorted(moved)}; store renders unchanged {r1 == r0}')
        d1 = doms(pg); pg.wait_for_timeout(500); rec('C8b', 'Pause stops every animation', doms(pg) == d1 and not state(pg)['playing'])
        fresh(pg); d0 = doms(pg); pg.locator('#btn-step').click(); pg.wait_for_timeout(200); d1 = doms(pg)
        rec('C8c', 'Step advances views 2, 5 and 7 by one frame and nothing else', {n for n in ALL if d1[str(n)] != d0[str(n)]} == {2, 5, 7}, str(sorted(n for n in ALL if d1[str(n)] != d0[str(n)])))
        fresh(pg); set_field(pg, 'f-order', '6'); idle(pg); pg.locator('#view-6').scroll_into_view_if_needed()
        pg.evaluate("() => { window.__mut = 0; new MutationObserver(() => window.__mut++).observe(window.__n2s.cards[6].plot, {childList: true, subtree: true}); }")
        set_field(pg, 'f-order', '3'); pg.wait_for_timeout(900)
        rec('C8d', 'pole glide: a change of order tweens the poles over several frames (motion on)', pg.evaluate('() => window.__mut') > 5, f"{pg.evaluate('() => window.__mut')} redraws")

        # ------------------------------------------------------------ RESET against defaults.json
        fresh(pg)
        set_field(pg, 'f-fc', '1200'); set_field(pg, 'f-order', '6'); set_field(pg, 'f-sigma', '0.5'); set_field(pg, 'f-gap', '500')
        pg.locator('#v4-drift').uncheck(); pg.locator('#v4-win').focus(); pg.keyboard.press('ArrowLeft'); pg.locator('#view-5 input[name=v5-scale][value=db]').check()
        pg.locator('#view-7 input[name=v7-mode][value=zero]').check(); pg.locator('#view-8 input[data-l=fil]').uncheck(); pg.locator('#view-8 input[name=v8-cmp][value=after]').check()
        pg.evaluate("() => window.__n2s.store.set({W: [1000, 1400], B: [200, 500], cursor: 1100, selCell: {fc: 500, gap: 100}, pulseWidth: 20})"); idle(pg)
        before = renders(pg); pg.locator('#btn-reset').click(); idle(pg, 300)
        s = state(pg); exp = {k: v for k, v in DEFAULTS.items() if not k.startswith('_') and k not in ('simulation', 'observation')}
        diff = {k: (s.get(k), exp[k]) for k in exp if s.get(k) != exp[k]}
        rec('R1', 'Reset returns the whole shared state to defaults.json (simulation mode, seed 2026, paused)', not diff, f'differences {diff}')
        rec('R1b', 'Reset re-renders all nine views', all(renders(pg)[n] > before[n] for n in before))
        ui = pg.evaluate("() => ({fc: document.getElementById('f-fc').value, order: document.getElementById('f-order').value, sigma: document.getElementById('f-sigma').value, gap: document.getElementById('f-gap').value, win: document.getElementById('v4-win').value, drift: document.getElementById('v4-drift').checked, scale: document.querySelector('input[name=v5-scale]:checked').value, pmode: document.querySelector('input[name=v7-mode]:checked').value, pw: document.getElementById('v7-pw').value})")
        rec('R1c', 'Reset also restores every control on the page', ui == {'fc': '700', 'order': '4', 'sigma': '0.25', 'gap': '760', 'win': '2', 'drift': True, 'scale': 'share', 'pmode': 'both', 'pw': '12'}, str(ui))

        # ------------------------------------------------------------ BC5 and empty results
        fresh(pg); pg.locator('#view-1').scroll_into_view_if_needed()
        pg.evaluate("() => { window.__minW = 1e9; window.__n2s.store.on('flush', () => { const W = window.__n2s.store.get().W; window.__minW = Math.min(window.__minW, W[1] - W[0]); }); }")
        a = area(pg, 1); bx = box(pg, '#view-1 .layer'); W = state(pg)['W']; px = lambda n: bx['x'] + n / 8192 * a['w']; y = bx['y'] + a['h'] / 2
        drag(pg, px(W[0]), y, px(W[1]) - 0.4, y, steps=6); wa = state(pg)['W']
        rec('BC5a', 'view 1: dragging a handle until the window would be under 16 samples is refused; the last valid window stays, no view ever receives a shorter one, and a message appears', wa[1] - wa[0] >= 16 and pg.evaluate('() => window.__minW') >= 16 and '16 samples' in msg(pg), f"W={wa} msg={msg(pg)!r}")
        pg.evaluate("() => document.getElementById('msg').textContent = ''"); pg.mouse.click(px(6000), y); pg.wait_for_timeout(150)
        rec('BC5b', 'view 1: a zero-width brush (a click) keeps the previous window and says "no samples in selection"', state(pg)['W'] == wa and 'No samples in selection' in msg(pg), msg(pg))
        pg.locator('#view-1 .layer').focus()
        for _ in range(40): pg.keyboard.press('Shift+ArrowLeft')
        wk = state(pg)['W']; rec('BC5c', 'view 1 by keyboard: the window shrinks to no fewer than 16 samples, then a message appears', 16 <= wk[1] - wk[0] < 25 and '16 samples' in msg(pg), f'W={wk}')
        fresh(pg); pg.evaluate("() => window.__n2s.store.set({B: [400, 600]})"); idle(pg); pg.locator('#view-3').scroll_into_view_if_needed()
        a = area(pg, 3); bx = box(pg, '#view-3 .layer'); pg.mouse.click(bx['x'] + a['w'] * 0.8, bx['y'] + a['h'] * 0.8); pg.wait_for_timeout(150)
        rec('BC5d', 'view 3: a zero-width brush keeps the previous band and says "no samples in selection"', state(pg)['B'] == [400, 600] and 'No samples in selection' in msg(pg), msg(pg))
        pg.evaluate("() => window.__n2s.store.set({B: [500.2, 500.6]})"); idle(pg)
        t3 = pg.evaluate("() => window.__n2s.cards[3].readout.textContent")
        rec('BC5e', 'a band with no spectrum bin inside reads "no samples in selection (n/a)" in view 3 and nothing breaks (set through the store: one pixel is 7 Hz, a bin 1 Hz)', 'no samples in selection (n/a)' in t3 and not console, t3[-90:])

        # ------------------------------------------------------------ BC1-BC4 and invalid input
        n0 = len(console)
        fresh(pg); set_field(pg, 'f-fc', '3960'); idle(pg); st = state(pg)
        rmax = pg.evaluate("() => { const st = window.__n2s.store.get(); return Math.max(...window.DSP.poles(window.__n2s.model.sos(st), 8000).map(p => p.r)); }")
        nan = pg.evaluate("() => /NaN|Infinity|undefined/.test(document.querySelector('main').innerText)")
        rec('BC1a', 'cutoff just below Nyquist (3,960 Hz = 0.99 x 4,000) is accepted: poles inside the unit circle and no NaN or Infinity on the page', st['fc'] == 3960 and rmax < 1 and not nan, f'max radius {rmax:.6f}', rmax, 1)
        set_field(pg, 'f-fc', '4000'); st = state(pg)
        rec('BC1b', 'a cutoff at Nyquist is refused with a message that names the limit; the last valid value stays', st['fc'] == 3960 and '3,960' in msg(pg), msg(pg))
        set_field(pg, 'f-fc', '100'); rec('BC1c', 'the lowest cutoff, 100 Hz, is accepted', state(pg)['fc'] == 100)
        set_field(pg, 'f-fc', '99'); rec('BC1d', 'a cutoff of 99 Hz is refused and the last valid value stays', state(pg)['fc'] == 100 and 'outside the allowed range' in msg(pg), msg(pg))
        fresh(pg); g = {}
        for o in ('1', '8'): set_field(pg, 'f-order', o); g[o] = pg.evaluate("() => window.__n2s.model.gainDb(window.__n2s.store.get(), 2000)")
        set_field(pg, 'f-order', '9')
        rec('BC2a', 'orders 1 and 8 work and the slope in view 5 changes with the order (gain at 2,000 Hz)', g['8'] < g['1'] - 30, f"order 1 {g['1']:.1f} dB, order 8 {g['8']:.1f} dB")
        rec('BC2b', 'order 9 is refused with a message; order 8 stays', state(pg)['order'] == 8 and 'whole number from 1 to 8' in msg(pg), msg(pg))
        set_field(pg, 'f-order', '0'); rec('BC2c', 'order 0 is refused', state(pg)['order'] == 8)
        fresh(pg); set_field(pg, 'f-sigma', '0'); idle(pg)
        bad = pg.evaluate("() => ({text: /NaN|Infinity|undefined/.test(document.querySelector('main').innerText), path: [...document.querySelectorAll('svg path')].some(p => /NaN|Infinity/.test(p.getAttribute('d') || ''))})")
        m = pg.evaluate("() => { const M = window.__n2s.model, st = window.__n2s.store.get(); return {after: M.ensMet(st).after.med, exp: M.expected(st).after}; }")
        note = pg.locator('#params .field', has_text='Noise level').locator('.note').inner_text()
        rec('BC3a', 'σ = 0: no NaN, Infinity or "undefined" in any text or path, and the SNR reads "no noise"', not bad['text'] and not bad['path'] and note == 'no noise', f'{bad} note={note!r}')
        rec('BC3b', 'σ = 0: the error after filtering equals the deterministic error (formula)', abs(m['after'] - m['exp']) <= 1e-6 * max(1, m['exp']), f"measured {m['after']:.9f}, formula {m['exp']:.9f}", abs(m['after'] - m['exp']), 1e-6)
        for cid, (fc, gap) in {'BC4a': ('700', '0'), 'BC4b': ('1200', '760')}.items():
            fresh(pg); set_field(pg, 'f-fc', fc); set_field(pg, 'f-gap', gap); idle(pg)
            a = area(pg, 9); bx = box(pg, '#view-9 .layer'); pg.locator('#view-9').scroll_into_view_if_needed(); bx = box(pg, '#view-9 .layer')
            pg.mouse.click(bx['x'] + (int(gap) + 5) / 1010 * a['w'], bx['y'] + (1 - (int(fc) - 90) / 1920) * a['h']); idle(pg, 300)
            side = pg.locator('#v9-side').inner_text(); pc = re.search(r'formula ([+-]?\d+\.\d+)%', side)
            rec(cid, f'cutoff {fc} Hz, gap {gap} Hz: the map cell formula is within 1% of the 30-run Monte Carlo median (NC1 tolerance)' + ('; the coincident-tones note appears' if gap == '0' else ''), pc is not None and abs(float(pc.group(1))) <= 1 and ('coincide' in side if gap == '0' else True), side.replace('\n', ' | ')[:160], abs(float(pc.group(1))) if pc else None, 1.0)
        for text, why in (('abc', 'text'), ('-5', 'a negative number'), ('', 'empty'), ('1e999', 'an overflowing number'), ('12,5', 'a decimal comma')):
            fresh(pg); set_field(pg, 'f-fc', text)
            rec('I1 ' + why, f'cutoff field given {why} ({text!r}): rejected, last valid value stays, a message names the limit', state(pg)['fc'] == 700 and ('Hz' in msg(pg) or 'number' in msg(pg)), msg(pg))
        fresh(pg); set_field(pg, 'f-fc', '1,200'); rec('I2', 'a thousands comma is accepted: 1,200 -> 1,200 Hz', state(pg)['fc'] == 1200)
        fresh(pg); set_field(pg, 'f-sigma', '0.9'); rec('I3', 'noise 0.9 (above 0.8) is refused with a message', state(pg)['sigma'] == 0.25 and msg(pg) != '')
        fresh(pg); set_field(pg, 'f-gap', '2000'); rec('I4', 'gap 2,000 Hz (above 1,500) is refused with a message', state(pg)['fI'] == 1200 and msg(pg) != '')
        rec('I5', 'no console error or warning during the boundary and invalid-input checks', len(console) == n0 == 0, str(console[:3]))

        # ------------------------------------------------------------ values read off the page (compared with SciPy by tools/compare_results.py)
        fresh(pg)
        t5 = pg.evaluate("() => window.__n2s.cards[5].readout.textContent"); t7 = pg.evaluate("() => window.__n2s.cards[7].readout.textContent")
        t8 = pg.evaluate("() => window.__n2s.cards[8].readout.textContent"); t9 = pg.locator('#v9-side').inner_text(); t1 = pg.evaluate("() => window.__n2s.cards[1].readout.textContent"); t6 = pg.evaluate("() => window.__n2s.cards[6].readout.textContent")
        num = lambda pat, t: float(re.search(pat, t).group(1))
        page_values.update({'gain_db_440': num(r'at 440 Hz \((-?[\d.]+) dB\)', t5), 'gain_db_1200': num(r'at 1,200 Hz \((-?[\d.]+) dB\)', t5), 'pulse_delay_ms': num(r'peaks ([\d.]+) ms', t7),
            'expected_rmse_default': num(r'Expected error \(formula, order 4\)\s*([\d.]+)', t9), 'rmse_before_median': num(r'average error ([\d.]+) before', t8), 'rmse_after_median': num(r'before, ([\d.]+) after', t8),
            'pole_radius_max': num(r'radius (\d+\.\d+)', t6), 'snr_in_db_default': num(r'signal is (\d+\.\d+) dB above', t1)})
        rec('V1', 'page values read for the comparison with SciPy', len(page_values) == 8, json.dumps(page_values))

        # ------------------------------------------------------------ KEYBOARD and audience tasks
        fresh(pg); pg.evaluate("() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }")
        seen = []
        for _ in range(170):
            pg.keyboard.press('Tab')
            d = pg.evaluate("() => { const a = document.activeElement; if (!a || a === document.body) return null; const v = a.closest('.view'); return {tag: a.tagName.toLowerCase(), id: a.id || '', cls: (a.getAttribute('class') || '').split(' ')[0], view: v ? Number(v.dataset.view) : null}; }")
            if d: seen.append(d)
        ids = {d['id'] for d in seen}; layers = {d['view'] for d in seen if d['cls'] in ('layer', 'plotsvg')}; poles = [d for d in seen if d['cls'] == 'pole']
        need = {'f-fc', 'f-order', 'f-sigma', 'f-gap', 'f-family', 'btn-play', 'btn-step', 'btn-reset', 'reduce', 'v1-sigma', 'v4-win', 'v4-drift', 'v7-pw'}
        rec('K1', 'Tab reaches every global control and the controls inside the views', need <= ids, f'missing {sorted(need - ids)}')
        rec('K1b', 'Tab reaches the interactive plots of views 1, 2, 3, 5, 8, 9 and the poles of view 6', {1, 2, 3, 5, 8, 9} <= layers and len(poles) >= 4, f'plots {sorted(v for v in layers if v)}, poles {len(poles)}')
        fresh(pg); f = pg.locator('#f-gap'); f.focus(); pg.keyboard.press('Control+A'); pg.keyboard.type('100'); pg.keyboard.press('Enter'); idle(pg)
        t1b = pg.locator('#v9-side').inner_text(); fresh(pg); t1a = pg.locator('#v9-side').inner_text()
        rec('T1', 'T1 by keyboard: expected error 0.1004 with the unwanted tone at 1,200 Hz and 0.3935 at 540 Hz (700 Hz cutoff)', '0.1004' in t1a and '0.3935' in t1b, '')
        rec('T2', 'T2: view 5 states the gain at 1,200 Hz (about -41 dB; within 5 dB of the answer key)', abs(page_values['gain_db_1200'] + 41) <= 5, f"{page_values['gain_db_1200']} dB")
        pg.locator('#view-5 svg.plotsvg').focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('Shift+ArrowRight'); idle(pg)
        rec('T2b', 'view 5 by keyboard: arrows move the cutoff 10 Hz, Shift+arrow 100 Hz (700 -> 820 Hz)', state(pg)['fc'] == 820, f"fc={state(pg)['fc']}")
        fresh(pg); r = pg.locator('#view-7 input[name=v7-mode][value=causal]'); r.focus(); pg.keyboard.press('Space'); idle(pg)
        t7 = pg.evaluate("() => window.__n2s.cards[7].readout.textContent"); pic7 = pg.evaluate("() => window.__n2s.cards[7].pic.textContent")
        rec('T3', 'T3 by keyboard: view 7 shows the real-time version alone and says a live monitor can use it; its picture says the two-pass version needs the future', state(pg)['pulseMode'] == 'causal' and 'live monitor can use this version' in t7 and 'needs the future' in pic7)
        best = pg.evaluate("() => { const M = window.__n2s.model, st = window.__n2s.store.get(); let b = 1e9, f = 0; for (let fc = 100; fc <= 2000; fc += 20) { const v = M.expectedCell(st, fc, 100); if (v < b) { b = v; f = fc; } } return {b, f}; }")
        rec('T4a', 'T4: with the tones 100 Hz apart no cutoff gets the expected error below 0.15; the best is about 0.25 near 525 Hz', best['b'] > 0.15 and abs(best['b'] - 0.25) < 0.02 and abs(best['f'] - 525) <= 30, f"best {best['b']:.4f} at {best['f']} Hz")
        pg.locator('#view-9 .layer').focus()
        for _ in range(66): pg.keyboard.press('ArrowLeft')
        for _ in range(9): pg.keyboard.press('ArrowDown')
        pg.keyboard.press('Enter'); idle(pg, 300); st = state(pg)
        rec('T4b', 'T4 by keyboard: arrows move over the map and Enter applies the cell (gap 100 Hz, cutoff 520 Hz) and runs its Monte Carlo check', st['fI'] == 540 and st['fc'] == 520 and 'median' in pg.locator('#v9-side').inner_text(), f"fc={st['fc']} fI={st['fI']}")
        if has_ecg:
            fresh(pg); r = pg.locator('#view-1 input[name=mode1][value=observation]'); r.focus(); pg.keyboard.press('ArrowRight') if not r.is_checked() else None; r.check(); idle(pg)
            how8 = pg.locator('#view-8 .howlist').inner_text(); met8 = pg.locator('#v8-met').inner_text()
            rec('T5', 'T5: in observation mode view 8 says the error is measured against the recorded reference, not the true heartbeat', 'distance to the reference record' in met8 and "not the patient's true heartbeat" in how8, met8.replace('\n', ' | ')[:140])
            badges = pg.evaluate("() => [1,2,3,4,5,6,7,8,9].map(n => document.querySelector('#view-' + n + ' .badge').textContent)")
            rec('T5b', 'observation mode: views 1-5, 7 and 8 carry the Observation badge; view 6 (the same filter in both modes) says so; view 9 (the tone-model map) keeps Simulation', badges[:5] + badges[6:8] == ['Observation (real ECG)'] * 7 and badges[5] == 'Filter (both modes)' and badges[8] == 'Simulation', str(badges))
            t3o = pg.evaluate("() => window.__n2s.cards[3].readout.textContent"); hat = pg.evaluate("() => !!document.querySelector('#view-3 .plot path[style*=\"url\"]') || document.querySelector('#view-3').innerHTML.includes('pattern')")
            rec('T5c', 'observation mode: view 3 band comes from Welch segments, is hatched and says so', 'Welch segments' in t3o and 'hatched' in t3o and hat, t3o[:120])
            fresh(pg)

        # ------------------------------------------------------------ CONTRAST (WCAG 2.2: 4.5:1 text, 3:1 graphics)
        pal = pg.evaluate("() => { const P = window.__n2s.plot; const o = {}; for (const k of ['want','unwant','noise','obs','filt','filter','muted','text','warn']) o[k] = P.contrast(P.COLOR[k], '#ffffff'); return o; }")
        rec('A1', 'every role colour has at least 4.5:1 against white (so lines also pass the 3:1 rule)', all(v >= 4.5 for v in pal.values()), ', '.join(f'{k} {v:.2f}' for k, v in pal.items()), min(pal.values()), 4.5)
        low = pg.evaluate("""() => {
          const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); const a = m[1].split(',').map(Number); return {r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1}; };
          const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
          const bgOf = (el) => { let e = el; while (e) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0.9) return c; e = e.parentElement; } return {r: 255, g: 255, b: 255, a: 1}; };
          const bad = []; let n = 0;
          document.querySelectorAll('body *').forEach(e => {
            if (e.closest('svg, .sr-only, .js-plotly-plot') || e.disabled || e.closest('[disabled]')) return;
            if (![...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim())) return;
            const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || !e.offsetParent && e.tagName !== 'BODY') return;
            const fg = parse(cs.color), bg = bgOf(e), L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.66 && parseInt(cs.fontWeight) >= 700); n++;
            if (ratio < (large ? 3 : 4.5)) bad.push((e.className || e.tagName) + ' ' + ratio.toFixed(2) + ' ' + e.textContent.trim().slice(0, 30));
          }); return {n, bad}; }""")
        rec('A2', f"all {low['n']} HTML text elements have enough contrast against their own background", not low['bad'], str(low['bad'][:5]))
        svgbad = pg.evaluate("""() => { const P = window.__n2s.plot, bad = []; let n = 0; document.querySelectorAll('svg text').forEach(t => { const f = t.getAttribute('fill'); if (!f || !/^#[0-9a-f]{6}$/i.test(f)) return; n++; const r = P.contrast(f, '#ffffff'); if (r < 4.5 && !t.closest('.callout') && f.toLowerCase() !== '#ffffff') bad.push(f + ' ' + r.toFixed(2) + ' ' + t.textContent.slice(0, 20)); }); return {n, bad: [...new Set(bad)]}; }""")
        rec('A3', f"text drawn in the hand-made figures with an explicit colour ({svgbad['n']} labels) has at least 4.5:1 against white", not svgbad['bad'], str(svgbad['bad'][:5]))

        # ------------------------------------------------------------ OFFLINE
        ctx.set_offline(True); fresh(pg)
        set_field(pg, 'f-fc', '1000'); set_field(pg, 'f-order', '5'); set_field(pg, 'f-sigma', '0.1'); set_field(pg, 'f-gap', '200')
        pg.locator('#btn-step').click(); pg.locator('#v4-drift').uncheck(); pg.locator('#view-9 button', has_text='Show data').click()
        if has_ecg: pg.evaluate("() => window.N2S.setMode('observation')")
        idle(pg, 400)
        net = [u for u in requests if not u.startswith(('file:', 'blob:', 'data:'))]
        rec('O1', 'offline: every control works and the page makes no network request after load', not net and not console, f'requests {net[:3]} console {console[:2]}')
        ctx.set_offline(False)

        # ------------------------------------------------------------ EXPORT AND TOGGLES
        fresh(pg); ok_all, info = True, []
        for n in range(1, 10):
            btn = pg.locator(f'#view-{n} button', has_text='Download CSV'); btn.scroll_into_view_if_needed()
            with pg.expect_download() as dl: btn.click()
            text = open(dl.value.path(), encoding='utf-8').read(); rows = list(csv.reader(io.StringIO(text)))
            good = len(rows) >= 2 and all(len(r) == len(rows[0]) for r in rows) and not re.search(r'NaN|Infinity|undefined', text)
            ok_all &= good; info.append(f'view {n}: {len(rows) - 1} x {len(rows[0])}' + ('' if good else ' BAD'))
        rec('E1', 'Download CSV from every view: rectangular tables with a header, no NaN', ok_all, '; '.join(info))
        pg.locator('#view-3 button', has_text='data as table').click(); o1 = pg.locator('#tbl-3').is_visible(); pg.locator('#view-3 button', has_text='Hide data table').click(); o2 = pg.locator('#tbl-3').is_visible()
        rec('E2', 'the "show data as table" toggle opens and closes a real table', o1 and not o2)
        l0 = state(pg)['layers']
        for k in ('ref', 'obs', 'fil'): cb = pg.locator(f'#view-8 input[data-l={k}]'); cb.uncheck(); cb.check()
        rec('E3', 'every layer toggle in view 8 is reversible', state(pg)['layers'] == l0)
        pg.screenshot(path=str(SHOTS / 'desktop_1366.png'), full_page=True)

        # ------------------------------------------------------------ SPEED (proposal: visible update within 100 ms)
        fresh(pg); pg.locator('#view-5').scroll_into_view_if_needed()
        pg.evaluate("() => { window.__n2s.stats.latencies.length = 0; window.__n2s.stats.ensLatencies.length = 0; }")
        bx = box(pg, '#view-5 svg.plotsvg'); x0 = pg.evaluate("() => window.__n2s.cards[5].geo.sx(700)"); x1 = pg.evaluate("() => window.__n2s.cards[5].geo.sx(2400)")
        pg.mouse.move(bx['x'] + x0, bx['y'] + 160); pg.mouse.down()
        for i in range(1, 61): pg.mouse.move(bx['x'] + x0 + (x1 - x0) * i / 60, bx['y'] + 160); pg.wait_for_timeout(20)
        pg.mouse.up(); idle(pg, 300)
        lat = sorted(pg.evaluate("() => window.__n2s.stats.latencies.slice()")); ens = sorted(pg.evaluate("() => window.__n2s.stats.ensLatencies.slice()"))
        p95 = lat[int(0.95 * (len(lat) - 1))]; e95 = ens[int(0.95 * (len(ens) - 1))] if ens else None
        full = sorted(pg.evaluate("() => window.__n2s.stats.fullLatencies.slice()")); f95 = full[int(0.95 * (len(full) - 1))] if full else None
        rec('S1', 'dragging the cutoff line with the 30-run ensemble on: p95 time from the change to the views on screen redrawn is at most 100 ms', len(lat) >= 20 and p95 <= 100, f'n={len(lat)}, median {statistics.median(lat):.1f} ms, p95 {p95:.1f} ms; all dependent views (incl. off-screen) p95 {f95:.1f} ms' if f95 else '', p95, 100)
        rec('S1b', 'same drag: p95 time for the Web Worker to return the 30-run metrics and view 8 to redraw is at most 100 ms', e95 is not None and e95 <= 100, f'n={len(ens)}, median {statistics.median(ens):.1f} ms, p95 {e95:.1f} ms' if ens else 'no results', e95, 100)
        pg.locator('#view-1').scroll_into_view_if_needed(); idle(pg)
        ts = []
        for sg in (0.37, 0.41, 0.29, 0.33, 0.45):
            ts.append(pg.evaluate("(sg) => { const S = window.__n2s.store, t0 = performance.now(); S.set({sigma: sg}); S.flushNow(); return performance.now() - t0; }", sg)); idle(pg)
        full = sorted(pg.evaluate("() => window.__n2s.stats.fullLatencies.slice(-5)"))
        rec('S2', 'a new noise level: the views on screen redraw within 100 ms (the rest follow in the next frame, the ensemble from the worker)', max(ts) <= 100, f'on-screen update {min(ts):.0f}-{max(ts):.0f} ms; all seven views {full[0]:.0f}-{full[-1]:.0f} ms', max(ts), 100)
        boot = pg.evaluate("() => window.N2S.bootMs"); rec('S3', 'first draw of all nine views in under 1 s', boot < 1000, f'{boot:.0f} ms', boot, 1000)
        ctx.close()

        # ------------------------------------------------------------ REDUCED MOTION
        ctx2 = b.new_context(viewport={'width': 1366, 'height': 900}, reduced_motion='reduce'); p2 = ctx2.new_page(); e2 = []
        p2.on('console', lambda m: e2.append(m.text) if m.type == 'error' else None); p2.on('pageerror', lambda e: e2.append(str(e)))
        p2.goto(URL); p2.wait_for_function("() => window.__n2s && window.__n2s.ready"); idle(p2, 500)
        rec('M1', 'with prefers-reduced-motion the page starts with Reduce motion on and Play disabled', state(p2)['reduced'] and p2.locator('#btn-play').is_disabled())
        p2.keyboard.press('Space'); p2.wait_for_timeout(200)
        rec('M2', 'Space does not start any motion; a message points to Step', not state(p2)['playing'] and 'Step' in p2.locator('#msg').inner_text())
        d0 = p2.evaluate(HASH); p2.wait_for_timeout(900); rec('M3', 'nothing moves by itself (all nine views identical after 0.9 s)', d0 == p2.evaluate(HASH))
        p2.evaluate("() => { window.__mut = 0; new MutationObserver(() => window.__mut++).observe(window.__n2s.cards[6].plot, {childList: true, subtree: true}); }")
        f = p2.locator('#f-order'); f.click(); f.fill('6'); f.press('Enter'); p2.wait_for_timeout(900)
        rec('M4', 'changing the order moves the poles in one step (no glide)', p2.evaluate('() => window.__mut') <= 2, f"{p2.evaluate('() => window.__mut')} redraws")
        d0 = p2.evaluate(HASH); p2.locator('#btn-step').click(); p2.wait_for_timeout(250); d1 = p2.evaluate(HASH)
        rec('M5', 'Step replaces Play with reduced motion: waves (2) and pulse (7) advance one frame; the sieve (5) keeps its static fallback, as Section 4.6 says', {n for n in ALL if d1[str(n)] != d0[str(n)]} == {2, 7}, str(sorted(n for n in ALL if d1[str(n)] != d0[str(n)])))
        rec('M6', 'no console errors with reduced motion', not e2, str(e2[:2])); ctx2.close()

        # ------------------------------------------------------------ 390 px LAYOUT
        ctx3 = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True); p3 = ctx3.new_page(); e3 = []
        p3.on('console', lambda m: e3.append(m.text) if m.type == 'error' else None); p3.on('pageerror', lambda e: e3.append(str(e)))
        p3.goto(URL); p3.wait_for_function("() => window.__n2s && window.__n2s.ready"); idle(p3, 800)
        lay = p3.evaluate("""() => { const vw = document.documentElement.clientWidth, o = {vw, sw: document.documentElement.scrollWidth, cards: []};
          for (let n = 1; n <= 9; n++) { const v = document.getElementById('view-' + n), r = v.getBoundingClientRect(); let right = r.right; v.querySelectorAll('svg, .js-plotly-plot').forEach(s => { right = Math.max(right, s.getBoundingClientRect().right); }); o.cards.push({n, left: r.left, right}); }
          let small = []; document.querySelectorAll('button, input, select, summary').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.width < 24 || r.height < 24) && !e.closest('.sr-only')) small.push(e.id || e.name || e.type); }); o.small = small;
          let mf = 99; document.querySelectorAll('svg text').forEach(t => { const f = parseFloat(getComputedStyle(t).fontSize); if (f < mf) mf = f; }); o.minFont = mf; return o; }""")
        rec('L1', '390 px: all nine views are inside the screen width, with no sideways scroll', all(c['left'] >= 0 and c['right'] <= lay['vw'] + 0.5 for c in lay['cards']) and lay['sw'] <= lay['vw'] + 1, f"viewport {lay['vw']}, page {lay['sw']}, rights {[round(c['right']) for c in lay['cards']]}")
        rec('L2', '390 px: buttons, fields and selects are at least 24 x 24 px (WCAG 2.2 target size)', not lay['small'], str(lay['small'][:6]))
        rec('L3', '390 px: the smallest text in the figures is at least 10 px', lay['minFont'] >= 10, f"min {lay['minFont']} px", lay['minFont'], 10)
        for n in range(1, 10): p3.locator(f'#view-{n}').screenshot(path=str(SHOTS / f'mobile_390_view{n}.png'))
        rec('L4', 'no console errors at 390 px', not e3, str(e3[:2])); ctx3.close()

        # ------------------------------------------------------------ SERVED OVER HTTP (README's local static server)
        httpd = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        p4 = b.new_page(); reqs = []; e4 = []
        p4.on('pageerror', lambda e: e4.append(str(e))); p4.on('console', lambda m: e4.append(m.text) if m.type == 'error' else None)
        p4.goto(f'http://127.0.0.1:{httpd.server_port}/index.html'); p4.wait_for_function("() => window.__n2s && window.__n2s.ready"); idle(p4, 500)
        p4.on('request', lambda r: reqs.append(r.url)); set_field(p4, 'f-fc', '900'); idle(p4)
        src = p4.evaluate("() => document.getElementById('datapanel').textContent")
        rec('H1', 'served over http (python -m http.server): the page fetches the CSV files in data/, works, and requests nothing after load', 'fetched the CSV files' in src and not reqs and not e4, f'requests after load {reqs[:2]}; errors {e4[:2]}')
        httpd.shutdown(); b.close()

    passed = sum(c['passed'] for c in checks)
    out = {'generated': time.strftime('%Y-%m-%dT%H:%M:%S'), 'browser': 'Chromium (Playwright, headless)', 'summary': {'total': len(checks), 'passed': passed, 'failed': [c['id'] + ': ' + c['what'] for c in checks if not c['passed']]},
           'checks': checks, 'page_values': page_values}
    json.dump(out, open(OUT / 'results.json', 'w'), indent=1)
    print(f'\n{passed}/{len(checks)} passed')
    return 0 if passed == len(checks) else 1


if __name__ == '__main__':
    sys.exit(main())
