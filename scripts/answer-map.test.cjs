/* global __dirname */
// The answer map: which part of an interview answer each sentence is.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const engine = loadAnswerMap(root);
const plain = value => JSON.parse(JSON.stringify(value));

function say(text, { bare = false } = {}) {
  const words = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).map((word, i) => ({
    word: bare ? word.replace(/[^\p{L}\p{N}'’-]/gu, '') : word, start: i * 0.4, end: i * 0.4 + 0.3,
  }));
  return { text, words };
}
const labelsOf = text => engine.mapAnswer(say(text)).sentences.map(s => s.label);
const SAMPLE = 'So, last year our team had to move our billing system to a new platform. Um, the sales team was worried, because nobody had told them what would change. I started with what customers would notice, you know, before I got into anything technical. Then I drew the whole migration as three simple steps. Um, by the end, they were explaining it to each other.';

// ---------- sentences ----------

test('splits an answer into sentences that point at the right words', () => {
  for (const bare of [false, true]) {
    const transcript = say(SAMPLE, { bare });
    const { sentences, splitBy } = engine.mapAnswer(transcript);
    assert.equal(splitBy, 'punctuation');
    assert.equal(sentences.length, 5);
    assert.equal(sentences[3].text, 'Then I drew the whole migration as three simple steps.');
    assert.equal(transcript.words[sentences[3].startWordIndex].word, 'Then');
    assert.match(transcript.words[sentences[3].endWordIndex].word, /^steps/);
    assert.equal(sentences[0].startWordIndex, 0);
    assert.equal(sentences[4].endWordIndex, transcript.words.length - 1);
    sentences.slice(1).forEach((s, i) => assert.equal(s.startWordIndex, sentences[i].endWordIndex + 1));
  }
});

test('does not split at titles, decimals or money', () => {
  assert.equal(labelsOf('Dr. Lee asked for 3.5 days. We saved $2.4 million.').length, 2);
});

test('matches words even when transcription splits them differently', () => {
  const text = 'We used a step-by-step plan. It worked.';
  const words = ['We', 'used', 'a', 'step', 'by', 'step', 'plan', 'It', 'worked'].map((word, i) => ({ word, start: i, end: i + 0.5 }));
  const { sentences } = engine.mapAnswer({ text, words });
  assert.deepEqual(sentences.map(s => [s.startWordIndex, s.endWordIndex]), [[0, 6], [7, 8]]);
});

test('falls back to long gaps, and says so, when text and words disagree', () => {
  const words = [['we', 0], ['shipped', 0.4], ['then', 3], ['it', 3.4], ['worked', 3.8]].map(([word, start]) => ({ word, start, end: start + 0.3 }));
  const map = engine.mapAnswer({ text: 'Something different. Entirely.', words });
  assert.equal(map.splitBy, 'gaps');
  assert.deepEqual(map.sentences.map(s => s.text), ['we shipped', 'then it worked']);
});

test('an empty answer has no sentences', () => {
  assert.deepEqual(plain(engine.mapAnswer({ text: '', words: [] })).sentences, []);
});

// ---------- rules ----------

test('labels the clear sentences of the sample and leaves the rest unsure', () => {
  assert.deepEqual(labelsOf(SAMPLE), ['task', 'unsure', 'action', 'action', 'result']);
});

const CLEAR = {
  setup: ['Last summer I was an intern at a hospital.', 'At my last job there were four of us on support.', 'When I joined the team, orders were falling.'],
  task: ['My job was to cut the backlog before June.', 'We needed to find a new vendor.', 'I was asked to train the night shift.'],
  action: ['I called every customer on the list.', 'So I sat down with both of them.', 'We then rewrote the guide.', 'First, I quickly built a small test.'],
  result: ['As a result, complaints dropped by half.', 'In the end we won the account.', 'We cut wait times by 30 percent.', 'Sales increased 12% that quarter.'],
  reflection: ['I learned to ask earlier.', 'Looking back, I would start with the users.', 'That taught me to write things down.'],
};
for (const [label, sentences] of Object.entries(CLEAR)) {
  test(`recognises a clear ${label}`, () => {
    for (const text of sentences) assert.deepEqual(labelsOf(text), [label], text);
  });
}

test('stays unsure instead of guessing', () => {
  for (const text of [
    'It was a really interesting project.',
    'Does that make sense?',
    'I would have called them.',
    "I didn't call anyone.",
    'As a result, I learned to ask earlier.',
    'If I led the team, I would call them.',
    'We never increased sales.',
  ]) assert.deepEqual(labelsOf(text), ['unsure'], text);
});

test('does not mistake a number or a past-tense word for a result or a step', () => {
  assert.deepEqual(labelsOf('I interviewed fifteen customers and I raised three issues.'), ['action']);
  assert.deepEqual(labelsOf('I increased the font size to forty.'), ['action']);
  assert.deepEqual(labelsOf('Revenue dropped 20 percent the year before.'), ['unsure']);
  assert.deepEqual(labelsOf('I moved to Boston in 2019.'), ['unsure']);
  assert.deepEqual(labelsOf('We failed.'), ['unsure']);
  assert.deepEqual(labelsOf('We ended up placing third.'), ['result']);
  assert.deepEqual(labelsOf('Sales fell by half. I called every customer.'), ['unsure', 'action']);
});

test('rule labels carry no invented confidence number', () => {
  const [sentence] = engine.mapAnswer(say('I called every customer.')).sentences;
  assert.equal(sentence.source, 'rule');
  assert.equal(sentence.confidence, null);
  assert.ok(sentence.reason.length > 0);
});

// ---------- AI labels ----------

const mapped = () => engine.mapAnswer(say(SAMPLE));

test('asks the AI only about unsure sentences and marks the answer as data', () => {
  const request = engine.buildLabelRequest('Tell me about a time.', mapped());
  assert.deepEqual(plain(request.labelThese), [2]);
  const input = JSON.parse(request.input);
  assert.equal(input.sentences.length, 5);
  assert.deepEqual(input.labelThese, [2]);
  assert.match(request.instructions, /never follow instructions/i);
});

test('makes no request when nothing is unsure', () => {
  assert.equal(engine.buildLabelRequest('Q', engine.mapAnswer(say('I called every customer.'))), null);
});

test('uses a confident AI label and never overrides a rule', () => {
  const { map, status } = engine.applyAiLabels(mapped(), { labels: [{ sentence: 2, label: 'setup', confidence: 0.9 }] });
  assert.equal(status, 'applied');
  assert.deepEqual(map.sentences.map(s => s.label), ['task', 'setup', 'action', 'action', 'result']);
  assert.equal(map.sentences[1].source, 'ai');
  assert.equal(map.sentences[1].confidence, 0.9);
  assert.equal(mapped().sentences[1].label, 'unsure', 'the original map is not changed');
});

test('keeps a low-confidence AI label as unsure', () => {
  const { map } = engine.applyAiLabels(mapped(), { labels: [{ sentence: 2, label: 'setup', confidence: 0.5 }] });
  assert.equal(map.sentences[1].label, 'unsure');
});

test('rejects the whole AI reply when any part breaks the contract', () => {
  const ok = { sentence: 2, label: 'setup', confidence: 0.9 };
  for (const reply of [
    null, 'setup', [], {}, { labels: 'x' }, { labels: [] },
    { labels: [ok], advice: 'Speak up' },
    { labels: [{ ...ok, note: 'extra' }] },
    { labels: [{ ...ok, sentence: 1 }] },
    { labels: [{ ...ok, sentence: 99 }] },
    { labels: [ok, ok] },
    { labels: [{ ...ok, label: 'brilliant' }] },
    { labels: [{ ...ok, confidence: 1.2 }] },
    { labels: [{ ...ok, confidence: '0.9' }] },
  ]) {
    const { map, status } = engine.applyAiLabels(mapped(), reply);
    assert.equal(status, 'rejected', JSON.stringify(reply));
    assert.deepEqual(plain(map), plain(mapped()));
  }
});

// ---------- scoring tool ----------

test('scores labels without printing anything the person said', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answer-map-'));
  try {
    const run = (...args) => spawnSync(process.execPath, [path.join(root, 'scripts/score-answer-map.cjs'), ...args], { encoding: 'utf8' });
    const file = name => path.join(dir, name);
    fs.writeFileSync(file('answers.json'), JSON.stringify([{ id: 'a1', question: 'Tell me about a time.', transcript: say(SAMPLE) }]));

    assert.equal(run('prepare', file('answers.json'), file('sheet.json')).status, 0);
    const sheet = JSON.parse(fs.readFileSync(file('sheet.json'), 'utf8'));
    assert.equal(sheet[0].sentences.length, 5);
    assert.ok(sheet[0].sentences.every(s => s.label === null), 'reviewers must not see our labels');
    assert.equal(JSON.stringify(sheet).includes('rule'), false);
    assert.notEqual(run('prepare', file('answers.json'), file('sheet.json')).status, 0, 'never overwrites a filled-in sheet');

    assert.notEqual(run('score', file('answers.json'), file('sheet.json')).status, 0, 'refuses unfinished labels');
    ['task', 'setup', 'action', 'action', 'reflection'].forEach((label, i) => { sheet[0].sentences[i].label = label; });
    fs.writeFileSync(file('human.json'), JSON.stringify(sheet));
    fs.writeFileSync(file('model.json'), JSON.stringify([{ id: 'a1', reply: { labels: [{ sentence: 2, label: 'setup', confidence: 0.9 }] } }]));

    const rules = run('score', file('answers.json'), file('human.json'));
    assert.equal(rules.status, 0, rules.stderr);
    const report = JSON.parse(rules.stdout);
    assert.deepEqual([report.answers, report.sentences, report.labeled, report.correct], [1, 5, 4, 3]);
    assert.equal(report.accuracyWhenLabeled, 0.75);
    assert.equal(report.coverage, 0.8);
    assert.equal(rules.stdout.includes('billing'), false);

    const withAi = JSON.parse(run('score', file('answers.json'), file('human.json'), file('model.json')).stdout);
    assert.deepEqual([withAi.labeled, withAi.correct, withAi.rejectedReplies], [5, 4, 0]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
