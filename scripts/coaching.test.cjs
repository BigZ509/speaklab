/* global __dirname */
// Choosing one thing to say, saying it with the person's own words, and not repeating it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');
const { speak } = require('./lib/speak.cjs');

const engine = loadAnswerMap(process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..'));
let attempts = 0;
const input = (transcript, extra = {}) => ({
  transcript, map: engine.mapAnswer(transcript), questionKind: 'behavioral', attemptId: `a${++attempts}`, ...extra,
});
/** Runs answers one after another for the same person. */
function sessions(transcripts, memory) {
  return transcripts.map(transcript => {
    const result = engine.coach(input(transcript), memory);
    memory = result.memory;
    return result.coaching;
  });
}

const TASK = ['Last year our team had to move our billing system to a new platform.', 140];
const ACT_I = ['Um, I called every customer on the list and asked what worried them most.', 140];
const ACT_I2 = ['Then I drew the whole migration as three simple steps for the sales team.', 140];
const ACT_WE = ['We called every customer on the list and asked what worried them most.', 140];
const ACT_WE2 = ['Then we drew the whole migration as three simple steps for the sales team.', 140];
const RESULT = ['By the end, the sales team was teaching the new process to every other group.', 140];
const FAST = [RESULT[0], 230];
const GOOD = speak(TASK, ACT_I, ACT_I2, RESULT);
const NO_RESULT = speak(TASK, ACT_I, ACT_I2);
const WE = speak(TASK, ACT_WE, ACT_WE2, RESULT);
const RUSHED = speak(TASK, ACT_I, ACT_I2, FAST);
const UNREAD = speak(TASK, ACT_I, ACT_I2, ['Everyone stopped sending us worried emails.', 140]);

// ---------- choosing ----------

test('says one thing, with the person\'s own words and something to try', () => {
  const [{ focus }] = sessions([RUSHED]);
  assert.equal(focus.kind, 'fix');
  assert.equal(focus.about, 'result_rushed');
  assert.match(focus.say, /By the end, the sales team was teaching the new process/);
  assert.ok(focus.tryThis);
  assert.equal(RUSHED.words[focus.evidence[0].startWordIndex].word, 'By');
});

test('picks the bigger problem first, then lets the other one have a turn', () => {
  const both = speak(TASK, ACT_WE, ACT_WE2);
  assert.deepEqual(sessions([both, both, both]).map(c => c.focus.about), ['no_result', 'we_hides_you', 'no_result']);
});

test('says what worked when there is nothing to fix, without inventing a problem', () => {
  const [{ focus }] = sessions([GOOD]);
  assert.equal(focus.kind, 'strength');
  assert.equal(focus.tryThis, null);
  assert.match(focus.say, /“By the end/);
});

test('asks instead of claiming when the result may have been missed', () => {
  const [first, second] = sessions([UNREAD, UNREAD]);
  assert.equal(first.focus.kind, 'ask');
  assert.match(first.focus.say, /\?$/);
  assert.equal(second.focus.kind, 'strength', 'does not ask twice running when there is something true to say');
});

test('asks for more when the answer is too short, and stays quiet when nothing fits', () => {
  assert.equal(sessions([speak(['I called them.'])])[0].focus.about, 'too_short');
  assert.equal(engine.coach(input({ text: '', words: [] })).coaching.focus, null);
  const other = engine.coach(input(NO_RESULT, { questionKind: 'other' })).coaching;
  assert.equal(other.focus, null);
  assert.ok(other.checks.every(check => check.status === 'not_applicable'));
});

test('reports checks honestly, with unsure for anything not measured', () => {
  const status = transcript => Object.fromEntries(sessions([transcript])[0].checks.map(c => [c.id, c.status]));
  assert.deepEqual(status(GOOD), { answers_question: 'unsure', specific_story: 'unsure', clear_i: 'met', has_result: 'met', easy_to_follow: 'unsure' });
  assert.equal(status(NO_RESULT).has_result, 'not_met');
  assert.equal(status(UNREAD).has_result, 'unsure');
  assert.equal(status(WE).clear_i, 'not_met');
  assert.equal(status(RUSHED).easy_to_follow, 'not_met');
  assert.equal(status(RUSHED).has_result, 'met');
});

// ---------- not repeating ----------

for (const [name, transcript] of Object.entries({ NO_RESULT, WE, RUSHED, GOOD })) {
  test(`never repeats wording across ten sessions with the same answer: ${name}`, () => {
    const said = sessions(Array(10).fill(transcript)).map(c => `${c.focus.say} ${c.focus.tryThis}`);
    assert.equal(new Set(said).size, 10);
  });
}

test('gives a drill the third time the same problem comes up', () => {
  const ids = sessions(Array(4).fill(NO_RESULT)).map(c => c.focus.patternId);
  assert.deepEqual(ids.map(id => /^nrd/.test(id)), [false, false, true, true]);
});

test('notices when an earlier problem is fixed, once, with proof', () => {
  const [, fixed, later] = sessions([NO_RESULT, GOOD, GOOD]);
  assert.equal(fixed.progress.about, 'no_result');
  assert.match(fixed.progress.say, /By the end/);
  assert.equal(later.progress, null);
});

test('does not claim a fix it cannot see', () => {
  assert.equal(sessions([NO_RESULT, UNREAD])[1].progress, null);
  assert.equal(sessions([RUSHED, NO_RESULT])[1].progress, null);
});

test('starts with a plain note again if a fixed problem returns later', () => {
  const all = sessions([NO_RESULT, NO_RESULT, NO_RESULT, GOOD, NO_RESULT]);
  assert.match(all[4].focus.patternId, /^nr\d/);
});

test('the same attempt always gets the same coaching and is remembered once', () => {
  const again = input(NO_RESULT);
  const first = engine.coach(again);
  const second = engine.coach(again, first.memory);
  assert.deepEqual(second.coaching, first.coaching);
  assert.equal(second.memory.entries.length, 1);
});

test('memory never holds what the person said', () => {
  const { memory } = engine.coach(input(NO_RESULT));
  assert.deepEqual(Object.keys(memory.entries[0]).sort(), ['about', 'attemptId', 'fixed', 'kind', 'patternId']);
  assert.equal(JSON.stringify(memory).includes('sales'), false);
});

// ---------- wording ----------

const all = [...Object.values(engine.NOTES), ...Object.values(engine.DRILLS), ...Object.values(engine.STRENGTHS), engine.ASKS, engine.TOO_SHORT].flat();

test('every pattern is unique, short, quotes the person, and never scores or flatters', () => {
  assert.equal(new Set(all.map(p => p.id)).size, all.length);
  assert.equal(new Set(all.map(p => p.say)).size, all.length);
  for (const { id, say, tryThis } of all) {
    const text = `${say} ${tryThis ?? ''}`;
    assert.ok(text.split(/\s+/).length <= 45, id);
    assert.doesNotMatch(text, /great job|well done|amazing|perfect|score|bad|wrong|fail|nervous|confident|should have/i, id);
    if (!/^(ask|ts)/.test(id)) assert.equal(say.split('{quote}').length, 2, id);
  }
});

test('quotes read naturally: no opening "um", shortened when long, odd characters kept', () => {
  const quote = sessions([speak(TASK, ACT_I)])[0].focus.say;
  assert.match(quote, /“I called every customer/);
  assert.doesNotMatch(quote, /Um|\{quote\}|undefined/);

  const money = speak(TASK, ACT_I, ["As a result, we saved $1 and $& on every single order that the team shipped to all of our customers.", 140]);
  const [{ focus }] = sessions([money]);
  assert.match(focus.say, /\$1 and \$&/);
  assert.match(focus.say, /…”/);

  const midSentence = engine.NOTES.no_result.find(p => /” is/.test(p.say));
  const second = sessions([NO_RESULT, NO_RESULT])[1].focus;
  assert.equal(second.patternId, midSentence.id);
  assert.match(second.say, /sales team” is/);
});

// ---------- AI rewording ----------

const LINE = 'You sped up right when it got good: “We cut wait times by 30 percent.”';
test('accepts a rewording that keeps the meaning', () => {
  const natural = 'You sped up right there, just when it got good: “We cut wait times by 30 percent.”';
  assert.deepEqual(engine.chooseLine(LINE, natural), { line: natural, source: 'ai' });
});

test('rejects a rewording that adds, drops or changes anything', () => {
  for (const reply of [
    null, 42, '', 'You sped up right when it got good.',
    'You sped up right when it got good: “We cut wait times by 40 percent.”',
    'You sped up right when it got good, about 60 percent: “We cut wait times by 30 percent.”',
    'You did not speed up when it got good: “We cut wait times by 30 percent.”',
    'You sped up because you were nervous, right when it got good: “We cut wait times by 30 percent.”',
    'You sped up right when it got good: “We cut wait times by 30 percent.” Google would love that.',
    'You sped up when it got good: “We cut wait times by 30 percent.” “It was all me.”',
  ]) assert.deepEqual(engine.chooseLine(LINE, reply), { line: LINE, source: 'engine' }, String(reply));
});
