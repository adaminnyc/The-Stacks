/* The Stacks — record collection analyzer */
const R = window.RECORDS || [], META = window.META || {};
const $ = s => document.querySelector(s);
const el = (t, c, h) => { const n = document.createElement(t); if (c) n.className = c; if (h !== undefined) n.innerHTML = h; return n; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uniq = a => [...new Set(a)];
const money = v => v == null ? '—' : '$' + Number(v).toFixed(2);

/* search index */
R.forEach(r => {
  r._s = [r.title, r.artist, ...r.labels, ...r.catnos, ...r.styles, ...r.genres,
  ...(r.tracklist || []).map(t => t.title)].join(' ').toLowerCase();
  r._dec = r.year ? Math.floor(r.year / 10) * 10 : null;
});

const state = { view: 'browse', q: '', genre: '', style: '', label: '', trait: '', decade: '', sort: 'artist', limit: 60, focusIndex: -1 };

/* ---------- filtering ---------- */
function filtered() {
  const q = state.q.trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];
  let out = R.filter(r =>
    (!terms.length || terms.every(t => r._s.includes(t))) &&
    (!state.genre || r.genres.includes(state.genre)) &&
    (!state.style || r.styles.includes(state.style)) &&
    (!state.label || r.imprints.includes(state.label)) &&
    (!state.trait || r.traits.includes(state.trait)) &&
    (!state.decade || String(r._dec) === state.decade)
  );
  const S = {
    artist: (a, b) => a.artist.localeCompare(b.artist) || (a.year || 0) - (b.year || 0),
    title: (a, b) => a.title.localeCompare(b.title),
    added: (a, b) => b.added.localeCompare(a.added),
    year: (a, b) => (a.year || 9999) - (b.year || 9999),
    'year-desc': (a, b) => (b.year || 0) - (a.year || 0),
    price: (a, b) => (b.lowest_price ?? -1) - (a.lowest_price ?? -1),
    want: (a, b) => (b.want ?? -1) - (a.want ?? -1),
    rating: (a, b) => (b.rating_avg ?? -1) - (a.rating_avg ?? -1),
  };
  return out.sort(S[state.sort] || S.artist);
}

/* ---------- browse ---------- */
function renderGrid() {
  const list = filtered(), grid = $('#grid');
  grid.innerHTML = '';
  $('#count').textContent = `${list.length} of ${R.length} records`;
  if (!list.length) { grid.appendChild(el('div', 'empty', 'No records match those filters.')); $('#more').innerHTML = ''; return; }
  const slice = list.slice(0, state.limit);
  const frag = document.createDocumentFragment();
  const cards = [];
  slice.forEach((r, i) => {
    const c = el('div', 'card');
    c.tabIndex = 0;
    c.dataset.index = i;
    const yr = r.year_original && r.year_pressed && r.is_reissue
      ? `${r.year_original} · ${r.year_pressed} press` : (r.year || '—');
    c.innerHTML = `
      <div class="sleeve">${r.thumb
        ? `<img loading="lazy" src="${esc(r.thumb)}" alt="${esc(r.title)}">`
        : `<div class="ph">${esc(r.title)}</div>`}
        ${r.traits.includes('45 RPM') ? '<div class="badge">45</div>'
        : r.traits.includes('Box Set') ? '<div class="badge">BOX</div>'
        : r.traits.includes('Mono') ? '<div class="badge">MONO</div>' : ''}
        <a class="spot-btn" href="${esc(r.spotify_url)}" target="_blank" rel="noopener"
          aria-label="${r.spotify_match ? 'Open album' : 'Search for album'} on Spotify"
          title="${r.spotify_match ? 'Open album' : 'Search for album'} on Spotify">▶</a></div>
      <h3>${esc(r.title)}</h3>
      <div class="a">${esc(r.artist)}</div>
      <div class="m">${yr} · ${esc(r.imprint)}</div>`;
    c.onclick = e => { if (e.target.closest('.spot-btn')) return; openDetail(r); };
    c.onkeydown = e => handleCardKeydown(e, r);
    frag.appendChild(c);
    cards.push(c);
  });
  grid.appendChild(frag);

  // Store cards for keyboard navigation
  state.cards = cards;

  $('#more').innerHTML = '';
  if (list.length > state.limit) {
    const b = el('button', 'ghost', `Load more (${list.length - state.limit} remaining)`);
    b.onclick = () => { state.limit += 60; renderGrid(); };
    $('#more').appendChild(b);
  }

  // Restore focus if we had a focused card
  if (state.focusIndex >= 0 && state.focusIndex < cards.length) {
    cards[state.focusIndex].focus();
  }
}

