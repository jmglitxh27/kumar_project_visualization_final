/* app.js - page assembly: loads the data bundle, builds the nine view cards, global controls, playback,
 * keyboard, messages, the data panel and the test hooks. */
(function () {
  'use strict';
  const S = window.N2S.store, M = window.N2S.model, V = window.N2S.views, P = window.N2S.plot, D = window.DSP, PIC = window.N2S.pictures;
  const { fmt, thousands } = P;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const mk = (tag, attrs, parent, text) => { const e = document.createElement(tag); if (attrs) for (const k in attrs) { if (k === 'class') e.className = attrs[k]; else if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]); } if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  const LIMITS = { simulation: { fcMin: 100, fcSlider: 3000, fcMax: Math.floor(0.99 * 4000), step: 10 }, observation: { fcMin: 5, fcSlider: 150, fcMax: Math.floor(0.99 * 180 * 10) / 10, step: 0.5 } };

  /* ---------- messages and status ---------- */
  const msgEl = $('#msg'), statusEl = $('#status');
  window.N2S.say = (text, kind) => { msgEl.textContent = text || ''; msgEl.className = 'msg' + (text ? ' show ' + (kind || '') : ''); };
  let lastAnnounce = 0, annTimer = 0;
  function announce(text) { const now = performance.now(), wait = 700 - (now - lastAnnounce); clearTimeout(annTimer); const go = () => { statusEl.textContent = text; lastAnnounce = performance.now(); }; if (wait <= 0) go(); else annTimer = setTimeout(go, wait); }

  /* ---------- actions shared by several controls ---------- */
  /** Set cutoff, order or family; the cutoff is also stored as a share of the sampling rate (the digital filter). */
  window.N2S.setFilter = (p) => { const st = S.get(), fc = p.fc !== undefined ? p.fc : st.fc; S.set(Object.assign({}, p, { fc, wc: fc / S.FS[st.mode] })); };
  /** Switch data mode with the same filter: the cutoff keeps its share of the sampling rate, so 700 Hz at 8,000 Hz
   *  becomes 31.5 Hz at 360 Hz and the poles (view 6) do not move. The window, band and cursor go to the new mode's defaults. */
  window.N2S.setMode = (mode) => {
    const st = S.get(); if (mode === st.mode) return;
    if (mode === 'observation' && !M.ecg) { window.N2S.say('Observation mode needs the ECG excerpts in data/ (run data-prep/prepare_data.py).', 'warn'); return; }
    const L = LIMITS[mode], raw = st.wc * S.FS[mode], fc = Math.min(L.fcMax, Math.max(L.fcMin, Math.round(raw / L.step) * L.step));
    S.set({ mode, fc, wc: fc / S.FS[mode], W: S.defaultsFor(mode).W, B: null, cursor: null, selCell: null, poleHz: null });
    window.N2S.say(mode === 'observation' ? `Real heartbeat: record ${st.ecgRecord} with ${st.ecgNoise} noise. Same filter: the cutoff becomes ${fmt(fc, 1)} Hz at 360 samples per second.` : `Simulation. Same filter: the cutoff becomes ${thousands(fc)} Hz at 8,000 samples per second.`, 'ok');
  };

  /* ---------- controls: every control reads its value from the store, so Reset updates it ---------- */
  const updaters = [];
  function numeric(parent, o) {
    const wrap = mk('div', { class: 'field' }, parent), id = 'f-' + o.key; mk('label', { for: id }, wrap, o.label);
    const row = mk('div', { class: 'row' }, wrap), sl = mk('input', { type: 'range', step: o.step, 'aria-label': o.label + ' slider' }, row);
    const tx = mk('input', { type: 'text', inputmode: 'decimal', id, class: 'num', autocomplete: 'off', 'aria-describedby': 'msg' }, row); const un = mk('span', { class: 'unit' }, row, o.unit || '');
    const note = mk('div', { class: 'note' }, wrap);
    const lim = (st) => o.limits(st);
    const show = (st) => { const L = lim(st), v = o.get(st); sl.min = L.sMin; sl.max = L.sMax; sl.step = L.step; sl.value = v; if (document.activeElement !== tx) tx.value = o.fmt ? o.fmt(v, st) : String(v); un.textContent = typeof o.unit === 'function' ? o.unit(st) : (o.unit || ''); note.textContent = o.note ? o.note(st) : ''; wrap.hidden = o.hide ? o.hide(st) : false; };
    const reject = (m) => { window.N2S.say(m, 'warn'); show(S.get()); };
    const commit = (raw) => {
      const st = S.get(), L = lim(st), t0 = String(raw).trim();
      if (t0.includes(',') && !/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t0)) return reject(`"${raw}" is not a number: write a decimal point, not a comma (for example 12.5). ${L.rule}`);
      const t = t0.replace(/,/g, '');
      if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return reject(`"${raw}" is not a number. ${L.rule}`);
      const v = Number(t); if (!Number.isFinite(v)) return reject(`That value is not finite. ${L.rule}`);
      if (o.integer && !Number.isInteger(v)) return reject(`${o.name} must be a whole number. ${L.rule}`);
      if (v < L.min || v > L.max) return reject(`${o.name} ${fmt(v, o.integer ? 0 : 2)} is outside the allowed range. ${L.rule} The last valid value is kept.`);
      window.N2S.say(''); o.set(v);
    };
    sl.addEventListener('input', () => { window.N2S.say(''); o.set(Number(sl.value)); });
    tx.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(tx.value); tx.blur(); tx.focus(); } });
    tx.addEventListener('change', () => commit(tx.value)); tx.addEventListener('blur', () => show(S.get()));
    updaters.push(show);
  }
  const ctl = $('#params');
  { const wrap = mk('div', { class: 'field' }, ctl); mk('label', { for: 'f-family' }, wrap, 'Filter family'); const sel = mk('select', { id: 'f-family' }, wrap);
    Object.entries(D.FAMILIES).forEach(([k, t]) => mk('option', { value: k }, sel, t)); mk('option', { value: 'chebyshev', disabled: '' }, sel, 'Chebyshev (not in this release)'); mk('option', { value: 'elliptic', disabled: '' }, sel, 'Elliptic (not in this release)');
    sel.addEventListener('change', () => window.N2S.setFilter({ family: sel.value })); mk('div', { class: 'note' }, wrap, 'low-pass; applied forward and backward'); updaters.push(st => { sel.value = st.family; }); }
  numeric(ctl, { key: 'fc', label: 'Cutoff (pitch where the gate closes)', unit: 'Hz', name: 'Cutoff', get: s => s.fc,
    limits: (st) => { const L = LIMITS[st.mode], nyq = S.FS[st.mode] / 2; return { sMin: L.fcMin, sMax: L.fcSlider, step: L.step, min: L.fcMin, max: L.fcMax, rule: `Use a number from ${thousands(L.fcMin)} to ${st.mode === 'observation' ? fmt(L.fcMax, 1) : thousands(L.fcMax)} Hz (0.99 x the Nyquist limit of ${thousands(nyq)} Hz).` }; },
    fmt: (v, st) => st.mode === 'observation' ? String(v) : String(v), set: v => window.N2S.setFilter({ fc: Math.round(v * 10) / 10 }), note: (st) => st.fc > LIMITS[st.mode].fcSlider ? 'above the slider range (typed value)' : '' });
  numeric(ctl, { key: 'order', label: 'Filter order (how sharp)', unit: '', name: 'Order', integer: true, get: s => s.order, limits: () => ({ sMin: 1, sMax: 8, step: 1, min: 1, max: 8, rule: 'Use a whole number from 1 to 8; order 9 and above is not offered.' }), set: v => window.N2S.setFilter({ order: v }) });
  numeric(ctl, { key: 'sigma', label: 'Noise level (spread)', unit: 'a.u.', name: 'Noise', get: s => s.sigma, hide: (st) => st.mode === 'observation', limits: () => ({ sMin: 0, sMax: 0.8, step: 0.01, min: 0, max: 0.8, rule: 'Use a number from 0 to 0.8.' }), set: v => S.set({ sigma: Math.round(v * 1000) / 1000 }),
    note: (st) => st.sigma > 0 ? `signal-to-noise (SNR) ${fmt(10 * Math.log10(0.5 / (st.sigma * st.sigma)), 1)} dB` : 'no noise' });
  numeric(ctl, { key: 'gap', label: 'Unwanted tone: gap above 440 Hz', unit: 'Hz', name: 'Gap', get: s => s.fI - 440, hide: (st) => st.mode === 'observation', limits: () => ({ sMin: 0, sMax: 1500, step: 10, min: 0, max: 1500, rule: 'Use a number from 0 to 1,500 Hz.' }), set: v => S.set({ fI: 440 + Math.round(v) }), note: (st) => `unwanted tone at ${thousands(st.fI)} Hz` });
  { const wrap = mk('div', { class: 'field obsfield' }, ctl); mk('div', { class: 'lbl' }, wrap, 'Real heartbeat'); const p = mk('p', { class: 'note' }, wrap); updaters.push(st => { wrap.hidden = st.mode !== 'observation'; p.textContent = `record ${st.ecgRecord}, ${st.ecgNoise} noise at ${st.snr} dB SNR (change it in view 1)`; }); }
  const opts = mk('div', { class: 'opts' }, ctl);
  { const l = mk('label', { class: 'check' }, opts), i = mk('input', { type: 'checkbox', id: 'reduce' }, l); mk('span', null, l, 'Reduce motion');
    i.addEventListener('change', () => S.set({ reduced: i.checked, playing: i.checked ? false : S.get().playing })); updaters.push(st => { i.checked = st.reduced; }); }

  /* ---------- playback: Play, Pause, Step, Reset ---------- */
  const playBtn = $('#btn-play'), stepBtn = $('#btn-step'), resetBtn = $('#btn-reset');
  const ANIM = [2, 5, 7];
  let raf = 0, last = 0;
  function loop(t) { const dt = last ? Math.min(60, t - last) : 16; last = t; ANIM.forEach(n => V[n].frame && V[n].frame(cards[n], dt)); if (S.get().playing) raf = requestAnimationFrame(loop); }
  function togglePlay() { const st = S.get(); if (st.reduced) { window.N2S.say('Reduced motion is on: use Step instead of Play.', 'warn'); return; } S.set({ playing: !st.playing }); }
  function step() { ANIM.forEach(n => { const v = V[n]; if (v.step) v.step(cards[n]); else if (v.frame) v.frame(cards[n], 120); }); }
  window.N2S.step = step;
  S.on('change', (keys, st) => { if (keys.includes('playing')) { if (st.playing) { last = 0; raf = requestAnimationFrame(loop); } else cancelAnimationFrame(raf); } });
  playBtn.addEventListener('click', togglePlay); stepBtn.addEventListener('click', step);
  function doReset() { Object.values(cards).forEach(c => { c.offset = 0; c.sp = undefined; c.phase = 1; }); S.reset(); window.N2S.say('Everything is back to the starting setting (simulation, seed 2026, paused).', 'ok'); }
  resetBtn.addEventListener('click', doReset);
  updaters.push((st) => { playBtn.textContent = st.playing ? 'Pause' : 'Play'; playBtn.setAttribute('aria-pressed', st.playing ? 'true' : 'false'); playBtn.disabled = st.reduced; playBtn.title = st.reduced ? 'Reduced motion is on: use Step' : 'Space'; });
  document.addEventListener('keydown', (e) => {
    const t = e.target, tag = (t.tagName || '').toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (tag === 'input' && !['checkbox', 'radio', 'range'].includes(t.type) || tag === 'select' || tag === 'textarea') return;
    if (tag === 'input' && t.type === 'range' && e.key !== 'r' && e.key !== 'R') return;
    if (e.key === 'r' || e.key === 'R') { if (tag === 'button') return; doReset(); e.preventDefault(); }
    else if (e.key === ' ' && !['button', 'input', 'summary'].includes(tag) && !t.closest('.layer, .plotsvg')) { togglePlay(); e.preventDefault(); }
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (t === document.body || t.closest('#globalbar'))) { step(); e.preventDefault(); }
  });

  /* ---------- cards ---------- */
  const cards = {}, tiers = { context: $('#tier-context'), mechanism: $('#tier-mechanism'), evidence: $('#tier-evidence') };
  function buildCard(num) {
    const v = V[num], m = v.meta, root = mk('section', { class: 'view', id: 'view-' + num, 'aria-labelledby': 'h-' + num, 'data-view': num }, tiers[m.tier]);
    const head = mk('header', null, root); mk('span', { class: 'num' }, head, String(num)); mk('span', { class: 'vtitle' }, head, m.title + (m.animated ? ' (animated)' : ''));
    const badge = mk('span', { class: 'badge', title: 'Which data are on screen' }, head, 'Simulation');
    const h3 = mk('h3', { id: 'h-' + num }, root), look = mk('p', { class: 'look' }, root);
    const pic = document.createElementNS(P.NS, 'svg'); pic.setAttribute('class', 'picture'); pic.setAttribute('role', 'img'); root.appendChild(pic);
    const local = mk('div', { class: 'local' }, root), plot = mk('div', { class: 'plot' }, root);
    const how = mk('div', { class: 'howto' }, root); mk('div', { class: 'howhead' }, how, 'How to read this'); const ol = mk('ol', { class: 'howlist' }, how);
    const readout = mk('p', { class: 'readout' }, root), summary = mk('p', { class: 'summary', id: 'sum-' + num }, root);
    const acts = mk('div', { class: 'actions' }, root);
    const tbtn = mk('button', { type: 'button', class: 'small', 'aria-expanded': 'false', 'aria-controls': 'tbl-' + num }, acts, 'Show data as table');
    const cbtn = mk('button', { type: 'button', class: 'small' }, acts, 'Download CSV');
    const tbl = mk('div', { class: 'datatable', id: 'tbl-' + num, hidden: '' }, root);
    const det = mk('details', { class: 'audit' }, root); mk('summary', null, det, 'How faithful is this view? (fidelity and parameter-mapping audit)');
    mk('p', null, det, m.fidelity); const ul = mk('ul', null, det);
    [['Gains', m.audit.gains], ['Loses', m.audit.loses], ['False structure', m.audit.false]].forEach(([k, t]) => { const li = mk('li', null, ul); mk('b', null, li, k + ': '); li.appendChild(document.createTextNode(t)); });
    const card = { num, root, plot, local, pic, readout, summaryEl: summary, badge, tbl, width: 400 };
    card.picture = (st) => { try { PIC[num](card, st); pic.setAttribute('aria-label', 'Picture: ' + h3.textContent); } catch (err) { console.error('picture ' + num, err); } };
    function tableData() { const t = v.table(S.get()); return { header: t.header, rows: t.rows }; }
    function fillTable() {
      const t = tableData(); tbl.innerHTML = '';
      const wrap = mk('div', { class: 'scroll' }, tbl), table = mk('table', null, wrap), tr = mk('tr', null, mk('thead', null, table)), tb = mk('tbody', null, table);
      t.header.forEach(h => mk('th', { scope: 'col' }, tr, h)); t.rows.slice(0, 300).forEach(r => { const row = mk('tr', null, tb); r.forEach(x => mk('td', null, row, String(x))); });
      mk('p', { class: 'small' }, tbl, `${t.rows.length} rows${t.rows.length > 300 ? ' (first 300 shown; Download CSV has all)' : ''}.`);
    }
    tbtn.addEventListener('click', () => { const open = tbl.hasAttribute('hidden'); if (open) { fillTable(); tbl.removeAttribute('hidden'); } else tbl.setAttribute('hidden', ''); tbtn.setAttribute('aria-expanded', open ? 'true' : 'false'); tbtn.textContent = open ? 'Hide data table' : 'Show data as table'; });
    cbtn.addEventListener('click', () => { const t = tableData(), esc = (x) => /[",\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : String(x), csv = [t.header.map(esc).join(',')].concat(t.rows.map(r => r.map(esc).join(','))).join('\n') + '\n';
      const a = mk('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `view-${num}.csv` }, document.body); a.click(); a.remove(); });
    v.init(card);
    const render = (st, keys) => {
      card.width = Math.max(280, Math.floor(plot.clientWidth || 400));
      try { v.draw(card, st, keys); card.picture(st); } catch (err) { console.error('view ' + num, err); card.readout.textContent = 'This view could not be drawn: ' + err.message; }
      h3.textContent = m.headline(st, card); look.textContent = m.look(st, card);
      ol.innerHTML = ''; m.howto.forEach(([letter, txt]) => { const li = mk('li', null, ol); mk('span', { class: 'cl' }, li, letter); mk('span', null, li, txt(st, card)); });
      summary.textContent = v.summary(st);
      const sim = num === 9 || st.mode !== 'observation'; badge.textContent = num === 6 ? 'Filter (both modes)' : sim ? 'Simulation' : 'Observation (real ECG)'; badge.className = 'badge ' + (num === 6 ? 'flt' : sim ? 'sim' : 'obs');
      if (!tbl.hasAttribute('hidden')) fillTable();
    };
    card.render = render; S.register(num, render); cards[num] = card;
    if (window.IntersectionObserver) new IntersectionObserver((es) => es.forEach(e => { if (e.isIntersecting) S.visible.add(num); else S.visible.delete(num); }), { rootMargin: '200px 0px' }).observe(root);
    if (window.ResizeObserver) { let lastW = 0; new ResizeObserver(() => { const w = plot.clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; render(S.get(), new Set(['resize'])); } }).observe(plot); }
  }

  /* ---------- data panel ---------- */
  function dataPanel(bundle) {
    const el = $('#datapanel'), rows = [], prov = bundle.provenance, nc5 = bundle.nc5;
    rows.push(`<li><b>Data bundle:</b> ${bundle.info.source}; files: ${bundle.info.files.join(', ')}.</li>`);
    if (prov) { const sim = prov.cols.mode.indexOf('simulation'); rows.push(`<li><b>Simulation:</b> ${prov.cols.seeds[sim]} seeds; ${prov.cols.fs_hz[sim]} samples per second; ${prov.cols.n_samples[sim]} samples; preparation script ${prov.cols.script_version[sim]}, commit ${prov.cols.git_hash[sim]}; aggregation ${prov.cols.aggregation[sim]}.</li>`);
      const o = prov.cols.mode.indexOf('observation'); if (o >= 0) rows.push(`<li><b>Observation:</b> ${prov.cols.source[o]} (${prov.cols.license[o]}): records 118 and 119 with bw, em and ma noise, ${prov.rows - 1} mixes, ${prov.cols.n_samples[o]} samples at ${prov.cols.fs_hz[o]} Hz (${prov.cols.record[o].split(', ')[1]}).</li>`); }
    if (nc5) { const v = nc5.vs_118e06; rows.push(`<li><b>Mixer check (NC5):</b> measured SNR within ${nc5.max_snr_error_db.toExponential(0)} dB of the target in all ${nc5.cases.length} cases. Against the published record 118e06 (118 + em at "6 dB") the mixer <b>${nc5.verdict}</b> it: largest difference ${fmt(v.max_abs_difference_uv, 0)} µV, far above one quantization step (5 µV). The published record is 118 plus em times ${fmt(v.nst_gain_least_squares, 3)} (fit residual ${fmt(v.nst_fit_residual_rms_uv, 1)} µV RMS), while the formula here gives ${fmt(v.mixer_gain, 3)} for 6 dB: the database's mixing program defines the noise level differently (${fmt(v.nst_gain_ratio_db, 1)} dB more noise). Excerpts dropped for missing values: ${nc5.dropped_excerpts.length}. Excerpt seconds 330 to 340; the zero-phase filter settles within ${fmt(nc5.settling.slowest[1].half_length_s, 2)} s at the slowest setting (5 Hz, order 8), inside the 1 s edge trim.</li>`); }
    else rows.push('<li><b>Observation mode:</b> the ECG excerpts are not in this bundle, so the Real heartbeat switch is off.</li>');
    const tr = bundle.trace_simulation; if (tr) { const r = M.record(Object.assign({}, S.DEFAULTS)); let mx = 0; for (let n = 0; n < tr.rows; n++) mx = Math.max(mx, Math.abs(tr.cols.filtered[n] - r.y[n]), Math.abs(tr.cols.observed[n] - r.x[n])); rows.push(`<li><b>Page against the preparation script:</b> the default record computed here and the one in trace_simulation.csv differ by at most ${mx.toExponential(1)} (12 significant digits are stored).</li>`); window.N2S.bundleDiff = mx; }
    rows.push(`<li><b>Ensemble and Monte Carlo runs:</b> ${M.worker.mode}.</li>`);
    el.innerHTML = rows.join('');
  }

  /* ---------- start ---------- */
  async function start() {
    const bundle = await window.N2S.data.load();
    M.init(bundle);
    [1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(buildCard);
    S.on('flush', () => { const st = S.get(); updaters.forEach(u => u(st)); M.request(st); });
    S.on('flush', (views, keys) => {
      if (![...keys].some(k => ['fc', 'order', 'sigma', 'fI', 'mode', 'snr', 'ecgNoise', 'ecgRecord', 'ensMet'].includes(k))) return;
      const st = S.get(), met = M.ensMet(st);
      announce(`${st.mode === 'observation' ? 'Real heartbeat' : 'Simulation'}. Cutoff ${fmt(st.fc, 1)} hertz, order ${st.order}.` + (met && !met.stale ? ` Average error ${fmt(met.before.med, 3)} before and ${fmt(met.after.med, 3)} after filtering.` : ''));
    });
    const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq && mq.matches) S.set({ reduced: true }, { sync: true });
    if (mq && mq.addEventListener) mq.addEventListener('change', (e) => S.set({ reduced: e.matches, playing: e.matches ? false : S.get().playing }));
    const t0 = performance.now(); Object.values(cards).forEach(c => c.render(S.get(), new Set(['init']))); updaters.forEach(u => u(S.get()));
    window.N2S.bootMs = performance.now() - t0;
    M.request(S.get());
    dataPanel(bundle);
    window.N2S.cards = cards;
    window.__n2s = { store: S, model: M, cards, views: V, stats: S.stats, plot: P, step, reset: doReset, ready: true };
    requestAnimationFrame(() => requestAnimationFrame(() => Object.values(cards).forEach(c => c.render(S.get(), new Set(['resize'])))));
    glance();
    window.addEventListener('hashchange', glance);
  }
  /** First-glance check (Section 5.4): #glance-1, #glance-5 or #glance-9 shows that view alone for ten seconds, then hides it. */
  function glance() {
    const m = /^#glance-([1-9])$/.exec(location.hash); document.body.classList.toggle('glance', !!m); if (!m) { document.querySelectorAll('.view').forEach(v => v.classList.remove('glance-on', 'glance-off')); return; }
    const n = +m[1]; document.querySelectorAll('.view').forEach(v => v.classList.toggle('glance-on', v.id === 'view-' + n));
    const c = cards[n]; c.render(S.get(), new Set(['resize'])); c.root.scrollIntoView();
    setTimeout(() => { c.root.classList.remove('glance-on'); c.root.classList.add('glance-off'); }, 10000);
  }
  start().catch(err => { console.error(err); window.N2S.say('The page could not start: ' + err.message, 'warn'); });
})();
