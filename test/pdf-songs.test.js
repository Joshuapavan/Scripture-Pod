const test = require('node:test');
const assert = require('node:assert/strict');
const pdf = require('../src/shared/pdf-songs.js');

// A pdf.js text item for a line of text
const item = (str, y, size = 12, x = 50) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5, height: size });
// One page from [text, y, size] rows
const page = (rows) => pdf.extractPageLines(rows.map((r) => item(r[0], r[1], r[2] || 12)));

test('items on one baseline become one line and wide gaps become blank lines', () => {
  const lines = pdf.extractPageLines([
    { str: 'Amazing', transform: [12, 0, 0, 12, 50, 700], width: 40, height: 12 },
    { str: 'grace', transform: [12, 0, 0, 12, 95, 700], width: 30, height: 12 },
    item('how sweet', 684), item('the sound', 668), item('that saved', 640)
  ]);
  assert.deepEqual(lines.map((l) => l.text), ['Amazing grace', 'how sweet', 'the sound', 'that saved']);
  assert.deepEqual(lines.map((l) => l.blankBefore), [true, false, false, true]);
});

test('pieces of one word with no gap are not split by a space', () => {
  const lines = pdf.extractPageLines([
    { str: 'கர்', transform: [12, 0, 0, 12, 50, 700], width: 20, height: 12 },
    { str: 'த்தர்', transform: [12, 0, 0, 12, 70, 700], width: 25, height: 12 }
  ]);
  assert.equal(lines[0].text, 'கர்த்தர்');
});

test('a bigger heading starts each song and verses stay apart', () => {
  const p1 = page([['Song One', 740, 20], ['line a', 700], ['line b', 684], ['line c', 650], ['line d', 634], ['Song Two', 580, 20], ['other one', 540], ['other two', 524]]);
  const songs = pdf.splitSongs([p1], { mode: 'titles', fileName: 'book.pdf' });
  assert.deepEqual(songs.map((s) => s.title), ['Song One', 'Song Two']);
  assert.equal(songs[0].content, 'line a\nline b\n\nline c\nline d');
  assert.equal(songs[1].content, 'other one\nother two');
});

test('a song that runs over a page stays in one song', () => {
  const p1 = page([['Long Hymn', 740, 20], ['first verse line one', 700], ['first verse line two', 684]]);
  const p2 = page([['second verse line one', 740], ['second verse line two', 724]]);
  const songs = pdf.splitSongs([p1, p2], { mode: 'titles' });
  assert.equal(songs.length, 1);
  assert.equal(songs[0].title, 'Long Hymn');
  assert.match(songs[0].content, /second verse line two/);
  assert.equal(songs[0].lastPage, 2);
});

test('page mode makes a song of every page, titled by its first line when that looks like a title', () => {
  const p1 = page([['HYMN ONE', 740], ['some words here', 700], ['more words here', 684]]);
  const p2 = page([['words with no title at all and quite long really', 740], ['another line of the same song', 724]]);
  const songs = pdf.splitSongs([p1, p2], { mode: 'page', fileName: 'Hymns.pdf' });
  assert.equal(songs[0].title, 'HYMN ONE');
  assert.equal(songs[1].title, 'Hymns 2');
});

test('single mode keeps the whole file as one song named after the file', () => {
  const songs = pdf.splitSongs([page([['one line of words', 740], ['two line of words', 724]]), page([['three line of words', 740]])], { mode: 'single', fileName: 'My Song.pdf' });
  assert.equal(songs.length, 1);
  assert.equal(songs[0].title, 'My Song');
  assert.equal(songs[0].content.split('\n').length, 3);
});

test('page numbers, repeated headers and chord lines are dropped; section labels become tags', () => {
  const mk = (n, body) => page([['Church Songbook', 780], ...body, [String(n), 40]]);
  const pages = [
    mk(1, [['Verse 1', 740], ['Am   G   C', 724], ['sing a line here', 708], ['sing the next one', 692]]),
    mk(2, [['Chorus', 740], ['praise him always', 724], ['praise him again', 708]]),
    mk(3, [['Bridge', 740], ['hold on tight now', 724], ['hold on tight still', 708]])
  ];
  const songs = pdf.splitSongs(pages, { mode: 'single', fileName: 'x.pdf' });
  assert.equal(songs[0].content, '[Verse 1]\nsing a line here\nsing the next one\n\n[Chorus]\npraise him always\npraise him again\n\n[Bridge]\nhold on tight now\nhold on tight still');
});

test('a PDF with no headings falls back to one song per page', () => {
  const songs = pdf.splitSongs([page([['just some lyrics here', 740], ['and some more here', 724]]), page([['different lyrics here', 740], ['and more of them', 724]])], { mode: 'titles', fileName: 'f.pdf' });
  assert.equal(songs.length, 2);
});

test('songs the app has, by title or by lyrics, and repeats inside the PDF are marked', () => {
  const words = (n) => Array.from({ length: n }, (_, i) => 'word' + i).join(' ');
  const existing = [{ title: 'Amazing Grace', content: 'x' }, { title: 'Other name', content: '[Verse 1]\n' + words(30) }];
  const songs = [
    { title: 'amazing  grace!', content: 'new words' },
    { title: 'Renamed', content: words(30) },
    { title: 'Brand New', content: 'fresh lyrics here' },
    { title: 'Brand New', content: 'fresh lyrics here again' },
    { title: 'Almost', content: words(29) + ' extra' }
  ];
  const r = pdf.classify(songs, existing);
  assert.deepEqual(r.map((x) => x.status), ['local', 'local', 'new', 'file', 'local']);
  assert.equal(r[0].match, 'Amazing Grace');
  assert.equal(r[3].match, 'Brand New');
});
