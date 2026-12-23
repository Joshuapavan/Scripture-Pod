const test = require('node:test');
const assert = require('node:assert');
const verses = require('../src/shared/combined-verses.js');

test('an empty verse shows the text it is printed with, and the line count stays', () => {
  assert.deepEqual(verses.fillEmpty(['3 a b', '4', '5 c']), ['3 a b', '4 a b', '5 c']);
  assert.deepEqual(verses.fillEmpty(['1', '2 x', '3', '4']), ['1', '2 x', '3 x', '4 x']);
});

test('combined verses on one screen show their text once', () => {
  assert.deepEqual(verses.joinRepeats(['3 a b', '4 a b', '5 c']), ['3–4 a b', '5 c']);
  assert.deepEqual(verses.joinRepeats(['[Mark 5]', '4 a b']), ['[Mark 5]', '4 a b']);
});
