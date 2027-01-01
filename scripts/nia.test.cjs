const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..', 'components', 'nia');
const cache = new Map();
/** Loads the plain TypeScript modules. Anything native is replaced with a stub. */
function load(name) {
  const file = path.join(root, name);
  if (cache.has(file)) return cache.get(file);
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const module = { exports: {} };
  cache.set(file, module.exports);
  const local = (id) => {
    if (id.endsWith('.json')) return JSON.parse(fs.readFileSync(path.join(root, id), 'utf8'));
    if (id.endsWith('.mp3')) {
      assert.ok(fs.existsSync(path.join(root, id)), `${id} is missing`);
      return 1;
    }
    if (id === './Nia') return { NIA_BOX: { width: 390, height: 450 } };
    return load(`${id.slice(2)}.ts`);
  };
  new Function('module', 'exports', 'require', outputText)(module, module.exports, local);
  cache.set(file, module.exports);
  return module.exports;
}

const { initial, reduce, WEEKLY_GOAL } = load('flow.ts');
const { stories, hello, finalStory } = load('stories.ts');
const { mouthAt, captionWords, estimateTiming, lineEnded } = load('speech.ts');
const { place, niaSize, besideCaption, TOP_BAR, captionHeight } = load('layout.ts');
const { color } = load('theme.ts');
const run = (actions, from = initial) =>
  actions.reduce((s, a) => reduce(s, typeof a === 'string' ? { type: a } : a), from);

const toCoach = ['answer', 'done', 'heard', 'answer', 'done', 'heard'];
const begin = ['start', { type: 'job', value: ' Nurse ' }, 'named', { type: 'pick', story: 0 }];

test('two questions, one retry, then an ending that counts once', () => {
  const coach = run([...begin, ...toCoach]);
  assert.equal(coach.beat, 'coach');
  assert.equal(coach.job, 'Nurse');
  const cleared = run(['retry', 'done', 'heard'], coach);
  assert.equal(cleared.beat, 'cleared');
  const end = run(['next', ...toCoach, 'next'], cleared);
  assert.equal(end.beat, 'end');
  assert.deepEqual(end.kept, [{ story: 0, retried: true }, { story: 1, retried: false }]);
  assert.equal(end.practices, WEEKLY_GOAL);
  assert.equal(run(['next'], end), end);
});

test('one-question sessions stop after one story', () => {
  const s = run(['start', { type: 'job', value: 'Nurse' }, 'named', { type: 'length', value: 1 }, { type: 'pick', story: 2 }, ...toCoach, 'next']);
  assert.equal(s.beat, 'end');
  assert.equal(s.kept.length, 1);
});

test('a job title is required, and only asked for once', () => {
  assert.equal(run(['start', { type: 'job', value: '  ' }, 'named']).beat, 'job');
  assert.equal(run([...begin, 'leave', 'start']).beat, 'pick');
});

test('a blocked microphone or lost connection never skips ahead', () => {
  const listening = run([...begin, 'answer']);
  const blocked = run([{ type: 'trouble', value: 'mic' }, 'done'], listening);
  assert.equal(blocked.beat, 'listen');
  assert.equal(run(['answer'], blocked).trouble, null);
  const offline = run(['done', { type: 'trouble', value: 'offline' }, 'heard'], listening);
  assert.equal(offline.beat, 'think');
  assert.equal(run([{ type: 'trouble', value: null }, 'heard'], offline).beat, 'ask');
});

test('rejecting a note drops it for that question only', () => {
  const s = run([...begin, ...toCoach, 'drop']);
  assert.equal(s.dropped, true);
  assert.equal(run(['next'], s).dropped, false);
});

