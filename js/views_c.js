/* views_c.js - Step 3, what it costs and when it fails: views 7 to 9 (proposal Section 4.5 and Figure 1). */
(function () {
  'use strict';
  const P = window.N2S.plot, M = window.N2S.model, S = window.N2S.store, D = window.DSP;
  const { COLOR, el, fmt, thousands, clamp } = P;
  const V = window.N2S.views;
  const isObs = (st) => st.mode === 'observation';

  /* =========================================================== View 7: Delay and ringing (animated) */
  function pulseModel(st) {
    const fs = M.fs(st), sos = M.sos(st), sd = st.pulseWidth / 2.3548;
    const L = 2048, c0 = Math.max(40, Math.round(4 * sd + 10)), x = D.gaussPulse(L, c0, sd), yc = D.sosfilt(sos, x), yz = D.sosfiltfilt(sos, x);
    const delay = (D.peakPos(yc) - D.peakPos(x)) / fs * 1000;
    const hc = D.causalImpulse(sos, 1024), hz = D.zeroPhaseImpulse(sos, 1024), mid = 512;
    let e = 0, et = 0; for (let n = 0; n < hc.length; n++) et += hc[n] * hc[n]; let n99 = 0; for (; n99 < hc.length; n99++) { e += hc[n99] * hc[n99]; if (e >= 0.999 * et) break; }
    const span = Math.max(4, 1.25 * 1000 * n99 / fs, 6 * 1000 / fs);
    return { fs, x, yc, yz, c0, delay, hc, hz, mid, span, sd };
  }
  V[7] = {
    meta: {
      tier: 'evidence', title: 'Delay and ringing', animated: true,
      headline: () => 'One pass runs late; two passes do not.',
      look: () => 'Look for: green starts before the kick (not live).',
      howto: [
        ['a', () => 'Shaded: before the kick arrives. The forward + backward filter has ripples there, so it cannot run live.'],
        ['b', (st) => `Magenta: forward only, late by ${fmt(pulseModel(st).delay, 2)} ms. Green: forward + backward, on time. Blue dashed: the input pulse.`],
      ],
      fidelity: 'Dynamic, Temporal and Functional.',
      audit: { gains: 'delay and pre-ringing', loses: 'real-time implementation limits', false: 'removed: "zero-phase is free" is corrected by the label "offline only, needs future samples"' },
    },
    init(c) {
      c.local.innerHTML = `<div class="row1"><label for="v7-pw">Pulse width</label><input id="v7-pw" type="range" min="2" max="24" step="1" value="12"><output id="v7-pw-o"></output></div>
        <fieldset class="seg" aria-label="Which filter"><legend class="sr-only">Which filter</legend>
        <label><input type="radio" name="v7-mode" value="causal"> Real-time (forward only)</label>
        <label><input type="radio" name="v7-mode" value="zero"> Zero-phase (offline)</label>
        <label><input type="radio" name="v7-mode" value="both" checked> Both</label></fieldset>`;
      c.local.querySelector('#v7-pw').addEventListener('input', (e) => S.set({ pulseWidth: +e.target.value }));
      c.local.querySelectorAll('input[name=v7-mode]').forEach(r => r.addEventListener('change', () => S.set({ pulseMode: r.value })));
      c.svg = el('svg', { class: 'plotsvg', role: 'img', 'aria-label': 'Impulse responses and a pulse through both filters' }, c.plot);
      c.phase = 1;
    },
    frame(c, dt) { c.phase = (c.phase + dt / 2600) % 1.0001; this.render(c, S.get()); },
    step(c) { c.phase = c.phase >= 1 ? 0.25 : Math.min(1, c.phase + 0.125); this.render(c, S.get()); },
    draw(c, st) { this.render(c, st); },
    render(c, st) {
      const pm = pulseModel(st), w = c.width, svg = c.svg, h = 400, mode = st.pulseMode, showC = mode !== 'zero', showZ = mode !== 'causal';
      c.local.querySelector('#v7-pw').value = st.pulseWidth; c.local.querySelector('#v7-pw-o').textContent = `${fmt(1000 * st.pulseWidth / pm.fs, 2)} ms`;
      c.local.querySelectorAll('input[name=v7-mode]').forEach(r => r.checked = r.value === mode);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = '';
      P.arrowDefs(svg, 'arr7', COLOR.text);
      const g = el('g', null, svg), L = 46, R = w - 14, fs = pm.fs;
      // top: impulse responses
      const t1 = { top: 30, bot: 150 }, sp = pm.span, sx1 = P.scale(-sp, sp, L, R);
      const hmax = Math.max(...pm.hz, ...pm.hc), sy1 = P.scale(-0.35 * hmax, 1.12 * hmax, t1.bot, t1.top);
      el('rect', { x: sx1(-sp), y: t1.top, width: sx1(0) - sx1(-sp), height: t1.bot - t1.top, fill: 'rgba(229,140,90,0.18)' }, g);
      P.label(g, sx1(-sp) + 6, t1.top + 16, 'before the kick', { fill: '#8a3b12', 'font-weight': 700 });
      P.label(g, sx1(-sp) + 6, t1.top + 30, 'before input: not causal', { fill: '#8a3b12', class: 'tick' });
      P.axes(g, { x: sx1, y: sy1, left: L, right: R, top: t1.top, bottom: t1.bot, xt: P.ticks(-sp, sp, 6), yt: [], xfmt: (v) => fmt(v, Math.abs(v) < 10 && v % 1 ? 1 : 0), grid: false });
      el('text', { x: (L + R) / 2, y: t1.bot + 30, 'text-anchor': 'middle', class: 'axlabel' }, g, 'Filter reply to one sharp kick (ms)');
      const tz = [], vz = [], tc = [], vc = [];
      for (let n = 0; n < pm.hz.length; n++) { const t = 1000 * (n - pm.mid) / fs; if (Math.abs(t) <= sp) { tz.push(t); vz.push(pm.hz[n]); } }
      for (let n = 0; n < pm.hc.length; n++) { const t = 1000 * n / fs; if (t <= sp) { tc.push(t); vc.push(pm.hc[n]); } }
      if (showZ) el('path', { d: P.path(tz, vz, sx1, sy1), fill: 'none', stroke: COLOR.filt, 'stroke-width': 2.6, 'stroke-dasharray': '7 4' }, g);
      if (showC) { el('path', { d: 'M' + sx1(-sp) + ' ' + sy1(0) + 'L' + sx1(0) + ' ' + sy1(0) + P.path(tc, vc, sx1, sy1).replace(/^M/, 'L'), fill: 'none', stroke: COLOR.filter, 'stroke-width': 2.4 }, g); if (tc.length < 120) tc.forEach((t, i) => el('circle', { cx: sx1(t), cy: sy1(vc[i]), r: 2.6, fill: COLOR.filter }, g)); }
      if (showZ) P.label(g, sx1(-sp) + 6, t1.top - 8, 'forward + backward', { fill: COLOR.filt, 'font-weight': 700 });
      if (showC) P.label(g, R - 4, t1.top - 8, 'forward only', { 'text-anchor': 'end', fill: COLOR.filter, 'font-weight': 700 });
      P.callout(g, sx1(-sp * 0.25), t1.top + 50, 'a', '#8a3b12');
      // bottom: a pulse through both filters
      const t2 = { top: 228, bot: 352 }, tcen = 1000 * pm.c0 / fs, half = Math.max(5 * 1000 * pm.sd / fs, 3 * 1000 / fs) + 2 * pm.delay;
      const xa = Math.max(0, tcen - half * 0.8), xb = tcen + half * 1.2, sx2 = P.scale(xa, xb, L, R), sy2 = P.scale(-0.12, 1.12, t2.bot, t2.top);
      P.axes(g, { x: sx2, y: sy2, left: L, right: R, top: t2.top, bottom: t2.bot, xt: P.ticks(xa, xb, 6), yt: [], xfmt: (v) => fmt(v, v % 1 ? 1 : 0), grid: false });
      el('text', { x: (L + R) / 2, y: t2.bot + 30, 'text-anchor': 'middle', class: 'axlabel' }, g, 'Time (ms)');
      const now = xa + (xb - xa) * c.phase, ts = [], xi = [], yc = [], yz = [];
      for (let n = 0; n < pm.x.length; n++) { const t = 1000 * n / fs; if (t >= xa && t <= xb) { ts.push(t); xi.push(pm.x[n]); yc.push(pm.yc[n]); yz.push(pm.yz[n]); } }
      const upto = (arr) => arr.map((v, i) => ts[i] <= now ? v : NaN);
      el('path', { d: P.path(ts, upto(xi), sx2, sy2), fill: 'none', stroke: COLOR.want, 'stroke-width': 2.2, 'stroke-dasharray': '3 3' }, g);
      if (showC) el('path', { d: P.path(ts, upto(yc), sx2, sy2), fill: 'none', stroke: COLOR.filter, 'stroke-width': 2.8 }, g);
      if (showZ) { el('path', { d: P.path(ts, yz, sx2, sy2), fill: 'none', stroke: COLOR.filt, 'stroke-width': 2.6, 'stroke-dasharray': '7 4', opacity: c.phase < 1 ? 0.35 : 1 }, g); el('path', { d: P.path(ts, upto(yz), sx2, sy2), fill: 'none', stroke: COLOR.filt, 'stroke-width': 2.6, 'stroke-dasharray': '7 4' }, g); }
      if (c.phase < 1) { el('line', { x1: sx2(now), x2: sx2(now), y1: t2.top - 4, y2: t2.bot, stroke: COLOR.text, 'stroke-dasharray': '2 3' }, g); P.label(g, sx2(now) + 4, t2.top + 8, 'now', { class: 'tick' }); if (showZ) P.label(g, R - 4, t2.bot - 8, 'green after "now": needs future samples', { 'text-anchor': 'end', fill: COLOR.filt, class: 'tick' }); }
      if (showC && c.phase >= 0.999 || (showC && now > tcen + pm.delay)) {
        const ya = t2.top - 16, xA = sx2(tcen), xB = sx2(tcen + pm.delay);
        el('line', { x1: xA, x2: xB, y1: ya, y2: ya, stroke: COLOR.text, 'stroke-width': 1.6, 'marker-start': 'url(#arr7)', 'marker-end': 'url(#arr7)' }, g);
        P.label(g, (xA + xB) / 2, ya - 7, `late by ${fmt(pm.delay, 2)} ms`, { 'text-anchor': 'middle', 'font-weight': 700 });
      }
      const lx = Math.min(R - 150, sx2(tcen + pm.delay) + 26);
      P.label(g, lx, t2.top + 18, 'input pulse', { fill: COLOR.want, 'font-weight': 700 });
      if (showC) P.label(g, lx, t2.top + 34, 'forward only', { fill: COLOR.filter, 'font-weight': 700 });
      if (showZ) P.label(g, lx, t2.top + 50, 'forward + backward', { fill: COLOR.filt, 'font-weight': 700 });
      P.callout(g, L + 20, t2.top + 14, 'b', COLOR.filter);
      const zLabel = mode === 'causal' ? '' : ' The forward + backward version has no delay but is offline only: it needs future samples.';
      c.readout.textContent = `Measured from the curves: the real-time (forward only) output peaks ${fmt(pm.delay, 2)} ms (${fmt(pm.delay * fs / 1000, 1)} samples) after the input pulse.${zLabel}${mode === 'causal' ? ' A live monitor can use this version: it needs no future samples.' : ''}`;
      c.pm = pm;
      if (c.picture) c.picture(st, pm);
    },
    summary(st) { const pm = pulseModel(st); return `A pulse ${fmt(1000 * st.pulseWidth / pm.fs, 2)} ms wide: the one-pass (real-time) output arrives ${fmt(pm.delay, 2)} ms late; the two-pass (zero-phase) output is on time but needs future samples, so it only works offline.`; },
    table(st) { const pm = pulseModel(st), rows = []; for (let n = 0; n < 600; n++) rows.push([n, fmt(1000 * n / pm.fs, 4), fmt(pm.x[n], 6), fmt(pm.yc[n], 6), fmt(pm.yz[n], 6)]); return { header: ['sample', 'time_ms', 'input', 'forward_only', 'forward_backward'], rows }; },
  };

  /* =========================================================== View 8: Reconstruction with uncertainty */
  V[8] = {
    meta: {
      tier: 'evidence', title: 'Reconstruction with uncertainty',
      headline: (st) => { const m = M.ensMet(st); if (!m) return 'After filtering, error drops about 5x.'; const r = m.before.med / m.after.med; return r >= 1.15 ? `After filtering, error drops about ${fmt(r, r < 3 ? 1 : 0)}x.` : r > 0.87 ? 'Here filtering barely changes the error.' : `Here filtering makes the error about ${fmt(1 / r, 1)}x worse.`; },
      look: (st) => { const m = M.ensMet(st); return !m ? 'Look for: average error before and after.' : isObs(st) ? `Look for: distance to the reference ${fmt(m.before.med, 3)} before, ${fmt(m.after.med, 3)} after.` : `Look for: average error ${fmt(m.before.med, 2)} before, ${fmt(m.after.med, 2)} after.`; },
      howto: [
        ['a', (st) => { const m = M.ensMet(st); if (!m) return 'Typical result over 30 noise runs.'; return isObs(st) ? `Distance to the reference record ${m.after.med < m.before.med ? 'falls' : 'goes'} from ${fmt(m.before.med, 3)} to ${fmt(m.after.med, 3)} mV. One recording, so there is no spread over noise runs; the reference is the recorded heartbeat, not the patient's true heartbeat.` : `Typical result over 30 noise runs: average error falls from ${fmt(m.before.med, 2)} to ${fmt(m.after.med, 2)}, and the runs barely differ (${fmt(m.after.q1, 3)} to ${fmt(m.after.q3, 3)}).`; }],
        ['b', () => 'The bottom strip shows the leftover error at each moment; the shaded band is the average error.'],
      ],
      fidelity: 'Integrated validity cue by transparency and hatching, with a text label.',
      audit: { gains: 'error size and timing', loses: 'seed-to-seed variation in time', false: 'the band looks like a confidence interval, so it is labeled "median RMSE, not a confidence interval"' },
    },
    init(c) {
      c.local.innerHTML = `<div class="metrics" id="v8-met"><span class="cl">a</span><div class="mtext"></div></div>
        <div class="row1"><span class="lbl">Show</span><label class="check"><input type="checkbox" data-l="ref" checked> truth (reference)</label><label class="check"><input type="checkbox" data-l="obs" checked> recorded</label><label class="check"><input type="checkbox" data-l="fil" checked> filtered</label></div>
        <fieldset class="seg" aria-label="Compare"><legend class="sr-only">Compare</legend><label><input type="radio" name="v8-cmp" value="before"> Before</label><label><input type="radio" name="v8-cmp" value="after"> After</label><label><input type="radio" name="v8-cmp" value="both" checked> Both</label></fieldset>`;
      c.local.querySelectorAll('input[data-l]').forEach(cb => cb.addEventListener('change', () => { const l = Object.assign({}, S.get().layers); l[cb.dataset.l] = cb.checked; S.set({ layers: l }); }));
      c.local.querySelectorAll('input[name=v8-cmp]').forEach(r => r.addEventListener('change', () => S.set({ compare: r.value })));
      c.plot.innerHTML = '<div class="pl" id="v8-plot"></div>'; c.div = c.plot.firstChild; c.div.style.position = 'relative';
      c.layer = document.createElement('div'); c.layer.className = 'layer'; c.layer.tabIndex = 0; c.layer.setAttribute('role', 'application');
      c.layer.setAttribute('aria-label', 'Reconstruction. Point or use arrow keys to move the shared cursor; Escape removes it.'); c.div.appendChild(c.layer);
      c.layer.addEventListener('pointermove', (e) => { if (!c.area) return; const r = c.layer.getBoundingClientRect(), st = S.get(); const obs = isObs(st), t = c.area.xi(e.clientX - r.left + c.area.l), n = obs ? (t - M.ecg.t0) * M.fs(st) : t * M.fs(st) / 1000; S.set({ cursor: clamp(Math.round(n), st.W[0], st.W[1] - 1) }); });
      c.layer.addEventListener('pointerleave', () => S.set({ cursor: null }));
      c.layer.addEventListener('keydown', (e) => { const st = S.get(); if (e.key === 'Escape') { S.set({ cursor: null }); return; } if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); const cur = st.cursor === null ? Math.round((st.W[0] + st.W[1]) / 2) : st.cursor; S.set({ cursor: clamp(cur + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1), st.W[0], st.W[1] - 1) }); });
    },
    draw(c, st) {
      const obs = isObs(st), rec = M.record(st), met = M.ensMet(st), fs = M.fs(st), N = M.N(st), trim = M.trim(st), w = c.width;
      c.local.querySelectorAll('input[data-l]').forEach(cb => cb.checked = st.layers[cb.dataset.l]);
      c.local.querySelectorAll('input[name=v8-cmp]').forEach(r => r.checked = r.value === st.compare);
      const mt = c.local.querySelector('.mtext');
      if (!met) mt.textContent = 'computing 30 noise runs…';
      else if (obs) mt.innerHTML = `distance to the reference record: <b>${fmt(met.before.med, 3)}</b> before → <b>${fmt(met.after.med, 3)}</b> mV after<br>${met.gain.med >= 0 ? `about ${fmt(Math.pow(10, met.gain.med / 10), 1)}x less noise power (+${fmt(met.gain.med, 1)} dB)` : `about ${fmt(Math.pow(10, -met.gain.med / 10), 1)}x more error power (${fmt(met.gain.med, 1)} dB)`}<br>one recording: no spread over noise runs<br><span style="color:${COLOR.obs}">navy: recorded</span> <span style="color:${COLOR.want}">blue: reference</span> <span style="color:${COLOR.filt}">green: filtered</span>${met.stale ? ' <i>(updating)</i>' : ''}`;
      else mt.innerHTML = `average error: <b>${fmt(met.before.med, 2)}</b> before → <b>${fmt(met.after.med, 2)}</b> after<br>${met.gain.med >= 0 ? `about ${fmt(Math.pow(10, met.gain.med / 10), 0)}x less noise power (+${fmt(met.gain.med, 1)} dB)` : `about ${fmt(Math.pow(10, -met.gain.med / 10), 1)}x more error power (${fmt(met.gain.med, 1)} dB)`}<br>${met.K} noise runs agree: ${fmt(met.after.q1, 3)} to ${fmt(met.after.q3, 3)} (middle half)<br><span style="color:${COLOR.obs}">navy: recorded</span> <span style="color:${COLOR.want}">blue: true</span> <span style="color:${COLOR.filt}">green: filtered</span>${met.stale ? ' <i>(updating)</i>' : ''}`;
      const i0 = st.W[0], i1 = st.W[1], T0 = obs ? M.ecg.t0 : 0, U = obs ? 1 : 1000, xs = [], ref = [], ob = [], fl = [], eb = [], ea = [];
      for (let n = i0; n < i1; n++) { xs.push(T0 + U * n / fs); ref.push(rec.ref[n]); ob.push(rec.x[n]); fl.push(rec.y[n]); eb.push(rec.x[n] - rec.ref[n]); ea.push(rec.y[n] - rec.ref[n]); }
      const lay = P.plotlyLayout(w, 330, { l: 52, r: 14, t: 8, b: 42 }), xr = [xs[0], xs[xs.length - 1]];
      const vals = ref.concat(ob, fl), yr = obs ? [Math.min(...vals) - 0.1, Math.max(...vals) + 0.1] : [-2.6, 2.6];
      const rmsB = met ? met.before.med : 0, rmsA = met ? met.after.med : 0, band = st.compare === 'before' ? rmsB : rmsA, err = st.compare === 'before' ? eb : ea;
      const emax = Math.max(0.3, 1.15 * Math.max(...err.map(Math.abs), band));
      lay.xaxis = P.axis({ range: xr, anchor: 'y2', title: { text: obs ? 'Time (s): same window as view 1' : 'Time (ms): same window as view 1', standoff: 4 } });
      lay.yaxis = P.axis({ domain: [0.36, 1], range: yr, anchor: 'x', title: { text: obs ? 'mV' : 'a.u.' }, nticks: 5 });
      lay.yaxis2 = P.axis({ domain: [0, 0.27], range: [-emax, emax], title: { text: 'error' }, nticks: 3, showgrid: false, zeroline: true, zerolinecolor: COLOR.muted });
      const data = [], shapes = [], ann = [];
      const hatch = (a, b, y0, y1, yref) => ({ x: [a, b, b, a, a], y: [y0, y0, y1, y1, y0], yaxis: yref, fill: 'toself', mode: 'lines', line: { width: 0 }, fillcolor: 'rgba(0,0,0,0)', fillpattern: { shape: '/', fgcolor: '#9aa3ad', size: 6, solidity: 0.25 } });
      if (i0 < trim) { const b = T0 + U * trim / fs; data.push(hatch(xr[0], b, yr[0], yr[1], 'y'), hatch(xr[0], b, -emax, emax, 'y2')); }
      if (i1 > N - trim) { const a = T0 + U * (N - trim) / fs; data.push(hatch(a, xr[1], yr[0], yr[1], 'y'), hatch(a, xr[1], -emax, emax, 'y2')); }
      if (st.layers.obs && st.compare !== 'after') data.push({ x: xs, y: ob, mode: 'lines', line: { color: COLOR.obs, width: 1.2 } });
      if (st.layers.ref) data.push({ x: xs, y: ref, mode: 'lines', line: { color: COLOR.want, width: 2, dash: 'dash' } });
      if (st.layers.fil && st.compare !== 'before') data.push({ x: xs, y: fl, mode: 'lines', line: { color: COLOR.filt, width: 3 } });
      if (met) shapes.push({ type: 'rect', xref: 'x', yref: 'y2', x0: xr[0], x1: xr[1], y0: -band, y1: band, fillcolor: obs ? 'rgba(23,122,66,0.10)' : 'rgba(23,122,66,0.18)', line: { width: 0 } });
      data.push({ x: xs, y: err, yaxis: 'y2', mode: 'lines', line: { color: st.compare === 'before' ? COLOR.obs : COLOR.filt, width: 1.6 } });
      if (st.cursor !== null && st.cursor >= i0 && st.cursor < i1) { const tc = T0 + U * st.cursor / fs; shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: tc, x1: tc, y0: 0, y1: 1, line: { color: COLOR.text, width: 1.4, dash: 'dot' } }); }
      ann.push({ xref: 'paper', yref: 'y2', x: 1, y: emax * 0.92, xanchor: 'right', yanchor: 'top', showarrow: false, text: obs ? `band: RMSE of this record (${fmt(band, 3)}); one record, no spread` : `band: median RMSE ${fmt(band, 3)}, not a confidence interval`, font: { size: 11, color: COLOR.text }, bgcolor: 'rgba(255,255,255,0.8)' });
      ann.push(P.plotlyCallout(xr[0] + 0.04 * (xr[1] - xr[0]), emax * 0.7, 'b', 'x', 'y2', COLOR.filt));
      lay.shapes = shapes; lay.annotations = ann;
      P.plotly(c.div, data, lay);
      c.area = P.plotArea(lay, xr, yr);
      Object.assign(c.layer.style, { left: c.area.l + 'px', top: c.area.t + 'px', width: c.area.w + 'px', height: c.area.h + 'px' });
      const cur = st.cursor !== null && st.cursor >= i0 && st.cursor < i1 ? st.cursor : null;
      c.readout.textContent = (cur !== null ? `At ${obs ? fmt(T0 + cur / fs, 3) + ' s' : fmt(1000 * cur / fs, 3) + ' ms'}: ${obs ? 'reference' : 'truth'} ${fmt(rec.ref[cur], 2)}, recorded ${fmt(rec.x[cur], 2)}, filtered ${fmt(rec.y[cur], 2)}; leftover error ${fmt(rec.y[cur] - rec.ref[cur], 3)}. ` : '') +
        (met ? (obs ? `Distance to the reference record over the scored ${fmt((N - 2 * trim) / fs, 1)} s (1 s edges excluded): ${fmt(met.before.med, 3)} mV before, ${fmt(met.after.med, 3)} mV after.` : `Median of ${met.K} runs over the scored samples (512 at each edge excluded, hatched): average error ${fmt(met.before.med, 3)} before, ${fmt(met.after.med, 4)} after (middle half ${fmt(met.after.q1, 4)} to ${fmt(met.after.q3, 4)}); SNR gain ${fmt(met.gain.med, 1)} dB.`) : 'Computing the 30 runs…');
      if (c.picture) c.picture(st, met);
    },
    summary(st) { const m = M.ensMet(st); if (!m) return 'Metrics are being computed.'; return isObs(st) ? `Filtering changes the distance to the reference record from ${fmt(m.before.med, 3)} to ${fmt(m.after.med, 3)} mV.` : `Filtering lowers the median average error from ${fmt(m.before.med, 3)} to ${fmt(m.after.med, 3)} over ${m.K} noise runs (middle half ${fmt(m.after.q1, 3)} to ${fmt(m.after.q3, 3)}).`; },
    table(st) { const r = M.record(st), rows = []; for (let n = st.W[0]; n < st.W[1]; n++) rows.push([n, fmt(1000 * n / M.fs(st), 3), fmt(r.ref[n], 5), fmt(r.x[n], 5), fmt(r.y[n], 5), fmt(r.y[n] - r.ref[n], 5)]); return { header: ['sample', 'time_ms', 'reference', 'recorded', 'filtered', 'leftover_error'], rows }; },
  };

  /* =========================================================== View 9: Failure map */
  const PILOT = [[0, 700], [60, 700], [260, 700], [760, 200]];
  const ylorrd = () => { const L = window.COLORMAPS.YlOrRd; return L.map((c, i) => [i / (L.length - 1), `rgb(${c.join(',')})`]); };
  V[9] = {
    meta: {
      tier: 'evidence', title: 'Failure map',
      headline: () => 'The cutoff must sit between the tones.',
      look: () => 'Look for: the pale valley is the sweet spot.',
      howto: [
        ['a', (st) => `The pale valley: cutoff between the two tones, error about ${fmt(M.expectedCell(st, 700, 760), 2)}. This is the sweet spot.`],
        ['b', (st) => `Below the dashed line the cutoff cuts the wanted tone itself: error ${fmt(M.expectedCell(st, 200, 760), 2)} at a 200 Hz cutoff.`],
        ['c', () => 'Above the dotted line the unwanted tone slips through and the error climbs.'],
        ['d', () => 'Diamond: your current setting. Squares: cells already checked against 30 real noise runs in the proposal pilot. Click any cell to run its own 30-run check.'],
      ],
      fidelity: 'Dynamic, Functional, with Simulation interaction.',
      audit: { gains: 'the cutoff-versus-frequency trade-off at a glance', loses: 'order, σ and tone amplitudes (they are selectable but fixed per map: order 4 here)', false: 'smooth colour across the line where the tones coincide, where amplitudes add, so that region carries a note' },
    },
    init(c) {
      c.plot.innerHTML = '<div class="pl" id="v9-plot"></div><div class="side" id="v9-side" aria-live="polite"></div>';
      c.div = c.plot.querySelector('#v9-plot'); c.side = c.plot.querySelector('#v9-side'); c.div.style.position = 'relative';
      c.layer = document.createElement('div'); c.layer.className = 'layer'; c.layer.tabIndex = 0; c.layer.setAttribute('role', 'grid');
      c.layer.setAttribute('aria-label', 'Failure map. Click a cell, or move with the arrow keys and press Enter, to set the cutoff and the gap between the tones everywhere.'); c.div.appendChild(c.layer);
      const cell = (x, y) => ({ gap: clamp(Math.round(c.area.xi(x + c.area.l) / 10) * 10, 0, 1000), fc: clamp(Math.round((c.area.yi(y + c.area.t) - 100) / 20) * 20 + 100, 100, 2000) });
      const apply = (k) => { window.N2S.setFilter({ fc: k.fc }); S.set({ fI: 440 + k.gap, selCell: k }); };
      c.layer.addEventListener('click', (e) => { if (isObs(S.get())) return; const r = c.layer.getBoundingClientRect(); apply(cell(e.clientX - r.left, e.clientY - r.top)); });
      c.layer.addEventListener('keydown', (e) => {
        const st = S.get(); if (isObs(st)) return;
        if (!c.kc) c.kc = { gap: clamp(Math.round((st.fI - 440) / 10) * 10, 0, 1000), fc: clamp(Math.round((st.fc - 100) / 20) * 20 + 100, 100, 2000) };
        const k = c.kc, mv = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key];
        if (mv) { e.preventDefault(); e.stopPropagation(); k.gap = clamp(k.gap + mv[0] * (e.shiftKey ? 10 : 1), 0, 1000); k.fc = clamp(k.fc + mv[1] * (e.shiftKey ? 5 : 1), 100, 2000); this.draw(c, st); window.N2S.say(`Cell: cutoff ${k.fc} Hz, gap ${k.gap} Hz, expected error ${fmt(M.expectedCell(st, k.fc, k.gap), 3)}. Press Enter to use it.`); return; }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); apply({ gap: k.gap, fc: k.fc }); }
      });
      c.layer.addEventListener('blur', () => { c.kc = null; });
    },
    draw(c, st) {
      const map = M.map(st), w = c.width, obs = isObs(st);
      const lay = P.plotlyLayout(w, 390, { l: 56, r: 14, t: 34, b: 44 }), xr = [-5, 1005], yr = [90, 2010];
      lay.xaxis = P.axis({ range: xr, showgrid: false, title: { text: 'How far apart the two tones are (Hz)', standoff: 4 } });
      lay.yaxis = P.axis({ range: yr, showgrid: false, title: { text: 'Filter cutoff (Hz)' } });
      const zmax = 0.75, data = [
        { type: 'heatmap', x: map.gaps, y: map.cuts, z: map.z, zmin: 0, zmax, colorscale: ylorrd(), zsmooth: false,
          colorbar: { orientation: 'h', x: 1, xanchor: 'right', y: 1.02, yanchor: 'bottom', len: 0.42, thickness: 9, tickvals: [0.05, zmax - 0.05], ticktext: ['small', 'big'], tickfont: { size: 11 }, title: { text: 'error', side: 'top', font: { size: 11 } } } },
        { type: 'contour', x: map.gaps, y: map.cuts, z: map.z, contours: { coloring: 'none', showlabels: true, start: 0.1, end: 0.5, size: 0.2, labelfont: { size: 10, color: '#222' } }, line: { color: '#333', width: 1 }, showscale: false },
        { x: [0, 1000], y: [440, 440], mode: 'lines', line: { color: COLOR.want, width: 2.5, dash: 'dash' } },
        { x: [0, 1000], y: [440, 1440], mode: 'lines', line: { color: '#e0711a', width: 3, dash: 'dot' } },
        { x: PILOT.map(p => p[0]), y: PILOT.map(p => p[1]), mode: 'markers', marker: { symbol: 'square-open', size: 11, color: '#1b2a41', line: { width: 2.2 } } },
      ];
      if (!obs) data.push({ x: [st.fI - 440], y: [st.fc], mode: 'markers', marker: { symbol: 'diamond-open', size: 15, color: '#1b2a41', line: { width: 3 } } });
      if (st.selCell) data.push({ x: [st.selCell.gap], y: [st.selCell.fc], mode: 'markers', marker: { symbol: 'square-open', size: 16, color: '#fff', line: { width: 2 } } });
      if (c.kc) data.push({ x: [c.kc.gap], y: [c.kc.fc], mode: 'markers', marker: { symbol: 'square-open', size: 16, color: COLOR.filter, line: { width: 3 } } });
      lay.annotations = [
        P.plotlyLabel(40, 1880, '<b>unwanted tone<br>leaks through</b>', '#5a1a00', { xanchor: 'left', bgcolor: 'rgba(255,255,255,0)', align: 'left' }),
        P.plotlyLabel(990, 1000, '<b>sweet spot: cutoff<br>between the tones</b>', '#2f3a14', { xanchor: 'right', bgcolor: 'rgba(255,255,255,0.55)', align: 'right' }),
        P.plotlyLabel(990, 250, '<b>cutoff cuts the<br>wanted tone</b>', '#fff', { xanchor: 'right', bgcolor: 'rgba(0,0,0,0)', align: 'right' }),
        P.plotlyLabel(990, 520, '<b>cutoff = wanted tone</b>', COLOR.want, { xanchor: 'right', bgcolor: 'rgba(255,255,255,0.8)' }),
        { x: 360, y: 800, xref: 'x', yref: 'y', text: '<b>cutoff = unwanted tone</b>', textangle: -24, showarrow: false, font: { color: '#9a4200', size: 12 }, bgcolor: 'rgba(255,255,255,0.8)' },
        { x: 6, y: 1250, xref: 'x', yref: 'y', xanchor: 'left', text: 'gap 0: tones<br>coincide, errors<br>add (see note)', showarrow: false, align: 'left', font: { color: '#3b0a00', size: 10 } },
        P.plotlyCallout(620, 660, 'a'), P.plotlyCallout(250, 340, 'b', 'x', 'y', COLOR.want), P.plotlyCallout(330, 1700, 'c', 'x', 'y', '#9a4200'), P.plotlyCallout(860, 790, 'd'),
      ];
      if (obs) lay.annotations.push({ xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, showarrow: false, text: '<b>Simulation only:</b> the map is the tone model.<br>Your observation-mode cutoff is not on it.', bgcolor: 'rgba(255,255,255,0.9)', font: { size: 12 } });
      P.plotly(c.div, data, lay);
      c.area = P.plotArea(lay, xr, yr);
      Object.assign(c.layer.style, { left: c.area.l + 'px', top: c.area.t + 'px', width: c.area.w + 'px', height: c.area.h + 'px' });
      this.side(c, st);
    },
    side(c, st) {
      const obs = isObs(st), gapNow = st.fI - 440, sel = st.selCell, rows = [];
      const row = (k, v) => rows.push(`<div class="mrow"><span>${k}</span><b>${v}</b></div>`);
      if (obs) { c.side.innerHTML = '<div class="mrow"><span>Observation mode</span><b>The map is for the tone model, so it stays on the simulation (badge: Simulation).</b></div>'; c.readout.textContent = 'The failure map is computed for the simulated tones; switch back to simulation to use it.'; return; }
      const fc = sel ? sel.fc : st.fc, gap = sel ? sel.gap : gapNow, exp = M.expectedCell(st, fc, gap);
      row(sel ? 'Selected cell' : 'Current setting', `cutoff ${thousands(fc)} Hz, gap ${thousands(gap)} Hz (unwanted tone ${thousands(440 + gap)} Hz)`);
      row('Expected error (formula, order 4)', fmt(exp, 4));
      if (sel) {
        const mc = M.mc(st);
        row('Monte Carlo, 30 noise runs (Web Worker)', mc ? `median ${fmt(mc.median, 4)}, middle half ${fmt(mc.q1, 4)} to ${fmt(mc.q3, 4)}; formula ${(100 * (exp - mc.median) / mc.median >= 0 ? '+' : '') + fmt(100 * (exp - mc.median) / mc.median, 2)}%` : 'running…');
        const b = st.sigma === 0.25 ? M.bundleCell(fc, gap) : null;
        if (b) row('Preparation script (design_map.csv)', `median ${fmt(b.median, 4)}, middle half ${fmt(b.q1, 4)} to ${fmt(b.q3, 4)} (${b.n} runs)`);
      } else row('Monte Carlo check', 'click a cell (or use the arrow keys and Enter) to run 30 noise runs for it');
      if (st.order !== 4) row('Note', `the map is drawn at order 4; your filter is order ${st.order}, so the diamond only marks where you are`);
      if (gap < 30) row('Note', 'near gap 0 the two tones coincide and their amplitudes add, so the colour there is not a smooth continuation');
      c.side.innerHTML = rows.join('');
      c.readout.textContent = `Expected error ${fmt(exp, 4)} at cutoff ${thousands(fc)} Hz and gap ${thousands(gap)} Hz. Contours at 0.1, 0.3 and 0.5.`;
      if (c.picture) c.picture(st);
    },
    summary(st) { return `Expected error over cutoff (100 to 2,000 Hz) and tone gap (0 to 1,000 Hz) at order 4 and noise ${fmt(st.sigma, 2)}: low (about ${fmt(M.expectedCell(st, 700, 760), 2)}) only when the cutoff sits between the two tones.`; },
    table(st) { const m = M.map(st), rows = []; m.cuts.forEach((fc, j) => m.gaps.forEach((g, i) => rows.push([fc, g, fmt(m.z[j][i], 5)]))); return { header: ['cutoff_hz', 'gap_hz', 'rmse_expected'], rows }; },
  };
})();
