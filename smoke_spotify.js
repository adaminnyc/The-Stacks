#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const base = path.join(__dirname, 'app') + path.sep;
const html = fs.readFileSync(base + 'index.html', 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
const { window } = dom;
window.eval(fs.readFileSync(base + 'data.js', 'utf8'));
window.eval(fs.readFileSync(base + 'app.js', 'utf8'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const records = window.RECORDS;
const links = [...window.document.querySelectorAll('#grid .spot-btn')];
assert(links.length === Math.min(60, records.length), `expected one Spotify control per rendered card, got ${links.length}`);
links.forEach(link => {
  assert(link.href.startsWith('https://open.spotify.com/'), `bad Spotify href: ${link.href}`);
  assert(link.target === '_blank', 'Spotify link must open in a new tab');
  assert(link.rel.includes('noopener'), 'Spotify link must use noopener');
});

const modal = window.document.querySelector('#modal');
assert(modal.classList.contains('hidden'), 'modal should start hidden');
links[0].addEventListener('click', e => e.preventDefault());
links[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
assert(modal.classList.contains('hidden'), 'Spotify control click must not open detail modal');

window.document.querySelector('#grid .card h3').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
assert(!modal.classList.contains('hidden'), 'card body click must open detail modal');
const detailLink = window.document.querySelector('#modal-body .spotify-link');
assert(detailLink, 'detail modal must contain a Spotify link');
assert(detailLink.href.startsWith('https://open.spotify.com/'), 'detail Spotify URL must be well formed');

console.log(`Spotify UI OK: ${links.length} card controls, modal link=${detailLink.href.includes('/album/') ? 'direct' : 'search fallback'}`);
