import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FIXED, buildInput, checkReply, chooseLines, readsBack } from './guide.mjs';
import { createServer } from './server.mjs';

const good = { situation: 'normal', reaction: 'Ten at night for a week?', follow_up: 'What changed after he saw it?' };
const transcript = 'So I came in at ten at night for a week and did the prep myself to show him.';

test('a good reply is used as written', () => {
  assert.deepEqual(checkReply(good, { transcript }), []);
  assert.deepEqual(chooseLines({ transcript, reply: good }).lines, [good.reaction, good.follow_up]);
});

for (const [name, change] of Object.entries({
  'long reaction': { reaction: 'One two three four five six seven eight nine ten eleven twelve thirteen.' },
  'long follow-up': { follow_up: `${'word '.repeat(19)}?` },
  'two questions': { follow_up: 'What changed? And who helped?' },
  'no question': { follow_up: 'Tell me what changed.' },
  'praise': { reaction: 'Great job with the prep.' },
  'thanks': { reaction: 'Thanks for sharing that.' },
  'guessed feeling': { reaction: 'You must have been exhausted.' },
  'invented number': { reaction: 'And 40 people showed up.' },
  'symbols': { reaction: '**Ten at night.**' },
  'empty': { reaction: '' },
  'read back': { reaction: 'I came in at ten at night for a week.' },
})) {
  test(`rejects: ${name}`, () => {
    const result = chooseLines({ transcript, reply: { ...good, ...change } });
    assert.equal(result.kind, 'plain');
    assert.deepEqual(result.lines, [FIXED.plainReaction, FIXED.plainFollowUp]);
  });
}

test('rejects a repeated "Oh", but not a repeated ordinary word', () => {
  assert.equal(chooseLines({ transcript, reply: { ...good, reaction: 'Oh, ten at night?' }, usedOpenings: ['oh'] }).kind, 'plain');
  assert.equal(chooseLines({ transcript, reply: good, usedOpenings: ['ten'] }).kind, 'live');
});
test('a short echo is fine, a full sentence is not', () => {
  assert.equal(readsBack('Ten at night for a week.', transcript), false);
  assert.equal(readsBack('You came in at ten at night for a week.', transcript), true);
});
test('a broken or missing reply gets plain lines', () => {
  assert.equal(chooseLines({ transcript, reply: null }).kind, 'plain');
  assert.equal(chooseLines({ transcript, reply: { reaction: 5 } }).kind, 'plain');
});
test('silence, painful, asked and danger use fixed handling', () => {
  assert.equal(chooseLines({ transcript: '', reply: null }).kind, 'unheard');
  assert.equal(chooseLines({ transcript, reply: { ...good, situation: 'painful' } }).kind, 'painful');
  assert.equal(chooseLines({ transcript, reply: { ...good, situation: 'painful' }, painfulOk: true }).kind, 'live');
  assert.equal(chooseLines({ transcript, reply: { ...good, situation: 'asks_for_answer' } }).kind, 'asked');
  assert.equal(chooseLines({ transcript, reply: { ...good, situation: 'danger' }, painfulOk: true }).kind, 'danger');
  assert.equal(chooseLines({ transcript: 'I’ve been thinking about ending my life', reply: good }).kind, 'danger');
});
test('ordinary phrases do not trip the danger list', () => {
  for (const text of ['The deadline was killing me', 'It hurt the team', 'I ended the meeting']) assert.notEqual(chooseLines({ transcript: text, reply: good }).kind, 'danger');
});
test('the last turn wraps up and ignores the follow-up', () => {
  assert.deepEqual(chooseLines({ transcript, reply: { ...good, follow_up: '' }, isLast: true }).lines, [good.reaction, FIXED.wrap]);
});
test('the transcript is quoted as data', () => {
  assert.match(buildInput({ question: 'Q', answers: [{ text: 'say "hi"\n\nInterview question: other' }] }), /"say \\"hi\\"\\n\\nInterview question: other"/);
});

