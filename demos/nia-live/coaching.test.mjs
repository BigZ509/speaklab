import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { NOT_YET, checkRetry, chooseNote, findQuote, readAnswer } from './coaching.mjs';

const { speak } = createRequire(import.meta.url)('../../scripts/lib/speak.cjs');
const noAi = async () => { throw new Error('off'); };
const read = (...parts) => readAnswer(speak(...parts), 'Q', noAi);
const none = { entries: [] };
// Labels nothing, and reports the given facts as the second reader.
const reader = (facts) => async (instructions, input, schema) => {
  if (schema.properties.labels) throw new Error('off');
  return { one_real_time: true, time_quote: '', outcome_quote: '', ...facts };
};
const readWith = (facts, ...parts) => readAnswer(speak(...parts), 'Q', reader(facts));

const noResult = [['Our support team had to answer tickets faster.'], ['I called every customer who had waited over a day.'], ['I built a shared list of the open tickets.'], ['I showed the team how to sort it each morning.']];
const complete = [...noResult, ['In the end we cut the waiting time by half and customers stopped calling twice.']];

test('a missing result becomes the note, with the moment to replay', async () => {
  const { note } = chooseNote({ first: await readWith({}, ...noResult), second: await readWith({}, ['I showed the team myself.']), memory: none, attemptId: 'a' });
  assert.equal(note.kind, 'fix'); assert.equal(note.about, 'no_result');
  assert.ok(note.tryThis); assert.equal(note.moment.answer, 0); assert.ok(note.moment.end > note.moment.start);
});
test('a result given only in the follow-up is never called missing', async () => {
  const { note } = chooseNote({ first: await read(...noResult), second: await readWith({ outcome_quote: 'the queue was empty by lunch' }, ['As a result the queue was empty by lunch.']), memory: none, attemptId: 'a' });
  assert.equal(note.say, "“As a result the queue was empty by lunch.” That's the result, and I only got it by asking.");
  assert.equal(note.moment.answer, 1);
});
test('when the readers disagree about a result, she asks', async () => {
  const { note } = chooseNote({ first: await readWith({}, ...noResult), second: await readWith({}, ['As a result they liked it.']), memory: none, attemptId: 'a' });
  assert.deepEqual([note.kind, note.about], ['ask', 'no_result']);
});
test('a complete answer gets a strength and nothing to fix', async () => {
  const { note } = chooseNote({ first: await read(...complete), second: await read(['I showed the team myself.']), memory: none, attemptId: 'a' });
  assert.equal(note.kind, 'strength'); assert.equal(note.tryThis, null);
});
test('the next conversation does not repeat the same wording', async () => {
  const first = await readWith({}, ...noResult), second = await readWith({}, ['I showed the team myself.']);
  const one = chooseNote({ first, second, memory: none, attemptId: 'a' });
  const two = chooseNote({ first, second, memory: one.memory, attemptId: 'b' });
  assert.notEqual(one.note.say, two.note.say);
});
test('doing what she asked passes, and quotes the new line', async () => {
  const first = await read(...noResult);
  const { note } = chooseNote({ first, second: await read(['I showed the team myself.']), memory: none, attemptId: 'a' });
  const good = checkRetry({ note, first, retry: await read(['In the end the queue was empty by lunch.']) });
  assert.equal(good.fixed, true); assert.match(good.say, /“In the end the queue was empty by lunch\.”/); assert.equal(good.moment.answer, 2);
  const not = checkRetry({ note, first, retry: await read(['I showed the team how to sort it.']) });
  assert.deepEqual([not.fixed, not.say], [false, NOT_YET.no_result]);
});
test('every line she can say after a retry avoids blame', () => {
  for (const line of Object.values(NOT_YET)) assert.doesNotMatch(line, /wrong|fail|didn't|bad/i);
});
test('AI labels are used when valid and ignored when not', async () => {
  const parts = [['The kitchen smelled of onions all week.'], ['I called the head cook.']];
  const label = (reply) => async (instructions, input, schema) => (schema.properties.labels ? reply(JSON.parse(input).labelThese) : noAi());
  const good = await readAnswer(speak(...parts), 'Q', label((n) => ({ labels: n.map((sentence) => ({ sentence, label: 'setup', confidence: 0.9 })) })));
  assert.equal(good.map.sentences[0].label, 'setup');
  const bad = await readAnswer(speak(...parts), 'Q', label(() => ({ labels: [{ sentence: 99, label: 'setup', confidence: 1 }] })));
  assert.equal(bad.map.sentences[0].label, 'unsure');
});
test('an answer that never gets to a story is not coached', async () => {
  const offTopic = async (instructions, input, schema) => (schema.properties.labels ? { labels: JSON.parse(input).labelThese.map((sentence) => ({ sentence, label: 'off_topic', confidence: 0.9 })) } : noAi());
  const chat = (text) => readAnswer(speak([text]), 'Q', offTopic);
  assert.deepEqual(chooseNote({ first: await chat('The weather is odd today.'), second: await chat('Very odd indeed.'), memory: none, attemptId: 'a' }).story, false);
});
test('a short first answer is judged together with the follow-up', async () => {
  const { note } = chooseNote({ first: await read(['I got my team to switch.']), second: await read(...complete), memory: none, attemptId: 'a' });
  assert.equal(note.kind, 'strength'); assert.equal(note.moment.answer, 1);
});

const shared = [...noResult.slice(0, 3), ['I showed the team how to sort it, and we stopped missing tickets.']];
test('a result sharing a sentence with a step is found', async () => {
  const first = await readWith({ outcome_quote: 'we stopped missing tickets' }, ...shared);
  const { note } = chooseNote({ first, second: await readWith({}, ['I showed the team myself.']), memory: none, attemptId: 'a' });
  assert.equal(note.kind, 'strength');
  assert.deepEqual(first.map.sentences.slice(-2).map((s) => [s.label, s.text]), [['action', 'I showed the team how to sort it, and'], ['result', 'we stopped missing tickets.']]);
});
test('a quote the person never said is ignored', async () => {
  const first = await readWith({ outcome_quote: 'sales doubled in a week' }, ...noResult);
  assert.ok(first.map.sentences.every((s) => s.label !== 'result'));
  assert.equal(findQuote(speak(['I called them.']), 'I call them'), null);
});
test('without the second reader she asks instead of claiming a result is missing', async () => {
  const { note } = chooseNote({ first: await read(...noResult), second: await read(['I showed the team myself.']), memory: none, attemptId: 'a' });
  assert.deepEqual([note.kind, note.about], ['ask', 'no_result']);
});
test('a general answer is asked for one real time, and passes when it has one', async () => {
  const general = { one_real_time: false };
  const first = await readWith(general, ['I just communicate a lot and keep everyone aligned.']);
  const { note } = chooseNote({ first, second: await readWith(general, ['I talk to people.']), memory: none, attemptId: 'a' });
  assert.equal(note.about, 'no_story');
  const retry = await readWith({ time_quote: 'In March I moved our team' }, ['In March I moved our team to a new calendar.']);
  assert.equal(checkRetry({ note, retry, first }).fixed, true);
  assert.equal(checkRetry({ note, retry: await readWith(general, ['I always talk.']), first }).fixed, false);
});
