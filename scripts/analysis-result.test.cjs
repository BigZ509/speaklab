/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));

function load(file) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, { exports, Map });
  return exports;
}

const transcript = {
  text: 'Um, I mean we shipped it.',
  words: [
    { word: 'Um,', start: 0, end: 0.2 },
    { word: 'I', start: 0.3, end: 0.4 },
    { word: 'mean', start: 0.41, end: 0.7 },
    { word: 'we', start: 0.8, end: 1 },
    { word: 'shipped', start: 1.1, end: 1.5 },
    { word: 'it.', start: 1.6, end: 1.8 },
  ],
};

test('maps live transcript and filler intervals to a versioned result with exact word indexes', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = mapLiveAnalysisResult(transcript, new Map([
    ['um', [{ start: 0, end: 0.2 }]],
    ['i mean', [{ start: 0.3, end: 0.7 }]],
  ]));

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.status, 'success');
  assert.equal(JSON.stringify(result.transcript), JSON.stringify({ text: transcript.text, words: transcript.words.map(word => ({ ...word })) }));
  assert.deepEqual(Array.from(result.fillerEvents, event => [event.phrase, event.startWordIndex, event.endWordIndex]), [
    ['um', 0, 0],
    ['i mean', 1, 2],
  ]);
  assert.equal(result.pace.status, 'unavailable');
  assert.equal(result.pauses.status, 'unavailable');
  assert.equal(result.source.provider, null);
  assert.equal(result.source.model, null);
  assert.equal(result.source.modelVersion, null);
});

test('maps an empty live response to an explicit empty result without filler events', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = mapLiveAnalysisResult({ text: '', words: [] }, null);

  assert.equal(result.status, 'empty');
  assert.deepEqual(Array.from(result.fillerEvents), []);
  assert.equal(result.transcript.text, '');
});

test('accepts unknown word timing without inventing a time range', () => {
  const { isAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = {
    schemaVersion: 1,
    status: 'success',
    source: { provider: null, model: null, modelVersion: null },
    transcript: { text: 'um hello', words: [
      { word: 'um', start: null, end: null },
      { word: 'hello', start: null, end: null },
    ] },
    fillerEvents: [{ phrase: 'um', startWordIndex: 0, endWordIndex: 0, start: null, end: null }],
    pace: { status: 'unavailable', reason: 'not provided by current API' },
    pauses: { status: 'unavailable', reason: 'not provided by current API' },
  };

  assert.equal(isAnalysisResult(result), true);
  assert.equal(result.fillerEvents[0].start, null);
  assert.equal(result.fillerEvents[0].end, null);
});

test('converts zero-duration live timings to unknown instead of presenting false precision', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = mapLiveAnalysisResult({ text: 'Um,', words: [{ word: 'Um,', start: 0, end: 0 }] }, new Map([
    ['um', [{ start: 0, end: 0 }]],
  ]));

  assert.equal(result.transcript.words[0].start, null);
  assert.equal(result.transcript.words[0].end, null);
  assert.equal(result.fillerEvents[0].start, null);
  assert.equal(result.fillerEvents[0].end, null);
  assert.equal(result.fillerEvents[0].startWordIndex, 0);
  assert.equal(result.fillerEvents[0].endWordIndex, 0);
});

test('checks the full phrase and both boundaries when words share a start', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = mapLiveAnalysisResult({ text: 'maybe um', words: [
    { word: 'maybe', start: 0.1, end: 0.3 },
    { word: 'um', start: 0.1, end: 0.5 },
  ] }, new Map([['um', [{ start: 0.1, end: 0.5 }]]]));

  assert.equal(result.fillerEvents[0].start, 0.1);
  assert.equal(result.fillerEvents[0].end, 0.5);
  assert.equal(result.fillerEvents[0].startWordIndex, 1);
  assert.equal(result.fillerEvents[0].endWordIndex, 1);
});

test('keeps genuinely ambiguous or mismatched occurrences unhighlighted', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const words = ['um', 'um', 'hello'].map(word => ({ word, start: 0, end: 0.3 }));
  const result = mapLiveAnalysisResult({ text: 'um um hello', words }, new Map([
    ['um', [{ start: 0, end: 0.3 }]], ['uh', [{ start: 0, end: 0.3 }]],
  ]));
  assert.equal(result.fillerEvents[0].startWordIndex, null);
  assert.equal(result.fillerEvents[0].endWordIndex, null);
  assert.equal(result.fillerEvents[1].startWordIndex, null);
});

test('matches repeated fillers one-to-one and orders events by time with unknown times last', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const { fillerAnalyzer } = load('speechEngine/fillers.ts');
  const input = { text: 'Um, uh, um um.', words: [
    { word: 'Um,', start: 0, end: 0 },
    { word: 'uh', start: 0.1, end: 0.2 },
    { word: 'um', start: 0.3, end: 0.5 },
    { word: 'um', start: 0.3, end: 0.5 },
  ] };
  const result = mapLiveAnalysisResult(input, fillerAnalyzer(input));
  assert.deepEqual(Array.from(result.fillerEvents, e => [e.phrase, e.startWordIndex, e.start]),
    [['uh', 1, 0.1], ['um', 2, 0.3], ['um', 3, 0.3], ['um', 0, null]]);
});

test('rebuilds blank transcript text from the available words', () => {
  const { mapLiveAnalysisResult } = load('components/practice/analysis-result.ts');
  const result = mapLiveAnalysisResult({ ...transcript, text: '   ' }, null);
  assert.equal(result.status, 'success');
  assert.equal(result.transcript.text, transcript.text);
});

test('rejects out-of-range filler word indexes and reversed event intervals', () => {
  const { isAnalysisResult } = load('components/practice/analysis-result.ts');
  const valid = {
    schemaVersion: 1,
    status: 'success',
    source: { provider: null, model: null, modelVersion: null },
    transcript: { text: 'um hello', words: [
      { word: 'um', start: 0, end: 0.2 },
      { word: 'hello', start: 0.3, end: 0.8 },
    ] },
    fillerEvents: [{ phrase: 'um', startWordIndex: 0, endWordIndex: 0, start: 0, end: 0.2 }],
    pace: { status: 'unavailable', reason: 'not provided by current API' },
    pauses: { status: 'unavailable', reason: 'not provided by current API' },
  };

  assert.equal(isAnalysisResult(valid), true);
  assert.equal(isAnalysisResult({ ...valid, fillerEvents: [{ ...valid.fillerEvents[0], endWordIndex: 2 }] }), false);
  assert.equal(isAnalysisResult({ ...valid, fillerEvents: [{ ...valid.fillerEvents[0], start: 0.5, end: 0.2 }] }), false);
});

test('provides a valid success and empty fixture and rejects the malformed fixture', () => {
  const { isAnalysisResult } = load('components/practice/analysis-result.ts');
  const fixtures = load('components/practice/analysis-result-fixtures.ts');

  assert.equal(isAnalysisResult(fixtures.successfulAnalysisFixture), true);
  assert.equal(isAnalysisResult(fixtures.emptyAnalysisFixture), true);
  assert.equal(isAnalysisResult(fixtures.malformedAnalysisFixture), false);
  assert.equal(fixtures.successfulAnalysisFixture.fillerEvents.length > 0, true);
  assert.equal(fixtures.successfulAnalysisFixture.pace.status, 'unavailable');
  assert.equal(fixtures.successfulAnalysisFixture.pauses.status, 'unavailable');
});
