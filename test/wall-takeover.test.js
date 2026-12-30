const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/renderer/panel/scripts/integrations/background.js'), 'utf8');
const from = src.indexOf('function wallSwitchFor');
const switchFor = new Function(src.slice(from, src.indexOf('let wallSwitching', from)) + 'return wallSwitchFor;')();
const verse = { type: 'UPDATE', stage: { current: 'verse' } };
const state = { screenId: '1', ledStopped: false, mirror: true, words: true, media: false, wallOpen: true, ledLive: false };

test('words on air take the LED screen from a video or media', () => {
  assert.equal(switchFor(verse, state), 'copy');
  assert.equal(switchFor(verse, { ...state, wallOpen: false }), 'copy');
  assert.equal(switchFor(verse, { ...state, mirror: false, media: true }), 'words');
});

test('nothing changes when the words already show, the screen was stopped or nothing went on air', () => {
  assert.equal(switchFor(verse, { ...state, ledLive: true }), '');
  assert.equal(switchFor(verse, { ...state, ledStopped: true }), '');
  assert.equal(switchFor(verse, { ...state, mirror: false }), '');
  assert.equal(switchFor({ type: 'UPDATE', bgVideoLoop: true }, state), '');
});

test('a video on the LED keeps playing when words go over it', () => {
  assert.equal(switchFor(verse, { ...state, over: true, video: true }), '');
  assert.equal(switchFor(verse, { ...state, over: true, video: false }), 'copy');
  assert.equal(switchFor(verse, { ...state, over: false, video: true }), 'copy');
});
