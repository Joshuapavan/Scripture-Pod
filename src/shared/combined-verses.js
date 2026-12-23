/* Scripture Pod — verses a translation prints together.
 *
 * Some Bibles print two or more verses as one (Kannada J.V. prints Mark 5:3-4 as one verse). Their files hold the
 * text under the first number and leave the others empty, which put only a number on screen. An empty verse now
 * shows the text it is printed with, and two such verses on one screen show that text once, numbered "3–4".
 *
 * Verse lines look like "4 the text", or "4" when empty. The number of lines never changes, so versions shown side
 * by side stay in step.
 *
 * Used by src/renderer/panel/scripts/library/songs-and-bible.js and test/combined-verses.test.js.
 */
(function (root) {
  var VERSE = /^(\d+)\s+(.+)$/;

  function fillEmpty(lines) {
    var text = '';
    return lines.map(function (line) {
      var verse = String(line).match(VERSE);
      if (verse) { text = verse[2]; return line; }
      return /^\d+$/.test(line) && text ? line + ' ' + text : line;
    });
  }

  // For one screen of lines: neighbours with the same text become one line numbered first–last
  function joinRepeats(lines) {
    var out = [];
    lines.forEach(function (line) {
      var verse = String(line).match(VERSE);
      var last = out[out.length - 1];
      if (verse && last && last.text === verse[2]) { last.to = verse[1]; return; }
      out.push(verse ? { from: verse[1], to: verse[1], text: verse[2] } : { line: line });
    });
    return out.map(function (v) {
      if (v.line !== undefined) return v.line;
      return (v.from === v.to ? v.from : v.from + '–' + v.to) + ' ' + v.text;
    });
  }

  var api = { fillEmpty: fillEmpty, joinRepeats: joinRepeats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SP_COMBINED_VERSES = api;
})(typeof window !== 'undefined' ? window : globalThis);
