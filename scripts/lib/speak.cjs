/** Builds an answer from [sentence, words per minute] pairs, with 0.3 s between sentences. */
// Made-up answers with controlled speed, for engine tests.
function speak(...parts) {
  const words = []; let clock = 0;
  for (const [text, wpm = 150] of parts) {
    const each = 60 / wpm;
    for (const word of text.split(/\s+/)) { words.push({ word, start: clock, end: clock + each * 0.95 }); clock += each; }
    clock += 0.3;
  }
  return { text: parts.map(p => p[0]).join(' '), words };
}

module.exports = { speak };
