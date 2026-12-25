const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/renderer/panel/scripts/integrations/background.js'), 'utf8');
const from = src.indexOf('function wallOpenFor');
const openFor = new Function(src.slice(from, src.indexOf('let wallOpening', from)) + 'return wallOpenFor;')();
const verse = { type: 'UPDATE', stage: { current: 'verse' } };
const state = { screenId: '1', ledStopped: false, mirror: true, words: true, wallOpen: false, ledOpen: false };

test('an empty LED screen gets a window when words go on air', () => {
  assert.equal(openFor(verse, state), 'copy');
  assert.equal(openFor(verse, { ...state, mirror: false }), 'words');
});

test('a window already on the LED screen is never replaced', () => {
  assert.equal(openFor(verse, { ...state, wallOpen: true }), '');
  assert.equal(openFor(verse, { ...state, ledOpen: true }), '');
  assert.equal(openFor(verse, { ...state, ledStopped: true }), '');
  assert.equal(openFor({ type: 'UPDATE', bgVideoLoop: true }, state), '');
});