/* ---------- detail modal ---------- */
function openDetail(r) {
  const tl = r.tracklist || [];
  const rt = r.runtime_sec ? `${Math.floor(r.runtime_sec / 60)} min` : null;
  $('#modal-body').innerHTML = `
    <button class="close">&times;</button>
    <div class="detail">
      <div>
        ${r.cover ? `<img src="${esc(r.cover)}" alt="${esc(r.title)}">` : '<div class="ph">no image</div>'}
        ${r.lowest_price != null ? `<div class="stat" style="margin-top:14px">
          <div class="n">${money(r.lowest_price)}</div>
          <div class="l">lowest for this pressing</div>
          ${r.num_for_sale != null ? `<div class="s">${r.num_for_sale} copies for sale</div>` : ''}
          ${r.master_price != null && Math.abs(r.master_price - r.lowest_price) > 0.01
        ? `<div class="s">any pressing: from ${money(r.master_price)}</div>` : ''}</div>` : ''}
        ${r.have != null ? `<div class="stat" style="margin-top:10px">
          <div class="n" style="font-size:19px">${r.want ?? '—'} <span style="color:var(--dim);font-size:13px">want</span></div>
          <div class="s">${r.have} own it${r.wh_ratio != null ? ` · ratio ${r.wh_ratio}` : ''}</div>
          ${r.rating_avg ? `<div class="s">rated ${r.rating_avg}/5 (${r.rating_count})</div>` : ''}</div>` : ''}
      </div>
      <div>
        <h2>${esc(r.title)}</h2>
        <div class="art">${esc(r.artist)}</div>
        <div class="chips">${[...r.genres, ...r.styles].map(s => `<span class="chip">${esc(s)}</span>`).join('')}</div>
        <dl class="kv">
          ${r.year_original ? `<dt>Recorded</dt><dd>${r.year_original}</dd>` : ''}
          <dt>This pressing</dt><dd>${r.year_pressed || '—'}${r.is_reissue ? ' <span class="chip">reissue</span>' : ''}</dd>
          <dt>Label</dt><dd>${r.imprints.map(esc).join(' · ')}</dd>
          <dt>Catalog</dt><dd>${r.catnos.slice(0, 3).map(esc).join(', ') || '—'}</dd>
          <dt>Format</dt><dd>${uniq(r.formats).map(esc).join(', ')}</dd>
          ${rt ? `<dt>Runtime</dt><dd>${rt}</dd>` : ''}
          <dt>Added</dt><dd>${r.added}${r.dup ? ' <span class="chip on">duplicate copy owned</span>' : ''}</dd>
        </dl>
        <div class="chips">${r.traits.map(t => `<span class="chip on">${esc(t)}</span>`).join('')}</div>
        ${tl.length ? `<div class="tracks"><h2 style="margin-bottom:8px">Tracklist</h2><ul>${tl.map(t =>
    `<li><span class="pos">${esc(t.position || '')}</span><span>${esc(t.title)}</span>
             <span class="dur">${esc(t.duration || '')}</span></li>`).join('')}</ul></div>` : ''}
        <div class="external-links">
          <a class="dc spotify-link" href="${esc(r.spotify_url)}" target="_blank" rel="noopener">${r.spotify_match ? 'Listen on Spotify' : 'Search Spotify'} ↗</a>
          <a class="dc" href="${r.url}" target="_blank" rel="noopener">View on Discogs ↗</a>
        </div>
      </div>
    </div>`;
  $('#modal').classList.remove('hidden');
  $('#modal-body .close').onclick = closeModal;
}
const closeModal = () => $('#modal').classList.add('hidden');
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ---------- keyboard navigation ---------- */
function handleCardKeydown(e, record) {
  const cards = state.cards || [];
  const idx = parseInt(e.currentTarget.dataset.index, 10);
  if (Number.isNaN(idx)) return;

  let newIndex = -1;
  const cardWidth = 200; // approximate: 178px + 22px gap
  const cols = Math.max(1, Math.floor(window.innerWidth / cardWidth));

  switch (e.key) {
    case 'ArrowRight':
      newIndex = Math.min(idx + 1, cards.length - 1);
      break;
    case 'ArrowLeft':
      newIndex = Math.max(idx - 1, 0);
      break;
    case 'ArrowDown':
      newIndex = Math.min(idx + cols, cards.length - 1);
      break;
    case 'ArrowUp':
      newIndex = Math.max(idx - cols, 0);
      break;
    case 'Enter':
    case ' ':
      e.preventDefault();
      openDetail(record);
      return;
    case 'Home':
      newIndex = 0;
      break;
    case 'End':
      newIndex = cards.length - 1;
      break;
  }

  if (newIndex >= 0 && newIndex !== idx) {
    e.preventDefault();
    state.focusIndex = newIndex;
    cards[newIndex].focus();
  }
}

