/* global __dirname */
// The interview coaching contract (#54): schema, fixtures and the adapter behind them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildFixtures, fixturesDir } = require('./build-coaching-fixtures.cjs');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const Ajv = require(path.join(root, 'node_modules/ajv'));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const compile = file => new Ajv({ allErrors: true }).compile(readJson(path.join(root, 'contracts', file)));

const engine = loadAnswerMap(root);
const isCoaching = compile('interview-coaching/v1/interview-coaching.schema.json');
const isTimeline = compile('speech-timeline/v1/speech-timeline.schema.json');
const fixture = name => readJson(path.join(fixturesDir, name));
const built = buildFixtures(engine);

for (const name of Object.keys(built)) {
  test(`fixture ${name} is valid, up to date and points at real words`, () => {
    const { timeline, response } = fixture(name);
    assert.deepEqual({ timeline, response }, JSON.parse(JSON.stringify(built[name])), 'run node scripts/build-coaching-fixtures.cjs');
    assert.ok(isTimeline(timeline), JSON.stringify(isTimeline.errors));
    assert.deepEqual(engine.validateSpeechTimelineSemantics(timeline), []);
    assert.ok(isCoaching(response), JSON.stringify(isCoaching.errors));

    const known = new Set(timeline.transcript.words.map(word => word.id));
    const used = (response.focus?.evidence ?? []).flatMap(item => item.wordIds ?? [item.afterWordId]);
    assert.ok(used.every(id => known.has(id)));
  });
}

test('evidence ids cover exactly the quoted words', () => {
  const { timeline, response } = fixture('strength.json');
  const [{ wordIds }] = response.focus.evidence;
  const heard = timeline.transcript.words.filter(word => wordIds.includes(word.id)).map(word => word.text).join(' ');
  assert.equal(heard, 'In the end, the sales team ran it without us.');
  assert.match(response.focus.say, /In the end, the sales team ran it without us/);
});

test('the schema rejects broken payloads', () => {
  const { response } = fixture('fix.json');
  const withFocus = change => ({ ...response, focus: { ...response.focus, ...change } });
  assert.ok(isCoaching(response));
  for (const [problem, payload] of [
    ['a future version', { ...response, schemaVersion: 2 }],
    ['a missing check', { ...response, checks: response.checks.slice(1) }],
    ['an unknown status', { ...response, checks: response.checks.map(check => ({ ...check, status: 'great' })) }],
    ['no focus field', { ...response, focus: undefined }],
    ['a focus without evidence', withFocus({ evidence: [] })],
    ['an empty line', withFocus({ say: '' })],
    ['word positions instead of ids', withFocus({ evidence: [{ kind: 'words', startWordIndex: 0, endWordIndex: 2 }] })],
  ]) assert.equal(isCoaching(JSON.parse(JSON.stringify(payload))), false, problem);
});

test('fails loudly instead of pointing at the wrong moment', () => {
  const { timeline } = fixture('fix.json');
  const coaching = { engineVersion: 'v', checks: [], focus: { about: 'no_result', kind: 'fix', say: 'x', tryThis: null, evidence: [] } };
  const convert = (evidence, use = timeline) =>
    engine.toCoachingResponse({ ...coaching, focus: { ...coaching.focus, evidence: [evidence] } }, { turnId: 't', timeline: use }).focus.evidence[0];

  assert.throws(() => convert({ kind: 'missing', afterWordIndex: 999 }), /timeline has 26 words/);
  assert.throws(() => convert({ kind: 'words', startWordIndex: 25, endWordIndex: 26 }), /word 26/);
  assert.throws(() => convert({ kind: 'missing', afterWordIndex: 0 }, { ...timeline, transcript: { status: 'unavailable', reason: 'x' } }), /needs a timeline/);
  assert.equal(convert({ kind: 'missing', afterWordIndex: -1 }).afterWordId, null);
});

test('error fixtures use the same shape as the live API', () => {
  const errors = fixture('errors.json');
  assert.deepEqual(errors.map(error => error.status), [401, 404, 409, 500]);
  for (const { body } of errors) {
    assert.deepEqual(Object.keys(body), ['error']);
    assert.equal(typeof body.error, 'string');
  }
});
