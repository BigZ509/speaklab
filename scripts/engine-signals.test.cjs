/* global __dirname */
// Speech signals the feedback engine measures without AI: fillers, pace, pauses and wording.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));

function load(file, dependencies = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, {
    exports, Map, Set, console,
    require: name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

/** Even timing: one word every 0.4 s, 0.3 s long. `bare` drops punctuation from the word list, as Whisper can. */
function say(text, { bare = false } = {}) {
  const words = text.split(/\s+/).filter(word => !bare || /[\p{L}\p{N}]/u.test(word)).map((word, i) => ({
    word: bare ? word.replace(/[^\p{L}\p{N}'’-]/gu, '') : word,
    start: i * 0.4,
    end: i * 0.4 + 0.3,
  }));
  return { text, words };
}
const fillersIn = (text, options) => {
  const found = load('speechEngine/fillers.ts').fillerAnalyzer(say(text, options));
  return Object.fromEntries([...found].map(([phrase, hits]) => [phrase, hits.length]));
};

const SAMPLE = 'So, last year our team had to move our billing system to a new platform. Um, the sales team was worried, because nobody had told them what would change. I started with what customers would notice, you know, before I got into anything technical. Then I drew the whole migration as three simple steps. Um, by the end, they were explaining it to each other.';

// ---------- fillers ----------

test('counts "you know" when it is set off from the sentence, without an um beside it', () => {
  assert.deepEqual(fillersIn(SAMPLE), { um: 2, 'you know': 1 });
});

test('finds the same fillers when punctuation is only in the full text', () => {
  assert.deepEqual(fillersIn(SAMPLE, { bare: true }), { um: 2, 'you know': 1 });
});

test('counts set-off phrases at the start and end of a sentence', () => {
  assert.deepEqual(fillersIn('You know, it was hard.'), { 'you know': 1 });
  assert.deepEqual(fillersIn('It was hard, you know?'), { 'you know': 1 });
  assert.deepEqual(fillersIn('We shipped it. I mean, we shipped most of it.'), { 'i mean': 1 });
});

test('treats dashes and trailing dots as breaks', () => {
  for (const text of ['It was hard — you know — really hard.', 'It was hard—you know—really hard.', 'Well, you know... it slipped.']) {
    assert.deepEqual(fillersIn(text.replace(/—/g, ' — '), { bare: true }), { 'you know': 1 }, text);
  }
  assert.deepEqual(fillersIn('You know, you know the answer, you know, already.', { bare: true }), { 'you know': 2 });
  assert.deepEqual(fillersIn('I led it, you know what I mean, all year.', { bare: true }), {});
});

test('leaves ordinary uses of the same words alone', () => {
  for (const text of [
    'Do you know, by any chance, the answer?',
    'As you know, we shipped it.',
    'You know the answer.',
    'I mean the second one.',
    'That is what I mean.',
    'Yes, you know.',
    'What do you know, exactly?',
  ]) assert.deepEqual(fillersIn(text), {}, text);
});

test('counts a phrase once when it is both set off and beside an um', () => {
  assert.deepEqual(fillersIn('It was, um, you know, hard.'), { um: 1, 'you know': 1 });
});

test('does not guess from punctuation when the text and the words disagree', () => {
  const words = say('something else entirely you know here').words;
  const found = load('speechEngine/fillers.ts').fillerAnalyzer({ text: 'It was hard, you know, really.', words });
  assert.equal(found.size, 0);
});

// ---------- pace ----------

const paceOf = transcript => plain(load('speechEngine/pace.ts').pace(transcript));

test('splits an answer into even sections, so no section is a stray word or two', () => {
  for (let count = 15; count <= 200; count++) {
    const sizes = paceOf(say(Array(count).fill('word').join(' '))).map(w => w.wordCount);
    assert.equal(sizes.reduce((a, b) => a + b, 0), count);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count}: ${sizes}`);
    assert.ok(sizes.length >= 3 && sizes.length <= 6);
  }
});

test('gives no pace for an answer too short to measure', () => {
  assert.deepEqual(paceOf({ text: '', words: [] }), []);
  assert.deepEqual(paceOf(say('Yes I did that once')), []);
});

test('reports words per minute for a steady speaker', () => {
  for (const section of paceOf(say(Array(60).fill('word').join(' ')))) {
    assert.ok(Math.abs(section.wpm - 150) < 5, String(section.wpm));
  }
});

test('skips a section whose timing is broken instead of inventing a speed', () => {
  const transcript = say(Array(45).fill('word').join(' '));
  for (let i = 0; i < 15; i++) transcript.words[i] = { word: 'word', start: 0, end: 0 };
  const sections = paceOf(transcript);
  assert.equal(sections.length, 2);
  assert.ok(sections.every(s => Number.isFinite(s.wpm) && s.wpm > 0));
});

test('live results carry pace, and pauses stay unavailable until #22 checks them', () => {
  const { mapLiveAnalysisResult, isAnalysisResult } = load('components/practice/analysis-result.ts');
  const transcript = say(Array(60).fill('word').join(' '));
  const result = plain(mapLiveAnalysisResult(transcript, null, load('speechEngine/pace.ts').pace(transcript)));
  assert.equal(result.pace.status, 'available');
  assert.equal(result.pace.values.length, 4);
  assert.deepEqual(Object.keys(result.pace.values[0]).sort(), ['end', 'start', 'wordsPerMinute']);
  assert.equal(result.pauses.status, 'unavailable');
  assert.equal(isAnalysisResult(result), true);

  const short = plain(mapLiveAnalysisResult(say('Yes I did'), null, []));
  assert.equal(short.pace.status, 'unavailable');
  assert.match(short.pace.reason, /too short/i);
  const empty = plain(mapLiveAnalysisResult({ text: '', words: [] }, null, []));
  assert.equal(empty.pace.status, 'unavailable');
});

test('the results screen shows overall pace, then each section', () => {
  const analysis = load('components/practice/analysis-result.ts');
  const jsx = (type, props) => (typeof type === 'function' ? type(props) : { type, props });
  const { AnalysisDetails } = load('components/practice/analysis-details.tsx', {
    './analysis-result': analysis,
    './tokens': load('components/practice/tokens.ts', { 'react-native': { StyleSheet: { create: x => x }, Platform: { select: x => x.ios ?? x.default } } }),
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: x => x }, Text: 'Text', View: 'View' },
  });
  const copy = pace => JSON.stringify(AnalysisDetails({
    result: { pace, pauses: { status: 'unavailable', reason: 'x' }, source: { provider: null, model: null, modelVersion: null } },
  }));
  const section = wordsPerMinute => ({ start: 0, end: 1, wordsPerMinute });
  assert.match(copy({ status: 'available', values: [section(120), section(140.4), section(null)] }), /About 130 words per minute\. Start to finish: 120, 140\./);
  assert.match(copy({ status: 'unavailable', reason: analysis.PACE_TOO_SHORT }), /too short to measure pace/);
  assert.match(copy({ status: 'unavailable', reason: 'Not provided by the current API.' }), /Not available yet/);
});

// ---------- pauses ----------

const pausesOf = (words, options) => plain(load('speechEngine/pauses.ts').pauseCandidates({ text: '', words }, options));

test('finds long gaps between words and says which words they fall between', () => {
  const words = [
    { word: 'We', start: 0, end: 0.2 }, { word: 'shipped.', start: 0.3, end: 0.8 },
    { word: 'Then', start: 2.3, end: 2.5 }, { word: 'it', start: 2.9, end: 3 },
  ];
  assert.deepEqual(pausesOf(words), [{ start: 0.8, end: 2.3, durationSeconds: 1.5, afterWordIndex: 1, beforeWordIndex: 2 }]);
  assert.equal(pausesOf(words, { minSeconds: 0.3 }).length, 2);
});

test('a gap exactly at the limit counts, despite decimal rounding', () => {
  assert.equal(pausesOf([{ word: 'a', start: 0, end: 0.1 }, { word: 'b', start: 0.8, end: 1 }]).length, 1);
});

test('ignores overlapping, unordered and unusable word times', () => {
  assert.deepEqual(pausesOf([]), []);
  assert.deepEqual(pausesOf([{ word: 'a', start: 0, end: 3 }, { word: 'b', start: 1, end: 2 }, { word: 'c', start: 3.1, end: 4 }]), []);
  assert.deepEqual(pausesOf([{ word: 'a', start: 5, end: 6 }, { word: 'b', start: 1, end: 2 }]), []);
  assert.deepEqual(pausesOf([{ word: 'a', start: NaN, end: NaN }, { word: 'b', start: 9, end: 10 }]), []);
});

// ---------- wording ----------

const wordingOf = text => plain(load('speechEngine/wording.ts').wordingSignals(say(text)));
const quoted = (text, indexes) => indexes.map(i => text.split(/\s+/)[i].replace(/[.,!?]$/, ''));

test('separates what I did from what we did, and points at the words', () => {
  const text = "We planned it. Our team was late, so I'm the one who called. My fix worked.";
  const signals = wordingOf(text);
  assert.deepEqual(quoted(text, signals.firstPersonSingular), ["I'm", 'My']);
  assert.deepEqual(quoted(text, signals.firstPersonPlural), ['We', 'Our']);
});

test('finds figures written as digits or words', () => {
  const text = 'We cut costs 40% across three teams and saved $2,000 for one client.';
  assert.deepEqual(quoted(text, wordingOf(text).numbers), ['40%', 'three', '$2,000']);
});

test('finds softening phrases once each', () => {
  const text = 'I think it was kind of my idea, and it probably helped.';
  const hedges = wordingOf(text).hedges;
  assert.deepEqual(hedges.map(h => h.phrase), ['i think', 'kind of', 'probably']);
  assert.deepEqual(hedges[1], { phrase: 'kind of', startWordIndex: 4, endWordIndex: 5 });
});

test('does not call ordinary wording a hedge', () => {
  assert.deepEqual(wordingOf('It was the kind of project I wanted, a new sort of tool.').hedges, []);
});
