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

const pushFrom = src.indexOf('async function pushWallWords');
const pushBody = src.slice(pushFrom, src.indexOf('function sendWallWords', from));

async function wordsSent(wall) {
  const sent = [];
  const window = { BSPDesktop: { sendToWall: (m) => sent.push(m) } };
  const push = new Function('window', 'bgWall', 'bgWallOpen', pushBody + 'return pushWallWords;')(window, wall, async () => true);
  await push();
  return sent[0].text;
}

test('a monitor copy never has words drawn over its video', async () => {
  assert.equal(await wordsSent({ mirror: true, words: true, slide: { text: 'verse' } }), '');
});

test("the wall's own look shows the words only when they are switched on", async () => {
  assert.equal(await wordsSent({ mirror: false, words: true, slide: { text: 'verse' } }), 'verse');
  assert.equal(await wordsSent({ mirror: false, words: false, slide: { text: 'verse' } }), '');
});
