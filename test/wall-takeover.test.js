const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/renderer/panel/scripts/integrations/background.js'), 'utf8');
const from = src.indexOf('function wallTakeoverFor');
const takeover = new Function(src.slice(from, src.indexOf('let wallTakingOver', from)) + 'return wallTakeoverFor;')();
const verse = { type: 'UPDATE', stage: { current: 'verse' } };
const state = { screenId: '1', ledStopped: false, mirror: true, words: true, media: false, wallOpen: false, ledOpen: true };

test('words on air cut a video on the LED screen', () => {
  assert.equal(takeover(verse, { ...state, wallOpen: true, ledOpen: false }), 'copy');
  assert.equal(takeover(verse, { ...state, ledOpen: false }), 'copy');
  assert.equal(takeover(verse, { ...state, mirror: false, media: true, wallOpen: true }), 'words');
});

test('the LED screen is left alone when it shows the words, was stopped, or nothing went on air', () => {
  assert.equal(takeover(verse, state), '');
  assert.equal(takeover(verse, { ...state, ledStopped: true, ledOpen: false }), '');
  assert.equal(takeover(verse, { ...state, mirror: false, wallOpen: true }), '');
  assert.equal(takeover({ type: 'UPDATE', bgVideoLoop: true }, { ...state, wallOpen: true }), '');
});
