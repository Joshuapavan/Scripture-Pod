/* Scripture Pod — songs from kannadachristiansongs.vercel.app, a source for the lyrics search.
 *
 * The site keeps its songs in Supabase. This reads them through the same public functions the site's own pages
 * call (search_songs, then get_song for the full lyrics), with the publishable key the site sends to every visitor.
 * That key only allows what any visitor may do. Never put a secret or service-role key here: it would ship
 * inside every copy of the app.
 *
 * Used by src/renderer/panel/scripts/ui/workspace-and-editor-tools.js (search) and by test/song-site.test.js.
 */
(function (root) {
  var BASE_URL = 'https://gdludjhbwrfaqibvkhhk.supabase.co/rest/v1/rpc/';
  var SOURCE_NAME = 'kannadachristiansongs.vercel.app';

  var cache = {};  // song id + last change -> full song, so searching again does not fetch it again (the site limits how fast songs are opened)

  // The key is public (see above)
  var PUBLIC_KEY = 'sb_publishable_E0p3MYSxxrxp5RaAVHgILg_xHJoXoen';

  function call(name, args, signal) {
    return fetch(BASE_URL + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: PUBLIC_KEY },
      signal: signal,
      body: JSON.stringify(args)
    }).then(function (res) {
      if (!res.ok) throw new Error(SOURCE_NAME + ' ' + name + ' failed: HTTP ' + res.status);
      return res.json();
    });
  }

  // The typed-English lyrics when the site has them, else the Kannada ones (the app converts those)
  function toResult(song) {
    if (!song) return null;
    var title = String(song.titleEnglish || song.title || '').trim();
    var lyrics = String(song.lyricsEnglish || song.lyricsKannada || '').trim();
    if (!title || !lyrics) return null;
    return {
      title: title, artist: String(song.author || ''), album: '', lyrics: lyrics, source: SOURCE_NAME, worship: true,
      languageHint: song.language === 'english' ? 'English' : 'Kannada'
    };
  }

  function fullSong(row, signal) {
    var key = row.id + '|' + row.updatedAt;
    if (cache[key]) return Promise.resolve(cache[key]);
    return call('get_song', { song_id: row.id }, signal).then(function (song) {
      if (song) cache[key] = song;
      return song;
    }).catch(function (e) { console.warn('Could not open a song from ' + SOURCE_NAME, e); return null; });
  }

  // Best matches first. language is 'english', 'kannada' or anything else for both. Resolves to [] when offline.
  function searchSongs(query, language, limit, signal) {
    var q = String(query || '').trim();
    if (!q || language === 'tamil' || typeof fetch !== 'function') return Promise.resolve([]);
    return call('search_songs', {
      q: q, scope: 'all', lang: (language === 'english' || language === 'kannada') ? language : null,
      cat: null, letter: null, writer: null, ids: null, sort: 'relevance', skip: 0, take: limit || 6
    }, signal).then(function (found) {
      return Promise.all(((found && found.songs) || []).map(function (row) { return fullSong(row, signal); }));
    }).then(function (songs) {
      return songs.map(toResult).filter(Boolean);
    }).catch(function (e) { console.warn('Song search failed on ' + SOURCE_NAME, e); return []; });
  }

  var api = { searchSongs: searchSongs, SOURCE_NAME: SOURCE_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SP_SONG_SITE = api;
})(typeof window !== 'undefined' ? window : globalThis);
