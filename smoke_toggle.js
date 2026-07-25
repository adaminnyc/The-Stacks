// verify the Insights hide-value toggle
const fs = require('fs');
const { JSDOM } = (() => { try { return require('jsdom'); } catch (e) { return {}; } })();
if (!JSDOM) { console.log('jsdom missing — checking source instead'); process.exit(2); }
const html = fs.readFileSync(__dirname + '/app/index.html', 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only' });
const store = {};
Object.defineProperty(dom.window, 'localStorage', {
  value: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } }
});
dom.window.eval(fs.readFileSync(__dirname + '/app/data.js', 'utf8'));
dom.window.eval(fs.readFileSync(__dirname + '/app/app.js', 'utf8'));
const d = dom.window.document;
const insights = () => { dom.window.eval('switchView("insights")'); return d.querySelector('#view-insights'); };

let v = insights();
const stats = () => [...v.querySelectorAll('.stat')].map(s => s.querySelector('.n').textContent.trim());
const shown = stats()[5];
const hasTable = () => !!v.textContent.includes('Highest market floor');
console.log('default    value=' + shown + '  floorTable=' + hasTable());
if (!/^\$[\d,]+$/.test(shown)) throw new Error('expected a dollar value by default, got ' + shown);
if (!hasTable()) throw new Error('expected market floor table by default');

d.querySelector('#toggle-value').onclick({ stopPropagation() { } });
v = d.querySelector('#view-insights');
const hid = stats()[5];
console.log('hidden     value=' + hid + '  floorTable=' + hasTable() + '  persisted=' + store['stacks.hideValue']);
if (hid !== '••••') throw new Error('expected masked value, got ' + hid);
if (hasTable()) throw new Error('market floor table should be hidden');
if (store['stacks.hideValue'] !== '1') throw new Error('not persisted');
if (v.querySelector('#toggle-value').textContent.trim() !== 'Show value') throw new Error('button label wrong when hidden');

d.querySelector('#toggle-value').onclick({ stopPropagation() { } });
v = d.querySelector('#view-insights');
console.log('re-shown   value=' + stats()[5] + '  floorTable=' + hasTable() + '  persisted=' + store['stacks.hideValue']);
if (stats()[5] !== shown) throw new Error('value did not come back');
if (!hasTable()) throw new Error('market floor table did not come back');

// clicking the stat tile itself also toggles
[...v.querySelectorAll('.stat')][5].onclick();
v = d.querySelector('#view-insights');
console.log('tile-click value=' + stats()[5]);
if (stats()[5] !== '••••') throw new Error('stat tile click did not toggle');

// other views must be unaffected
dom.window.eval('switchView("value")');
if (!d.querySelector('#view-value').textContent.includes('Floor value')) throw new Error('Value view broke');
console.log('Value view unaffected: ok');
console.log('\nTOGGLE CHECKS PASSED');
