/* pictures.js - the illustrated layer above each chart (peer feedback F5: images most people can interpret).
 * Each picture is computed from the same shared state and model as its view and redrawn with it; it never
 * replaces the chart the proposal specifies. Colours follow the one-colour-per-role rule of Section 4.5.
 */
(function () {
  'use strict';
  const P = window.N2S.plot, M = window.N2S.model, S = window.N2S.store, D = window.DSP;
  const { COLOR, el, fmt, thousands, clamp } = P;
  const isObs = (st) => st.mode === 'observation';
  const PIC = window.N2S.pictures = {};
  function sheet(c, h) { const svg = c.pic, w = c.width; svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = ''; return { svg, w, g: el('g', null, svg) }; }
  function wave(g, x0, x1, y, amp, cycles, col, sw, noisy) {
    let d = ''; const n = 60;
    for (let k = 0; k <= n; k++) { const t = k / n, v = noisy ? Math.sin(k * 12.9898) * 43758.5453 % 1 : Math.sin(2 * Math.PI * cycles * t); d += (k ? 'L' : 'M') + (x0 + (x1 - x0) * t).toFixed(1) + ' ' + (y - amp * v).toFixed(1); }
    return el('path', { d, fill: 'none', stroke: col, 'stroke-width': sw || 2, 'stroke-linejoin': 'round' }, g);
  }

  /* 1: three sources, one sensor, one line out */
  PIC[1] = function (c, st) {
    const { svg, w, g } = sheet(c, 150), obs = isObs(st), rec = M.record(st);
    P.arrowDefs(svg, 'pa1', COLOR.muted);
    const src = obs
      ? [['heart', `record ${st.ecgRecord}`, COLOR.want, 14, 1.2, false], ['no second tone', 'in this mode', COLOR.unwant, 0, 0, false], [`${st.ecgNoise} noise`, `${st.snr} dB below… / above`, COLOR.noise, 12 * Math.pow(10, -st.snr / 20), 4, true]]
      : [['wanted tone', '440 Hz', COLOR.want, 14, 3, false], ['unwanted tone', `${thousands(st.fI)} Hz`, COLOR.unwant, 14 * 0.6, 3 * st.fI / 440, false], ['random noise', `spread ${fmt(st.sigma, 2)}`, COLOR.noise, Math.min(16, 14 * st.sigma / 0.4), 0, true]];
    if (obs) src[2][1] = `scaled to ${st.snr} dB SNR`;
    const sxS = Math.min(w * 0.5, 230), sy = 75;
    src.forEach(([name, sub, col, amp, cyc, noisy], k) => {
      const y = 25 + k * 50;
      el('circle', { cx: 18, cy: y, r: 11, fill: col, opacity: amp ? 1 : 0.35 }, g);
      el('text', { x: 18, y: y + 4, 'text-anchor': 'middle', class: 'icon' }, g, k === 0 ? (obs ? '♥' : '♪') : k === 1 ? (obs ? '–' : '♪') : '≈');
      P.label(g, 34, y - 3, name, { fill: col, 'font-weight': 700, class: 'tick' }); P.label(g, 34, y + 11, sub, { fill: COLOR.muted, class: 'tick' });
      if (amp) wave(g, 112, sxS - 30, y, Math.max(1.5, amp * 0.8), noisy ? 0 : Math.min(9, Math.max(2, cyc)), col, 1.8, noisy);
      el('line', { x1: sxS - 26, y1: y, x2: sxS - 6, y2: sy + (k - 1) * 6, stroke: COLOR.muted, 'stroke-width': 1.3, 'marker-end': 'url(#pa1)', opacity: amp ? 1 : 0.3 }, g);
    });
    el('rect', { x: sxS, y: sy - 22, width: 46, height: 44, rx: 8, fill: COLOR.obs }, g);
    el('circle', { cx: sxS + 23, cy: sy - 4, r: 8, fill: 'none', stroke: '#fff', 'stroke-width': 2 }, g); el('line', { x1: sxS + 23, x2: sxS + 23, y1: sy + 4, y2: sy + 13, stroke: '#fff', 'stroke-width': 2 }, g);
    P.label(g, sxS + 23, sy + 36, 'sensor', { 'text-anchor': 'middle', 'font-weight': 700 });
    const x0 = sxS + 56, x1 = w - 8, n0 = st.W[0], len = Math.min(st.W[1] - st.W[0], obs ? 720 : 120);
    let mn = Infinity, mx = -Infinity; for (let n = n0; n < n0 + len; n++) { mn = Math.min(mn, rec.x[n]); mx = Math.max(mx, rec.x[n]); }
    let d = ''; for (let n = n0; n < n0 + len; n++) d += (n === n0 ? 'M' : 'L') + (x0 + (x1 - x0) * (n - n0) / (len - 1)).toFixed(1) + ' ' + (sy + 18 - 36 * (rec.x[n] - mn) / (mx - mn || 1)).toFixed(1);
    el('path', { d, fill: 'none', stroke: COLOR.obs, 'stroke-width': 1.8 }, g);
    P.label(g, x0, 26, 'one line comes out:', { 'font-weight': 700, class: 'tick' }); P.label(g, x0, 40, 'all of them added', { class: 'tick', fill: COLOR.muted });
    const snr = M.snrIn(st);
    P.label(g, x0, 122, obs ? `heartbeat ${Math.abs(st.snr)} dB` : !Number.isFinite(snr) ? 'no noise at all' : `wanted tone ${fmt(Math.abs(snr), 1)} dB`, { class: 'tick', fill: COLOR.text, 'font-weight': 700 });
    if (obs || Number.isFinite(snr)) P.label(g, x0, 136, (obs ? st.snr : snr) >= 0 ? 'above the rest' : 'below the rest', { class: 'tick', fill: COLOR.text });
  };

  /* 2: tip-to-tail addition on a number line, at the dotted line */
  PIC[2] = function (c, st) {
    const v = c.vals; if (!v) return;
    const { svg, w, g } = sheet(c, 130), obs = v.obs;
    P.arrowDefs(svg, 'pa2w', COLOR.want); P.arrowDefs(svg, 'pa2u', COLOR.unwant); P.arrowDefs(svg, 'pa2n', COLOR.noise);
    const amp = obs ? Math.max(0.5, ...v.v.map(Math.abs)) * 1.2 : 2.3, L = 30, R = w - 30, sx = P.scale(-amp, amp, L, R), ya = 104;
    P.label(g, 8, 14, `At the dotted line (${fmt(v.t, v.unit === 's' ? 3 : 1)} ${v.unit}), add tip to tail:`, { 'font-weight': 700, class: 'tick' });
    el('line', { x1: L, x2: R, y1: ya, y2: ya, stroke: COLOR.muted }, g);
    P.ticks(-amp, amp, 6).forEach(t => { el('line', { x1: sx(t), x2: sx(t), y1: ya, y2: ya + 4, stroke: COLOR.muted }, g); el('text', { x: sx(t), y: ya + 16, 'text-anchor': 'middle', class: 'tick' }, g, fmt(t, 1)); });
    const parts = obs ? [['heartbeat', COLOR.want, v.v[0], 'pa2w'], ['+ noise', COLOR.noise, v.v[2], 'pa2n']] : [['wanted', COLOR.want, v.v[0], 'pa2w'], ['+ unwanted', COLOR.unwant, v.v[1], 'pa2u'], ['+ noise', COLOR.noise, v.v[2], 'pa2n']];
    let at = 0;
    parts.forEach(([name, col, val, mk], k) => {
      const y = 30 + k * 20, a = sx(at), b = sx(at + val);
      el('line', { x1: a, x2: a, y1: y, y2: ya, stroke: col, 'stroke-dasharray': '1 3', opacity: 0.6 }, g);
      if (Math.abs(b - a) > 3) el('line', { x1: a, x2: b, y1: y, y2: y, stroke: col, 'stroke-width': 3, 'marker-end': `url(#${mk})` }, g); else el('circle', { cx: a, cy: y, r: 3, fill: col }, g);
      P.label(g, Math.max(a, b) + 6, y + 4, `${name} ${fmt(val, 2)}`, { fill: col, 'font-weight': 700, class: 'tick' });
      at += val;
    });
    el('line', { x1: sx(at), x2: sx(at), y1: 30 + (parts.length - 1) * 20, y2: ya, stroke: COLOR.obs, 'stroke-dasharray': '1 3' }, g);
    el('circle', { cx: sx(at), cy: ya, r: 6, fill: COLOR.obs, stroke: '#fff', 'stroke-width': 1.5 }, g);
    P.label(g, sx(at) + (at > 0 ? -8 : 8), ya - 8, `= recorded ${fmt(v.v[3], 2)}`, { 'text-anchor': at > 0 ? 'end' : 'start', 'font-weight': 700, fill: COLOR.obs, class: 'tick' });
  };

  /* 3: a prism splits the recording into pitches */
  PIC[3] = function (c, st) {
    const { svg, w, g } = sheet(c, 124), spec = M.ensSpec(st), rec = M.record(st), obs = isObs(st), fmax = c.fmax || M.fs(st) / 2;
    let d = ''; const n0 = st.W[0]; for (let k = 0; k < 70; k++) d += (k ? 'L' : 'M') + (8 + k * 0.9).toFixed(1) + ' ' + (60 - 14 * (rec.x[n0 + k] - (obs ? D.mean(rec.ref) : 0)) / (obs ? 1 : 2)).toFixed(1);
    el('path', { d, fill: 'none', stroke: COLOR.obs, 'stroke-width': 1.6 }, g);
    P.label(g, 8, 100, 'recording', { class: 'tick', fill: COLOR.obs });
    el('path', { d: 'M86 88L112 30L138 88Z', fill: '#e8ecf2', stroke: '#8f98a3', 'stroke-width': 1.5 }, g);
    const L = 160, R = w - 12, sx = P.scale(0, fmax, L, R), top = 34, bot = 70;
    for (let k = 0; k < 7; k++) el('line', { x1: 124, y1: 60, x2: L + (R - L) * k / 6, y2: k < 3 ? top : bot, stroke: '#c3c9d1', 'stroke-width': 1 }, g);
    el('rect', { x: L, y: top, width: R - L, height: bot - top, fill: '#11161d' }, g);
    if (spec) {
      const nb = Math.min(spec.median.length, Math.floor(fmax / spec.binHz)), cols = Math.max(1, Math.floor(R - L)), per = nb / cols;
      for (let px = 0; px < cols; px++) { let m = -Infinity; for (let k = Math.floor(px * per); k < Math.max(Math.floor(px * per) + 1, Math.floor((px + 1) * per)); k++) m = Math.max(m, spec.median[k]); const a = clamp((m + 70) / 70, 0, 1); if (a > 0.02) el('rect', { x: L + px, y: top, width: 1.2, height: bot - top, fill: '#cfd5dd', opacity: a.toFixed(2) }, g); }
      if (!obs) [[440, COLOR.want, '440 Hz', 'end'], [st.fI, '#ff8a2a', `${thousands(st.fI)} Hz`, 'start']].forEach(([f, col, t, anc]) => { if (f > fmax) return; el('rect', { x: sx(f) - 1.5, y: top, width: 3, height: bot - top, fill: col }, g); P.label(g, sx(f) + (anc === 'end' ? -3 : 3), bot + 14, t, { 'text-anchor': anc, fill: col === '#ff8a2a' ? COLOR.unwant : col, 'font-weight': 700, class: 'tick' }); });
    }
    P.label(g, L, top - 6, 'low pitch', { class: 'tick', fill: COLOR.muted }); P.label(g, R, top - 6, `high pitch (${thousands(fmax)} Hz)`, { class: 'tick', fill: COLOR.muted, 'text-anchor': 'end' });
    P.label(g, 8, 116, obs ? 'Each pitch gets its own place; the heartbeat lives at the low end.' : 'Like a prism for light: each pitch gets its own place; brighter = louder.', { class: 'tick', fill: COLOR.text });
  };

  /* 4: each reading of the spectrogram covers a box in time and pitch; its area stays the same */
  PIC[4] = function (c, st) {
    const { svg, w, g } = sheet(c, 156), fs = M.fs(st), WINS = [64, 128, 256, 512, 1024], obs = isObs(st);
    P.label(g, 8, 16, 'Each reading of the picture is a box in time × pitch:', { 'font-weight': 700, class: 'tick' });
    P.label(g, 8, 30, 'a longer window makes it wider (blurrier timing) and flatter (sharper pitch).', { class: 'tick', fill: COLOR.muted });
    const slot = (w - 16) / WINS.length, base = 112;
    WINS.forEach((N, k) => {
      const bw = 34 * Math.sqrt(N / 256), bh = 34 * Math.sqrt(256 / N), cx = 8 + slot * (k + 0.5), on = N === st.specWin;
      el('rect', { x: cx - bw / 2, y: base - 8 - bh, width: bw, height: bh, fill: on ? COLOR.filter : '#9aa3ad', 'fill-opacity': on ? 0.3 : 0.18, stroke: on ? COLOR.filter : '#8f98a3', 'stroke-width': on ? 2.5 : 1 }, g);
      const a = { 'text-anchor': 'middle', class: 'tick', fill: on ? COLOR.filter : COLOR.muted, 'font-weight': on ? 700 : 400 };
      P.label(g, cx, base + 6, `${N}`, a); P.label(g, cx, base + 19, `${fmt(1000 * N / fs, 0)} ms`, a); P.label(g, cx, base + 32, `${fmt(fs / N, fs / N < 10 ? 1 : 0)} Hz`, a);
    });
  };

  /* 5: the sieve - tones drop through the gate; each leaves with the share the gate lets through */
  PIC[5] = function (c, st) {
    const { svg, w, g } = sheet(c, 186), obs = isObs(st), fs = M.fs(st), fmax = c.fmax || fs / 2, L = 82, R = w - 14, sx = P.scale(0, fmax, L, R);
    const ph = st.reduced || !c.sp ? 1 : c.sp, yIn = 34, yGate = 82, yOut = 140, gateH = 12;
    P.label(g, L - 8, 24, 'arriving', { 'text-anchor': 'end', class: 'tick', 'font-weight': 700 }); P.label(g, L - 8, yGate + 4, 'the gate', { 'text-anchor': 'end', class: 'tick', 'font-weight': 700, fill: COLOR.filter }); P.label(g, L - 8, yOut - 4, 'gets through', { 'text-anchor': 'end', class: 'tick', 'font-weight': 700, fill: COLOR.filt });
    for (let px = 0; px < R - L; px += 2) { const f = sx.invert(L + px), gl = M.gain(st, f); el('rect', { x: L + px, y: yGate - gateH / 2, width: 2.2, height: gateH, fill: COLOR.filter, 'fill-opacity': (1 - gl).toFixed(3) }, g); }
    el('rect', { x: L, y: yGate - gateH / 2, width: R - L, height: gateH, fill: 'none', stroke: COLOR.filter }, g);
    P.label(g, Math.max(L + 4, sx(st.fc) - 4), yGate - 10, 'open', { 'text-anchor': 'end', class: 'tick', fill: COLOR.filter }); P.label(g, Math.min(R - 4, sx(st.fc) + 4), yGate - 10, 'closed', { class: 'tick', fill: COLOR.filter });
    if (obs) {
      // the whole recording's spectrum (linear amplitude) drops through the gate; what leaves is that spectrum times the gate
      const spec = M.ensSpec(st); if (!spec) return;
      const nb = spec.median.length, amp = Array.from(spec.median, v => Math.pow(10, v / 20)), mx = Math.max(...amp.slice(1)), y = yIn + (yOut - yIn) * ph, Hh = 34;
      let dIn = `M${L} ${yIn}`, dOut = `M${L} ${y}`;
      for (let k = 1; k < nb; k++) { const f = k * spec.binHz, x = sx(f).toFixed(1), a = Math.min(1, amp[k] / mx); dIn += `L${x} ${(yIn - Hh * a).toFixed(1)}`; dOut += `L${x} ${(y - Hh * a * (y > yGate ? M.gain(st, f) : 1)).toFixed(1)}`; }
      dIn += `L${R} ${yIn}Z`; dOut += `L${R} ${y}Z`;
      el('path', { d: dIn, fill: COLOR.obs, 'fill-opacity': ph >= 1 ? 0.25 : 0.12 }, g);
      el('path', { d: dOut, fill: y > yGate ? COLOR.filt : COLOR.obs, 'fill-opacity': 0.7 }, g);
      P.label(g, L, yOut + 17, `below ${fmt(st.fc, 1)} Hz the heartbeat and the noise there pass together`, { class: 'tick', fill: COLOR.filt, 'font-weight': 700 });
      el('line', { x1: L, x2: R, y1: yOut + 1, y2: yOut + 1, stroke: COLOR.muted }, g);
      return;
    }
    const tones = [[440, COLOR.want, 1, '440 Hz'], [st.fI, COLOR.unwant, 0.6, `${thousands(st.fI)} Hz`]];
    const H = 30;
    tones.forEach(([f, col, a, name], ti) => {
      if (f > fmax) return;
      const gl = M.gain(st, f), y = yIn + (yOut - yIn) * ph, passed = y > yGate, hgt = H * a * (passed ? gl : 1), x = sx(f);
      el('line', { x1: x, x2: x, y1: y, y2: y - Math.max(hgt, 0.8), stroke: passed ? COLOR.filt : col, 'stroke-width': 5, 'stroke-linecap': 'butt' }, g);
      if (!passed || ph >= 1) { el('line', { x1: x, x2: x, y1: yIn, y2: yIn - H * a, stroke: col, 'stroke-width': 5, opacity: ph >= 1 ? 0.35 : 0 }, g); }
      P.label(g, x + 6, yIn - H * a + 10, name, { class: 'tick', fill: col === COLOR.noise ? COLOR.muted : col, 'font-weight': 700 });
      if (ph >= 1) P.label(g, L, yOut + 17 + 14 * ti, `${name}: ${gl >= 0.1 ? fmt(100 * gl, 0) : fmt(100 * gl, 1)}% gets through (${fmt(D.dB(gl), 1)} dB)`, { class: 'tick', fill: col === COLOR.noise ? COLOR.muted : col, 'font-weight': 700 });
    });
    el('line', { x1: L, x2: R, y1: yOut + 1, y2: yOut + 1, stroke: COLOR.muted }, g);
  };

  /* 6: each × is a bell; nearer the edge, it rings longer */
  PIC[6] = function (c, st) {
    const pl = (c.shown || []).filter(p => p.im >= -1e-12), ghost = (c.ghost || []).filter(p => p.im >= -1e-12);
    const rows = pl.length + (ghost.length ? 1 : 0), { svg, w, g } = sheet(c, 48 + rows * 30);
    const ring = (p) => Math.log(0.01) / Math.log(Math.max(1e-9, p.r));
    P.label(g, 8, 16, 'Each × is like a bell: nearer the edge, it rings longer.', { 'font-weight': 700, class: 'tick' });
    const sl = 160, sr = w - 12, maxN = Math.max(20, ...pl.map(ring), ...ghost.map(ring)) * 1.05;
    const draw = (p, y, col, text) => {
      P.label(g, 8, y + 4, text, { class: 'tick', fill: col, 'font-weight': 700 });
      let d = ''; const n = Math.ceil(maxN);
      for (let k = 0; k <= n; k++) { const v = Math.pow(p.r, k) * Math.cos(p.theta * k); d += (k ? 'L' : 'M') + (sl + (sr - sl) * k / n).toFixed(1) + ' ' + (y - 10 * v).toFixed(1); }
      el('path', { d, fill: 'none', stroke: col, 'stroke-width': 1.6 }, g);
      el('line', { x1: sl + (sr - sl) * ring(p) / maxN, x2: sl + (sr - sl) * ring(p) / maxN, y1: y - 11, y2: y + 11, stroke: col, 'stroke-dasharray': '2 2' }, g);
    };
    pl.sort((a, b) => b.r - a.r).forEach((p, k) => draw(p, 56 + k * 30, COLOR.filter, `× radius ${fmt(p.r, 2)}: ${fmt(ring(p), 0)} samples`));
    if (ghost.length) { const gp = ghost.reduce((a, b) => (b.r > a.r ? b : a)); draw(gp, 56 + pl.length * 30, '#6b7280', `○ ${c.ghostLabel === 'previous' ? 'previous' : 'order 8'} ${fmt(gp.r, 2)}: ${fmt(ring(gp), 0)} samples`); }
    P.label(g, 8, 30, 'Samples until the ringing falls to 1% of its start:', { class: 'tick', fill: COLOR.muted });
  };

  /* 7: a live monitor only has the past */
  PIC[7] = function (c, st) {
    const pm = c.pm; if (!pm) return;
    const { svg, w, g } = sheet(c, 140), L = 120, R = w - 14, nowX = (L + R) / 2, fs = pm.fs;
    let e = 0, et = 0, nC = 0; for (const v of pm.hc) et += v * v; for (; nC < pm.hc.length; nC++) { e += pm.hc[nC] * pm.hc[nC]; if (e > 0.99 * et) break; }
    const reach = Math.max(1, nC) * 1000 / fs, span = reach * 2.2, sx = P.scale(-span, span, L, R);
    el('rect', { x: nowX, y: 18, width: R - nowX, height: 78, fill: 'url(#ph7)' }, g);
    const defs = el('defs', null, svg), pat = el('pattern', { id: 'ph7', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs); el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: '#c3c9d1', 'stroke-width': 2 }, pat);
    el('line', { x1: nowX, x2: nowX, y1: 12, y2: 96, stroke: COLOR.text, 'stroke-width': 2 }, g);
    P.label(g, nowX + 4, 124, 'now', { 'text-anchor': 'middle', 'font-weight': 700, class: 'tick' });
    P.label(g, nowX - 6, 12, 'already recorded', { 'text-anchor': 'end', class: 'tick', fill: COLOR.muted }); P.label(g, nowX + 6, 12, 'not recorded yet', { class: 'tick', fill: COLOR.muted });
    el('rect', { x: sx(-reach), y: 34, width: nowX - sx(-reach), height: 16, rx: 3, fill: COLOR.filter, 'fill-opacity': 0.25, stroke: COLOR.filter }, g);
    P.label(g, 8, 46, 'forward only', { class: 'tick', 'font-weight': 700, fill: COLOR.filter });
    P.label(g, nowX + 8, 46, `✓ live: ${fmt(pm.delay, 2)} ms late`, { class: 'tick', fill: COLOR.filter, 'font-weight': 700 });
    el('rect', { x: sx(-reach), y: 74, width: sx(reach) - sx(-reach), height: 16, rx: 3, fill: COLOR.filt, 'fill-opacity': 0.25, stroke: COLOR.filt }, g);
    P.label(g, 8, 86, 'forward + backward', { class: 'tick', 'font-weight': 700, fill: COLOR.filt });
    P.label(g, L, 108, '✗ forward + backward needs the future: offline only', { class: 'tick', fill: COLOR.filt, 'font-weight': 700 });
    P.label(g, 8, 124, 'bars: the samples each one uses', { class: 'tick', fill: COLOR.muted });
  };

  /* 8: the average error as a count of squares */
  PIC[8] = function (c, st) {
    const met = M.ensMet(st); if (!met) { sheet(c, 20); return; }
    const obs = isObs(st), b = met.before.med, a = met.after.med, unit = Math.pow(10, Math.floor(Math.log10(Math.max(b, a) / 60)) + 1) / (Math.max(b, a) / Math.pow(10, Math.floor(Math.log10(Math.max(b, a) / 60)) + 1) > 0.5 ? 1 : 2);
    const nb = Math.round(b / unit), na = Math.round(a / unit), per = Math.max(10, Math.floor((c.width - 110) / 9)), rowsB = Math.ceil(nb / per), rowsA = Math.max(1, Math.ceil(na / per));
    const h = 40 + (rowsB + rowsA) * 9 + 64, { svg, w, g } = sheet(c, h);
    P.label(g, 8, 14, `Average error as squares (each ■ = ${unit} ${obs ? 'mV' : 'a.u.'})`, { 'font-weight': 700, class: 'tick' });
    const squares = (n, y0, col) => { for (let k = 0; k < n; k++) el('rect', { x: 100 + (k % per) * 9, y: y0 + Math.floor(k / per) * 9, width: 7, height: 7, fill: col }, g); };
    P.label(g, 8, 32, `before: ${fmt(b, obs ? 3 : 2)}`, { class: 'tick', 'font-weight': 700, fill: COLOR.obs }); squares(nb, 24, '#8f98a3');
    const ya = 30 + rowsB * 9 + 6; P.label(g, 8, ya + 8, `after: ${fmt(a, obs ? 3 : 2)}`, { class: 'tick', 'font-weight': 700, fill: COLOR.filt }); squares(na, ya, COLOR.filt);
    const yr = ya + rowsA * 9 + 22, L = 100, R = w - 14, top = Math.max(b, a) * 1.05, sx = P.scale(0, top, L, R);
    if (met.perSeed && met.perSeed.after.length > 1) {
      P.label(g, 8, yr + 4, `${met.perSeed.after.length} noise runs:`, { class: 'tick', fill: COLOR.text });
      el('line', { x1: L, x2: R, y1: yr + 8, y2: yr + 8, stroke: COLOR.muted }, g);
      met.perSeed.after.forEach((v, k) => el('circle', { cx: sx(v), cy: yr + 1 - (k % 5) * 2.2, r: 2.4, fill: COLOR.filt, 'fill-opacity': 0.6 }, g));
      [0, top / 2, top].forEach(t => el('text', { x: sx(t), y: yr + 21, 'text-anchor': 'middle', class: 'tick' }, g, fmt(t, 2)));
      P.label(g, Math.min(R - 120, sx(met.after.q3) + 10), yr - 6, 'they all land together', { class: 'tick', fill: COLOR.filt });
    } else P.label(g, 8, yr + 4, 'one recording: there are no other noise runs to compare', { class: 'tick', fill: COLOR.muted });
  };

  /* 9: the pitch ruler - where can the cutoff go? */
  PIC[9] = function (c, st) {
    const { svg, w, g } = sheet(c, 112), obs = isObs(st), L = 14, R = w - 24, top = 2000, sx = P.scale(0, top, L, R), y0 = 44, y1 = 66;
    if (obs) { P.label(g, 8, 20, 'Observation mode: the ruler and map are for the two simulated tones.', { class: 'tick', fill: COLOR.muted }); return; }
    const fI = Math.min(st.fI, top);
    el('rect', { x: sx(0), y: y0, width: sx(440) - sx(0), height: y1 - y0, fill: '#c0392b', 'fill-opacity': 0.5 }, g);
    el('rect', { x: sx(440), y: y0, width: Math.max(0, sx(fI) - sx(440)), height: y1 - y0, fill: '#fff3b0' }, g);
    el('rect', { x: sx(fI), y: y0, width: sx(top) - sx(fI), height: y1 - y0, fill: '#f28c38', 'fill-opacity': 0.55 }, g);
    el('rect', { x: L, y: y0, width: R - L, height: y1 - y0, fill: 'none', stroke: COLOR.muted }, g);
    [0, 500, 1000, 1500, 2000].forEach(t => el('text', { x: sx(t), y: y1 + 14, 'text-anchor': 'middle', class: 'tick' }, g, thousands(t)));
    el('text', { x: (L + R) / 2, y: y1 + 28, 'text-anchor': 'middle', class: 'tick' }, g, 'where could the cutoff go? (Hz)');
    [[440, COLOR.want, '♪ wanted'], [st.fI, COLOR.unwant, '♪ unwanted']].forEach(([f, col, t], k) => { if (f > top) return; el('line', { x1: sx(f), x2: sx(f), y1: y0 - 6, y2: y1, stroke: col, 'stroke-width': 2.5 }, g); P.label(g, sx(f) + (k ? 4 : -4), y0 - 9, t, { 'text-anchor': k ? 'start' : 'end', class: 'tick', fill: col, 'font-weight': 700 }); });
    const fc = Math.min(st.fc, top);
    el('path', { d: `M${sx(fc)} ${y0 - 2}l-6 -9h12z`, fill: COLOR.filter }, g); el('line', { x1: sx(fc), x2: sx(fc), y1: y0, y2: y1, stroke: COLOR.filter, 'stroke-width': 3 }, g);
    const exp = M.expectedCell(st, st.fc, st.fI - 440), room = st.fI - 440;
    const verdict = st.fc <= 440 ? `✗ Your cutoff (${thousands(st.fc)} Hz) is below the wanted tone: it cuts it (error ${fmt(exp, 2)})`
      : st.fc >= st.fI ? `✗ Your cutoff (${thousands(st.fc)} Hz) is above the unwanted tone: it leaks through (error ${fmt(exp, 2)})`
      : `✓ Your cutoff (${thousands(st.fc)} Hz) sits between the tones (error ${fmt(exp, 2)})`;
    P.label(g, 8, 18, verdict, { class: 'tick', 'font-weight': 700, fill: st.fc > 440 && st.fc < st.fI ? COLOR.filt : '#8a1c1c' });
    if (room < 200 && room >= 0) P.label(g, 8, 32, `only ${thousands(room)} Hz of room between the tones: the gate cannot fall that fast`, { class: 'tick', fill: COLOR.muted });
  };
})();
