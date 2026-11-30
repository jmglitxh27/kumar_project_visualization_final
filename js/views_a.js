/* views_a.js - Step 1, what you start with: views 1 to 3 (proposal Section 4.5 and Figure 1). */
(function () {
  'use strict';
  const P = window.N2S.plot, M = window.N2S.model, S = window.N2S.store, D = window.DSP;
  const { COLOR, el, fmt, thousands, clamp } = P;
  const V = window.N2S.views = window.N2S.views || {};
  const say = (t, k) => window.N2S.say(t, k);
  const isObs = (st) => st.mode === 'observation';
  const MIN_W = 16;

  /* =========================================================== View 1: Record explorer */
  V[1] = {
    meta: {
      tier: 'context', title: 'Record explorer',
      headline: (st) => isObs(st) ? 'The heartbeat is buried in noise.' : 'The wanted tone is buried in noise.',
      look: (st) => isObs(st) ? 'Look for: the electrode noise hides the blue dashed heartbeat.' : 'Look for: wiggles hide the blue dashed tone.',
      howto: [
        ['a', () => 'Switch between simulated data and a real heartbeat recording; a badge on every view says which one you are looking at.'],
        ['b', () => 'Drag a box on the top strip to zoom into any moment. Views 2 and 8 follow your choice.'],
        ['c', (st) => isObs(st) ? 'Dark line: what a sensor records. Blue dashed: the reference record. Slide the noise level (SNR) and watch the gap change.' : 'Dark line: what a sensor records. Blue dashed: the hidden true tone. Slide the noise level and watch the gap change.'],
      ],
      fidelity: 'Morphological fidelity is abstract (line charts, no ECG paper grid). In simulation the slider changes the model (Simulation interaction).',
      audit: { gains: 'sample order and amplitude', loses: 'nothing about frequency, because that is view 3', false: 'the straight line drawn between samples implies a continuous signal, so markers appear when fewer than about 100 samples are in view' },
    },
    init(c) {
      const loc = c.local;
      loc.innerHTML = `
        <div class="modesw"><span class="cl">a</span><fieldset class="seg" aria-label="Data mode"><legend class="sr-only">Data mode</legend>
          <label><input type="radio" name="mode1" value="simulation" checked> Simulation</label>
          <label><input type="radio" name="mode1" value="observation"> Real heartbeat</label></fieldset></div>
        <div class="simonly row1"><label for="v1-sigma">Noise level</label><input id="v1-sigma" type="range" min="0" max="0.8" step="0.01" value="0.25"><output id="v1-sigma-o"></output></div>
        <div class="obsonly row1"><label for="v1-rec">Heartbeat</label><select id="v1-rec"><option value="118">record 118</option><option value="119">record 119</option></select>
          <label for="v1-noise">Noise</label><select id="v1-noise"><option value="bw">baseline wander (bw)</option><option value="em">electrode motion (em)</option><option value="ma">muscle (ma)</option></select></div>
        <div class="obsonly row1"><label for="v1-snr">Noise level (SNR)</label><input id="v1-snr" type="range" min="0" max="5" step="1" value="3"><output id="v1-snr-o"></output></div>`;
      const SNRS = [24, 18, 12, 6, 0, -6];
      loc.querySelectorAll('input[name=mode1]').forEach(r => r.addEventListener('change', () => window.N2S.setMode(r.value)));
      const sg = loc.querySelector('#v1-sigma'); sg.addEventListener('input', () => S.set({ sigma: +sg.value }));
      loc.querySelector('#v1-rec').addEventListener('change', (e) => S.set({ ecgRecord: e.target.value }));
      loc.querySelector('#v1-noise').addEventListener('change', (e) => S.set({ ecgNoise: e.target.value }));
      const sn = loc.querySelector('#v1-snr'); sn.addEventListener('input', () => S.set({ snr: SNRS[+sn.value] }));
      c.SNRS = SNRS;
      c.plot.innerHTML = '<div class="pl" id="v1-over"></div><div class="pl" id="v1-detail"></div>';
      c.over = c.plot.querySelector('#v1-over'); c.detail = c.plot.querySelector('#v1-detail');
      c.layer = document.createElement('div'); c.layer.className = 'layer'; c.layer.tabIndex = 0;
      c.layer.setAttribute('role', 'slider'); c.layer.setAttribute('aria-label', 'Window on the whole record. Arrow keys move it, Shift and arrow keys resize it.');
      c.over.style.position = 'relative'; c.over.appendChild(c.layer);
      const toIdx = (px) => { const a = c.area, st = S.get(); return clamp(Math.round(a.xi(px) / 1000 * M.fs(st)), 0, M.N(st)); };
      P.drag(c.layer, c.layer, {
        start(x) {
          const st = S.get(), W = st.W, a = c.area, i = toIdx(x + a.l), x0 = a.x(1000 * W[0] / M.fs(st)) - a.l, x1 = a.x(1000 * W[1] / M.fs(st)) - a.l;
          c.drag = x > x0 - 4 && x < x0 + 4 ? { mode: 'l' } : x > x1 - 4 && x < x1 + 4 ? { mode: 'r' } : x > x0 && x < x1 ? { mode: 'move', grab: i - W[0], len: W[1] - W[0] } : { mode: 'new', a: i };
        },
        move(x) {
          const d = c.drag; if (!d) return; d.moved = true; const st = S.get(), N = M.N(st), i = toIdx(x + c.area.l); let W = st.W.slice();
          if (d.mode === 'move') { const s0 = clamp(i - d.grab, 0, N - d.len); W = [s0, s0 + d.len]; }
          else if (d.mode === 'l') W[0] = i; else if (d.mode === 'r') W[1] = i; else W = [Math.min(d.a, i), Math.max(d.a, i)];
          if (W[1] - W[0] < MIN_W) { if (d.mode !== 'new' || Math.abs(i - d.a) > 2) say('A window needs at least 16 samples (' + fmt(1000 * MIN_W / M.fs(st), 1) + ' ms). The previous window is kept.', 'warn'); return; }
          S.set({ W });
        },
        end() { const d = c.drag; c.drag = null; if (d && d.mode === 'new' && !d.moved) say('No samples in selection: a click selects nothing. Drag across the strip; a window needs at least 16 samples. The previous window is kept.', 'warn'); },
      });
      c.layer.addEventListener('keydown', (e) => {
        const st = S.get(), W = st.W.slice(), N = M.N(st), len = W[1] - W[0], step = Math.max(1, Math.round(len * 0.1));
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
        if (e.shiftKey) { const nw = W[1] + (e.key === 'ArrowRight' ? step : -step); if (nw - W[0] < MIN_W) { say('A window needs at least 16 samples. The previous window is kept.', 'warn'); return; } W[1] = Math.min(N, nw); }
        else { const s0 = clamp(W[0] + (e.key === 'ArrowRight' ? step : -step), 0, N - len); W[0] = s0; W[1] = s0 + len; }
        S.set({ W });
      });
    },
    draw(c, st) {
      const rec = M.record(st), fs = M.fs(st), N = M.N(st), trim = M.trim(st), obs = isObs(st), w = c.width;
      c.local.querySelectorAll('input[name=mode1]').forEach(r => { r.checked = r.value === st.mode; r.disabled = r.value === 'observation' && !M.ecg; });
      c.local.querySelectorAll('.simonly').forEach(e => e.hidden = obs); c.local.querySelectorAll('.obsonly').forEach(e => e.hidden = !obs);
      const snrTxt = (v) => !Number.isFinite(v) ? 'no noise' : (v >= 0 ? `signal is ${fmt(v, 1)} dB above noise` : `signal is ${fmt(-v, 1)} dB below noise`);
      c.local.querySelector('#v1-sigma').value = st.sigma;
      c.local.querySelector('#v1-sigma-o').textContent = `${fmt(st.sigma, 2)} a.u.: ${st.sigma === 0 && !obs ? 'no random noise' : snrTxt(M.snrIn(st))}`;
      if (obs) { c.local.querySelector('#v1-rec').value = st.ecgRecord; c.local.querySelector('#v1-noise').value = st.ecgNoise; c.local.querySelector('#v1-snr').value = c.SNRS.indexOf(st.snr); c.local.querySelector('#v1-snr-o').textContent = `${st.snr} dB (heartbeat ${st.snr >= 0 ? 'above' : 'below'} the noise)`; }
      // ---- overview
      const tUnit = obs ? 1 : 1000, t0 = obs ? M.ecg.t0 : 0, T = (n) => t0 + n / fs * tUnit; // obs: seconds since record start
      const xr = [T(0), T(N)], ov = P.plotlyLayout(w, 118, { l: 46, r: 14, t: 8, b: 34 });
      const cols = Math.max(50, w - 60), per = N / cols, ex = [], ey = [];
      for (let k = 0; k < cols; k++) { const a = Math.floor(k * per), b = Math.max(a + 1, Math.floor((k + 1) * per)); let lo = Infinity, hi = -Infinity; for (let n = a; n < b; n++) { lo = Math.min(lo, rec.x[n]); hi = Math.max(hi, rec.x[n]); } ex.push(T(a), T(b - 1)); ey.push(lo, hi); }
      const yl = obs ? [Math.min(...ey) - 0.2, Math.max(...ey) + 0.2] : [-2.6, 2.6];
      const hatch = (x0, x1) => ({ x: [x0, x1, x1, x0, x0], y: [yl[0], yl[0], yl[1], yl[1], yl[0]], fill: 'toself', mode: 'lines', line: { width: 0 }, fillcolor: 'rgba(0,0,0,0)', fillpattern: { shape: '/', fgcolor: '#9aa3ad', size: 6, solidity: 0.25 } });
      const W0 = T(st.W[0]), W1 = T(st.W[1]);
      ov.xaxis = P.axis({ range: xr, title: { text: obs ? 'Time (s): whole 10 s excerpt' : 'Time (ms): whole recording', standoff: 2 } });
      ov.yaxis = P.axis({ range: yl, showgrid: false, title: { text: obs ? 'mV' : 'a.u.' }, nticks: 3 });
      ov.shapes = [{ type: 'rect', x0: W0, x1: W1, y0: yl[0], y1: yl[1], fillcolor: 'rgba(242,201,76,0.55)', line: { color: '#8a6d00', width: 1.5 }, layer: 'above' }];
      ov.annotations = [P.plotlyCallout(Math.min(W1 + (xr[1] - xr[0]) * 0.03, xr[1] - (xr[1] - xr[0]) * 0.02), yl[1] * 0.55, 'b', 'x', 'y', '#8a6d00')];
      P.plotly(c.over, [hatch(xr[0], T(trim)), hatch(T(N - trim), xr[1]), { x: ex, y: ey, mode: 'lines', line: { color: COLOR.obs, width: 1 } }], ov);
      c.area = P.plotArea(ov, xr, yl);
      Object.assign(c.layer.style, { left: c.area.l + 'px', top: c.area.t + 'px', width: c.area.w + 'px', height: c.area.h + 'px' });
      c.layer.setAttribute('aria-valuetext', `Window ${fmt(W0, obs ? 2 : 1)} to ${fmt(W1, obs ? 2 : 1)} ${obs ? 's' : 'ms'}`);
      // ---- detail
      const i0 = st.W[0], i1 = st.W[1], xs = [], yo = [], yr = [];
      for (let n = i0; n < i1; n++) { xs.push(1000 * n / fs - (obs ? 0 : 0)); yo.push(rec.x[n]); yr.push(rec.ref[n]); }
      const xd = xs.map(v => obs ? t0 + v / 1000 : v), dl = P.plotlyLayout(w, 230, { l: 46, r: 14, t: 34, b: 40 });
      const few = i1 - i0 < 100, dyl = obs ? [Math.min(...yo, ...yr) - 0.2, Math.max(...yo, ...yr) + 0.2] : [-2.6, 2.6];
      dl.xaxis = P.axis({ range: [xd[0], xd[xd.length - 1]], title: { text: obs ? 'Time (s): zoomed in' : 'Time (ms): zoomed in', standoff: 2 } });
      dl.yaxis = P.axis({ range: dyl, title: { text: obs ? 'mV' : 'a.u.' }, nticks: 5 });
      dl.annotations = [
        { xref: 'paper', yref: 'paper', x: 0, y: 1.17, xanchor: 'left', showarrow: false, text: '<b>dark line: what you record</b>', font: { color: COLOR.obs, size: 12 } },
        { xref: 'paper', yref: 'paper', x: 0, y: 1.06, xanchor: 'left', showarrow: false, text: obs ? '<b>blue dashed: the reference record</b>' : '<b>blue dashed: the hidden true tone</b>', font: { color: COLOR.want, size: 12 } },
        P.plotlyCallout(xd[Math.floor(xd.length * 0.5)], dyl[1] * 0.82 + dyl[0] * 0.18, 'c'),
      ];
      const edge = [];
      if (i0 < trim) edge.push(hatch(xd[0], obs ? t0 + trim / fs : 1000 * trim / fs));
      if (i1 > N - trim) edge.push(hatch(obs ? t0 + (N - trim) / fs : 1000 * (N - trim) / fs, xd[xd.length - 1]));
      edge.forEach(h => { h.y = [dyl[0], dyl[0], dyl[1], dyl[1], dyl[0]]; });
      P.plotly(c.detail, edge.concat([
        { x: xd, y: yr, mode: 'lines', line: { color: COLOR.want, width: 2.4, dash: 'dash' } },
        { x: xd, y: yo, mode: few ? 'lines+markers' : 'lines', line: { color: COLOR.obs, width: 1.5 }, marker: { size: 4, color: COLOR.obs } },
      ]), dl);
      const unit = obs ? 's' : 'ms';
      c.readout.textContent = `Window ${fmt(xd[0], obs ? 3 : 1)} to ${fmt(xd[xd.length - 1], obs ? 3 : 1)} ${unit} (${i1 - i0} samples, each ${fmt(1000 / fs, obs ? 2 : 3)} ms)${few ? '; samples drawn as dots' : ''}. ` +
        (obs ? `Record ${st.ecgRecord} with ${st.ecgNoise} noise mixed at ${st.snr} dB SNR (noise gain ${fmt(rec.g, 3)}).` : `Noise level ${fmt(st.sigma, 2)} a.u.: ${st.sigma === 0 ? 'no random noise; ' : ''}${snrTxt(M.snrIn(st))} (unwanted tone and noise together).`);
    },
    summary(st) { const obs = isObs(st); return obs ? `The 10 s heartbeat recording ${st.ecgRecord} with ${st.ecgNoise} noise at ${st.snr} dB SNR; the chosen window is drawn against the reference record.` : `The whole 1.024 s recording, and the chosen window (${fmt(1000 * st.W[0] / 8000, 1)} to ${fmt(1000 * st.W[1] / 8000, 1)} ms) drawn against the hidden 440 Hz tone. Noise level ${fmt(st.sigma, 2)}.`; },
    table(st) { const r = M.record(st), fs = M.fs(st), rows = []; for (let n = st.W[0]; n < st.W[1]; n++) rows.push([n, fmt(1000 * n / fs, 3), fmt(r.ref[n], 5), fmt(r.x[n], 5)]); return { header: ['sample', 'time_ms', isObs(st) ? 'reference_mv' : 'reference', isObs(st) ? 'observed_mv' : 'observed'], rows }; },
  };

  /* =========================================================== View 2: Waves add (animated) */
  V[2] = {
    meta: {
      tier: 'context', title: 'Waves add', animated: true,
      headline: (st) => isObs(st) ? 'A recording is the heartbeat plus noise.' : 'A recording is three waves added up.',
      look: (st) => isObs(st) ? 'Look for: at the dotted line, heartbeat + noise = recording.' : 'Look for: at the dotted line, 1 + 2 + 3 = recording.',
      howto: [
        ['a', (st) => isObs(st) ? 'Rows: the heartbeat (reference), no second tone in this mode, the electrode noise, and the sum.' : 'Four rows: the wanted tone, the unwanted tone, the random noise, and the sum. Faster waves mean higher pitch; taller waves mean louder.'],
        ['b', () => 'The dotted line reads all four rows at the same instant, so you can check that they really add up.'],
        ['c', (st) => isObs(st) ? 'Only the bottom row is what a sensor sees. The heartbeat is hidden inside it.' : 'Only the bottom row is what a sensor sees. The wanted tone is hidden inside it.'],
      ],
      fidelity: 'Dynamic, Functional: it shows the additive mechanism, not just change.',
      audit: { gains: 'superposition', loses: 'nothing needed here', false: 'scrolling suggests waves travelling in space, so the caption says "time series, not propagation" and step mode removes the motion' },
    },
    init(c) {
      c.svg = el('svg', { class: 'plotsvg', tabindex: 0, role: 'img', 'aria-label': 'Four strips. Arrow keys move the cursor, Escape removes it.' }, c.plot);
      c.offset = 0;
      const toIdx = (x) => { const g = c.geo; if (!g) return null; return clamp(Math.round(g.sx.invert(x)), g.s0, g.s0 + g.len - 1); };
      c.svg.addEventListener('pointermove', (e) => { const [x] = P.pointer(c.svg, e); if (c.geo && x >= c.geo.L && x <= c.geo.R) S.set({ cursor: toIdx(x) - c.offset }); });
      c.svg.addEventListener('pointerleave', () => S.set({ cursor: null }));
      c.svg.addEventListener('keydown', (e) => {
        const st = S.get();
        if (e.key === 'Escape') { S.set({ cursor: null }); return; }
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
        const cur = st.cursor === null ? Math.round((st.W[0] + st.W[1]) / 2) : st.cursor;
        S.set({ cursor: clamp(cur + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1), st.W[0], st.W[1] - 1) });
      });
    },
    /** Called by the animation loop (not a store render): advance the time offset by one frame. */
    frame(c, dt) { const st = S.get(), N = M.N(st), len = st.W[1] - st.W[0]; c.offset = (c.offset + Math.max(1, Math.round(dt * M.fs(st) * 0.004))) % Math.max(1, N - len - st.W[0]); this.render(c, st); },
    draw(c, st, changed) { if (changed && (changed.has('W') || changed.has('mode'))) c.offset = 0; this.render(c, st); },
    render(c, st) {
      const rec = M.record(st), obs = isObs(st), fs = M.fs(st), N = M.N(st), w = c.width, svg = c.svg;
      const len = st.W[1] - st.W[0], s0 = Math.min(st.W[0] + c.offset, N - len), h = 352;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = '';
      P.arrowDefs(svg, 'arr2', COLOR.muted);
      const L = 84, R = w - 12, top = 30, laneH = 62, gap = 10, sx = P.scale(s0, s0 + len - 1, L, R);
      c.geo = { sx, L, R, s0, len };
      const lanes = obs
        ? [['heartbeat', COLOR.want, rec.ref, 'reference'], ['second tone', COLOR.unwant, null, 'none in this mode'], ['noise', COLOR.noise, rec.n, st.ecgNoise + ' noise'], ['recorded', COLOR.obs, rec.x, '']]
        : [['wanted', COLOR.want, rec.ref, ''], ['unwanted', COLOR.unwant, rec.i, ''], ['noise', COLOR.noise, rec.n, ''], ['recorded', COLOR.obs, rec.x, '']];
      let amp = 2.3; if (obs) { amp = 0; for (const ln of lanes) if (ln[2]) for (let n = s0; n < s0 + len; n++) amp = Math.max(amp, Math.abs(ln[2][n] - (ln[0] === 'heartbeat' || ln[0] === 'recorded' ? D.mean(rec.ref) : 0))); amp *= 1.1; }
      const g = el('g', null, svg), cur = st.cursor === null ? null : clamp(st.cursor + c.offset, s0, s0 + len - 1);
      const vals = [];
      lanes.forEach(([name, col, arr, note], k) => {
        const y0 = top + k * (laneH + gap), mid = y0 + laneH / 2, base = obs && (name === 'heartbeat' || name === 'recorded') ? D.mean(rec.ref) : 0, sy = P.scale(-amp, amp, y0 + laneH, y0);
        if (k === 3) el('rect', { x: L - 4, y: y0 - 3, width: R - L + 8, height: laneH + 6, fill: '#eef1f5', rx: 4 }, g);
        el('line', { x1: L, x2: R, y1: y0 + laneH + 2, y2: y0 + laneH + 2, stroke: COLOR.muted, 'stroke-width': 1 }, g);
        P.label(g, L - 8, mid + 4, name, { 'text-anchor': 'end', fill: col, 'font-weight': 700, class: 'dlabel lane' });
        if (k > 0) el('text', { x: 18, y: y0 - 1, 'text-anchor': 'middle', class: 'opsign' }, g, k === 3 ? '=' : '+');
        if (!arr) { P.label(g, (L + R) / 2, mid + 4, note, { 'text-anchor': 'middle', fill: COLOR.muted }); vals.push(0); return; }
        let d = ''; for (let n = s0; n < s0 + len; n++) d += (n === s0 ? 'M' : 'L') + sx(n).toFixed(1) + ' ' + sy(arr[n] - base).toFixed(1);
        el('path', { d, fill: 'none', stroke: col, 'stroke-width': k === 3 ? 2.4 : 2, 'stroke-linejoin': 'round' }, g);
        if (note && obs) P.label(g, R - 4, y0 + 12, note, { 'text-anchor': 'end', fill: COLOR.muted, class: 'tick' });
        const rd = cur !== null ? cur : Math.round(s0 + len / 2); vals.push(arr[rd] - base);
        el('circle', { cx: sx(rd), cy: sy(arr[rd] - base), r: 4.5, fill: col, stroke: '#fff', 'stroke-width': 1.5 }, g);
      });
      const rd = cur !== null ? cur : Math.round(s0 + len / 2);
      el('line', { x1: sx(rd), x2: sx(rd), y1: top - 6, y2: top + 4 * (laneH + gap) - gap + 4, stroke: COLOR.text, 'stroke-width': 1.6, 'stroke-dasharray': '2 3' }, g);
      P.callout(g, L + 12, 14, 'a'); P.callout(g, sx(rd) + 14, top + laneH + 14, 'b'); P.callout(g, L + 12, top + 3 * (laneH + gap) + 4, 'c');
      if (!st.reduced) { const ay = top + laneH + 16; el('line', { x1: R - 10, x2: R - 90, y1: ay, y2: ay, stroke: COLOR.muted, 'stroke-width': 1.5, 'marker-end': 'url(#arr2)' }, g); P.label(g, R - 50, ay - 6, 'scrolls this way', { 'text-anchor': 'middle', fill: COLOR.muted, class: 'tick' }); }
      const by = top + 4 * (laneH + gap) - gap + 4, U = obs ? 1 : 1000, T0 = obs ? M.ecg.t0 : 0, tt = (n) => T0 + U * n / fs, ticks = P.ticks(tt(s0), tt(s0 + len - 1), Math.max(3, Math.floor((R - L) / 70)));
      ticks.forEach(t => { const x = sx((t - T0) * fs / U); if (x < L - 1 || x > R + 1) return; el('line', { x1: x, x2: x, y1: by, y2: by + 4, stroke: COLOR.muted }, g); el('text', { x, y: by + 16, 'text-anchor': 'middle', class: 'tick' }, g, fmt(t, Math.abs(t % 1) > 1e-9 ? (obs ? 2 : 1) : 0)); });
      el('text', { x: (L + R) / 2, y: by + 32, 'text-anchor': 'middle', class: 'axlabel' }, g, obs ? 'Time (s): a time series, not propagation' : 'Time (ms): a time series, not propagation');
      c.vals = { t: obs ? M.ecg.t0 + rd / fs : 1000 * rd / fs, unit: obs ? 's' : 'ms', v: vals, obs };
      const sum = vals[0] + vals[1] + vals[2];
      c.readout.textContent = `At ${obs ? fmt(M.ecg.t0 + rd / fs, 3) + ' s' : fmt(1000 * rd / fs, 3) + ' ms'}: ${obs ? `heartbeat ${fmt(vals[0], 2)} + noise ${fmt(vals[2], 2)} = recorded ${fmt(vals[3], 2)} mV (relative to the record's mean)` : `wanted ${fmt(vals[0], 2)} + unwanted ${fmt(vals[1], 2)} + noise ${fmt(vals[2], 2)} = recorded ${fmt(vals[3], 2)} a.u. (check: ${fmt(sum, 2)})`}. Scrolled by t0 = ${fmt(1000 * c.offset / fs, 1)} ms.`;
      if (c.picture) c.picture(st);
    },
    summary(st) { return isObs(st) ? 'Three strips over the chosen window: the heartbeat, the electrode noise and their sum, with a cursor that reads all of them at one instant.' : 'Four strips over the chosen window: the wanted tone, the unwanted tone, the noise and their sum, with a cursor that reads all four at one instant.'; },
    table(st) { const r = M.record(st), rows = []; for (let n = st.W[0]; n < st.W[1]; n++) rows.push([n, fmt(1000 * n / M.fs(st), 3), fmt(r.ref[n], 5), r.i ? fmt(r.i[n], 5) : '', fmt(r.n[n], 5), fmt(r.x[n], 5)]); return { header: ['sample', 'time_ms', 'wanted_or_reference', 'unwanted', 'noise', 'recorded'], rows }; },
  };

  /* =========================================================== View 3: Spectrum with ensemble band */
  const DBMIN = -90, DBMAX = 8;
  V[3] = {
    meta: {
      tier: 'context', title: 'Spectrum with ensemble band',
      headline: (st) => isObs(st) ? 'In pitch view, the heartbeat is low and the noise spreads.' : 'In pitch view, the tones are spikes.',
      look: (st) => isObs(st) ? 'Look for: most of the heartbeat sits below about 40 Hz.' : 'Look for: spikes above a quiet noise floor.',
      howto: [
        ['a', (st) => isObs(st) ? 'Gray band: how much the picture changes between short pieces (Welch segments) of the one recording. Hatched: this is a real record, not 30 noise runs.' : 'Gray band: how much the picture changes between 30 different random-noise runs. The dark line is the typical run.'],
        ['b', () => 'Drag across pitches to choose a band; the same band lights up in the other views.'],
        ['c', () => 'Numbers read out how loud each tone is. The decibel (dB) scale also shows the quiet noise floor. Point at the plot for the plain (linear) value.'],
      ],
      fidelity: 'Integrated validity cue: the band is hatched whenever fewer than 30 runs stand behind it or the mode is observation.',
      audit: { gains: 'frequency content', loses: 'timing (view 4 restores it)', false: 'the dB scale makes the noise floor look as important as the peaks, which the linear readout corrects' },
    },
    init(c) {
      c.plot.innerHTML = '<div class="pl" id="v3-plot"></div><p class="hover" id="v3-hover" aria-live="off"></p>';
      c.div = c.plot.querySelector('#v3-plot'); c.hover = c.plot.querySelector('#v3-hover');
      c.local.innerHTML = '<button type="button" class="small" id="v3-clear">Clear chosen band</button>';
      c.local.querySelector('#v3-clear').addEventListener('click', () => S.set({ B: null }));
      c.layer = document.createElement('div'); c.layer.className = 'layer'; c.layer.tabIndex = 0; c.layer.setAttribute('role', 'application');
      c.layer.setAttribute('aria-label', 'Spectrum. Drag to choose a band of pitches. Arrow keys move the band, Shift and arrow keys widen it, Escape clears it.');
      c.div.style.position = 'relative'; c.div.appendChild(c.layer);
      const f = (x) => clamp(c.area.xi(x + c.area.l), 0, c.fmax);
      P.drag(c.layer, c.layer, {
        start(x) { c.drag = { a: f(x) }; },
        move(x) { const d = c.drag; if (!d) return; d.moved = true; const b = f(x), lo = Math.min(d.a, b), hi = Math.max(d.a, b); if ((hi - lo) / c.binHz < 2) return; S.set({ B: [Math.round(lo * 10) / 10, Math.round(hi * 10) / 10] }); },
        end() { const d = c.drag; c.drag = null; if (d && !d.moved) say('No samples in selection: a band needs at least 2 spectrum bins. Drag across the plot. The previous band is kept.', 'warn'); },
      });
      c.layer.addEventListener('pointermove', (e) => { if (!c.area || c.drag) return; const r = c.layer.getBoundingClientRect(); c.hoverF = f(e.clientX - r.left); this.hoverText(c, S.get()); });
      c.layer.addEventListener('pointerleave', () => { c.hoverF = null; c.hover.textContent = ''; });
      c.layer.addEventListener('keydown', (e) => {
        const st = S.get(), fmax = c.fmax, step = fmax / 100;
        if (e.key === 'Escape') { S.set({ B: null }); return; }
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
        let B = st.B ? st.B.slice() : [fmax * 0.075, fmax * 0.225]; const d = e.key === 'ArrowRight' ? step : -step;
        if (e.shiftKey) B[1] = clamp(B[1] + d, B[0] + 2 * c.binHz, fmax); else { const wd = B[1] - B[0]; B[0] = clamp(B[0] + d, 0, fmax - wd); B[1] = B[0] + wd; }
        S.set({ B: B.map(v => Math.round(v * 10) / 10) });
      });
    },
    hoverText(c, st) {
      if (c.hoverF === null || c.hoverF === undefined || !c.spec) return;
      const k = Math.round(c.hoverF / c.binHz), v = c.spec.median[Math.min(k, c.spec.median.length - 1)];
      c.hover.textContent = `At ${fmt(k * c.binHz, isObs(st) ? 1 : 0)} Hz: ${fmt(v, 1)} dB, which is ${fmt(Math.pow(10, v / 20), 4)} ${isObs(st) ? 'mV' : 'a.u.'} on a straight (linear) scale.`;
    },
    draw(c, st) {
      const obs = isObs(st), spec = M.ensSpec(st), w = c.width, fs = M.fs(st);
      c.fmax = obs ? fs / 2 : 3000; c.binHz = spec ? spec.binHz : (obs ? 360 / 512 : fs / 8192); c.spec = spec;
      const lay = P.plotlyLayout(w, 300, { l: 50, r: 14, t: 12, b: 42 }), xr = [0, c.fmax], yr = [DBMIN, 16];
      lay.xaxis = P.axis({ range: xr, title: { text: 'Pitch (frequency, Hz)', standoff: 4 } }); lay.yaxis = P.axis({ range: yr, title: { text: obs ? 'Loudness (dB re 1 mV)' : 'Loudness (dB)' }, tickvals: [-80, -60, -40, -20, 0] });
      const data = [], shapes = [], ann = [];
      if (st.B) shapes.push({ type: 'rect', x0: st.B[0], x1: st.B[1], y0: DBMIN, y1: DBMAX, fillcolor: 'rgba(242,201,76,0.45)', line: { width: 0 }, layer: 'below' });
      if (spec) {
        const nb = Math.min(spec.median.length, Math.floor(c.fmax / spec.binHz) + 1), cols = Math.max(60, w - 70), per = Math.max(1, Math.floor(nb / cols)), bx = [], hi = [], lo = [], mx = [], my = [];
        for (let k0 = 0; k0 < nb; k0 += per) {
          let a = -Infinity, b = Infinity, m = -Infinity; for (let k = k0; k < Math.min(nb, k0 + per); k++) { a = Math.max(a, spec.p90[k]); b = Math.min(b, spec.p10[k]); m = Math.max(m, spec.median[k]); }
          bx.push(k0 * spec.binHz); hi.push(clamp(a, DBMIN, DBMAX)); lo.push(clamp(b, DBMIN, DBMAX)); mx.push(k0 * spec.binHz); my.push(clamp(m, DBMIN, DBMAX));
        }
        const invalid = obs || spec.K < 30;
        data.push({ x: bx.concat(bx.slice().reverse()), y: hi.concat(lo.slice().reverse()), fill: 'toself', mode: 'lines', line: { width: 0 }, fillcolor: 'rgba(107,114,128,0.30)', fillpattern: invalid ? { shape: '/', fgcolor: '#6b7280', size: 7, solidity: 0.35 } : undefined });
        data.push({ x: mx, y: my, mode: 'lines', line: { color: COLOR.obs, width: 1.3 } });
        c.peaks = [];
        if (!obs) {
          [[440, COLOR.want, 'wanted tone<br>440 Hz'], [st.fI, COLOR.unwant, `unwanted tone<br>${thousands(st.fI)} Hz`]].forEach(([f0, col, name], idx) => {
            const k = Math.round(f0 / spec.binHz); let kk = k; for (let j = Math.max(1, k - 4); j <= Math.min(nb - 2, k + 4); j++) if (spec.median[j] > spec.median[kk]) kk = j;
            const pk = D.interpolatePeak(spec.median, kk, spec.binHz); c.peaks.push(pk);
            data.push({ x: [pk.f, pk.f], y: [DBMIN, pk.db], mode: 'lines', line: { color: col, width: 2 } }, { x: [pk.f], y: [pk.db], mode: 'markers', marker: { color: col, size: 9, line: { color: '#fff', width: 1.5 } } });
            ann.push({ x: pk.f, y: pk.db, xref: 'x', yref: 'y', ax: idx ? 22 : 18, ay: idx ? 22 : -12, axref: 'pixel', ayref: 'pixel', xanchor: 'left', showarrow: true, arrowcolor: col, arrowwidth: 1.2, arrowhead: 0, text: `<b>${name}, ${fmt(pk.db, 1)} dB</b>`, font: { color: col, size: 12 }, align: 'left', bgcolor: 'rgba(255,255,255,0.85)' });
          });
          ann.push(P.plotlyCallout(c.fmax * 0.9, 4, 'c'));
        } else {
          let kk = 0; for (let k = 1; k < nb; k++) if (spec.median[k] > spec.median[kk]) kk = k;
          ann.push({ x: kk * spec.binHz, y: spec.median[kk], ax: 40, ay: -10, axref: 'pixel', ayref: 'pixel', showarrow: true, arrowhead: 0, arrowcolor: COLOR.want, xanchor: 'left', text: `<b>heartbeat energy, peak ${fmt(kk * spec.binHz, 1)} Hz</b>`, font: { color: COLOR.want }, bgcolor: 'rgba(255,255,255,0.85)' });
          ann.push(P.plotlyCallout(c.fmax * 0.5, -20, 'c'));
        }
        ann.push(P.plotlyCallout(c.fmax * 0.86, (spec.median[Math.round(nb * 0.86)] || -45) + 6, 'a', 'x', 'y', '#5b6472'));
        ann.push({ xref: 'paper', yref: 'y', x: 1, y: obs ? 10 : -58, xanchor: 'right', showarrow: false, text: obs ? 'noise and heartbeat overlap at low pitch' : 'noise floor: quiet but everywhere', font: { color: COLOR.muted, size: 12 } });
        ann.push({ xref: 'paper', yref: 'y', x: 1, y: obs ? -4 : -74, xanchor: 'right', showarrow: false, text: (obs ? '0 dB = 1 mV' : '0 dB = loudness of the wanted tone') + '<br>-20 dB = 10x weaker', font: { color: COLOR.muted, size: 11 }, align: 'right' });
        if (spec.stale) ann.push({ xref: 'paper', yref: 'paper', x: 0.5, y: 0.98, showarrow: false, text: 'updating the 30 runs…', font: { color: COLOR.muted, size: 11 } });
      } else ann.push({ xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, showarrow: false, text: obs ? 'computing the Welch segments…' : 'computing 30 noise runs…', font: { color: COLOR.muted } });
      if (st.B) ann.push(P.plotlyCallout((st.B[0] + st.B[1]) / 2, -80, 'b', 'x', 'y', '#8a6d00')); else ann.push(P.plotlyCallout(c.fmax * 0.2, -80, 'b', 'x', 'y', '#8a6d00'));
      lay.shapes = shapes; lay.annotations = ann;
      P.plotly(c.div, data, lay);
      c.area = P.plotArea(lay, xr, yr);
      Object.assign(c.layer.style, { left: c.area.l + 'px', top: c.area.t + 'px', width: c.area.w + 'px', height: c.area.h + 'px' });
      c.local.querySelector('#v3-clear').disabled = !st.B;
      let band = '';
      if (st.B) { const k0 = Math.ceil(st.B[0] / c.binHz), k1 = Math.floor(st.B[1] / c.binHz); band = k1 - k0 + 1 < 2 ? ' Chosen band: no samples in selection (n/a).' : ` Chosen band ${fmt(st.B[0], 0)} to ${fmt(st.B[1], 0)} Hz (${k1 - k0 + 1} bins).`; }
      c.readout.textContent = !spec ? 'Computing…' : obs
        ? `Median over ${spec.K} Welch segments of ${spec.L} samples (band: 10th to 90th percentile across segments, hatched because this is one real record).${band}`
        : `Median over ${spec.K} noise runs (band: 10th to 90th percentile). Peaks: ${c.peaks.map(p => `${fmt(p.f, 1)} Hz at ${fmt(p.db, 1)} dB`).join('; ')}. Scale note: 0 dB is the loudness of the wanted tone; every -20 dB is ten times smaller.${band}`;
      this.hoverText(c, st);
    },
    summary(st) { const s = M.ensSpec(st); if (!s) return 'Spectrum is being computed.'; return isObs(st) ? `Spectrum of the mixed heartbeat record: energy concentrated at low pitch, with the ${st.ecgNoise} noise spread across it.` : `Spectrum of the recording: a peak near 440 Hz at about 0 dB and one near ${thousands(st.fI)} Hz at about -4.4 dB, above a noise floor around -45 dB.`; },
    table(st) { const s = M.ensSpec(st); if (!s) return { header: ['freq_hz'], rows: [] }; const rows = []; for (let k = 0; k < s.median.length; k++) rows.push([fmt(k * s.binHz, 3), fmt(s.median[k], 3), fmt(s.p10[k], 3), fmt(s.p90[k], 3)]); return { header: ['freq_hz', 'median_db', 'p10_db', 'p90_db'], rows }; },
  };
})();
