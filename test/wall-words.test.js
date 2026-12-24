const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/renderer/panel/scripts/integrations/background.js'), 'utf8');
const from = src.indexOf('function wallSlideFrom');
const wallSlideFrom = new Function(src.slice(from, src.indexOf('async function pushWallWords', from)) + 'return wallSlideFrom;')();

test('the wall gets the lines on air, and is emptied by Clear', () => {
  const stage = { ref: '', lines: ['a', 'b', 'c'], activeStart: 1, activeEnd: 2 };
  assert.deepEqual(wallSlideFrom({ type: 'UPDATE', stage }), { text: 'b\nc', ref: '' });
  assert.deepEqual(wallSlideFrom({ type: 'UPDATE', stage: { current: 'verse', ref: 'Mark 5:4' } }), { text: 'verse', ref: 'Mark 5:4' });
  assert.deepEqual(wallSlideFrom({ type: 'CLEAR' }), { text: '', ref: '' });
  assert.deepEqual(wallSlideFrom({ type: 'SYNC_STATE', state: { kind: 'update', payload: { stage } } }), { text: 'b\nc', ref: '' });
});

test('messages without words leave the wall as it is', () => {
  assert.equal(wallSlideFrom({ type: 'UPDATE', bgVideoLoop: true }), null);
  assert.equal(wallSlideFrom({ type: 'CLOCK' }), null);
});
