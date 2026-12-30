const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/renderer/panel/scripts/integrations/background.js'), 'utf8');
const from = src.indexOf('async function dropWallVideo');
const body = src.slice(from, src.indexOf('async function stopBgWall', from));

async function drop(mirror, hasVideo = false) {
  const calls = [];
  const window = { BSPDesktop: { sendToWall: async (m) => calls.push(m.type), closeWall: async () => calls.push('close') } };
  const note = (name) => async () => calls.push(name);
  const run = new Function('window', 'bgWall', 'bgWallOpen', 'forgetWallVideo', 'playDefaultVideo', 'showLedCopy', 'pushWallWords', 'renderBackground', body + 'return dropWallVideo;')(
    window, { mirror }, async () => true, () => {}, async () => { if (hasVideo) calls.push('video'); return hasVideo; }, note('copy'), note('words'), () => {});
  await run();
  return calls;
}

test('taking a video off the LED leaves its window open', async () => {
  assert.deepEqual(await drop(false), ['WALL_STOP', 'words']);
  assert.deepEqual(await drop(true), ['WALL_STOP', 'copy']);
});

test('the background video comes back when a Media item is taken off', async () => {
  assert.deepEqual(await drop(false, true), ['WALL_STOP', 'video']);
});