/* ---------- shared chart helpers ---------- */
function tally(fn) {
  const m = new Map();
  R.forEach(r => { const v = fn(r); (Array.isArray(v) ? v : [v]).forEach(x => { if (x != null && x !== '') m.set(x, (m.get(x) || 0) + 1); }); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
function bars(data, max, onClick) {
  const wrap = el('div');
  const top = Math.max(...data.map(d => d[1]), 1);
  data.slice(0, max).forEach(([k, v]) => {
    const b = el('div', 'bar');
    b.innerHTML = `<div class="lab" title="${esc(k)}">${esc(k)}</div>
      <div class="track"><div class="fill" style="width:${(v / top * 100).toFixed(1)}%"></div></div>
      <div class="v">${v}</div>`;
    if (onClick) b.onclick = () => onClick(k);
    wrap.appendChild(b);
  });
  return wrap;
}
function jump(patch) {
  Object.assign(state, { q: '', genre: '', style: '', label: '', trait: '', decade: '', limit: 60 }, patch);
  syncControls(); switchView('browse'); renderGrid();
}

/* ---------- insights ---------- */
const valueHidden = () => { try { return localStorage.getItem('stacks.hideValue') === '1'; } catch (e) { return false; } };
function toggleValue() {
  try { localStorage.setItem('stacks.hideValue', valueHidden() ? '0' : '1'); } catch (e) { }
  renderInsights();
}
function renderInsights() {
  const v = $('#view-insights'); v.innerHTML = '';
  const years = R.map(r => r.year).filter(Boolean);
  const priced = R.filter(r => r.lowest_price != null);
  const val = priced.reduce((s, r) => s + r.lowest_price, 0);
  const reissues = R.filter(r => r.is_reissue).length;
  const artists = uniq(R.flatMap(r => r.artists)).length;
  const oldest = R.filter(r => r.year).sort((a, b) => a.year - b.year)[0];

  const s = el('div', 'panel');
  const hidden = valueHidden();
  s.innerHTML = `<h2>Collection at a glance
    <button id="toggle-value" class="ghost tiny" title="${hidden ? 'Show' : 'Hide'} estimated floor value">
      ${hidden ? 'Show value' : 'Hide value'}</button></h2>`;
  const g = el('div', 'stats');
  [['Records', R.length, ''],
  ['Artists', artists, 'unique credited'],
  ['Labels', uniq(R.map(r => r.imprint)).length, 'imprints'],
  ['Reissues', reissues, `${(reissues / R.length * 100).toFixed(0)}% of shelf`],
  ['Median year', years.length ? years.slice().sort((a, b) => a - b)[Math.floor(years.length / 2)] : '—', 'music, not pressing'],
  ['Est. floor value',
    hidden ? '••••' : (priced.length ? '$' + Math.round(val).toLocaleString() : '—'),
    hidden ? 'hidden' : (priced.length ? `${priced.length} priced` : 'pending')],
  ].forEach(([l, n, sub], i) => {
    const st = el('div', 'stat', `<div class="n">${n}</div><div class="l">${l}</div>${sub ? `<div class="s">${sub}</div>` : ''}`);
    if (i === 5) { st.classList.add('clickable'); st.onclick = toggleValue; }
    g.appendChild(st);
  });
  s.appendChild(g);
  s.appendChild(el('div', 'note', `Sourced from Discogs user <b>${esc(META.user || '')}</b>. “Median year” uses the original release year of the music where known (${META.enriched || 0} of ${R.length} matched), not the year this copy was pressed — most of the shelf is modern reissues of older sessions.${oldest ? ` Earliest session: <b>${esc(oldest.artist)} — ${esc(oldest.title)}</b> (${oldest.year}).` : ''}`));
  v.appendChild(s);
  const tg = s.querySelector('#toggle-value');
  if (tg) tg.onclick = e => { e.stopPropagation(); toggleValue(); };

  const c2 = el('div', 'cols2');
  [['Genres', tally(r => r.genres), 10, k => jump({ genre: k })],
  ['Styles', tally(r => r.styles), 14, k => jump({ style: k })],
  ].forEach(([t, d, n, cb]) => {
    const p = el('div', 'panel', `<h2>${t}</h2>`); p.appendChild(bars(d, n, cb)); c2.appendChild(p);
  });
  v.appendChild(c2);

  const p = el('div', 'panel', '<h2>Pressing characteristics</h2>');
  p.appendChild(bars(tally(r => r.traits), 12, k => jump({ trait: k })));
  p.appendChild(el('div', 'note', 'Parsed from Discogs format descriptions — audiophile weights, cutting speed, mono/stereo and packaging.'));
  v.appendChild(p);

  if (priced.length && !hidden) {
    const top = priced.slice().sort((a, b) => b.lowest_price - a.lowest_price).slice(0, 12);
    const pp = el('div', 'panel', '<h2>Highest market floor</h2>');
    const tb = el('table');
    tb.innerHTML = '<thead><tr><th>Album</th><th>Artist</th><th class="num">For sale</th><th class="num">Lowest</th></tr></thead>';
    const tb2 = el('tbody');
    top.forEach(r => {
      const tr = el('tr', 'clickable');
      tr.innerHTML = `<td>${esc(r.title)}</td><td>${esc(r.artist)}</td>
        <td class="num">${r.num_for_sale ?? '—'}</td><td class="num">${money(r.lowest_price)}</td>`;
      tr.onclick = () => openDetail(r); tb2.appendChild(tr);
    });
    tb.appendChild(tb2); pp.appendChild(tb);
    pp.appendChild(el('div', 'note', 'Lowest current asking price on the Discogs marketplace for this master — a floor, not an appraisal of your specific copy or condition.'));
    v.appendChild(pp);
  }
}

/* ---------- artists ---------- */
function renderArtists() {
  const v = $('#view-artists'); v.innerHTML = '';
  const m = new Map();
  R.forEach(r => r.artists.forEach(a => {
    if (!m.has(a)) m.set(a, []);
    m.get(a).push(r);
  }));
  const rows = [...m.entries()].map(([a, recs]) => {
    const ys = recs.map(r => r.year).filter(Boolean);
    return { a, n: recs.length, recs, span: ys.length ? `${Math.min(...ys)}–${Math.max(...ys)}` : '—', labels: uniq(recs.map(r => r.imprint)).length };
  }).sort((x, y) => y.n - x.n);

  const p = el('div', 'panel', '<h2>Deepest artist runs</h2>');
  p.appendChild(bars(rows.map(r => [r.a, r.n]), 25, k => jump({ q: k })));
  v.appendChild(p);

  const p2 = el('div', 'panel', `<h2>All artists (${rows.length})</h2>`);
  const tb = el('table');
  tb.innerHTML = '<thead><tr><th>Artist</th><th class="num">Records</th><th class="num">Span</th><th class="num">Labels</th></tr></thead>';
  const body = el('tbody');
  rows.filter(r => r.n > 1).forEach(r => {
    const tr = el('tr', 'clickable');
    tr.innerHTML = `<td>${esc(r.a)}</td><td class="num">${r.n}</td><td class="num">${r.span}</td><td class="num">${r.labels}</td>`;
    tr.onclick = () => jump({ q: r.a });
    body.appendChild(tr);
  });
  tb.appendChild(body); p2.appendChild(tb);
  p2.appendChild(el('div', 'note', `Showing artists with more than one record. ${rows.filter(r => r.n === 1).length} more appear once each.`));
  v.appendChild(p2);
}

/* ---------- labels ---------- */
function renderLabels() {
  const v = $('#view-labels'); v.innerHTML = '';
  const p = el('div', 'panel', '<h2>Labels by shelf presence</h2>');
  p.appendChild(bars(tally(r => r.imprints), 25, k => jump({ label: k })));
  p.appendChild(el('div', 'note', 'Discogs repeats a label once per catalogue number; entries are de-duplicated per release here, and pure distributors (UMe, Rhino, Sony) are folded out so the imprint that actually made the record is what you see.'));
  v.appendChild(p);

  const c2 = el('div', 'cols2');
  const p2 = el('div', 'panel', '<h2>Catalog era mix</h2>');
  p2.appendChild(bars(tally(r => r._dec ? r._dec + 's' : null).sort((a, b) => a[0].localeCompare(b[0])), 12, k => jump({ decade: k.replace('s', '') })));
  c2.appendChild(p2);
  const p3 = el('div', 'panel', '<h2>Formats</h2>');
  p3.appendChild(bars(tally(r => uniq(r.formats)), 8));
  c2.appendChild(p3);
  v.appendChild(c2);
}

/* ---------- value ---------- */
function renderValue() {
  const v = $('#view-value'); v.innerHTML = '';
  const priced = R.filter(r => r.lowest_price != null);
  if (!priced.length) {
    v.appendChild(el('div', 'empty', 'Pricing data is still being fetched. Re-run build_data.py when it finishes.'));
    return;
  }
  const total = priced.reduce((s, r) => s + r.lowest_price, 0);
  const sorted = priced.slice().sort((a, b) => a.lowest_price - b.lowest_price);
  const med = sorted[Math.floor(sorted.length / 2)].lowest_price;
  const scarce = priced.filter(r => r.num_for_sale != null && r.num_for_sale <= 3);

  const p = el('div', 'panel', '<h2>Portfolio</h2>');
  const g = el('div', 'stats');
  [['Floor value', '$' + Math.round(total).toLocaleString(), `${priced.length} of ${R.length} priced`],
  ['Median record', money(med), 'lowest listed price'],
  ['Most valuable', money(sorted[sorted.length - 1].lowest_price), sorted[sorted.length - 1].title.slice(0, 28)],
  ['Hard to find', scarce.length, '≤3 copies listed'],
  ].forEach(([l, n, s]) => g.appendChild(
    el('div', 'stat', `<div class="n">${n}</div><div class="l">${l}</div><div class="s">${esc(s)}</div>`)));
  p.appendChild(g);
  p.appendChild(el('div', 'note', 'Priced at <b>release</b> level — the exact pressing you own, not the cheapest edition of the album. This matters here: the collection is full of audiophile reissues (Analogue Productions, MoFi, 45 RPM) that carry a large premium over a standard copy. Figures are the lowest current <i>asking</i> price, so treat them as a floor: your copies could be worth more (or less, depending on condition), and asking prices are not sale prices.'));
  v.appendChild(p);

  const mk = (title, rows, cols) => {
    const pp = el('div', 'panel', `<h2>${title}</h2>`);
    const tb = el('table');
    tb.innerHTML = `<thead><tr>${cols.map(c => `<th${c[2] ? ' class="num"' : ''}>${c[0]}</th>`).join('')}</tr></thead>`;
    const body = el('tbody');
    rows.forEach(r => {
      const tr = el('tr', 'clickable');
      tr.innerHTML = cols.map(c => `<td${c[2] ? ' class="num"' : ''}>${c[1](r)}</td>`).join('');
      tr.onclick = () => openDetail(r);
      body.appendChild(tr);
    });
    tb.appendChild(body); pp.appendChild(tb);
    return pp;
  };

  const c2 = el('div', 'cols2');
  c2.appendChild(mk('Most valuable', sorted.slice().reverse().slice(0, 15), [
    ['Album', r => esc(r.title.slice(0, 34)), 0],
    ['Artist', r => esc(r.artist.slice(0, 20)), 0],
    ['Lowest', r => money(r.lowest_price), 1]]));
  c2.appendChild(mk('Scarcest on the market', scarce.sort((a, b) => a.num_for_sale - b.num_for_sale).slice(0, 15), [
    ['Album', r => esc(r.title.slice(0, 34)), 0],
    ['For sale', r => r.num_for_sale, 1],
    ['Lowest', r => money(r.lowest_price), 1]]));
  v.appendChild(c2);

  const wanted = R.filter(r => r.wh_ratio != null).sort((a, b) => b.wh_ratio - a.wh_ratio).slice(0, 15);
  if (wanted.length) {
    const w = mk('Most in-demand (want / have)', wanted, [
      ['Album', r => esc(r.title.slice(0, 36)), 0],
      ['Artist', r => esc(r.artist.slice(0, 20)), 0],
      ['Want', r => r.want, 1],
      ['Have', r => r.have, 1],
      ['Ratio', r => r.wh_ratio, 1]]);
    w.appendChild(el('div', 'note', 'Ratio of Discogs users who want this pressing to those who own it — a demand signal that often leads price movement.'));
    v.appendChild(w);
  }

  const byLabel = new Map();
  priced.forEach(r => {
    const k = r.imprint;
    const e = byLabel.get(k) || { n: 0, sum: 0 };
    e.n++; e.sum += r.lowest_price; byLabel.set(k, e);
  });
  const lp = el('div', 'panel', '<h2>Value concentration by label</h2>');
  lp.appendChild(bars([...byLabel.entries()].filter(e => e[1].n >= 3)
    .map(([k, e]) => [k, Math.round(e.sum)]).sort((a, b) => b[1] - a[1]), 15, k => jump({ label: k })));
  lp.appendChild(el('div', 'note', 'Total floor value by imprint (labels with 3+ priced records).'));
  v.appendChild(lp);
}

/* ---------- timeline ---------- */
function renderTimeline() {
  const v = $('#view-timeline'); v.innerHTML = '';

  const byMonth = new Map();
  R.forEach(r => { const k = r.added.slice(0, 7); byMonth.set(k, (byMonth.get(k) || 0) + 1); });
  const months = [...byMonth.entries()].sort();
  const p = el('div', 'panel', '<h2>Acquisition pace</h2>');
  const h = el('div', 'hist-wrap'); const hist = el('div', 'hist');
  const mx = Math.max(...months.map(m => m[1]), 1);
  months.forEach(([k, n], i) => {
    const c = el('div', 'col');
    c.style.height = (n / mx * 100) + '%';
    c.title = `${k}: ${n} records`;
    if (i % Math.ceil(months.length / 12) === 0) c.innerHTML = `<span>${k.slice(2)}</span>`;
    hist.appendChild(c);
  });
  h.appendChild(hist); p.appendChild(h);
  const yrs = tally(r => r.added.slice(0, 4)).sort((a, b) => a[0].localeCompare(b[0]));
  p.appendChild(el('div', 'note', 'Records added per month since collecting began. ' +
    yrs.map(([y, n]) => `<b>${y}</b>: ${n}`).join(' · ')));
  v.appendChild(p);

  const decs = tally(r => r._dec).sort((a, b) => a[0] - b[0]);
  const p2 = el('div', 'panel', '<h2>When the music was made</h2>');
  const h2 = el('div', 'hist-wrap'); const hist2 = el('div', 'hist');
  const mx2 = Math.max(...decs.map(d => d[1]), 1);
  decs.forEach(([d, n]) => {
    const c = el('div', 'col');
    c.style.height = (n / mx2 * 100) + '%';
    c.title = `${d}s: ${n}`;
    c.innerHTML = `<span>${String(d).slice(2)}s</span>`;
    c.onclick = () => jump({ decade: String(d) });
    hist2.appendChild(c);
  });
  h2.appendChild(hist2); p2.appendChild(h2);
  p2.appendChild(el('div', 'note', 'Based on the original release year of the music where known — not the pressing date. Click a decade to browse it.'));
  v.appendChild(p2);
}

/* ---------- wiring ---------- */
function switchView(name) {
  state.view = name;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + name));
  $('#controls').style.display = name === 'browse' ? 'flex' : 'none';
  ({ insights: renderInsights, artists: renderArtists, labels: renderLabels, value: renderValue, timeline: renderTimeline }[name] || (() => { }))();
}
document.querySelectorAll('.tab').forEach(t => t.onclick = () => switchView(t.dataset.view));

function fill(sel, items, label) {
  const s = $(sel);
  items.forEach(([k, n]) => { const o = el('option'); o.value = k; o.textContent = `${k} (${n})`; s.appendChild(o); });
}
function syncControls() {
  $('#q').value = state.q; $('#f-genre').value = state.genre; $('#f-style').value = state.style;
  $('#f-label').value = state.label; $('#f-trait').value = state.trait; $('#f-decade').value = state.decade;
}
let t;
$('#q').oninput = e => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value; state.limit = 60; renderGrid(); }, 160); };
[['#f-genre', 'genre'], ['#f-style', 'style'], ['#f-label', 'label'], ['#f-trait', 'trait'], ['#f-decade', 'decade'], ['#sort', 'sort']]
  .forEach(([sel, key]) => $(sel).onchange = e => { state[key] = e.target.value; state.limit = 60; renderGrid(); });
$('#reset').onclick = () => jump({});

fill('#f-genre', tally(r => r.genres));
fill('#f-style', tally(r => r.styles).slice(0, 40));
fill('#f-label', tally(r => r.imprints).slice(0, 40));
fill('#f-trait', tally(r => r.traits));
tally(r => r._dec).sort((a, b) => a[0] - b[0]).forEach(([d, n]) => {
  const o = el('option'); o.value = d; o.textContent = `${d}s (${n})`; $('#f-decade').appendChild(o);
});

$('#subtitle').textContent = `${R.length} records · ${uniq(R.flatMap(r => r.artists)).length} artists · discogs/${META.user || ''}`;
renderGrid();
