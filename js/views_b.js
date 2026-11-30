/* views_b.js - Step 2, how the filter works: views 4 to 6 (proposal Section 4.5 and Figure 1). */
(function () {
  'use strict';
  const P = window.N2S.plot, M = window.N2S.model, S = window.N2S.store, D = window.DSP;
  const { COLOR, el, fmt, thousands, clamp } = P;
  const V = window.N2S.views;
  const isObs = (st) => st.mode === 'observation';
  const WINS = [64, 128, 256, 512, 1024];
  const pct = (g) => g >= 0.1 ? fmt(100 * g, 0) + '%' : g >= 0.001 ? fmt(100 * g, 1) + '%' : 'under 0.1%';

  /* =========================================================== View 4: Time-frequency spectrogram */
  V[4] = {
    meta: {
      tier: 'mechanism', title: 'Time-frequency spectrogram',
      headline: (st) => isObs(st) ? 'Pitch over time shows when the noise bursts.' : st.drift ? 'The unwanted tone slides down in pitch.' : 'With a steady unwanted tone, both tones stay put.',
      look: (st) => isObs(st) ? 'Look for: bright patches where the electrode noise is strong.' : st.drift ? 'Look for: it slides toward the wanted tone.' : 'Look for: two flat bright lines.',
      howto: [
        ['a', (st) => isObs(st) ? 'Here the real mixed record: brighter means louder at that pitch and moment.' : st.drift ? `Here the unwanted tone slides from ${thousands(st.fI)} Hz down to 700 Hz. A single spectrum cannot show that; pitch over time can.` : 'Both tones are steady here; switch on the drift to see a tone move.'],
        ['b', (st) => `Window-length slider: a short window shows timing sharply but blurs pitch (about ${fmt(M.fs(st) / st.specWin, isObs(st) ? 1 : 0)} Hz here).`],
      ],
      fidelity: 'Dynamic, Temporal.',
      audit: { gains: 'change of frequency over time', loses: 'phase', false: 'window smearing looks like physical bandwidth, so a Δf bar is drawn on the axis' },
    },
    init(c) {
      c.local.innerHTML = `<div class="row1"><span class="cl">b</span><label for="v4-win">Window length</label><input id="v4-win" type="range" min="0" max="4" step="1" value="2"><output id="v4-win-o"></output></div>
        <label class="check simonly"><input type="checkbox" id="v4-drift" checked> Unwanted tone drifts down to 700 Hz (illustrative; this view only)</label>`;
      c.local.querySelector('#v4-win').addEventListener('input', (e) => S.set({ specWin: WINS[+e.target.value] }));
      c.local.querySelector('#v4-drift').addEventListener('change', (e) => S.set({ drift: e.target.checked }));
      c.plot.innerHTML = '<div class="pl" id="v4-plot"></div>'; c.div = c.plot.firstChild;
    },
    draw(c, st) {
      const obs = isObs(st), sg = M.spectrogram(st), fs = M.fs(st), w = c.width;
      c.local.querySelector('#v4-win').value = WINS.indexOf(st.specWin);
      c.local.querySelector('#v4-win-o').textContent = `${st.specWin} samples = ${fmt(sg.winMs, obs ? 0 : 1)} ms gives Δf = ${fmt(sg.df, 2)} Hz`;
      c.local.querySelector('#v4-drift').checked = st.drift; c.local.querySelector('.simonly').hidden = obs;
      const fTop = obs ? 180 : 2500, kTop = Math.min(sg.fHz.length - 1, Math.ceil(fTop / sg.df));
      const z = []; for (let k = 0; k <= kTop; k++) z.push(sg.z.map(fr => fr[k]));
      const T0 = obs ? M.ecg.t0 : 0, x = sg.tS.map(t => t + T0), xr = [T0, T0 + M.N(st) / fs], yr = [0, fTop];
      const lay = P.plotlyLayout(w, 300, { l: 52, r: 74, t: 14, b: 42 });
      lay.xaxis = P.axis({ range: xr, showgrid: false, title: { text: obs ? 'Time (seconds)' : 'Time (seconds)', standoff: 4 } });
      lay.yaxis = P.axis({ range: yr, showgrid: false, title: { text: 'Pitch (Hz)' } });
      const data = [{ type: 'heatmap', x, y: sg.fHz.slice(0, kTop + 1), z, zmin: -45, zmax: 0, colorscale: 'Cividis', zsmooth: false,
        colorbar: { thickness: 10, len: 0.9, x: 1.02, title: { text: 'loudness<br>(dB re<br>loudest)', side: 'top', font: { size: 10 } }, tickvals: [-40, -20, 0], tickfont: { size: 10 } } }];
      const shapes = [], ann = [];
      const tW0 = T0 + st.W[0] / fs, tW1 = T0 + st.W[1] / fs;
      shapes.push({ type: 'rect', x0: tW0, x1: Math.max(tW1, tW0 + (xr[1] - xr[0]) * 0.004), y0: 0, y1: fTop, line: { color: '#f2c94c', width: 2 }, fillcolor: 'rgba(242,201,76,0.12)' });
      if (st.cursor !== null) shapes.push({ type: 'line', x0: T0 + st.cursor / fs, x1: T0 + st.cursor / fs, y0: 0, y1: fTop, line: { color: '#fff', width: 1.5, dash: 'dot' } });
      if (st.B) shapes.push({ type: 'rect', x0: xr[0], x1: xr[1], y0: st.B[0], y1: Math.min(st.B[1], fTop), line: { color: '#f2c94c', width: 1.5, dash: 'dash' }, fillcolor: 'rgba(242,201,76,0.15)' });
      // Δf bar on the pitch axis and the window length on the time axis
      shapes.push({ type: 'rect', xref: 'paper', x0: -0.012, x1: 0.0, y0: (obs ? 10 : 220), y1: (obs ? 10 : 220) + sg.df, fillcolor: COLOR.filter, line: { width: 0 } });
      ann.push({ xref: 'paper', x: 0.01, y: (obs ? 10 : 220) + sg.df / 2, xanchor: 'left', showarrow: false, text: `Δf = ${fmt(sg.df, obs ? 2 : 0)} Hz`, font: { color: '#fff', size: 11 } });
      if (!obs) {
        const t = [xr[0], xr[1]], fi = st.drift ? [st.fI, 700] : [st.fI, st.fI];
        data.push({ x: t, y: [440, 440], mode: 'lines', line: { color: '#5aa0ff', width: 1.6, dash: 'dash' } }, { x: t, y: fi, mode: 'lines', line: { color: '#ff9a3c', width: 1.6, dash: 'dash' } });
        ann.push(P.plotlyLabel(0.03, 440 + 110, '<b>wanted tone: stays at 440 Hz</b>', COLOR.want, { xanchor: 'left' }));
        ann.push(P.plotlyLabel(0.45, (fi[0] + fi[1]) / 2 + 150, st.drift ? '<b>unwanted tone: slides down</b>' : '<b>unwanted tone: steady</b>', COLOR.unwant));
        ann.push(P.plotlyCallout(0.82, fi[0] + (fi[1] - fi[0]) * 0.82, 'a', 'x', 'y', COLOR.unwant));
      } else ann.push(P.plotlyCallout(xr[0] + 0.8 * (xr[1] - xr[0]), 150, 'a'));
      ann.push(P.plotlyCallout(xr[1] - 0.05 * (xr[1] - xr[0]), fTop * 0.93, 'b'));
      ann.push({ xref: 'paper', yref: 'paper', x: 0.01, y: 0.99, xanchor: 'left', yanchor: 'top', showarrow: false, text: 'brighter = louder', font: { color: '#fff', size: 11 } });
      lay.shapes = shapes; lay.annotations = ann;
      P.plotly(c.div, data, lay);
      c.readout.textContent = `Window ${st.specWin} samples = ${fmt(sg.winMs, 1)} ms, so pitch is resolved to Δf = ${fmt(sg.df, 2)} Hz (sampling rate / window length), 75% overlap, ${sg.tS.length} columns. Shown: 0 to ${thousands(fTop)} Hz, colours from -45 dB (dark) to 0 dB (bright) relative to the loudest cell. The yellow frame is the window from view 1${st.B ? '; the dashed band is the band from view 3' : ''}.`;
      c.sg = sg;
    },
    summary(st) { return isObs(st) ? `Pitch over time for the mixed heartbeat record, window ${st.specWin} samples.` : `Pitch over time: the wanted tone stays at 440 Hz${st.drift ? `; the unwanted tone slides from ${thousands(st.fI)} Hz to 700 Hz` : ` and the unwanted tone stays at ${thousands(st.fI)} Hz`}. Window ${st.specWin} samples, Δf ${fmt(M.fs(st) / st.specWin, 2)} Hz.`; },
    table(st) { const sg = M.spectrogram(st), rows = []; const kTop = Math.min(sg.fHz.length - 1, Math.ceil((isObs(st) ? 180 : 2500) / sg.df)); sg.tS.forEach((t, j) => { for (let k = 0; k <= kTop; k++) rows.push([fmt(t, 4), fmt(sg.fHz[k], 2), fmt(sg.z[j][k], 2)]); }); return { header: ['time_s', 'freq_hz', 'level_db_re_max'], rows }; },
  };

  /* =========================================================== View 5: Filter response aligned with the spectrum */
  V[5] = {
    meta: {
      tier: 'mechanism', title: 'Filter response aligned with the spectrum', animated: true,
      headline: () => 'The filter is a gate on pitch.',
      look: (st) => isObs(st) ? `Look for: pitches below ${fmt(st.fc, 1)} Hz pass; the noise above them is blocked.` : `Look for: ${pct(M.gain(st, 440))} of the wanted tone passes, ${M.gain(st, st.fI) < 0.01 ? 'under 1%' : pct(M.gain(st, st.fI))} of the unwanted.`,
      howto: [
        ['a', () => "The recording's pitch picture sits right above the filter gate, on the same pitch axis."],
        ['b', () => 'Magenta line: the share of each pitch that gets through. Pitches below the cutoff pass; higher ones are blocked.'],
        ['c', () => 'Delay: one pass makes tones arrive late; running forward and then backward has no delay.'],
      ],
      fidelity: 'Dynamic, Functional, plus Simulation interaction.',
      audit: { gains: 'gain-frequency correspondence', loses: 'phase beyond group delay', false: 'removed: the Project 1 dual axes suggested gain and spectrum share a scale' },
    },
    init(c) {
      c.local.innerHTML = `<fieldset class="seg" aria-label="Gain scale"><legend class="sr-only">Gain scale</legend>
        <label><input type="radio" name="v5-scale" value="share" checked> share (%)</label>
        <label><input type="radio" name="v5-scale" value="db"> gain (dB)</label></fieldset>`;
      c.local.querySelectorAll('input[name=v5-scale]').forEach(r => r.addEventListener('change', () => S.set({ gainScale: r.value })));
      c.svg = el('svg', { class: 'plotsvg', tabindex: 0, role: 'slider', 'aria-label': 'Filter cutoff. Drag the dash-dot line, or use the arrow keys (Shift for bigger steps).', 'aria-valuemin': 100, 'aria-valuemax': 3000 }, c.plot);
      const set = (x) => { const st = S.get(), obs = isObs(st), q = obs ? 0.5 : 10; window.N2S.setFilter({ fc: clamp(Math.round(c.geo.sx.invert(x) / q) * q, obs ? 5 : 100, obs ? 150 : 3000) }); };
      P.drag(c.svg, c.svg, { start(x, y) { const g = c.geo; if (!g || Math.abs(x - g.sx(S.get().fc)) > 12 || y < g.top) { c.dragging = false; return; } c.dragging = true; }, move(x) { if (c.dragging) set(x); }, end() { c.dragging = false; } });
      c.svg.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
        const st = S.get(), obs = isObs(st), d = (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? (obs ? 10 : 100) : (obs ? 1 : 10));
        const fc = clamp(st.fc + d, obs ? 5 : 100, obs ? 150 : 3000); window.N2S.setFilter({ fc });
      });
    },
    /** Sieve animation (driver: the cutoff and order; shown: the share that gets through at each tone). */
    frame(c, dt) { c.sp = ((c.sp === undefined ? 0 : c.sp) + dt / 2400) % 1; c.picture(S.get()); },
    step(c) { c.sp = c.sp === undefined || c.sp >= 1 ? 0.25 : Math.min(1, c.sp + 0.25); c.picture(S.get()); },
    draw(c, st) {
      const obs = isObs(st), fs = M.fs(st), cv = M.curves(st), spec = M.ensSpec(st), w = c.width, svg = c.svg, share = st.gainScale === 'share';
      c.local.querySelectorAll('input[name=v5-scale]').forEach(r => r.checked = r.value === st.gainScale);
      svg.setAttribute('aria-valuenow', st.fc); svg.setAttribute('aria-valuemin', obs ? 5 : 100); svg.setAttribute('aria-valuemax', obs ? 150 : 3000);
      svg.setAttribute('aria-valuetext', `cutoff ${fmt(st.fc, obs ? 1 : 0)} hertz, order ${st.order}`);
      const h = 372; svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = '';
      const L = 82, R = w - 14, fmax = obs ? fs / 2 : (st.fc > 2800 || st.fI > 2900 ? fs / 2 : 3000), sx = P.scale(0, fmax, L, R), g = el('g', null, svg);
      c.fmax = fmax;
      const ra = { top: 34, bot: 82 }, rb = { top: 108, bot: 238 }, rc = { top: 262, bot: 322 };
      c.geo = { sx, top: ra.top - 20 };
      const clip = (id, r) => { const cp = el('clipPath', { id }, g); el('rect', { x: L, y: r.top - 2, width: R - L, height: r.bot - r.top + 4 }, cp); return el('g', { 'clip-path': `url(#${id})` }, g); };
      // row a: what you record
      const sya = P.scale(-80, 5, ra.bot, ra.top);
      P.label(g, L - 8, (ra.top + ra.bot) / 2 - 2, 'what you', { 'text-anchor': 'end', 'font-weight': 700 }); P.label(g, L - 8, (ra.top + ra.bot) / 2 + 12, 'record', { 'text-anchor': 'end', 'font-weight': 700 });
      el('line', { x1: L, x2: R, y1: ra.bot, y2: ra.bot, stroke: COLOR.muted }, g);
      if (spec) { const ga = clip('c5a', ra); let d = ''; const nb = Math.min(spec.median.length, Math.floor(fmax / spec.binHz) + 1), per = Math.max(1, Math.floor(nb / (R - L))); for (let k0 = 0; k0 < nb; k0 += per) { let m = -Infinity; for (let k = k0; k < Math.min(nb, k0 + per); k++) m = Math.max(m, spec.median[k]); d += (k0 ? 'L' : 'M') + sx(k0 * spec.binHz).toFixed(1) + ' ' + sya(clamp(m, -80, 5)).toFixed(1); } el('path', { d, fill: 'none', stroke: COLOR.obs, 'stroke-width': 1.1 }, ga); }
      // row b: share that gets through (or gain in dB)
      const syb = share ? P.scale(0, 1.08, rb.bot, rb.top) : P.scale(-90, 5, rb.bot, rb.top), val = (gl) => share ? gl : Math.max(-90, D.dB(gl));
      P.axes(g, { x: sx, y: syb, left: L, right: R, top: rb.top, bottom: rb.bot, xt: [], yt: share ? [0, 0.5, 1] : [-80, -60, -40, -20, 0], yfmt: share ? (v) => fmt(100 * v, 0) + '%' : (v) => fmt(v, 0), grid: true });
      el('text', { transform: `translate(14,${(rb.top + rb.bot) / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'axlabel' }, g, share ? 'share that gets through' : 'loudness change (dB)');
      const gb = clip('c5b', rb);
      if (st.B) [ra, rb, rc].forEach(r => el('rect', { x: sx(Math.min(st.B[0], fmax)), y: r.top, width: Math.max(2, sx(Math.min(st.B[1], fmax)) - sx(Math.min(st.B[0], fmax))), height: r.bot - r.top, fill: 'rgba(242,201,76,0.35)' }, g));
      let area = `M${sx(0)} ${syb(share ? 0 : -90)}`; cv.f.forEach((f, i) => { area += `L${sx(f).toFixed(1)} ${syb(val(cv.g2[i])).toFixed(1)}`; }); area += `L${sx(fmax)} ${syb(share ? 0 : -90)}Z`;
      el('path', { d: area, fill: 'rgba(168,21,122,0.12)' }, gb);
      el('path', { d: P.path(cv.f, cv.g1.map(val), sx, syb), fill: 'none', stroke: COLOR.filter, 'stroke-width': 1.6, 'stroke-dasharray': '6 4' }, gb);
      el('path', { d: P.path(cv.f, cv.g2.map(val), sx, syb), fill: 'none', stroke: COLOR.filter, 'stroke-width': 3 }, gb);
      P.label(g, R - 4, rb.top + 14, 'solid: two passes', { 'text-anchor': 'end', fill: COLOR.filter }); P.label(g, R - 4, rb.top + 29, 'dashed: one pass', { 'text-anchor': 'end', fill: COLOR.filter });
      // tones
      const gT = M.gain(st, 440), gI = M.gain(st, st.fI);
      if (!obs) {
        el('line', { x1: sx(440), x2: sx(440), y1: rb.top, y2: rb.bot, stroke: COLOR.want, 'stroke-width': 2 }, g);
        el('circle', { cx: sx(440), cy: syb(val(gT)), r: 5, fill: COLOR.want, stroke: '#fff', 'stroke-width': 1.5 }, g);
        P.label(g, Math.max(L + 2, sx(440) - 60), rb.top + 14, `wanted: ${pct(gT)} passes`, { fill: COLOR.want, 'font-weight': 700 });
        if (st.fI <= fmax) {
          el('line', { x1: sx(st.fI), x2: sx(st.fI), y1: rb.top + 34, y2: rb.bot, stroke: COLOR.unwant, 'stroke-width': 2, 'stroke-dasharray': '2 3' }, g);
          el('circle', { cx: sx(st.fI), cy: syb(val(gI)), r: 5, fill: COLOR.unwant, stroke: '#fff', 'stroke-width': 1.5 }, g);
          const lx = Math.min(sx(st.fI) + 6, R - 130);
          P.label(g, lx, rb.top + 60, 'unwanted:', { fill: COLOR.unwant, 'font-weight': 700 }); P.label(g, lx, rb.top + 75, `${pct(gI)} passes`, { fill: COLOR.unwant, 'font-weight': 700 });
        }
      }
      // cutoff line (drag handle) across all rows
      el('line', { x1: sx(st.fc), x2: sx(st.fc), y1: ra.top, y2: rc.bot, stroke: '#5b6472', 'stroke-width': 1.8, 'stroke-dasharray': '7 3 2 3' }, g);
      el('rect', { x: sx(st.fc) - 6, y: ra.top - 16, width: 12, height: 14, rx: 3, fill: '#5b6472', class: 'grip' }, g);
      if (st.poleHz !== null && st.poleHz <= fmax) { el('line', { x1: sx(st.poleHz), x2: sx(st.poleHz), y1: rb.top, y2: rc.bot, stroke: COLOR.filter, 'stroke-width': 1.5, 'stroke-dasharray': '1 3' }, g); P.label(g, sx(st.poleHz) + 4, rc.top - 4, `pole angle = ${fmt(st.poleHz, obs ? 1 : 0)} Hz`, { fill: COLOR.filter, class: 'tick' }); }
      // row c: delay
      const fin = cv.gd.filter(Number.isFinite), gmax = Math.max(0.5, Math.ceil(Math.max(...fin.slice(0, Math.ceil(fin.length * 0.9))) * 1.2 * 2) / 2), syc = P.scale(-gmax * 0.08, gmax, rc.bot, rc.top);
      P.axes(g, { x: sx, y: syc, left: L, right: R, top: rc.top, bottom: rc.bot, xt: P.ticks(0, fmax, Math.max(3, Math.floor((R - L) / 75))), yt: [0, gmax / 2, gmax].map(v => +v.toFixed(2)), xfmt: (v) => thousands(v), yfmt: (v) => fmt(v, v % 1 ? 1 : 0), grid: false });
      el('text', { transform: `translate(14,${(rc.top + rc.bot) / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'axlabel' }, g, 'delay (ms)');
      el('text', { x: (L + R) / 2, y: rc.bot + 30, 'text-anchor': 'middle', class: 'axlabel' }, g, 'Pitch (Hz): same axis in all three rows');
      const gcl = clip('c5c', rc);
      el('path', { d: P.path(cv.f, cv.gd, sx, syc), fill: 'none', stroke: COLOR.filter, 'stroke-width': 1.8, 'stroke-dasharray': '6 4' }, gcl);
      el('line', { x1: L, x2: R, y1: syc(0), y2: syc(0), stroke: COLOR.filter, 'stroke-width': 3 }, g);
      P.label(g, R - 4, rc.top + 10, 'one pass: arrives late', { 'text-anchor': 'end', fill: COLOR.filter }); P.label(g, R - 4, syc(0) - 6, 'forward + backward: no delay', { 'text-anchor': 'end', fill: COLOR.filter, 'font-weight': 700 });
      el('text', { x: clamp(sx(st.fc), L + 40, R - 40), y: ra.top - 22, 'text-anchor': 'middle', class: 'tick', fill: '#3b4450' }, g, `${fmt(st.fc, obs ? 1 : 0)} Hz (cutoff)`);
      P.callout(g, L + (R - L) * 0.62, (ra.top + ra.bot) / 2, 'a', '#5b6472'); P.callout(g, Math.min(R - 12, sx(st.fc) + 22), syb(share ? 0.55 : -30), 'b', COLOR.filter); P.callout(g, L + 30, (rc.top + rc.bot) / 2, 'c', COLOR.filter);
      const gd440 = 1000 * D.groupDelaySamples(M.sos(st), obs ? 10 : 440, fs) / fs;
      let band = ''; if (st.B) { const kb = (f) => fmt(M.gainDb(st, f), 1); band = ` In the chosen band (${fmt(st.B[0], 0)} to ${fmt(st.B[1], 0)} Hz) the applied gain runs from ${kb(Math.min(st.B[0], fmax))} to ${kb(Math.min(st.B[1], fmax))} dB.`; }
      c.readout.textContent = obs
        ? `Cutoff ${fmt(st.fc, 1)} Hz, order ${st.order}: ${pct(M.gain(st, 10))} gets through at 10 Hz (${fmt(M.gainDb(st, 10), 1)} dB) and ${pct(M.gain(st, 60))} at 60 Hz (${fmt(M.gainDb(st, 60), 1)} dB). One-pass delay at 10 Hz ${fmt(gd440, 1)} ms; forward + backward 0 ms.${band}`
        : `Applied gain (two passes, |H|²): ${pct(gT)} at 440 Hz (${fmt(D.dB(gT), 1)} dB) and ${pct(gI)} at ${thousands(st.fI)} Hz (${fmt(D.dB(gI), 1)} dB). One-pass delay at 440 Hz ${fmt(gd440, 2)} ms; forward + backward 0 ms.${band}`;
      if (c.picture) c.picture(st);
    },
    summary(st) { return isObs(st) ? `Low-pass filter at ${fmt(st.fc, 1)} Hz, order ${st.order}, drawn under the heartbeat spectrum.` : `The filter passes ${pct(M.gain(st, 440))} of the 440 Hz tone and ${pct(M.gain(st, st.fI))} of the ${thousands(st.fI)} Hz tone (${fmt(M.gainDb(st, 440), 1)} dB and ${fmt(M.gainDb(st, st.fI), 1)} dB).`; },
    table(st) { const cv = M.curves(st); return { header: ['freq_hz', 'share_one_pass', 'share_two_passes', 'gain_two_passes_db', 'delay_one_pass_ms', 'delay_two_passes_ms'], rows: cv.f.map((f, i) => [fmt(f, 2), fmt(cv.g1[i], 6), fmt(cv.g2[i], 6), fmt(D.dB(cv.g2[i]), 3), fmt(cv.gd[i], 4), 0]) }; },
  };

  /* =========================================================== View 6: Pole-zero plane */
  function poleSet(st, order) { return D.poles(D.designSOS(st.family, order, st.wc * M.fs(st), M.fs(st)), M.fs(st)); }
  V[6] = {
    meta: {
      tier: 'mechanism', title: 'Pole-zero plane', animated: true,
      headline: () => 'Inside the circle, the filter is stable.',
      look: (st) => st.order < 8 ? 'Look for: a stronger filter (○) sits nearer the edge.' : 'Look for: the × closest to the edge.',
      howto: [
        ['a', () => 'Each × marks where the filter "wants to ring". All of them inside the circle means the filter is stable.'],
        ['b', (st, c) => c && c.ghostLabel === 'previous' ? 'Gray rings: your previous setting, so you can see where the × moved.' : 'Gray rings: the same filter built stronger (order 8). Its × sit closer to the edge, so it cuts harder but rings longer.'],
        ['c', () => 'The circle is the stability limit: an × outside it would make the output blow up.'],
      ],
      fidelity: 'Dynamic, Functional.',
      audit: { gains: 'stability and how order packs poles toward the circle', loses: 'gain scale', false: "reading a pole's distance from the circle as quality at all frequencies, so the label says it only describes behaviour near that pole's pitch" },
    },
    init(c) {
      c.svg = el('svg', { class: 'plotsvg', role: 'img', 'aria-label': 'Pole-zero plane' }, c.plot);
      c.ghostLabel = 'order8'; c.last = null; c.shown = null;
    },
    draw(c, st, changed) {
      const key = [st.wc, st.order, st.family].join('|'), now = poleSet(st, st.order);
      const reset = changed && changed.size > 15;
      if (reset || !c.last) { c.ghost = st.order < 8 ? poleSet(st, 8) : null; c.ghostLabel = 'order8'; }
      else if (c.last.key !== key) { c.ghost = c.last.poles; c.ghostLabel = 'previous'; c.ghostOrder = c.last.order; }
      // glide from where the poles were: each new pole starts at the nearest old one (the count changes with the order)
      const from = c.shown && !reset ? now.map(p => c.shown.reduce((a, q) => (Math.hypot(q.re - p.re, q.im - p.im) < Math.hypot(a.re - p.re, a.im - p.im) ? q : a), c.shown[0])) : null;
      c.last = { key, poles: now, order: st.order };
      cancelAnimationFrame(c.anim);
      if (from && !st.reduced && from.some((p, i) => Math.abs(p.re - now[i].re) + Math.abs(p.im - now[i].im) > 1e-6)) {
        const t0 = performance.now(), dur = 450;
        const step = () => { const u = Math.min(1, (performance.now() - t0) / dur), e = u * u * (3 - 2 * u); this.render(c, st, now.map((p, i) => ({ re: from[i].re + (p.re - from[i].re) * e, im: from[i].im + (p.im - from[i].im) * e, r: p.r, theta: p.theta }))); if (u < 1) c.anim = requestAnimationFrame(step); };
        step();
      } else this.render(c, st, now);
    },
    render(c, st, pl) {
      c.shown = pl;
      const w = c.width, size = Math.min(w - 24, 380), h = size + 40, svg = c.svg;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = '';
      const cx = 46 + (size - 46) / 2 + 8, cy = 14 + (size - 40) / 2, half = (size - 60) / 2, sc = half / 1.35, X = (v) => cx + v * sc, Y = (v) => cy - v * sc, g = el('g', null, svg);
      P.arrowDefs(svg, 'arr6', COLOR.filter);
      el('line', { x1: X(-1.35), x2: X(1.35), y1: Y(0), y2: Y(0), stroke: COLOR.grid }, g); el('line', { x1: X(0), x2: X(0), y1: Y(1.35), y2: Y(-1.35), stroke: COLOR.grid }, g);
      el('circle', { cx: X(0), cy: Y(0), r: sc, fill: 'rgba(168,21,122,0.07)', stroke: COLOR.filter, 'stroke-width': 2 }, g);
      [-1, 0, 1].forEach(v => { el('text', { x: X(v), y: Y(-1.35) + 16, 'text-anchor': 'middle', class: 'tick' }, g, String(v)); el('text', { x: X(-1.35) - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'tick' }, g, String(v)); });
      el('text', { x: X(0), y: Y(-1.35) + 32, 'text-anchor': 'middle', class: 'axlabel' }, g, 'Left-right position (real part)');
      el('text', { transform: `translate(${X(-1.35) - 30},${Y(0)}) rotate(-90)`, 'text-anchor': 'middle', class: 'axlabel' }, g, 'Up-down position (imaginary part)');
      P.label(g, X(-1.3), Y(1.27), 'inside the circle = stable filter', { fill: COLOR.filter, 'font-weight': 700 });
      // zeros: an order-n Butterworth low-pass has n zeros at z = -1 (the highest pitch, half the sampling rate)
      el('circle', { cx: X(-1), cy: Y(0), r: 7, fill: '#fff', stroke: COLOR.filter, 'stroke-width': 2 }, g);
      P.label(g, X(-1) + 10, Y(0) + 18, `${st.order} zero${st.order > 1 ? 's' : ''} (○) here`, { fill: COLOR.filter, class: 'tick' });
      if (c.ghost) c.ghost.forEach(p => el('circle', { cx: X(p.re), cy: Y(p.im), r: 6.5, fill: 'none', stroke: '#8f98a3', 'stroke-width': 1.8 }, g));
      const gp = el('g', null, g), s = 6;
      pl.forEach((p, i) => {
        const pg = el('g', { class: 'pole', tabindex: 0, role: 'button', 'aria-label': `pole ${i + 1}: radius ${fmt(p.r, 3)}, angle ${fmt(p.theta * 180 / Math.PI, 1)} degrees` }, gp);
        el('circle', { cx: X(p.re), cy: Y(p.im), r: 11, fill: 'transparent' }, pg);
        el('path', { d: `M${X(p.re) - s} ${Y(p.im) - s}L${X(p.re) + s} ${Y(p.im) + s}M${X(p.re) - s} ${Y(p.im) + s}L${X(p.re) + s} ${Y(p.im) - s}`, stroke: COLOR.filter, 'stroke-width': 3, 'stroke-linecap': 'round' }, pg);
        const on = () => { const hz = Math.abs(p.theta) * M.fs(S.get()) / (2 * Math.PI); c.readout.textContent = `Pole ${i + 1}: radius ${fmt(p.r, 3)}, angle ${fmt(p.theta * 180 / Math.PI, 1)}°. The angle is marked on view 5's pitch axis. Its distance from the circle describes the filter only near that pitch.`; S.set({ poleHz: Math.round(hz * 10) / 10 }); };
        const off = () => { S.set({ poleHz: null }); this.text(c, st, pl); };
        pg.addEventListener('pointerenter', on); pg.addEventListener('focus', on); pg.addEventListener('pointerleave', off); pg.addEventListener('blur', off);
      });
      const top = pl.reduce((a, b) => (b.im > a.im ? b : a), pl[0]);
      P.label(g, X(-0.25), Y(0.92), '× = where the filter', { fill: COLOR.filter, 'font-weight': 700 }); P.label(g, X(-0.25), Y(0.92) + 15, '"wants to ring"', { fill: COLOR.filter, 'font-weight': 700 });
      el('line', { x1: X(0.2), x2: X(top.re) - 8, y1: Y(0.92) + 20, y2: Y(top.im) - 6, stroke: COLOR.filter, 'stroke-width': 1.3, 'marker-end': 'url(#arr6)' }, g);
      if (c.ghost) P.label(g, X(-1.3), Y(-1.22), c.ghostLabel === 'previous' ? `○ = previous setting (order ${c.ghostOrder})` : '○ = stronger filter (order 8)', { fill: '#5b6472' });
      P.callout(g, X(top.re) + 22, Y(top.im) + 2, 'a', COLOR.filter);
      if (c.ghost) { const gt = c.ghost.reduce((a, b) => (b.im < a.im ? b : a), c.ghost[0]); P.callout(g, X(gt.re) + 22, Y(gt.im) + 6, 'b', '#8f98a3'); }
      P.callout(g, X(Math.cos(2.4)), Y(-Math.sin(2.4)), 'c', COLOR.filter);
      this.text(c, st, pl);
    },
    text(c, st, pl) { const rmax = Math.max(...pl.map(p => p.r)); c.readout.textContent = `Order ${st.order}: ${pl.length} pole${pl.length > 1 ? 's' : ''} (×), all inside the unit circle; the one nearest the edge has radius ${fmt(rmax, 2)}. ${st.order} zeros (○) sit at -1. Point at a × (or Tab to it) to read its radius and angle.`; if (c.picture) c.picture(st, pl, c.ghost); },
    summary(st) { const pl = poleSet(st, st.order); return `The order-${st.order} filter has ${pl.length} poles, all inside the unit circle; the largest radius is ${fmt(Math.max(...pl.map(p => p.r)), 3)}.`; },
    table(st) { const pl = poleSet(st, st.order); return { header: ['pole', 'real', 'imaginary', 'radius', 'angle_deg'], rows: pl.map((p, i) => [i + 1, fmt(p.re, 6), fmt(p.im, 6), fmt(p.r, 6), fmt(p.theta * 180 / Math.PI, 3)]) }; },
  };
})();
