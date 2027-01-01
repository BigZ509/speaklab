const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const project = path.join(__dirname, '..');
const root = path.join(project, 'components', 'nia');
const cache = new Map();
/** Loads the plain TypeScript modules, including the real feedback engine. Anything native is a stub. */
function loadFile(file) {
  if (cache.has(file)) return cache.get(file);
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const module = { exports: {} };
  cache.set(file, module.exports);
  const local = (id) => {
    const target = id.startsWith('@/') ? path.join(project, id.slice(2)) : path.resolve(path.dirname(file), id);
    if (id.endsWith('.json')) return JSON.parse(fs.readFileSync(target, 'utf8'));
    if (id.endsWith('.mp3')) {
      assert.ok(fs.existsSync(target), `${id} is missing`);
      return 1;
    }
    if (id === './Nia') return { NIA_BOX: { width: 390, height: 450 } };
    if (id === '@/scripts/types/types') return {};
    return loadFile(`${target}.ts`);
  };
  new Function('module', 'exports', 'require', outputText)(module, module.exports, local);
  cache.set(file, module.exports);
  return module.exports;
}
const load = (name) => loadFile(path.join(root, name));

const { initial, reduce, MAX_TRIES } = load('flow.ts');
const { sample, finalStory, blankStory } = load('story.ts');
const { line } = load('lines.ts');
const { questions, suggest, findQuestion } = load('questions.ts');
const { readAnswer, followUpFor, coachAnswers, checkRetry, heardNothing } = load('read-answer.ts');
const book = load('notebook.ts');
const { mouthAt, captionWords, estimateTiming, lineEnded } = load('speech.ts');
const { place, niaSize, besideCaption, TOP_BAR, captionHeight } = load('layout.ts');
const { color } = load('theme.ts');
const spokenLines = JSON.parse(fs.readFileSync(path.join(root, 'lines.json'), 'utf8'));

const run = (actions, from = initial) =>
  actions.reduce((s, a) => reduce(s, typeof a === 'string' ? { type: a } : a), from);
const begin = ['start', { type: 'job', value: ' Nurse ' }, 'named', { type: 'pick', question: 'lead-change', id: 'a' }];
const note = { type: 'heard', story: { about: 'no_result' } };
const toCoach = ['answer', 'done', 'heard', 'answer', 'done', note];
const next = { type: 'next', question: 'solve-problem', id: 'b' };

test('two questions, one fixed retry, then the ending', () => {
  const coach = run([...begin, ...toCoach]);
  assert.equal(coach.beat, 'coach');
  assert.equal(coach.job, 'Nurse');
  const cleared = run(['retry', 'done', { type: 'heard', fixed: true }], coach);
  assert.equal(cleared.beat, 'cleared');
  const end = run([next, ...toCoach, next], cleared);
  assert.equal(end.beat, 'end');
  assert.deepEqual(end.kept.map((k) => [k.story.questionId, k.retried]), [['lead-change', true], ['solve-problem', false]]);
  assert.equal(run([next], end), end);
});

test('a retry that misses can be tried again, but not forever', () => {
  const miss = ['retry', 'done', { type: 'heard', fixed: false }];
  let s = run([...begin, ...toCoach, ...miss]);
  assert.equal(s.fixed, false);
  for (let i = 1; i < MAX_TRIES; i += 1) s = run(miss, s);
  assert.equal(run(['retry'], s), s);
  assert.equal(run([{ type: 'length', value: 1 }, next], s).kept[0].retried, false);
});

test('a job title is required, and only asked for once', () => {
  assert.equal(run(['start', { type: 'job', value: '  ' }, 'named']).beat, 'job');
  assert.equal(run([...begin, 'leave', 'start']).beat, 'pick');
});

