const test = require('node:test');
const assert = require('node:assert');
const site = require('../src/shared/song-site.js');

const reply = (body) => ({ ok: true, status: 200, json: async () => body });

test('search opens each match once and returns its typed-English lyrics', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const name = url.split('/').pop();
    calls.push(name);
    if (name === 'search_songs') return reply({ total: 1, songs: [{ id: 'a', updatedAt: '1' }] });
    assert.deepEqual(JSON.parse(opts.body), { song_id: 'a' });
    return reply({ titleEnglish: 'Yesu naama', lyricsEnglish: 'Yesu naama', lyricsKannada: 'ಯೇಸು', language: 'kannada' });
  };
  const first = await site.searchSongs('yesu', 'any');
  await site.searchSongs('yesu', 'any');
  assert.equal(first[0].lyrics, 'Yesu naama');
  assert.equal(first[0].languageHint, 'Kannada');
  assert.deepEqual(calls, ['search_songs', 'get_song', 'search_songs']);
});

test('an offline or refusing site adds nothing, and Tamil searches are not sent', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  assert.deepEqual(await site.searchSongs('yesu', 'any'), []);
  globalThis.fetch = async () => { throw new Error('must not be called'); };
  assert.deepEqual(await site.searchSongs('yesu', 'tamil'), []);
});
