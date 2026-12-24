const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const between = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

test('the lyrics position is sent to the HDMI output window', () => {
  const src = read('src/renderer/panel/scripts/output/sync-and-output.js');
  const sent = [];
  const window = { BSPDesktop: { sendOutputMessage: async (m, target) => sent.push([m.type, target]) } };
  const same = (m) => m;
  new Function('window', 'channel', 'mapOutputMessageMedia', 'mapMessagePayload', 'forMonitor', 'forOutput', 'compactRelayMedia', 'relaySend', 'mirrorSyncMessage',
    between(src, 'function broadcastMessage', '// Clock on the monitors') + "broadcastMessage({ type: 'TEXT_POSITION', x: 5, y: 0 });")(
    window, null, same, same, null, null, same, () => {}, () => {});
  assert.deepEqual(sent, [['TEXT_POSITION', 'output']]);
});

test('only the monitors move: the HDMI window and Monitor links', () => {
  const code = between(read('src/renderer/display/display.html'), 'function setTextPosition', 'function handleUpdate(d)');
  const moved = (IS_MONITOR_FEED, IS_STAGE, IS_FEED_WINDOW) => {
    const el = { style: {} };
    new Function('document', 'IS_MONITOR_FEED', 'IS_STAGE', 'IS_FEED_WINDOW', code + 'setTextPosition({ x: 20, y: -15 });')(
      { getElementById: () => el }, IS_MONITOR_FEED, IS_STAGE, IS_FEED_WINDOW);
    return el.style.translate || '';
  };
  assert.equal(moved(true, false, false), '20vw -15vh');
  assert.equal(moved(true, true, false), '');
  assert.equal(moved(false, false, true), '');
});