test('trouble never skips ahead or loses the turn', () => {
  const listening = run([...begin, 'answer']);
  const blocked = run([{ type: 'trouble', value: 'mic' }, 'done'], listening);
  assert.equal(blocked.beat, 'listen');
  assert.equal(run(['answer'], blocked).trouble, null);
  const unsent = run(['done', { type: 'trouble', value: 'unsent' }, 'heard'], listening);
  assert.equal(unsent.beat, 'think');
  assert.equal(run([{ type: 'trouble', value: null }, 'heard'], unsent).beat, 'ask');
  const unheard = run(['done', { type: 'trouble', value: 'unheard' }, 'answer'], listening);
  assert.deepEqual([unheard.beat, unheard.turn, unheard.trouble], ['listen', 'first', null]);
  assert.equal(run([{ type: 'trouble', value: null }], listening), listening);
});

test('rejecting a note drops it for that question only', () => {
  const s = run([...begin, ...toCoach, 'drop']);
  assert.equal(run(['retry'], s), s);
  const after = run([next], s);
  assert.equal(after.dropped, false);
  assert.deepEqual([after.kept[0].dropped, after.kept[0].story.about], [true, null]);
});

/** A transcript shaped like the service's: punctuation in the text, bare words with times. */
function said(text, secondsPerWord = 0.4) {
  const words = text.split(/\s+/).map((word, i) => ({
    word: word.replace(/[.,?!]/g, ''),
    start: i * secondsPerWord,
    end: (i + 0.9) * secondsPerWord,
  }));
  return { text, words };
}
const heard = (text, uri = 'file:///a.m4a') => readAnswer(said(text), uri);
const forgetful = { entries: [] };
const coached = (first, second, memory = forgetful) =>
  coachAnswers({ first: heard(first, 'file:///1.m4a'), second: heard(second, 'file:///2.m4a'), attemptId: 'x' }, memory);

const noEnding = 'Last year I joined the support desk. I called every customer on the list. Then I rewrote the whole guide for the new tool and I showed it to the team.';
const onlyWe = 'Last year we had to fix the billing system. We called every customer on the list. Then we rewrote the whole guide. In the end, complaints stopped completely.';
const more = 'I picked the first five calls myself.';

test('a story with no ending gets the space after the last step, on the real words', () => {
  const { coached: c } = coached(noEnding, more);
  assert.equal(c.about, 'no_result');
  assert.equal(c.mark.kind, 'missing');
  assert.match(c.answer[c.mark.sentence], /showed it to the team/);
  assert.equal(c.moments[c.mark.sentence].uri, 'file:///1.m4a');
  assert.ok(c.moments[c.mark.sentence].to > c.moments[c.mark.sentence].from);
  assert.equal(c.answer.length, c.moments.length);
});

test('an ending that only came when she asked is pulled into the story', () => {
  const { coached: c } = coached(noEnding, 'In the end, the queue was empty by lunch every day.');
  assert.equal(c.about, 'late_result');
  assert.deepEqual([c.mark.kind, c.mark.sentence, c.retell], ['move', c.firstAnswer, true]);
  assert.equal(c.moments[c.mark.sentence].uri, 'file:///2.m4a');
  const retry = 'I rewrote the guide for the whole team. In the end, the queue was empty by lunch.';
  assert.equal(checkRetry('late_result', heard(retry), heard(noEnding)).fixed, true);
  assert.deepEqual(finalStory({ ...blankStory('x', 'lead-change'), ...c, retry }, true), [retry]);
});

test('a team story asks for your part, and hears it on the retry', () => {
  const { coached: c } = coached(onlyWe, 'We all worked on it together.');
  assert.equal(c.about, 'we_hides_you');
  assert.equal(c.mark.kind, 'again');
  assert.match(c.answer[c.mark.sentence], /\bwe\b/i);
  assert.equal(checkRetry('we_hides_you', heard('I rewrote the guide from scratch.'), heard(onlyWe)).fixed, true);
  const miss = checkRetry('we_hides_you', heard('We rewrote the guide together.'), heard(onlyWe));
  assert.deepEqual([miss.fixed, miss.cleared.text], [false, spokenLines['not-yet']]);
});

test('a good answer keeps its line and asks for no retry', () => {
  const good = 'Last year I joined the support desk. I rewrote the whole guide for the new tool. In the end, the queue was empty by lunch every single day.';
  const { coached: c } = coached(good, more);
  assert.deepEqual([c.about, c.mark.kind], [null, 'keep']);
  assert.deepEqual(finalStory({ ...blankStory('x', 'lead-change'), ...c }, false), c.answer);
});