test('captions light up with the clip, and the mouth closes before, between and after words', () => {
  const { line } = stories[0].question;
  assert.equal(captionWords(line, -1).some((w) => w.said), false);
  assert.equal(captionWords(line, line.end).every((w) => w.said), true);
  assert.deepEqual(captionWords(line, 1).filter((w) => w.said).map((w) => w.text), 'Tell me about a time you got a'.split(' ').slice(0, captionWords(line, 1).filter((w) => w.said).length));
  assert.equal(mouthAt(line, -1), 'rest');
  assert.equal(mouthAt(line, line.end), 'rest');
  const shapes = new Set();
  for (let t = 0; t < line.end; t += 0.04) shapes.add(mouthAt(line, t));
  assert.ok(shapes.size >= 5, [...shapes].join());
  assert.equal(mouthAt(hello.line, 0.75), 'rest');
});

test('a clip that is short, cut off or stuck still ends the line', () => {
  const { line } = hello;
  assert.equal(lineEnded(line, 1, { duration: 3.2508, stalledFor: 0 }), false);
  assert.equal(lineEnded(line, 3.2508, { duration: 3.2508, stalledFor: 0 }), true);
  assert.equal(lineEnded(line, 1, { duration: 3.2508, stalledFor: 1600 }), true);
  assert.equal(lineEnded(line, 1), false);
  assert.equal(lineEnded(line, line.end), true);
});

test('every voiced line has one time per letter, in order', () => {
  const spoken = [hello, ...stories.flatMap((s) => [s.question, ...s.followUp, s.note, s.cleared])];
  for (const { text, line } of spoken) {
    if (!line) continue;
    assert.equal(line.text, text);
    assert.equal(line.starts.length, [...text].length);
    line.starts.forEach((t, i) => assert.ok(i === 0 || t >= line.starts[i - 1]));
  }
  assert.equal(estimateTiming([{ text: 'a b', from: 0, to: 1 }]).end, 1);
});

test('Nia follows her guide: note length, one question per follow-up, no empty praise', () => {
  for (const s of stories) {
    assert.ok(s.note.text.split(' ').length <= 40);
    assert.equal(s.followUp[s.followUp.length - 1].text.split('?').length, 2);
    const all = [s.question, ...s.followUp, s.note, s.cleared].map((l) => l.text).join(' ');
    assert.doesNotMatch(all, /great|awesome|thanks for sharing|impactful|\bSTAR\b/i);
  }
});

test('quotes in a note are the candidate’s exact words', () => {
  for (const s of stories) {
    const quote = s.note.text.match(/“(.+?)”/)?.[1].replace(/[.,]$/, '');
    if (quote) assert.ok(s.answer[s.mark.sentence].toLowerCase().includes(quote.toLowerCase()), quote);
  }
});

test('a retry lands where the mark was', () => {
  const [move, missing, unclear] = stories;
  assert.equal(finalStory(move, true)[0], move.retry);
  assert.ok(!finalStory(move, true).includes(move.answer[move.mark.sentence]));
  assert.equal(finalStory(missing, true).at(-1), missing.retry);
  assert.equal(finalStory(unclear, true)[unclear.mark.sentence], unclear.retry);
  assert.deepEqual(finalStory(move, false), move.answer);
});

const phones = [[375, 667, 20, 0], [390, 844, 47, 34], [430, 932, 59, 34], [360, 780, 24, 24]];
test('her face is never covered, and she stays put through the interview', () => {
  for (const [width, height, top, bottom] of phones) {
    const f = { width, height, top, bottom: Math.max(bottom, 14) };
    const size = niaSize(f);
    const ask = place('ask', null, f);
    for (const [beat, trouble] of [['home', null], ['ask', null], ['listen', null], ['listen', 'mic'], ['think', null], ['think', 'offline'], ['pick', null], ['end', null], ['job', null], ['coach', null]]) {
      const p = place(beat, trouble, f, beat === 'coach' ? 200 : 40);
      const chin = p.nia.top + size.height * p.nia.scale * (273 / 450);
      assert.ok(chin <= p.table, `${beat} ${trouble} at ${width}x${height}: chin ${chin}, table ${p.table}`);
      if (['home', 'listen', 'think'].includes(beat)) assert.deepEqual(p.nia, ask.nia);
    }
    const hairTop = ask.nia.top + size.height * (14 / 450);
    assert.ok(hairTop >= f.top + TOP_BAR + captionHeight(f) - 24, `hair under captions at ${width}x${height}`);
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
