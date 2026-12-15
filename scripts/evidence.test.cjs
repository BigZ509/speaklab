/* global __dirname */
// Run with: node --test scripts/evidence.test.cjs
// SL-18 evidence: model (both sources), seek rules, the seek controller against a
// fake player, and the rendered panel (taps call seek with exact targets;
// untimed or unplayable events are non-interactive). On-device playback is
// verified separately with a screen recording of /sl-18-preview.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEvidenceStack } = require('./lib/evidence-stack.cjs');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));

function load(file, dependencies = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    require: name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency in ${file}: ${name}`);
    },
    Promise,
  });
  return exports;
}

const jsx = (type, props) => ({ type, props: props || {} });
const native = {
  Platform: { select: values => values.ios },
  View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: value => value, hairlineWidth: 1 },
};
const evidence = loadEvidenceStack(load, { native, jsxRuntime: { jsx, jsxs: jsx, Fragment: 'Fragment' } });
const { model, playback, format, panel } = evidence;

const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const fixture = name => readJson(`contracts/speech-timeline/v1/fixtures/${name}`);
const plain = value => JSON.parse(JSON.stringify(value));

function materialize(tree) {
  if (Array.isArray(tree)) return tree.map(materialize);
  if (!tree || typeof tree !== 'object') return tree;
  if (typeof tree.type === 'function') return materialize(tree.type(tree.props || {}));
  return { ...tree, props: { ...tree.props, children: materialize(tree.props?.children) } };
}
function nodes(tree, type) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, type));
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)];
}
function textContent(tree) {
  if (tree === null || tree === undefined || typeof tree === 'boolean') return '';
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(textContent).join('');
  return typeof tree === 'object' ? textContent(tree.props?.children) : '';
}

const READY = durationMs => ({ status: 'ready', durationMs });
function playbackView(status, overrides = {}) {
  const seeks = [];
  return {
    seeks,
    view: { status, positionMs: null, playing: false, selectedId: null, onSeek: (id, seconds) => seeks.push([id, seconds]), ...overrides },
  };
}
const renderPanel = (evidenceModel, view) => materialize(jsx(panel.EvidencePanel, { model: evidenceModel, playback: view }));
const cards = tree => nodes(tree, 'View').filter(n => n.props.accessible && n.props.accessibilityLabel)
  .concat(nodes(tree, 'Pressable').filter(n => n.props.accessibilityHint));

// ---------------------------------------------------------------------------
// Model

test('timeline evidence is chronological, maps types, and names the detector, not the ASR model', () => {
  const m = plain(model.evidenceFromTimeline(fixture('typical.json')));
  assert.equal(m.status, 'ready');
  assert.equal(m.durationMs, 3000);
  assert.deepEqual(m.items.map(i => [i.id, i.kind, i.timing.startMs]), [['e1', 'filler', 200], ['e3', 'pause', 500], ['e2', 'repetition', 900]]);
  assert.equal(m.items[0].producer.producerId, 'events-1');
  assert.deepEqual(m.items[0].wordIndexes, [0]);
  assert.equal(m.items[1].basis, 'derived-rule');
});

test('restarts and discourse markers are left out; unknown timing stays, sorted last', () => {
  const m = plain(model.evidenceFromTimeline(fixture('unknown-timing.json')));
  assert.deepEqual(m.items.map(i => [i.text, i.timing.timeStatus]), [['like', 'known'], ['um', 'unknown']]);
});

test('an invalid timeline is withheld as a whole', () => {
  const m = plain(model.evidenceFromTimeline(fixture('invalid/dangling-word-reference.json')));
  assert.equal(m.status, 'invalid');
  assert.match(m.reason, /unknown word "w99"/);
});

test('v1 results become rule-based candidates in ms; zero confidence is kept distinct from none', () => {
  const fixtures = load('components/practice/analysis-result-fixtures.ts');
  const m = plain(model.evidenceFromAnalysisResult(fixtures.successfulAnalysisFixture));
  assert.deepEqual(m.items.map(i => [i.text, i.candidate, i.timing.startMs, i.timing.endMs, i.wordIndexes]),
    [['um', true, 0, 200, [0]], ['i mean', true, 300, 700, [1, 2]]]);
  assert.equal(m.durationMs, null);

  const withPauses = { ...fixtures.successfulAnalysisFixture, pauses: { status: 'available', values: [{ start: 1.3, end: 1.4, confidence: 0 }] } };
  const pause = plain(model.evidenceFromAnalysisResult(withPauses)).items.find(i => i.kind === 'pause');
  assert.deepEqual([pause.confidence, pause.basis, format.confidenceLabel(pause.confidence), format.confidenceLabel(null)],
    [0, 'unknown', 'Confidence 0%', 'Confidence not provided']);
  assert.equal(plain(model.evidenceFromAnalysisResult(fixtures.malformedAnalysisFixture)).status, 'invalid');
  assert.deepEqual(plain(model.evidenceFromAnalysisResult(fixtures.emptyAnalysisFixture)).items, []);
});

// ---------------------------------------------------------------------------
// Seek rules

const item = (startMs, endMs) => ({ timing: startMs === null ? { timeStatus: 'unknown', startMs: null, endMs: null } : { timeStatus: 'known', startMs, endMs } });

test('seek targets use a 300 ms lead-in, clamped at zero', () => {
  assert.equal(playback.SEEK_LEAD_IN_MS, 300);
  assert.deepEqual(plain(playback.resolveSeekAction(item(900, 1000), READY(3000))), { enabled: true, targetSeconds: 0.6, audioEndsEarly: false });
  assert.deepEqual(plain(playback.resolveSeekAction(item(200, 450), READY(3000))), { enabled: true, targetSeconds: 0, audioEndsEarly: false });
});

test('every unplayable case has its own reason', () => {
  const reason = (it, status) => plain(playback.resolveSeekAction(it, status)).reason;
  const timed = item(500, 800);
  assert.equal(reason(item(null), READY(3000)), 'timing-unknown');
  assert.equal(reason(timed, { status: 'unavailable', reason: 'expired' }), 'audio-expired');
  assert.equal(reason(timed, { status: 'unavailable', reason: 'not-saved' }), 'audio-not-saved');
  assert.equal(reason(timed, { status: 'unavailable', reason: 'none' }), 'no-audio');
  assert.equal(reason(timed, { status: 'loading' }), 'loading');
  assert.equal(reason(timed, { status: 'failed', reason: 'load-failed' }), 'playback-failed');
  assert.equal(reason(timed, { status: 'failed', reason: 'seek-failed' }), 'seek-unsupported');
  assert.equal(reason(item(3000, 3100), READY(3000)), 'beyond-audio');
});

test('an event that outlasts the audio stays playable but is flagged; an unknown length allows seeking', () => {
  assert.equal(plain(playback.resolveSeekAction(item(2900, 3100), READY(3000))).audioEndsEarly, true);
  assert.equal(plain(playback.resolveSeekAction(item(2900, 3100), READY(null))).enabled, true);
});

test('playback status: audio availability, then failures, then loading, then ready', () => {
  const snap = (over = {}) => ({ isLoaded: true, durationSeconds: 2.5, error: null, ...over });
  const derive = (...args) => plain(playback.derivePlaybackStatus(...args));
  assert.deepEqual(derive('expired', snap(), false), { status: 'unavailable', reason: 'expired' });
  assert.deepEqual(derive('available', snap(), true), { status: 'failed', reason: 'seek-failed' });
  assert.deepEqual(derive('available', snap({ error: 'NotAllowedError' }), false), { status: 'failed', reason: 'load-failed' });
  assert.deepEqual(derive('available', null, false), { status: 'loading' }, 'stale or missing status counts as loading');
  assert.deepEqual(derive('available', snap({ isLoaded: false }), false), { status: 'loading' });
  assert.deepEqual(derive('available', snap(), false), { status: 'ready', durationMs: 2500 });
  assert.deepEqual(derive('available', snap({ durationSeconds: Infinity }), false), { status: 'ready', durationMs: null });
});

test('the playhead activates items over half-open spans', () => {
  const items = [{ id: 'a', ...item(200, 450) }, { id: 'b', ...item(450, 600) }, { id: 'c', ...item(null) }];
  assert.deepEqual([...playback.activeItemIds(items, 449)], ['a']);
  assert.deepEqual([...playback.activeItemIds(items, 450)], ['b']);
  assert.deepEqual([...playback.activeItemIds(items, null)], []);
});

// ---------------------------------------------------------------------------
// Seek controller against a fake player

function fakePlayer({ failSeek = false } = {}) {
  const calls = [];
  const pending = [];
  return {
    calls,
    pending,
    seekTo(...args) {
      calls.push(['seekTo', ...args]);
      return new Promise((resolve, reject) => pending.push(() => (failSeek ? reject(new Error('unsupported')) : resolve())));
    },
    play() { calls.push(['play']); },
    pause() { calls.push(['pause']); },
    settle() { pending.splice(0).forEach(done => done()); },
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('seek prepares audio, seeks with zero tolerance, then plays', async () => {
  const order = [];
  const controller = playback.createSeekController({ prepareAudio: async () => order.push('prepare') });
  const player = fakePlayer();
  const outcome = controller.seek(player, 0.6);
  await flush();
  player.settle();
  assert.equal(await outcome, 'played');
  assert.deepEqual(order, ['prepare']);
  assert.deepEqual(player.calls, [['seekTo', 0.6, 0, 0], ['play']]);
});

test('rapid taps: only the latest seek starts playback', async () => {
  const controller = playback.createSeekController({ prepareAudio: async () => {} });
  const player = fakePlayer();
  const first = controller.seek(player, 0.2);
  const second = controller.seek(player, 0.6);
  await flush();
  player.settle();
  assert.deepEqual([await first, await second], ['superseded', 'played']);
  assert.deepEqual(player.calls.filter(([name]) => name === 'play').length, 1);
});

test('a new recording or a pause cancels a seek still in flight', async () => {
  const controller = playback.createSeekController({ prepareAudio: async () => {} });
  const player = fakePlayer();
  const replaced = controller.seek(player, 0.5);
  await flush();
  controller.invalidate();
  player.settle();
  assert.equal(await replaced, 'superseded');

  const paused = controller.seek(player, 0.5);
  await flush();
  controller.pause(player);
  player.settle();
  assert.equal(await paused, 'superseded');
  assert.equal(player.calls.some(([name]) => name === 'play'), false);
});

test('a rejected seek reports failure and never plays', async () => {
  const controller = playback.createSeekController({ prepareAudio: async () => {} });
  const player = fakePlayer({ failSeek: true });
  const outcome = controller.seek(player, 0.5);
  await flush();
  player.settle();
  assert.equal(await outcome, 'failed');
  assert.equal(player.calls.some(([name]) => name === 'play'), false);
});

// ---------------------------------------------------------------------------
// Rendered panel

for (const [name, durationMs, expected] of [
  ['typical.json', 3000, [['e1', 0], ['e3', 0.2], ['e2', 0.6]]],
  ['vad-conflict.json', 2000, [['e1', 0.5]]],
]) {
  test(`${name}: tapping each event card seeks to its exact target`, () => {
    const { seeks, view } = playbackView(READY(durationMs));
    const tree = renderPanel(model.evidenceFromTimeline(fixture(name)), view);
    const buttons = nodes(tree, 'Pressable');
    assert.equal(buttons.length, expected.length);
    buttons.forEach(b => b.props.onPress());
    assert.deepEqual(seeks, expected);
    for (const b of buttons) {
      assert.equal(b.props.accessibilityRole, 'button');
      assert.match(b.props.accessibilityHint, /Plays the recording from just before this moment/);
    }
  });
}

test('the conflict event explains its timing uncertainty', () => {
  const { view } = playbackView(READY(2000));
  const [card] = nodes(renderPanel(model.evidenceFromTimeline(fixture('vad-conflict.json')), view), 'Pressable');
  assert.match(card.props.accessibilityLabel, /^Filled pause\. “Um\.”\. 0\.80–1\.00 s\. Model prediction\. Timing uncertain/);
});

test('a missing timestamp is a safe non-clickable fallback while timed events stay playable', () => {
  const { seeks, view } = playbackView(READY(2000));
  const tree = renderPanel(model.evidenceFromTimeline(fixture('unknown-timing.json')), view);
  const buttons = nodes(tree, 'Pressable');
  assert.deepEqual(buttons.map(b => b.props.accessibilityLabel.split('.')[0]), ['Contextual filler']);
  const untimed = nodes(tree, 'View').find(n => n.props.accessible && /“um”/.test(n.props.accessibilityLabel ?? ''));
  assert.ok(untimed, 'untimed event is still announced');
  assert.equal(untimed.props.onPress, undefined);
  assert.match(untimed.props.accessibilityLabel, /Timing unavailable — this event can be read but not played/);
  buttons[0].props.onPress();
  assert.deepEqual(seeks, [['e3', 0.6]]);
});

test('expired audio keeps every event readable with its time, and nothing is playable', () => {
  const { view } = playbackView({ status: 'unavailable', reason: 'expired' });
  const tree = renderPanel(model.evidenceFromTimeline(fixture('typical.json')), view);
  assert.equal(nodes(tree, 'Pressable').length, 0);
  assert.match(textContent(tree), /0\.20–0\.45 s/);
  assert.equal(textContent(tree).match(/Audio expired on this device/g).length, 3);
});

test('panel states: invalid, no events, untimed only, loading, failure with retry, playing with pause', () => {
  const { view } = playbackView(READY(3000));
  assert.match(textContent(renderPanel({ status: 'invalid', reason: 'x' }, view)), /Evidence couldn’t be displayed/);
  assert.match(textContent(renderPanel({ status: 'ready', items: [], durationMs: 3000 }, view)), /No filler, repetition or pause events/);

  const untimed = plain(model.evidenceFromTimeline(fixture('unknown-timing.json')));
  untimed.items = untimed.items.filter(i => i.timing.timeStatus === 'unknown');
  assert.match(textContent(renderPanel(untimed, view)), /None of these events have timestamps/);

  const typical = model.evidenceFromTimeline(fixture('typical.json'));
  assert.match(textContent(renderPanel(typical, playbackView({ status: 'loading' }).view)), /Loading audio…/);

  let retried = 0;
  const failed = renderPanel(typical, playbackView({ status: 'failed', reason: 'seek-failed' }, { onRetry: () => retried++ }).view);
  assert.match(textContent(failed), /Jumping to a moment isn’t supported here/);
  nodes(failed, 'Pressable').find(p => textContent(p) === 'Try again').props.onPress();
  assert.equal(retried, 1);

  let paused = 0;
  const playing = renderPanel(typical, playbackView(READY(3000), { playing: true, positionMs: 950, selectedId: 'e2', onPause: () => paused++ }).view);
  nodes(playing, 'Pressable').find(p => textContent(p) === 'Pause').props.onPress();
  assert.equal(paused, 1);
  const repetition = nodes(playing, 'Pressable').find(p => /^Repetition/.test(p.props.accessibilityLabel ?? ''));
  assert.match(textContent(repetition), /▶ Playing/);
  assert.deepEqual(plain(repetition.props.accessibilityState), { selected: true });
});

test('the timeline overview is hidden from screen readers and the panel generates no interpretation', () => {
  const { view } = playbackView(READY(3000));
  const tree = renderPanel(model.evidenceFromTimeline(fixture('typical.json')), view);
  const overview = nodes(tree, 'View').find(n => n.props.accessibilityElementsHidden);
  assert.equal(overview.props.importantForAccessibility, 'no-hide-descendants');
  assert.match(textContent(tree), /not a coaching assessment — no interpretation was generated/);
  assert.doesNotMatch(textContent(tree), /\bAI\b|Observed/);
});

test('time ranges show two decimals so short events stay distinguishable', () => {
  assert.equal(format.formatTimeRange({ timeStatus: 'known', startMs: 900, endMs: 1000 }), '0.90–1.00 s');
  assert.equal(format.formatTimeRange({ timeStatus: 'unknown', startMs: null, endMs: null }), 'Timing unavailable');
});

// ---------------------------------------------------------------------------
// Preview fixtures and synthetic audio

test('every preview state builds; the demo audio matches its generator and fixture length', () => {
  const previews = load('components/practice/evidence/evidence-preview-fixtures.ts', {
    '@/contracts/speech-timeline/v1/fixtures/invalid/dangling-word-reference.json': fixture('invalid/dangling-word-reference.json'),
    '@/contracts/speech-timeline/v1/fixtures/typical.json': fixture('typical.json'),
    '@/contracts/speech-timeline/v1/fixtures/unknown-timing.json': fixture('unknown-timing.json'),
    '@/contracts/speech-timeline/v1/fixtures/vad-conflict.json': fixture('vad-conflict.json'),
    './evidence-model': model,
  });
  const statuses = Object.fromEntries(previews.EVIDENCE_PREVIEW_STATES.map(s => [s, previews.evidencePreview(s).model.status]));
  assert.deepEqual(statuses, { typical: 'ready', 'vad-conflict': 'ready', 'unknown-timing': 'ready', 'expired-audio': 'ready', invalid: 'invalid' });

  const { demoAudio, SAMPLE_RATE } = require('./generate-evidence-demo-audio.cjs');
  for (const { file, bytes } of demoAudio()) {
    assert.ok(fs.readFileSync(path.join(root, file)).equals(bytes), `${file} is stale; run node scripts/generate-evidence-demo-audio.cjs`);
    const name = file.match(/evidence-demo-(.+)\.wav$/)[1];
    const durationMs = ((bytes.length - 44) / 2 / SAMPLE_RATE) * 1000;
    assert.equal(durationMs, fixture(`${name}.json`).recording.durationMs);
  }
});