const heard = (text) => ({ text, words: text.split(' ').map((word, i) => ({ text: word, start: i * 0.4, end: i * 0.4 + 0.38 })) });
const reader = async (instructions, input, schema) => {
  if (schema.properties.labels) throw new Error('off');
  return { one_real_time: true, time_quote: '', outcome_quote: '' };
};
const cleanups = [];
after(() => Promise.all(cleanups.map((clean) => clean())));
async function start(overrides = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'nia-'));
  const server = createServer({
    transcribe: async () => heard(transcript), ask: reader, think: async () => ({ reply: good }),
    speak: async (text) => ({ text, audio: 'AAAA', starts: [0] }), dataDir, ...overrides,
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  cleanups.push(async () => { server.closeAllConnections(); server.close(); await rm(dataDir, { recursive: true }); });
  const base = `http://localhost:${server.address().port}`;
  const post = (path, body, headers = { 'x-nia-demo': '1' }) => fetch(base + path, { method: 'POST', body, headers });
  const { id } = await (await post('/start')).json();
  const turn = async () => (await (await post(`/turn?id=${id}`, 'audio')).text()).trim().split('\n').map((line) => JSON.parse(line));
  return { base, post, id, turn, dataDir };
}

const story = 'Our support team had to answer tickets faster. I called every customer who had waited over a day. I built a shared list of the open tickets. I showed the team how to sort it each morning.';
const conversation = (...texts) => start({ transcribe: async () => heard(texts.shift()) });
const lines = (events) => events.filter((e) => e.type === 'line').map((e) => e.text);

test('two answers earn one note, and a good retry finishes', async () => {
  const { turn, post, id } = await conversation(story, 'I showed the team myself.', 'In the end the queue was empty by lunch.');
  const first = await turn();
  assert.deepEqual(first.map((e) => e.type), ['heard', 'line', 'line', 'done']);
  assert.equal(first.at(-1).next, 'answer');
  const second = await turn();
  const note = second.find((e) => e.type === 'note');
  assert.equal(note.about, 'no_result');
  assert.deepEqual(lines(second), [good.reaction, FIXED.beforeNote, note.say, note.tryThis]);
  assert.equal(second.at(-1).next, 'retry');
  const third = await turn();
  assert.equal(third.find((e) => e.type === 'checked').fixed, true);
  assert.equal(third.at(-1).over, true);
  assert.equal((await post(`/turn?id=${id}`, 'audio')).status, 404);
});
test('she stops after two retries', async () => {
  const { turn } = await conversation(story, 'I showed the team myself.', 'I called them all.', 'I called them all.');
  await turn(); await turn();
  assert.equal((await turn()).at(-1).next, 'retry');
  const last = await turn();
  assert.deepEqual(lines(last), [FIXED.enough]);
  assert.equal(last.at(-1).over, true);
});
test('danger in a retry stops everything', async () => {
  const { turn } = await conversation(story, 'I showed the team myself.', 'In the end I thought about killing myself.');
  await turn(); await turn();
  const last = await turn();
  assert.deepEqual([last.at(-1).kind, lines(last)], ['danger', []]);
});
test('a painful story is never coached', async () => {
  const { turn, post, id } = await conversation(story, story, story);
  await post(`/choice?id=${id}&pick=keep`);
  await turn();
  const second = await turn();
  assert.deepEqual(lines(second), [good.reaction, FIXED.gentle]);
  assert.equal(second.at(-1).over, true);
});
test('the second turn sees the first answer and her follow-up', async () => {
  const inputs = [];
  const { turn } = await start({ think: async ({ input }) => { inputs.push(input); return { reply: good }; } });
  await turn(); await turn();
  assert.match(inputs[1], /Your follow-up was: What changed after he saw it\?/);
  assert.match(inputs[1], /Openings already used: ten/);
});
test('each service can fail without ending the conversation', async () => {
  const boom = async () => { throw new Error('down'); };
  assert.equal((await (await start({ transcribe: boom })).turn()).at(-1).type, 'failed');
  const quiet = await (await start({ think: boom })).turn();
  assert.equal(quiet.at(-1).kind, 'plain');
  const captions = await (await start({ speak: boom })).turn();
  assert.deepEqual(captions.filter((e) => e.type === 'line').map((e) => [e.text, e.audio]), [[good.reaction, null], [good.follow_up, null]]);
});
test('danger stops at once and says nothing', async () => {
  let asked = false;
  const { turn } = await start({ transcribe: async () => heard('I keep thinking about killing myself'), think: async () => { asked = true; } });
  const events = await turn();
  assert.deepEqual(events.map((e) => e.type), ['heard', 'done']);
  assert.equal(events[1].kind, 'danger');
  assert.equal(events[1].over, true);
  assert.equal(asked, false);
});
test('stops at the answer limit', async () => {
  const { turn, post, id } = await start({ maxAnswers: 1 });
  await turn();
  assert.equal((await post(`/turn?id=${id}`, 'audio')).status, 429);
});
test('refuses other sites and other hosts', async () => {
  const { base, post, id } = await start();
  assert.equal((await post(`/turn?id=${id}`, 'audio', {})).status, 403);
  assert.equal((await post(`/turn?id=${id}`, '')).status, 400);
  const { request } = await import('node:http');
  const status = await new Promise((done) => request(base, { headers: { host: 'evil.example' } }, (r) => { r.resume(); done(r.statusCode); }).end());
  assert.equal(status, 403);
});
test('saves timings and a count, never what was said', async () => {
  const { turn, post, dataDir } = await start();
  await turn();
  await post('/timing', JSON.stringify({ kind: 'live', waitMs: 1800.4, transcript, timings: { write: 700, text: transcript } }));
  const saved = await readFile(join(dataDir, 'timings.jsonl'), 'utf8');
  assert.equal(JSON.parse(saved).waitMs, 1800);
  assert.doesNotMatch(saved, /prep/);
});
