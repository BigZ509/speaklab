/* global __dirname */
// The first four feedback detectors: what was said combined with how it was said.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');

const engine = loadAnswerMap(process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..'));

/** Builds an answer from [sentence, words per minute] pairs, with 0.3 s between sentences. */
function speak(...parts) {
  const words = []; let clock = 0;
  for (const [text, wpm = 150] of parts) {
    const each = 60 / wpm;
    for (const word of text.split(/\s+/)) { words.push({ word, start: clock, end: clock + each * 0.95 }); clock += each; }
    clock += 0.3;
  }
  return { text: parts.map(p => p[0]).join(' '), words };
}
/** `labels` settles unsure sentences the way a confident AI reply would. */
function find(transcript, { labels = {}, questionKind = 'behavioral' } = {}) {
  let map = engine.mapAnswer(transcript);
  const unsure = map.sentences.filter(s => s.label === 'unsure').map(s => s.number);
  if (Object.keys(labels).length > 0) {
    const result = engine.applyAiLabels(map, { labels: unsure.map(sentence => ({ sentence, label: labels[sentence], confidence: 0.9 })) });
    assert.equal(result.status, 'applied', `unsure sentences were ${unsure}`);
    map = result.map;
  }
  return engine.detectFindings({ transcript, map, questionKind });
}
const kinds = findings => findings.map(f => f.kind);
const wordAt = (transcript, index) => transcript.words[index].word.replace(/[.,]$/, '');

const TASK = 'Last year our team had to move our billing system to a new platform.';
const ACT_I = 'I called every customer on the list and asked what worried them most.';
const ACT_I2 = 'Then I drew the whole migration as three simple steps for the sales team.';
const ACT_WE = 'We called every customer on the list and asked what worried them most.';
const ACT_WE2 = 'Then we drew the whole migration as three simple steps for the sales team.';
const RESULT = 'By the end, the sales team was teaching the new process to every other group.';
const LEARNED = 'I learned to ask people what worries them before I explain anything at all.';

test('finds nothing wrong with a complete answer', () => {
  assert.deepEqual(find(speak([TASK], [ACT_I], [ACT_I2], [RESULT])), []);
});

test('says nothing about very short answers or other kinds of question', () => {
  assert.deepEqual(find(speak(['I called them all.'], ['We did it.'])), []);
  assert.deepEqual(find(speak([TASK], [ACT_WE], [ACT_WE2]), { questionKind: 'other' }), []);
});

// ---------- no result ----------

test('finds a missing result and points at where it belongs', () => {
  const transcript = speak([TASK], [ACT_I], [ACT_I2]);
  const [finding, ...rest] = find(transcript);
  assert.equal(rest.length, 0);
  assert.equal(finding.kind, 'no_result');
  assert.equal(finding.check, 'has_result');
  assert.equal(finding.confidence, 'high');
  assert.equal(finding.severity, 'high');
  assert.equal(finding.evidence[0].kind, 'missing');
  assert.equal(wordAt(transcript, finding.evidence[0].afterWordIndex), 'team');
});

test('is not sure a result is missing when a sentence could not be read', () => {
  const answer = speak([TASK], [ACT_I], [ACT_I2], ['Everyone on the team stopped sending us worried emails after that.']);
  const [finding] = find(answer);
  assert.equal(finding.kind, 'no_result');
  assert.equal(finding.confidence, 'low');
  assert.deepEqual(kinds(find(answer, { labels: { 4: 'result' } })), []);
  assert.equal(find(answer, { labels: { 4: 'off_topic' } })[0].confidence, 'high');
});

test('a lesson is not a result', () => {
  assert.deepEqual(kinds(find(speak([TASK], [ACT_I], [ACT_I2], [LEARNED]))), ['no_result']);
});

// ---------- result buried ----------

const LONG = [[TASK, 110], [ACT_I, 110], [ACT_I2, 110], [ACT_I, 110], [ACT_I2, 110], [ACT_I, 110], [ACT_I2, 110], [ACT_I, 110]];
const QUICK_RESULT = ['In the end we won the account.', 110];

test('finds a quick result at the very end of a long answer', () => {
  const transcript = speak(...LONG, QUICK_RESULT);
  const finding = find(transcript).find(f => f.kind === 'result_buried');
  assert.equal(finding.severity, 'medium');
  assert.equal(wordAt(transcript, finding.evidence[0].startWordIndex), 'In');
  assert.equal(wordAt(transcript, finding.evidence[0].endWordIndex), 'account');
  assert.ok(finding.facts.startsAtShare > 0.75);
});

test('a result at the end is normal in a short answer, or when it gets real time', () => {
  assert.deepEqual(kinds(find(speak([TASK], [ACT_I], [ACT_I2], QUICK_RESULT))), []);
  assert.deepEqual(kinds(find(speak(...LONG, [RESULT, 110], [RESULT, 110]))), []);
});

test('an earlier unread sentence could be the result, so buried is not certain', () => {
  const transcript = speak(...LONG.slice(0, 4), ['Everyone stopped sending us worried emails.', 110], ...LONG.slice(4), QUICK_RESULT);
  assert.equal(find(transcript).find(f => f.kind === 'result_buried').confidence, 'low');
});

// ---------- we hides you ----------

test('finds steps told only as "we" and points at each one', () => {
  const transcript = speak([TASK], [ACT_WE], [ACT_WE2], [RESULT]);
  const [finding] = find(transcript);
  assert.equal(finding.kind, 'we_hides_you');
  assert.equal(finding.check, 'clear_i');
  assert.equal(finding.confidence, 'high');
  assert.deepEqual(finding.evidence.map(e => wordAt(transcript, e.startWordIndex).toLowerCase()), ['we', 'we']);
});

test('one clear "I" step is enough', () => {
  assert.deepEqual(kinds(find(speak([TASK], [ACT_WE], [ACT_I2], [RESULT]))), []);
});

test('mentioning "my manager" does not make a step your own', () => {
  const step = 'We showed my manager the plan and asked what worried the team most.';
  assert.deepEqual(kinds(find(speak([TASK], [step], [ACT_WE2], [RESULT]))), ['we_hides_you']);
});

test('an unread sentence with "I" in it might be the missing step', () => {
  const transcript = speak([TASK], [ACT_WE], [ACT_WE2], ['The slides were all my own work from start to finish.'], [RESULT]);
  assert.equal(find(transcript).find(f => f.kind === 'we_hides_you').confidence, 'low');
});

// ---------- rushed result ----------

test('finds a result said much faster than the rest of the answer', () => {
  const [finding] = find(speak([TASK, 140], [ACT_I, 140], [ACT_I2, 140], [RESULT, 230]));
  assert.equal(finding.kind, 'result_rushed');
  assert.equal(finding.check, 'easy_to_follow');
  assert.equal(finding.confidence, 'high');
  assert.ok(finding.facts.timesFaster > 1.5 && finding.facts.timesFaster < 1.8);
});

test('compares people with themselves: a fast speaker is not rushing', () => {
  assert.deepEqual(find(speak([TASK, 220], [ACT_I, 220], [ACT_I2, 220], [RESULT, 230])), []);
});

test('short words are not the same as rushing', () => {
  const easy = 'By the end we all got to go home by six or so.';
  const long = 'I reorganized documentation describing complicated international infrastructure responsibilities.';
  assert.equal(kinds(find(speak([TASK, 120], [long, 90], [long, 90], [long, 90], [easy, 165]))).includes('result_rushed'), false);
});

test('gives no pace finding when word times are unusable or too short', () => {
  const transcript = speak([TASK, 140], [ACT_I, 140], [ACT_I2, 140], [RESULT, 230]);
  const from = transcript.words.findIndex(w => w.word === 'By');
  transcript.words.slice(from).forEach(w => { w.start = 30; w.end = 30; });
  assert.deepEqual(find(transcript), []);
  assert.deepEqual(find(speak([TASK, 140], [ACT_I, 140], [ACT_I2, 140], ['In the end we won.', 260])), []);
});

// ---------- shared rules ----------

test('answers split by gaps instead of sentences never give a sure finding', () => {
  const transcript = speak([TASK], [ACT_WE], [ACT_WE2]);
  transcript.text = 'This text does not match the words.';
  assert.ok(find(transcript).every(f => f.confidence === 'low'));
});

test('only sure findings may lead', () => {
  const findings = [{ kind: 'a', confidence: 'low' }, { kind: 'b', confidence: 'high' }];
  assert.deepEqual(engine.findingsThatCanLead(findings).map(f => f.kind), ['b']);
});

test('every finding carries evidence, a reason and only numbers as facts', () => {
  const all = [
    ...find(speak([TASK], [ACT_WE], [ACT_WE2])),
    ...find(speak(...LONG, QUICK_RESULT)),
    ...find(speak([TASK, 140], [ACT_I, 140], [ACT_I2, 140], [RESULT, 230])),
  ];
  assert.deepEqual([...new Set(kinds(all))].sort(), ['no_result', 'result_buried', 'result_rushed', 'we_hides_you']);
  for (const finding of all) {
    assert.ok(finding.evidence.length > 0);
    assert.ok(finding.confidenceReason.length > 0);
    assert.ok(Object.values(finding.facts).every(Number.isFinite));
  }
});
