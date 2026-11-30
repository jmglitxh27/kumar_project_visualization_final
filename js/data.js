/* data.js - loads the data bundle made by data-prep/prepare_data.py (proposal Sections 4.4 and 4.7).
 * Served over http(s) (the README's local static server, or a host), the page fetches the CSV files in data/.
 * Opened straight from disk, browsers refuse fetch(), so it loads data/bundle.js: the same CSV text, unchanged.
 * After this, the page makes no network request.
 */
(function () {
  'use strict';
  const FILES = ['trace_simulation.csv', 'trace_observation.csv', 'design_map.csv', 'filter_response.csv', 'ecg_excerpts.csv', 'provenance.csv', 'nc5.json'];
  /** CSV as written by Python's csv module: fields with commas or quotes are quoted, quotes doubled. */
  function splitLine(line) {
    if (line.indexOf('"') < 0) return line.split(',');
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur); return out;
  }
  function parseCSV(text) {
    const lines = text.replace(/\r/g, '').split('\n').filter(l => l.length);
    const header = splitLine(lines[0]), cols = {}, rows = lines.length - 1;
    header.forEach(h => cols[h] = new Array(rows));
    for (let r = 1; r < lines.length; r++) {
      const p = splitLine(lines[r]);
      for (let c = 0; c < header.length; c++) { const v = p[c]; cols[header[c]][r - 1] = v === '' || v === undefined ? null : (v === 'true' ? true : v === 'false' ? false : (isNaN(+v) ? v : +v)); }
    }
    return { header, cols, rows };
  }
  async function load() {
    const raw = {}, info = { source: '', files: [] };
    if (/^https?:$/.test(location.protocol)) {
      info.source = 'fetched the CSV files in data/';
      let list = FILES; try { const m = await fetch('data/manifest.json'); if (m.ok) list = (await m.json()).files.filter(f => FILES.includes(f)); } catch (_) { /* no manifest: try every file */ }
      await Promise.all(list.map(async f => { try { const r = await fetch('data/' + f); if (r.ok) { raw[f] = await r.text(); info.files.push(f); } } catch (_) { /* missing optional file */ } }));
    }
    if (!Object.keys(raw).length) {
      info.source = 'loaded data/bundle.js (the same CSV text; browsers do not allow fetch() from disk)';
      if (!window.N2S_BUNDLE) await new Promise((res) => { const s = document.createElement('script'); s.src = 'data/bundle.js'; s.onload = res; s.onerror = res; document.head.appendChild(s); });
      const b = (window.N2S_BUNDLE && window.N2S_BUNDLE.files) || {};
      for (const f of FILES) if (b[f]) { raw[f] = b[f]; info.files.push(f); }
    }
    const out = { info };
    for (const f of info.files) out[f.replace(/\.(csv|json)$/, '')] = f.endsWith('.json') ? JSON.parse(raw[f]) : parseCSV(raw[f]);
    return out;
  }
  window.N2S = window.N2S || {};
  window.N2S.data = { load, parseCSV, FILES };
})();