test('follow-ups come from the answer: more, your part, the result, then curiosity', () => {
  const ask = (text, asked = 0) => followUpFor(heard(text), asked).at(-1).text;
  assert.equal(ask('I fixed it.'), spokenLines['ask-more']);
  assert.equal(ask(onlyWe), spokenLines['ask-your-part']);
  assert.equal(ask(noEnding), spokenLines['ask-result']);
  const good = `${noEnding} In the end, the queue was empty by lunch.`;
  assert.notEqual(ask(good, 0), ask(good, 1));
});

test('noise, one word and rambling never break coaching', () => {
  assert.equal(heardNothing(said('Um')), true);
  for (const text of ['I do not know.', 'um so yeah like you know', 'word '.repeat(300).trim(), 'What? No! Yes… $5 (maybe).']) {
    const { coached: c } = coached(text, text);
    assert.ok(c.note.text);
    if (c.mark) assert.ok(c.answer[c.mark.sentence] !== undefined, text);
  }
});

const finished = (id, more = {}) => ({
  story: { ...blankStory(id, 'lead-change'), answer: ['I did it.'], about: 'no_result', mark: { kind: 'missing', sentence: 0, slot: '' }, retry: 'It worked.', moments: [{ uri: `file:///x/${id}-1.m4a`, from: 0, to: 1 }], retryMoment: { uri: `file:///x/${id}-r.m4a`, from: 0, to: 1 }, ...more },
  retried: true,
  dropped: false,
});
const at = '2027-01-06T12:00:00.000Z';

test('a finished interview is saved once, with its recordings in order', () => {
  const memory = { entries: [{ attemptId: 'a', kind: 'fix', about: 'no_result', patternId: 'nr1', fixed: null }] };
  const once = book.addInterview(book.emptyNotebook, [finished('a')], memory, at);
  assert.equal(once.stories[0].text, 'I did it. It worked.');
  assert.deepEqual(once.stories[0].recordings, ['a-1.m4a', 'a-r.m4a']);
  assert.deepEqual(once.memory, memory);
  assert.equal(book.addInterview(once, [finished('a')], memory, at), once);
  assert.deepEqual(book.parseNotebook(JSON.stringify(once)), once);
  const rejected = book.addInterview(book.emptyNotebook, [{ ...finished('a', { about: null }), dropped: true }], memory, at);
  assert.equal(rejected.memory.entries.length, 0);
});

test('unreadable saved data is reported, never treated as empty', () => {
  assert.deepEqual(book.parseNotebook(null), book.emptyNotebook);
  for (const raw of ['', '{', '[]', 'null', '{"version":2}', JSON.stringify({ ...book.emptyNotebook, stories: [{ id: 1 }] })])
    assert.equal(book.parseNotebook(raw), null, raw);
});

test('weeks start on Monday, in the phone’s own time zone', () => {
  const practices = [[3, 23], [4, 1], [4, 9], [6, 8]].map((d) => new Date(2027, 0, ...d).toISOString());
  assert.equal(book.practicesThisWeek({ ...book.emptyNotebook, practices }, new Date(2027, 0, 6, 20)), 3);
});

test('the next question is never one from this session, and new topics come first', () => {
  const told = ['lead-change', 'conflict-resolution'];
  assert.ok(!told.includes(suggest(told)[0].id));
  const everything = questions.map((q) => q.id);
  assert.notEqual(suggest(everything, ['lead-change'])[0].id, 'lead-change');
  assert.equal(findQuestion('from-an-old-version').id, questions[0].id);
});

test('captions light up with the clip, and the mouth closes before, between and after words', () => {
  const question = line('question').line;
  assert.equal(captionWords(question, -1).some((w) => w.said), false);
  assert.equal(captionWords(question, question.end).every((w) => w.said), true);
  assert.equal(mouthAt(question, -1), 'rest');
  assert.equal(mouthAt(question, question.end), 'rest');
  const shapes = new Set();
  for (let t = 0; t < question.end; t += 0.04) shapes.add(mouthAt(question, t));
  assert.ok(shapes.size >= 5, [...shapes].join());
});

