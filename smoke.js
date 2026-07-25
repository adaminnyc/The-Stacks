/* Headless smoke test: runs app.js against a minimal DOM shim to catch runtime errors,
   then asserts the rendered output of every view. */
const fs = require('fs');
const path = require('path');
const appPath = path.join(__dirname, 'app') + path.sep;

function mkEl(tag) {
  const e = {
    tagName: (tag || 'div').toUpperCase(), className: '', _html: '', children: [], style: {},
    dataset: {}, value: '', textContent: '', title: '', href: '',
    classList: { _s: new Set(), add(c) { this._s.add(c) }, remove(c) { this._s.delete(c) }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c) }, contains(c) { return this._s.has(c) } },
    appendChild(c) { if (c._isFrag) { this.children.push(...c.children); } else { this.children.push(c); } return c },
    querySelector() { return mkEl('div') },
    querySelectorAll() { return [] },
    addEventListener() { },
    get innerHTML() { return this._html },
    set innerHTML(v) { this._html = String(v); this.children = [] },
  };
  return e;
}
const reg = {};
function slot(sel) { return reg[sel] || (reg[sel] = mkEl('div')); }

const tabs = ['browse', 'insights', 'artists', 'labels', 'value', 'timeline'].map(v => {
  const t = mkEl('button'); t.dataset.view = v; return t;
});

global.document = {
  createElement: mkEl,
  createDocumentFragment: () => { const f = mkEl('frag'); f._isFrag = true; return f; },
  querySelector: slot,
  querySelectorAll: s => s === '.tab' ? tabs : (s === '.view' ? [] : []),
  addEventListener() { },
};
global.window = {};

eval(fs.readFileSync(appPath + 'data.js', 'utf8'));
global.RECORDS = window.RECORDS; global.META = window.META;

const errors = [];
// expose module-scoped bindings to the test by re-declaring them as globals
const src = fs.readFileSync(appPath + 'app.js', 'utf8') +
  '\n;globalThis.state=state;globalThis.filtered=filtered;' +
  'globalThis.switchView=switchView;globalThis.openDetail=openDetail;';
try { eval(src); }
catch (e) { errors.push('app.js load: ' + e.message + '\n' + e.stack); }

const R = window.RECORDS;
console.log('records loaded:', R.length);
console.log('grid cards rendered:', slot('#grid').children.length);
console.log('count text:', slot('#count').textContent);
console.log('subtitle:', slot('#subtitle').textContent);
console.log('genre options:', slot('#f-genre').children.length,
  '| style:', slot('#f-style').children.length,
  '| label:', slot('#f-label').children.length,
  '| trait:', slot('#f-trait').children.length,
  '| decade:', slot('#f-decade').children.length);

// exercise every view
for (const v of ['insights', 'artists', 'labels', 'value', 'timeline', 'browse']) {
  try {
    switchView(v);
    const n = slot('#view-' + v).children.length;
    console.log(`view ${v}: ${n} panels`);
    if (v !== 'browse' && n === 0) errors.push(`view ${v} rendered nothing`);
  } catch (e) { errors.push(`view ${v}: ${e.message}\n${e.stack}`); }
}

// exercise detail modal on a few records incl. edge cases
try {
  const noImg = R.find(r => !r.thumb) || R[0];
  const noYear = R.find(r => !r.year) || R[0];
  [R[0], noImg, noYear, R[R.length - 1]].forEach(openDetail);
  console.log('modal ok, body len:', slot('#modal-body').innerHTML.length);
} catch (e) { errors.push('openDetail: ' + e.message + '\n' + e.stack); }

// exercise filters
try {
  state.q = 'coltrane'; const a = filtered().length;
  state.q = ''; state.genre = 'Jazz'; const b = filtered().length;
  state.genre = ''; state.trait = '45 RPM'; const c = filtered().length;
  state.trait = ''; state.q = 'zzzzzznope'; const d = filtered().length;
  state.q = '';
  console.log(`filters -> coltrane:${a} jazz:${b} 45rpm:${c} nonsense:${d}`);
  if (a === 0 || b === 0) errors.push('expected filter hits, got none');
  if (d !== 0) errors.push('nonsense query should return 0');
  ['artist', 'added', 'year', 'year-desc', 'title', 'price', 'want', 'rating'].forEach(s => { state.sort = s; filtered(); });
  console.log('all sorts ok');
} catch (e) { errors.push('filters: ' + e.message + '\n' + e.stack); }

// data integrity
const bad = R.filter(r => !r.title || !r.artist);
if (bad.length) errors.push(`${bad.length} records missing title/artist`);
const dupes = R.length - new Set(R.map(r => r.uid)).size;
console.log('missing title/artist:', bad.length, '| duplicate instance ids:', dupes);
if (dupes) errors.push('instance ids must be unique');
console.log('records flagged as owned-twice:', R.filter(r => r.dup).length);
console.log('with thumb:', R.filter(r => r.thumb).length, '| with year:', R.filter(r => r.year).length);

console.log(errors.length ? '\nFAILURES:\n' + errors.join('\n---\n') : '\nALL CHECKS PASSED');
process.exit(errors.length ? 1 : 0);
