/* global __dirname */
// Run with: node --test scripts/speech-timeline.test.cjs
// Speech Timeline v1 (SL-16): schema + semantic validation, VAD conflict policy,
// and compatibility with AnalysisResult v1 (SL-06) and the SL-08 eval harness.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
const Ajv = require(path.join(root, 'node_modules/ajv'));

function load(file, dependencies = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    require: name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency in ${file}: ${name}`);
    },
    Map, Set, Math, Number, Array, Object, String, Error, Infinity,
  });
  return exports;
}

const alignment = load('speechEngine/timeline/alignment.ts');
const timeline = load('speechEngine/timeline/speech-timeline.ts', { './alignment': alignment });
const analysisResult = load('components/practice/analysis-result.ts');
const fillers = load('speechEngine/fillers.ts');
const compat = load('speechEngine/timeline/compat.ts', {
  '@/components/practice/analysis-result': analysisResult,
  './speech-timeline': timeline,
});

const contractDir = path.join(root, 'contracts/speech-timeline/v1');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const schema = readJson(path.join(contractDir, 'speech-timeline.schema.json'));
const validateSchema = new Ajv({ allErrors: true }).compile(schema);
const fixture = name => readJson(path.join(contractDir, 'fixtures', name));
const VALID_FIXTURES = ['typical.json', 'empty.json', 'vad-conflict.json', 'unknown-timing.json'];

/** Both layers, as a trust boundary should run them. Values cross the vm boundary, so copy plain data. */
function validate(payload) {
  if (!validateSchema(payload)) return { layer: 'schema', errors: [new Ajv().errorsText(validateSchema.errors)] };
  const semantic = [...timeline.validateSpeechTimelineSemantics(payload)];
  return semantic.length > 0 ? { layer: 'semantic', errors: semantic } : { layer: null, errors: [] };
}
const plain = value => JSON.parse(JSON.stringify(value));

// ---------------------------------------------------------------------------
// Fixtures

for (const name of VALID_FIXTURES) {
  test(`valid fixture ${name} passes the schema and semantic rules`, () => {
    assert.deepEqual(validate(fixture(name)), { layer: null, errors: [] });
  });
}

test('each invalid fixture is rejected by the expected layer with a specific error', () => {
  const manifest = readJson(path.join(contractDir, 'fixtures/invalid/manifest.json'));
  const files = fs.readdirSync(path.join(contractDir, 'fixtures/invalid')).filter(f => f !== 'manifest.json');
  assert.deepEqual(files.sort(), Object.keys(manifest).sort(), 'every invalid fixture has an expectation');
  for (const [file, expected] of Object.entries(manifest)) {
    const result = validate(readJson(path.join(contractDir, 'fixtures/invalid', file)));
    assert.equal(result.layer, expected.rejectedBy, file);
    assert.ok(result.errors.some(e => e.includes(expected.errorIncludes)), `${file}: ${result.errors.join('; ')}`);
  }
});

test('readers ignore unknown extra fields (forward-compatible minor additions)', () => {
  const payload = fixture('typical.json');
  payload.futureField = { anything: true };
  payload.events[0].futureHint = 'ignored by v1';
  assert.deepEqual(validate(payload), { layer: null, errors: [] });
});

test('the empty clip keeps its measured duration and has no words, events or conflicts', () => {
  const empty = fixture('empty.json');
  assert.ok(empty.recording.durationMs > 0);
  assert.deepEqual([empty.transcript.words.length, empty.events.length, empty.alignment.conflicts.length], [0, 0, 0]);
});

test('the conflict fixture preserves both raw predictions unchanged', () => {
  const t = fixture('vad-conflict.json');
  assert.deepEqual(t.transcript.words[0], { id: 'w1', text: 'Um.', timeStatus: 'known', startMs: 800, endMs: 1000, confidence: 0.61 });
  assert.deepEqual(t.speech.intervals.map(s => [s.startMs, s.endMs]), [[0, 700], [1100, 1900]]);
  assert.deepEqual(t.events[0].conflictIds, ['c1']);
});

// ---------------------------------------------------------------------------
// VAD conflict policy (provisional; diagnostic only)

const word = (id, startMs, endMs) => (startMs === null
  ? { id, text: id, timeStatus: 'unknown', startMs: null, endMs: null, confidence: null }
  : { id, text: id, timeStatus: 'known', startMs, endMs, confidence: null });
const speechOf = (coverage, intervals) => ({
  coverage: { startMs: coverage[0], endMs: coverage[1] },
  intervals: intervals.map(([startMs, endMs], i) => ({ id: `s${i + 1}`, startMs, endMs, confidence: null })),
});
const POLICY = { policyVersion: 'test', toleranceMs: 50 };
const summarize = conflicts => plain(conflicts).map(c => `${c.wordId}:${c.gapStartMs}-${c.gapEndMs}/${c.overlapMs}`);

test('gaps merge overlapping and touching speech, and include leading and trailing silence', () => {
  const gaps = alignment.nonSpeechGaps({ startMs: 0, endMs: 1000 }, plain(speechOf([0, 1000], [[100, 300], [250, 400], [400, 500], [800, 900]]).intervals));
  assert.deepEqual(plain(gaps), [{ startMs: 0, endMs: 100 }, { startMs: 500, endMs: 800 }, { startMs: 900, endMs: 1000 }]);
});

test('VAD with no speech marks the whole covered interval as non-speech', () => {
  const conflicts = alignment.detectVadConflicts([word('w1', 100, 400)], speechOf([0, 1000], []), POLICY);
  assert.deepEqual(summarize(conflicts), ['w1:0-1000/300']);
});

test('no claim of silence outside VAD coverage', () => {
  const conflicts = alignment.detectVadConflicts([word('w1', 1100, 1400)], speechOf([0, 1000], []), POLICY);
  assert.deepEqual(summarize(conflicts), []);
});

test('tolerance: overlap must exceed it, unless the whole word sits in the gap', () => {
  const speech = speechOf([0, 2000], [[0, 500], [600, 2000]]); // gap 500-600
  const conflicts = alignment.detectVadConflicts(
    [word('at-tolerance', 450, 550), word('short-inside', 520, 560), word('touching', 400, 500)],
    speech,
    POLICY,
  );
  assert.deepEqual(summarize(conflicts), ['short-inside:500-600/40']);
});

test('unknown-time words are not assessable, and a word across two gaps gets two conflicts', () => {
  const speech = speechOf([0, 1000], [[200, 300]]); // gaps 0-200 and 300-1000
  const conflicts = alignment.detectVadConflicts([word('unknown', null, null), word('long', 100, 500)], speech, POLICY);
  assert.deepEqual(summarize(conflicts), ['long:0-200/100', 'long:300-1000/200']);
});

// ---------------------------------------------------------------------------
// Compatibility

const RECORDING = { recordingId: 'demo-rec-live', durationMs: 3000, mimeType: 'audio/mp4', createdAt: null, sha256: null };
const liveInputs = {
  fillers: { text: 'Um, I mean we shipped it.', words: [
    { word: 'Um,', start: 0.2, end: 0.45 }, { word: 'I', start: 0.5, end: 0.6 }, { word: 'mean', start: 0.6, end: 0.9 },
    { word: 'we', start: 1, end: 1.2 }, { word: 'shipped', start: 1.2, end: 1.7 }, { word: 'it.', start: 1.7, end: 2 },
  ] },
  zeroDurationRepeat: { text: 'um um okay', words: [
    { word: 'um', start: 0.1, end: 0.1 }, { word: 'um', start: 0.1, end: 0.1 }, { word: 'okay', start: 0.3, end: 0.8 },
  ] },
  empty: { text: '   ', words: [] },
};

function liveTimeline(transcript, recording = RECORDING) {
  return compat.timelineFromLiveTranscript(transcript, fillers.fillerAnalyzer(transcript), { analysisId: 'live-1', recording });
}

test('seconds convert to integer ms; collapsed ranges become unknown, never invented', () => {
  assert.deepEqual(plain(compat.secondsToTiming(0.2004, 0.4506)), { timeStatus: 'known', startMs: 200, endMs: 451 });
  assert.deepEqual(plain(compat.secondsToTiming(0.1001, 0.1004)), { timeStatus: 'unknown', startMs: null, endMs: null });
  assert.deepEqual(plain(compat.secondsToTiming(null, null)), { timeStatus: 'unknown', startMs: null, endMs: null });
});

for (const [name, transcript] of Object.entries(liveInputs)) {
  test(`live response "${name}" converts to a valid timeline that projects back to the same AnalysisResult v1`, () => {
    const t = plain(liveTimeline(transcript));
    assert.deepEqual(validate(t), { layer: null, errors: [] });
    const expected = plain(analysisResult.mapLiveAnalysisResult(transcript, fillers.fillerAnalyzer(transcript)));
    assert.deepEqual(plain(compat.analysisResultFromTimeline(t)), expected);
    assert.equal(analysisResult.isAnalysisResult(compat.analysisResultFromTimeline(t)), true);
  });
}

test('legacy filler detections stay FILLER_CANDIDATE with versioned rule provenance', () => {
  const t = plain(liveTimeline(liveInputs.fillers));
  assert.deepEqual(t.events.map(e => [e.type, e.text, e.wordIds]), [['FILLER_CANDIDATE', 'um', ['w1']], ['FILLER_CANDIDATE', 'i mean', ['w2', 'w3']]]);
  assert.equal(t.producers.find(p => p.producerId === 'legacy-filler-rules').modelVersion, compat.LEGACY_FILLER_RULES_VERSION);
});

test('zero-duration fillers keep their evidence words but have unknown timing (highlightable, not seekable)', () => {
  const t = plain(liveTimeline(liveInputs.zeroDurationRepeat));
  const ums = t.events.filter(e => e.text === 'um');
  assert.deepEqual(ums.map(e => [e.wordIds, e.timeStatus]), [[['w1'], 'unknown'], [['w2'], 'unknown']]);
  assert.deepEqual(t.transcript.words.slice(0, 2).map(w => w.timeStatus), ['unknown', 'unknown']);
});

test('a word past the independently measured duration is rejected, not clamped', () => {
  const t = plain(liveTimeline(liveInputs.fillers, { ...RECORDING, durationMs: 1800 }));
  const result = validate(t);
  assert.equal(result.layer, 'semantic');
  assert.ok(result.errors.some(e => e.includes('<= 1800')));
});

test('timelines project to the SL-08 harness format and pass its input loader', () => {
  const predictions = { system: 'speech-timeline-v1', clips: [] };
  const gold = { guideline_version: 'v1.0', clips: [] };
  for (const name of VALID_FIXTURES) {
    const t = fixture(name);
    const clip = plain(compat.sl08PredictionClip(t, name.replace('.json', '')));
    assert.ok(clip.events.every(e => !['FILLER_CANDIDATE', 'PAUSE'].includes(e.label)));
    predictions.clips.push(clip);
    gold.clips.push({
      clip_alias: clip.clip_alias,
      duration_ms: t.recording.durationMs,
      annotation_status: 'complete',
      reference_segments: [],
      events: [],
    });
  }
  const script = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(path.join(root, 'benchmarks/scripts'))})`,
    'import eval_speech',
    'payload = json.load(sys.stdin)',
    'eval_speech.load_inputs(payload["gold"], payload["predictions"])',
    'print("ok")',
  ].join('\n');
  const run = spawnSync('python3', ['-c', script], { input: JSON.stringify({ gold, predictions }), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'ok');
});

test('the example payload in the contract document matches the conflict fixture', () => {
  const doc = fs.readFileSync(path.join(root, 'docs/contracts/speech-timeline-v1.md'), 'utf8');
  const example = doc.slice(doc.indexOf('## Example payload')).match(/```json\n([\s\S]*?)```/);
  assert.ok(example, 'contract doc has a JSON example');
  assert.deepEqual(JSON.parse(example[1]), fixture('vad-conflict.json'));
});