test('a clip that is short, cut off or stuck still ends the line', () => {
  const hello = line('welcome').line;
  const short = hello.end - 0.001;
  assert.equal(lineEnded(hello, 1, { duration: short, stalledFor: 0 }), false);
  assert.equal(lineEnded(hello, short, { duration: short, stalledFor: 0 }), true);
  assert.equal(lineEnded(hello, 1, { duration: short, stalledFor: 1600 }), true);
  assert.equal(lineEnded(hello, 1), false);
});

test('every recorded line matches its words, with one time per letter in order', () => {
  for (const [key, text] of Object.entries(spokenLines)) {
    const spoken = line(key);
    assert.equal(spoken.text, text);
    assert.equal(spoken.line.starts.length, [...text].length);
    spoken.line.starts.forEach((t, i) => assert.ok(i === 0 || t >= spoken.line.starts[i - 1]));
  }
  assert.equal(estimateTiming([{ text: 'a b', from: 0, to: 1 }]).end, 1);
});

test('Nia follows her guide: short notes, one question at a time, no empty praise', () => {
  for (const [key, text] of Object.entries(spokenLines)) {
    assert.ok(text.split(' ').length <= 40, key);
    assert.doesNotMatch(text, /great|awesome|good job|thanks for sharing|impactful|\bSTAR\b/i);
    if (key.startsWith('ask-')) assert.ok(text.split('?').length === 2 && text.split(' ').length <= 18, key);
  }
});

test('the sample retry lands where its mark was', () => {
  assert.equal(finalStory(sample, true)[0], sample.retry);
  assert.ok(!finalStory(sample, true).includes(sample.answer[sample.mark.sentence]));
});

const phones = [[375, 667, 20, 0], [390, 844, 47, 34], [430, 932, 59, 34], [360, 780, 24, 24]];
test('her face is never covered, and she stays put through the interview', () => {
  for (const [width, height, top, bottom] of phones) {
    const f = { width, height, top, bottom: Math.max(bottom, 14) };
    const size = niaSize(f);
    const ask = place('ask', null, f);
    for (const [beat, trouble] of [['home'], ['ask'], ['listen'], ['listen', 'mic'], ['think'], ['think', 'unsent'], ['pick'], ['end'], ['job'], ['coach']]) {
      const p = place(beat, trouble ?? null, f, beat === 'coach' ? 200 : 40);
      const chin = p.nia.top + size.height * p.nia.scale * (273 / 450);
      assert.ok(chin <= p.table, `${beat} ${trouble} at ${width}x${height}: chin ${chin}, table ${p.table}`);
      if (['home', 'listen', 'think'].includes(beat)) assert.deepEqual(p.nia, ask.nia);
    }
    const hairTop = ask.nia.top + size.height * (14 / 450);
    assert.ok(hairTop >= f.top + TOP_BAR + captionHeight(f) - 24, `hair under captions at ${width}x${height}`);
    assert.ok(place('home', null, f).table + 22 + 64 <= height - f.bottom, `Start is on screen at ${width}x${height}`);
  }
});

test('the longest note Nia may give still fits above the table', () => {
  for (const [width, height, top, bottom] of phones) {
    const f = { width, height, top, bottom };
    const { size, lines } = besideCaption(f, 200);
    assert.ok(size >= 18);
    assert.ok(top + TOP_BAR + lines * size * 1.16 <= place('coach', null, f, 200).table);
  }
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
test('every text and background pair passes AA at any size', () => {
  const pairs = [['onRoom', 'room'], ['onRoom', 'roomLight'], ['unsaid', 'room'], ['ink', 'table'], ['ink', 'tableEdge'], ['inkSoft', 'table'], ['ink', 'paper'], ['paperSoft', 'paper'], ['onRoom', 'ink']];
  for (const [text, back] of pairs) {
    const ratio = contrast(color[text], color[back]);
    assert.ok(ratio >= 4.5, `${text} on ${back}: ${ratio.toFixed(2)}`);
  }
});
