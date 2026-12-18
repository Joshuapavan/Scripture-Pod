/* Scripture Pod — turns the text of a PDF into songs, and spots the ones the library already has.
 *
 * The PDF itself is read by pdf.js (src/vendor/pdfjs, driven by ui/pdf-song-import.js). This file only works on
 * what pdf.js hands back, so it needs no browser and is tested in test/pdf-songs.test.js.
 *
 *   extractPageLines(items)            one page's pdf.js text items -> lines [{ text, size, blankBefore }]
 *   splitSongs(pages, opts)            pages of lines -> songs [{ title, content, firstPage, lastPage }]
 *                                      opts.mode: 'titles' (a heading starts a song), 'page' (each page is a song),
 *                                      'single' (the whole PDF is one song); opts.fileName names untitled songs
 *   classify(songs, existing)          marks each song 'new', 'local' (the app has it) or 'file' (twice in this PDF)
 *   titleKey / contentKey              what "the same" means: letters and digits only, case and spacing ignored
 */
(function (root) {
  function titleKey(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
  }
  // Lyrics compared without [Verse 1] style tags
  function contentKey(text) {
    return titleKey(String(text || '').replace(/\[[^\]\n]{1,40}\]/g, ' '));
  }

  function median(values) {
    var v = values.filter(function (n) { return n > 0 && isFinite(n); }).sort(function (a, b) { return a - b; });
    if (!v.length) return 0;
    var mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  }

  function quartile(values) {
    var v = values.filter(function (n) { return n > 0 && isFinite(n); }).sort(function (a, b) { return a - b; });
    return v.length ? v[Math.floor((v.length - 1) / 4)] : 0;
  }

  // ── One page: pdf.js text items -> lines ────────────────────────────────────────────────────────────
  // item: { str, transform: [a, b, c, d, x, y], width, height }. Items on the same baseline form a line; a gap
  // between lines much taller than the usual line spacing becomes a blank line (a new verse).
  function extractPageLines(items) {
    var pieces = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.transform) return;
      var size = Math.abs(it.height) || Math.hypot(it.transform[0], it.transform[1]) || 0;
      if (!it.str.trim() && !it.str.length) return;
      pieces.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, size: size });
    });
    pieces.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [];
    pieces.forEach(function (p) {
      var row = rows[rows.length - 1];
      var tol = Math.max(2, (row ? row.size : p.size) * 0.45);
      if (row && Math.abs(row.y - p.y) <= tol) {
        row.parts.push(p);
        row.size = Math.max(row.size, p.size);
      } else rows.push({ y: p.y, size: p.size, parts: [p] });
    });
    var lines = rows.map(function (row) {
      row.parts.sort(function (a, b) { return a.x - b.x; });
      var text = '';
      var end = null;
      row.parts.forEach(function (p) {
        if (end !== null && text && !/\s$/.test(text) && !/^\s/.test(p.str) && p.x - end > Math.max(1, p.size * 0.18)) text += ' ';
        text += p.str;
        end = p.x + p.w;
      });
      return { text: text.replace(/[ \t ]+/g, ' ').trim(), size: row.size, y: row.y, blankBefore: false };
    }).filter(function (l) { return l.text; });
    var pitches = [];
    for (var i = 1; i < lines.length; i++) pitches.push(lines[i - 1].y - lines[i].y);
    // Usual line spacing: the lower quartile, so headings and verse gaps do not stretch it
    var pitch = quartile(pitches);
    for (var j = 1; j < lines.length; j++) {
      if (pitch && lines[j - 1].y - lines[j].y > pitch * 1.6) lines[j].blankBefore = true;
    }
    if (lines.length) lines[0].blankBefore = true;
    return lines.map(function (l) { return { text: l.text, size: Math.round(l.size * 10) / 10, blankBefore: l.blankBefore }; });
  }

  // ── Cleaning ────────────────────────────────────────────────────────────────────────────────────────
  var CHORD_RE = /^[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M)?\d*(?:\/[A-G][#b♯♭]?)?$/;
  function isChordLine(text) {
    var tokens = text.split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    return tokens.every(function (t) { return CHORD_RE.test(t); }) && !(tokens.length === 1 && tokens[0] === 'A');
  }
  var SECTION_RE = /^(verse|chorus|pre[- ]?chorus|bridge|tag|intro|outro|interlude|refrain|ending)\s*(\d+)?\s*[:.]?$/i;
  function sectionTag(text) {
    var m = SECTION_RE.exec(text.trim());
    if (!m) return '';
    var kind = m[1].toLowerCase().replace(/^pre[- ]?chorus$/, 'Pre-Chorus');
    kind = kind.charAt(0).toUpperCase() + kind.slice(1);
    return '[' + kind + (m[2] ? ' ' + m[2] : '') + ']';
  }

  // Page numbers, and the header or footer repeated on every page, are not lyrics
  function cleanPages(pages) {
    var n = pages.length;
    var repeated = {};
    if (n >= 3) {
      var counts = {};
      pages.forEach(function (lines) {
        var seen = {};
        [lines[0], lines[lines.length - 1]].forEach(function (l) {
          if (!l) return;
          var k = l.text.replace(/\d+/g, '#').toLowerCase();
          if (!seen[k]) { seen[k] = true; counts[k] = (counts[k] || 0) + 1; }
        });
      });
      Object.keys(counts).forEach(function (k) { if (counts[k] >= Math.ceil(n * 0.6)) repeated[k] = true; });
    }
    return pages.map(function (lines) {
      var out = lines.filter(function (l, i) {
        var edge = i === 0 || i === lines.length - 1;
        if (edge && /^[-–—\s]*\d{1,4}[-–—\s]*$/.test(l.text)) return false;
        if (edge && repeated[l.text.replace(/\d+/g, '#').toLowerCase()]) return false;
        if (isChordLine(l.text)) return false;
        return true;
      }).map(function (l) { return { text: l.text, size: l.size, blankBefore: l.blankBefore }; });
      if (out.length) out[0].blankBefore = true;
      return out;
    });
  }

  // ── Lines -> text ───────────────────────────────────────────────────────────────────────────────────
  function linesToContent(lines) {
    var out = [];
    lines.forEach(function (l, i) {
      var tag = sectionTag(l.text);
      if (tag) { if (out.length && out[out.length - 1] !== '') out.push(''); out.push(tag); return; }
      if (l.blankBefore && !l.pageStart && i > 0 && out.length && out[out.length - 1] !== '' && !/^\[[^\]]+\]$/.test(out[out.length - 1])) out.push('');
      out.push(l.text);
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function stripNumber(title) {
    return title.replace(/^\s*(?:no\.?\s*)?\d{1,4}\s*[.):\-–—]\s*/i, '').trim() || title.trim();
  }
  function looksLikeTitle(text) {
    if (!text || text.length > 70) return false;
    if (/[.,;:!?]$/.test(text.trim())) return false;
    if (sectionTag(text)) return false;
    return text.split(/\s+/).length <= 9;
  }
  function isUpper(text) {
    var letters = text.replace(/[^\p{L}]/gu, '');
    return letters.length >= 3 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  }

  function untitled(fileName, n, count) {
    var base = String(fileName || 'Song').replace(/\.pdf$/i, '').trim() || 'Song';
    return count > 1 ? base + ' ' + n : base;
  }

  function splitSongs(pagesIn, opts) {
    var o = opts || {};
    var mode = o.mode || 'titles';
    var pages = cleanPages(Array.isArray(pagesIn) ? pagesIn : []);
    var all = [];
    pages.forEach(function (lines, p) { lines.forEach(function (l, i) { all.push({ text: l.text, size: l.size, blankBefore: l.blankBefore, pageStart: i === 0, page: p + 1 }); }); });
    if (!all.length) return [];
    var body = median(all.map(function (l) { return l.size; }));
    var songs = [];

    function make(title, lines, firstTitleLine) {
      var content = linesToContent(lines);
      if (content.replace(/\s/g, '').length < 8) return;
      songs.push({ title: title, content: content, firstPage: lines[0] ? lines[0].page : 1, lastPage: lines[lines.length - 1] ? lines[lines.length - 1].page : 1 });
    }

    if (mode === 'single') {
      var first = all[0];
      var headed = looksLikeTitle(first.text) && (first.size >= body * 1.12 || isUpper(first.text));
      make(headed ? stripNumber(first.text) : untitled(o.fileName, 1, 1), headed ? all.slice(1) : all);
      return songs;
    }

    if (mode === 'page') {
      var pageCount = pages.length;
      pages.forEach(function (lines, p) {
        if (!lines.length) return;
        var withPage = lines.map(function (l) { return { text: l.text, size: l.size, blankBefore: l.blankBefore, page: p + 1 }; });
        var pageBody = median(withPage.map(function (l) { return l.size; })) || body;
        var head = withPage[0];
        var nextBlank = withPage[1] ? withPage[1].blankBefore : true;
        var isHead = looksLikeTitle(head.text) && (head.size >= pageBody * 1.12 || isUpper(head.text) || (nextBlank && withPage.length > 2));
        make(isHead ? stripNumber(head.text) : untitled(o.fileName, p + 1, pageCount), isHead ? withPage.slice(1) : withPage);
      });
      return songs;
    }

    // 'titles': a short line that is bigger than the lyrics, or in capitals, after a blank line, starts a song
    var current = null;
    function flush() { if (current) make(current.title, current.lines); current = null; }
    all.forEach(function (l, i) {
      var heading = l.blankBefore && looksLikeTitle(l.text) && (l.size >= body * 1.15 || isUpper(l.text));
      if (heading) {
        flush();
        current = { title: stripNumber(l.text), lines: [] };
      } else {
        if (!current) current = { title: '', lines: [] };
        current.lines.push(l);
      }
    });
    flush();
    // Text before the first heading is a song of its own only when there is a real amount of it
    var named = songs.filter(function (s) { return s.title; });
    if (!named.length) return splitSongs(pagesIn, { mode: 'page', fileName: o.fileName });
    var n = 0;
    return songs.map(function (s) { n += s.title ? 0 : 1; return s.title ? s : { title: untitled(o.fileName, n, 2), content: s.content, firstPage: s.firstPage, lastPage: s.lastPage }; });
  }

  // ── Duplicates ──────────────────────────────────────────────────────────────────────────────────────
  function wordSet(key) {
    var set = {};
    key.split(' ').forEach(function (w) { if (w) set[w] = true; });
    return set;
  }
  function similar(keyA, keyB) {
    if (!keyA || !keyB) return false;
    if (keyA === keyB) return true;
    var a = wordSet(keyA), b = wordSet(keyB);
    var na = Object.keys(a).length, nb = Object.keys(b).length;
    if (Math.min(na, nb) < 12) return false;
    var shared = 0;
    Object.keys(a).forEach(function (w) { if (b[w]) shared++; });
    return shared / (na + nb - shared) >= 0.9;
  }

  // existing: the songs already in the app ({ title, content | text }). Returns one entry per song:
  //   { status: 'new' }, { status: 'local', match: 'Title in the app' } or { status: 'file', match: 'Earlier title in this PDF' }
  function classify(songs, existing) {
    var local = (Array.isArray(existing) ? existing : []).map(function (s) {
      return { title: s.title || '', tk: titleKey(s.title), ck: contentKey(s.content != null ? s.content : s.text) };
    });
    var seen = [];
    return (Array.isArray(songs) ? songs : []).map(function (song) {
      var tk = titleKey(song.title);
      var ck = contentKey(song.content);
      var hit = local.find(function (s) { return (tk && s.tk === tk) || (s.ck && similar(ck, s.ck)); });
      if (hit) return { status: 'local', match: hit.title };
      var again = seen.find(function (s) { return (tk && s.tk === tk) || similar(ck, s.ck); });
      seen.push({ title: song.title, tk: tk, ck: ck });
      if (again) return { status: 'file', match: again.title };
      return { status: 'new', match: '' };
    });
  }

  var api = { extractPageLines: extractPageLines, cleanPages: cleanPages, splitSongs: splitSongs, classify: classify, titleKey: titleKey, contentKey: contentKey, isChordLine: isChordLine };
  root.SP_PDF_SONGS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
