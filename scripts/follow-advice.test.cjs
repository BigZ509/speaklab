/* global __dirname */
// Someone who does exactly what Nia asked must pass that check (#63).
// The answers are made up, so this proves the advice and the checks agree with
// each other. It does not measure how well they work for real people.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');
const { FIRST_ANSWERS, FOLLOWED } = require('./lib/followed-advice.cjs');
const { speak } = require('./lib/speak.cjs');

const engine = loadAnswerMap(process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..'));
const TARGET = 0.9; // proposed in #63

function answer(sentences) {
  const transcript = speak(...sentences);
  return { transcript, map: engine.mapAnswer(transcript), questionKind: 'behavioral', attemptId: 'retry' };
}

function withAiLabels(input, ai = {}) {
  const unsure = input.map.sentences.filter(s => s.label === 'unsure').map(s => s.number);
  assert.deepEqual(unsure, Object.keys(ai).map(Number), 'the table must label exactly the sentences our rules cannot read');
  const labels = unsure.map(sentence => ({ sentence, label: ai[sentence], confidence: 0.9 }));
  return { ...input, map: engine.applyAiLabels(input.map, { labels }).map };
}

const firstFocus = input => engine.coach(input).coaching.focus;
const cases = Object.entries(FOLLOWED).flatMap(([kind, patterns]) =>
  Object.entries(patterns).map(([patternId, { retry, ai }]) => ({ kind, patternId, retry, ai })));

test('every fix and drill has a followed-advice answer', () => {
  const written = [...Object.values(engine.NOTES), ...Object.values(engine.DRILLS)].flat().map(pattern => pattern.id);
  assert.deepEqual(cases.map(c => c.patternId).sort(), written.sort());
});

for (const [kind, sentences] of Object.entries(FIRST_ANSWERS)) {
  test(`the first answer really has the problem: ${kind}`, () => {
    const first = answer(sentences);
    assert.equal(firstFocus(first).about, kind);
    assert.equal(engine.evidenceOfFix(kind, first), null);
  });
}

for (const { kind, patternId, retry, ai } of cases) {
  test(`following ${patternId} clears ${kind}`, () => {
    const input = withAiLabels(answer(retry), ai);
    assert.ok(engine.evidenceOfFix(kind, input, answer(FIRST_ANSWERS[kind])));

    const next = firstFocus(input);
    assert.ok(!(next.kind === 'fix' && next.about === kind), 'must not give the same note again');
  });
}

test('with AI off, following advice never earns the same note again', t => {
  const cleared = cases.filter(({ kind, retry }) => {
    const input = answer(retry);
    const next = firstFocus(input);
    assert.ok(!(next.kind === 'fix' && next.about === kind));
    return engine.evidenceOfFix(kind, input, answer(FIRST_ANSWERS[kind])) !== null;
  });
  t.diagnostic(`AI off: ${cleared.length} of ${cases.length} fixes confirmed (target ${TARGET * 100}%)`);
});

// ---------- the problems this suite found ----------

test('a one-line retry is compared with the pace of the first answer', () => {
  const first = answer(FIRST_ANSWERS.result_rushed);
  const [line] = FIRST_ANSWERS.result_rushed.slice(-1);
  assert.equal(engine.evidenceOfFix('result_rushed', answer([[line[0], 140]])), null, 'nothing to compare with');
  assert.ok(engine.evidenceOfFix('result_rushed', answer([[line[0], 140]]), first));
  assert.equal(engine.evidenceOfFix('result_rushed', answer([line]), first), null, 'still rushed');
});

test('a late, quick result is not proof of a fix just because the answer got shorter', () => {
  const [task, called, drew] = FIRST_ANSWERS.no_result;
  const shorter = answer([task, called, drew, called, ['In the end we won.', 140]]);
  assert.equal(engine.evidenceOfFix('result_buried', shorter), null);
});

test('broken word times are never proof that a result has room', () => {
  const input = answer(FOLLOWED.result_buried.rb2.retry);
  input.transcript.words.forEach(word => { word.start = NaN; word.end = NaN; });
  assert.equal(engine.evidenceOfFix('result_buried', input), null);
});

test('an answer may open with its result, but not with the problem', () => {
  const opening = text => answer([[text, 140], ['I called every customer.', 140]]).map.sentences[0].label;
  assert.equal(opening('In the end we won the account.'), 'result');
  assert.equal(opening('We cut wait times by 30 percent.'), 'result');
  assert.equal(opening('Sales fell by half.'), 'unsure');
  assert.equal(opening('By the end of last year our billing system was failing.'), 'unsure');
});

test('"my part was" counts as the speaker\'s own step', () => {
  assert.equal(answer([['My part was drawing the steps.', 140]]).map.sentences[0].label, 'action');
  assert.equal(answer([['We showed my manager the plan.', 140]]).map.sentences[0].label, 'action');
  assert.equal(engine.evidenceOfFix('we_hides_you', answer([['We showed my manager the plan.', 140]])), null);
});
