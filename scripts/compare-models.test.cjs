/* global __dirname */
// The blind comparison of two AI labelers (#60).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');
const { compareModels } = require('./lib/label-scoring.cjs');
const { speak } = require('./lib/speak.cjs');

const root = path.resolve(__dirname, '..');
const engine = loadAnswerMap(root);

// Our rules read sentence 1 and leave the other four for the AI.
const transcript = speak(['I called every customer.'], ['Maria was new.'], ['It was hard.'], ['They were happy.'], ['Everyone relaxed.']);
const answers = [{ id: 'a1', question: 'Tell me about a time.', transcript }];
const human = [{ id: 'a1', sentences: ['action', 'setup', 'task', 'result', 'unsure'].map(label => ({ label })) }];
const replyWith = (...labels) => [{ id: 'a1', reply: { labels: labels.map((label, i) => ({ sentence: i + 2, label, confidence: 0.9 })) } }];
const STRONG = replyWith('setup', 'task', 'setup', 'result');
const WEAK = replyWith('setup', 'setup', 'setup', 'result');

test('compares both models on the same sentences', () => {
  const report = compareModels(engine, answers, human, STRONG, WEAK);
  assert.deepEqual(report.sameSentence, { bothRight: 2, onlyARight: 1, onlyBRight: 0, neitherRight: 1 });
  assert.deepEqual([report.modelA.correct, report.modelB.correct], [3, 2]);
  assert.equal(report.modelA.humanUnsure, 1);
});

test('refuses to compare when a model skipped an answer', () => {
  assert.throws(() => compareModels(engine, answers, human, STRONG, []), /Both models need a reply for answer a1/);
});

test('hides which model is which, keeps the key in a separate file, and prints no speech', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-models-'));
  const file = name => path.join(dir, name);
  const save = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data));
  const compare = key => spawnSync(process.execPath, [
    path.join(root, 'scripts/score-answer-map.cjs'), 'compare',
    ...['answers.json', 'human.json', 'strong.json', 'weak.json', key].map(file),
  ], { encoding: 'utf8' });

  try {
    save('answers.json', answers);
    save('human.json', human);
    save('strong.json', STRONG);
    save('weak.json', WEAK);

    const run = compare('key.json');
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout + run.stderr, /strong|weak|customer|Maria/);

    const report = JSON.parse(run.stdout);
    const key = JSON.parse(fs.readFileSync(file('key.json'), 'utf8'));
    const better = report.modelA.correct > report.modelB.correct ? 'modelA' : 'modelB';
    assert.equal(key[better], 'strong.json');

    const again = compare('key.json');
    assert.equal(again.status, 1);
    assert.match(again.stderr, /key\.json already exists/);
    assert.equal(again.stdout, '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
