/* global __dirname */
// Run with: node --test scripts/session-history.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));

function load(file, dependencies = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    require: name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency in ${file}: ${name}`);
    },
    Map, Date, Math, Error, Promise, JSON, Number, Array, Object, String,
  });
  return exports;
}

const history = load('components/practice/session-history.ts');

// ---------------------------------------------------------------------------
// Builders

function makeAnalysis({
  status = 'success',
  words = ['we', 'shipped', 'um', 'it'],
  fillers = ['um'],
  model = null,
  paceWpm = null,
  errorMessage,
} = {}) {
  return {
    schemaVersion: 1,
    status,
    source: { provider: model ? 'openai' : null, model, modelVersion: null },
    transcript: {
      text: words.join(' '),
      words: words.map((word, idx) => ({ word, start: idx, end: idx + 0.5 })),
    },
    fillerEvents: fillers.map((phrase, idx) => ({
      phrase,
      startWordIndex: idx,
      endWordIndex: idx,
      start: idx,
      end: idx + 0.5,
    })),
    pace: paceWpm === null
      ? { status: 'unavailable', reason: 'Not provided by the current API.' }
      : { status: 'available', values: [].concat(paceWpm).map((wpm, i) => ({ start: i * 10, end: i * 10 + 10, wordsPerMinute: wpm })) },
    pauses: { status: 'unavailable', reason: 'Not provided by the current API.' },
    ...(errorMessage ? { errorMessage } : {}),
  };
}

function makeSession({ id, questionId = 'complex-idea', questionText, recordedAt, durationSeconds = 20, analysis }) {
  return {
    id,
    questionId,
    questionText: questionText ?? `Question ${questionId}`,
    recordedAt,
    durationSeconds,
    audioUri: null,
    analysis: analysis ?? makeAnalysis(),
  };
}

function makeSaveInput({ id, recordedAt = '2026-12-15T10:00:00Z', questionId = 'complex-idea' }) {
  return {
    id,
    questionId,
    questionText: 'Q1',
    recordedAt,
    durationSeconds: 10,
    sourceAudioUri: `cache://${id}.m4a`,
    analysis: makeAnalysis(),
  };
}

const row = (comparison, key) => comparison.rows.find(r => r.key === key);

// ---------------------------------------------------------------------------
// Pure metrics and comparison

test('compareAttempts with no baseline shows raw values and no deltas', () => {
  const current = makeSession({ id: 's1', recordedAt: '2026-12-15T10:00:00Z', durationSeconds: 24 });
  const comparison = history.compareAttempts(current, null);

  assert.equal(comparison.baseline, null);
  assert.equal(comparison.measuredDifferently, false);
  for (const r of comparison.rows) {
    assert.equal(r.previous.status, 'unavailable');
    assert.equal(r.delta, null, `${r.key} has no delta without a baseline`);
  }
  assert.equal(row(comparison, 'fillerCount').current.value, 1);
});

test('compareAttempts computes positive, negative and zero deltas', () => {
  const prev = makeSession({ id: 'p', recordedAt: '2026-12-15T10:00:00Z', durationSeconds: 20, analysis: makeAnalysis({ fillers: ['um'] }) });
  const cur = makeSession({
    id: 'c',
    recordedAt: '2026-12-15T11:00:00Z',
    durationSeconds: 25.5,
    analysis: makeAnalysis({ words: ['we', 'shipped', 'um', 'uh', 'it', 'today'], fillers: ['um', 'uh'] }),
  });
  const comparison = history.compareAttempts(cur, prev);

  assert.equal(row(comparison, 'fillerCount').delta, 1);
  assert.equal(row(comparison, 'wordCount').delta, 2);
  assert.equal(row(comparison, 'durationSeconds').delta, 5.5);
  assert.equal(row(comparison, 'fillersPer100Words').delta, 8.3); // 33.3 - 25
  const same = history.compareAttempts(prev, prev).rows;
  assert.equal(row({ rows: same }, 'wordsPerMinute').delta, null, 'pace is unavailable on both sides');
  assert.equal(same.filter(r => r.key !== 'wordsPerMinute').every(r => r.delta === 0), true);
});

test('compareAttempts leaves delta empty when one side is unavailable and flags different models', () => {
  const prev = makeSession({
    id: 's1',
    recordedAt: '2026-12-15T10:00:00Z',
    analysis: makeAnalysis({ model: 'whisper-1', paceWpm: 120, fillers: ['um', 'uh'] }),
  });
  const cur = makeSession({
    id: 's2',
    recordedAt: '2026-12-15T11:00:00Z',
    analysis: makeAnalysis({ model: 'gpt-4o-transcribe', paceWpm: null, fillers: ['um'] }),
  });
  const comparison = history.compareAttempts(cur, prev);

  assert.equal(comparison.measuredDifferently, true);
  assert.equal(row(comparison, 'fillerCount').delta, -1);
  const pace = row(comparison, 'wordsPerMinute');
  assert.equal(pace.previous.status, 'available');
  assert.equal(pace.current.status, 'unavailable');
  assert.equal(pace.delta, null);
});

test('extractMetrics computes fillers per 100 words and averages pace windows', () => {
  const metrics = history.extractMetrics({
    durationSeconds: 30,
    analysis: makeAnalysis({ words: ['a', 'b', 'c', 'um', 'd', 'e', 'f', 'g'], fillers: ['um'], paceWpm: [100, 131] }),
  });
  assert.equal(metrics.fillersPer100Words.value, 12.5);
  assert.equal(metrics.wordsPerMinute.value, 115.5);
});

test('extractMetrics: empty attempts have zero words and no rate', () => {
  const empty = history.extractMetrics({
    durationSeconds: 5,
    analysis: makeAnalysis({ status: 'empty', words: [], fillers: [] }),
  });
  assert.equal(empty.wordCount.value, 0);
  assert.equal(empty.fillerCount.value, 0);
  assert.equal(empty.fillersPer100Words.status, 'unavailable');
  assert.equal(empty.wordsPerMinute.status, 'unavailable');
  assert.equal(empty.durationSeconds.value, 5);
});

test('extractMetrics: failed analysis hides speech metrics but keeps the recorded duration', () => {
  const failed = history.extractMetrics({
    durationSeconds: 12,
    analysis: makeAnalysis({ status: 'error', words: [], fillers: [], errorMessage: 'Network error' }),
  });
  assert.equal(failed.wordCount.status, 'unavailable');
  assert.equal(failed.wordCount.reason, 'Network error');
  assert.equal(failed.fillerCount.status, 'unavailable');
  assert.equal(failed.durationSeconds.value, 12);
});

test('selectBaseline picks the latest strictly earlier successful attempt at the same question', () => {
  const s1 = makeSession({ id: 's1', recordedAt: '2026-12-15T09:00:00Z' });
  const s2Error = makeSession({
    id: 's2',
    recordedAt: '2026-12-15T09:30:00Z',
    analysis: makeAnalysis({ status: 'error', words: [], fillers: [] }),
  });
  const s3 = makeSession({ id: 's3', recordedAt: '2026-12-15T10:00:00Z' });
  const s4Latest = makeSession({ id: 's4', recordedAt: '2026-12-15T11:00:00Z' });
  const otherQ = makeSession({ id: 's5', questionId: 'ownership-mistake', recordedAt: '2026-12-15T09:45:00Z' });

  assert.equal(history.selectBaseline(s3, [s4Latest, s3, s2Error, s1, otherQ])?.id, 's1');
  assert.equal(history.selectBaseline(s1, [s4Latest, s3, s2Error, s1]), null);
});

test('selectBaseline ignores an attempt recorded at the same instant', () => {
  const a = makeSession({ id: 'a', recordedAt: '2026-12-15T10:00:00Z' });
  const b = makeSession({ id: 'b', recordedAt: '2026-12-15T10:00:00Z' });
  assert.equal(history.selectBaseline(a, [a, b]), null);
});

test('groupSessionsByQuestion orders known questions first, newest attempt first, unknown questions last', () => {
  const groups = history.groupSessionsByQuestion(
    [
      makeSession({ id: 'old-a', questionId: 'a', recordedAt: '2026-12-01T10:00:00Z' }),
      makeSession({ id: 'x', questionId: 'unlisted', recordedAt: '2026-12-20T10:00:00Z' }),
      makeSession({ id: 'b1', questionId: 'b', recordedAt: '2026-12-05T10:00:00Z' }),
      makeSession({ id: 'new-a', questionId: 'a', recordedAt: '2026-12-10T10:00:00Z' }),
    ],
    ['b', 'a'],
  );
  // Spread into this realm's arrays: the module runs in a separate vm context.
  assert.deepEqual([...groups.map(g => g.questionId)], ['b', 'a', 'unlisted']);
  assert.deepEqual([...groups[1].sessions.map(s => s.id)], ['new-a', 'old-a']);
});

test('formatting helpers sign deltas and summarise sessions without inventing values', () => {
  assert.equal(history.formatSignedDelta(2.5, 's'), '+2.5 s');
  assert.equal(history.formatSignedDelta(-1), '-1');
  assert.equal(history.formatSignedDelta(0), '0');
  assert.equal(history.formatSignedDelta(null), '—');
  assert.equal(history.formatMetricValue({ status: 'available', value: 3 }, 'wpm'), '3 wpm');
  assert.equal(history.formatMetricValue({ status: 'unavailable', reason: 'x' }, 'wpm'), 'n/a');

  assert.equal(history.formatSessionSummary(makeSession({ id: 's', recordedAt: '2026-12-15T10:00:00Z', durationSeconds: 18 })), '4 words · 1 filler · 18 s');
  assert.equal(
    history.formatSessionSummary({ durationSeconds: null, analysis: makeAnalysis({ status: 'error', words: [], fillers: [] }) }),
    'No metrics available',
  );
});

// ---------------------------------------------------------------------------
// Local store

function makeFakeEnv() {
  const kv = new Map();
  const files = new Map();
  return {
    kv,
    files,
    storage: {
      async getItem(k) { return kv.has(k) ? kv.get(k) : null; },
      async setItem(k, v) { kv.set(k, v); },
      async removeItem(k) { kv.delete(k); },
    },
    audioStore: {
      async saveAudio(src, id) {
        const dst = `doc://audio/${id}.m4a`;
        files.set(dst, src);
        return dst;
      },
      async checkAudio(uri) {
        if (!uri) return { status: 'unavailable', reason: 'not-saved' };
        return files.has(uri) ? { status: 'available', uri } : { status: 'unavailable', reason: 'expired' };
      },
      async deleteAudio(uri) {
        if (uri) files.delete(uri);
      },
    },
  };
}

const { isAnalysisResult } = load('components/practice/analysis-result.ts');
const store = load('components/practice/session-history-store.ts');

function makeStore(env, userId = 'uid-a', options = {}) {
  return store.createLocalSessionHistorySource({
    userId,
    storage: env.storage,
    audioStore: env.audioStore,
    isAnalysisResult,
    ...options,
  });
}

async function savedIds(source) {
  return (await source.loadAll()).entries.filter(store.isValidEntry).map(e => e.session.id);
}

test('store keeps each user’s history separate', async () => {
  const env = makeFakeEnv();
  await makeStore(env, 'uid-a').save(makeSaveInput({ id: 'a1' }));
  assert.deepEqual(await savedIds(makeStore(env, 'uid-a')), ['a1']);
  assert.deepEqual(await savedIds(makeStore(env, 'uid-b')), []);
});

test('store saving the same session id twice keeps one entry', async () => {
  const env = makeFakeEnv();
  const source = makeStore(env);
  await source.save(makeSaveInput({ id: 'a1' }));
  await source.save(makeSaveInput({ id: 'a1' }));
  assert.deepEqual(await savedIds(source), ['a1']);
});

test('store evicts the oldest session past the cap and deletes its audio', async () => {
  const env = makeFakeEnv();
  const source = makeStore(env, 'uid-a', { maxSessions: 2 });
  for (const id of ['a1', 'a2', 'a3']) await source.save(makeSaveInput({ id }));
  assert.deepEqual(await savedIds(source), ['a3', 'a2']);
  assert.equal(env.files.has('doc://audio/a1.m4a'), false);
  assert.equal(env.files.has('doc://audio/a2.m4a'), true);
});

test('store reports expired audio but keeps the session record', async () => {
  const env = makeFakeEnv();
  const source = makeStore(env);
  await source.save(makeSaveInput({ id: 'a1' }));
  env.files.delete('doc://audio/a1.m4a');
  const [entry] = (await source.loadAll()).entries;
  assert.equal(entry.session.id, 'a1');
  assert.deepEqual(entry.audio, { status: 'unavailable', reason: 'expired' });
});

test('store delete removes the record and its audio, and reports already-deleted ids', async () => {
  const env = makeFakeEnv();
  const source = makeStore(env);
  await source.save(makeSaveInput({ id: 'a1' }));
  await source.save(makeSaveInput({ id: 'a2' }));
  assert.equal(await source.remove('a2'), true);
  assert.equal(env.files.has('doc://audio/a2.m4a'), false);
  assert.deepEqual(await savedIds(source), ['a1']);
  assert.equal(await source.remove('a2'), false);
});

test('store surfaces individually corrupt entries without failing the whole load', async () => {
  const env = makeFakeEnv();
  env.kv.set(store.historyStorageKey('uid-a'), JSON.stringify({ version: 1, sessions: [{ id: 'bad', analysis: {} }] }));
  const { entries } = await makeStore(env).loadAll();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, 'corrupt');
  assert.equal(entries[0].id, 'bad');
});

test('store refuses to overwrite history it cannot read, and clearAll recovers', async () => {
  const env = makeFakeEnv();
  const key = store.historyStorageKey('uid-a');
  const source = makeStore(env);

  for (const unreadable of ['{not-json', JSON.stringify({ version: 2, sessions: [{ id: 'future', audioUri: 'doc://audio/future.m4a' }] })]) {
    env.kv.set(key, unreadable);
    await assert.rejects(() => source.loadAll(), store.SessionHistoryReadError);
    await assert.rejects(() => source.save(makeSaveInput({ id: 'new' })), store.SessionHistoryReadError);
    assert.equal(env.kv.get(key), unreadable, 'unreadable history is left untouched');
  }

  env.files.set('doc://audio/future.m4a', 'cache://future.m4a');
  await source.clearAll();
  assert.equal(env.kv.has(key), false);
  assert.equal(env.files.has('doc://audio/future.m4a'), false);
  await source.save(makeSaveInput({ id: 'new' }));
  assert.deepEqual(await savedIds(source), ['new']);
});

test('historyErrorMessage only exposes messages from known history errors', () => {
  assert.equal(store.historyErrorMessage(new store.SessionHistoryReadError('Saved history format is unsupported.')), 'Saved history format is unsupported.');
  assert.equal(store.historyErrorMessage(new Error('ENOSPC internal detail')), 'Could not load saved interview history.');
});

// ---------------------------------------------------------------------------
// Shared views (rendered by both the real screens and the dev preview)

const jsx = (type, props) => ({ type, props: props || {} });
const native = {
  Platform: { select: values => values.ios },
  View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: value => value, hairlineWidth: 1 },
};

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
const button = (tree, label) => nodes(tree, 'Pressable').find(p => textContent(p) === label);

function loadViews() {
  const base = {
    'react-native': native,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './session-history': history,
    './questions': load('components/practice/questions.ts'),
  };
  base['./tokens'] = load('components/practice/tokens.ts', base);
  const deps = {
    ...base,
    './attempt-comparison-table': load('components/practice/attempt-comparison-table.tsx', base),
    './analysis-result-view': { AnalysisResultView: props => jsx('AnalysisResultView', props) },
  };
  const views = {
    './history-list-view': load('components/practice/history-list-view.tsx', deps),
    './session-detail-view': load('components/practice/session-detail-view.tsx', deps),
  };
  const fixtures = load('components/practice/session-history-fixtures.ts', {
    ...deps,
    ...views,
    './analysis-result-fixtures': load('components/practice/analysis-result-fixtures.ts'),
  });
  return {
    fixtures,
    render(preview) {
      const View = preview.screen === 'list'
        ? views['./history-list-view'].HistoryListView
        : views['./session-detail-view'].SessionDetailView;
      return materialize(jsx(View, { state: preview.state }));
    },
  };
}

test('preview covers every SL-14 state with the production views', () => {
  const { fixtures, render } = loadViews();
  const expected = {
    'list-saved': /Tell me about a time.*fillers.*Describe a disagreement.*No speech detected/s,
    'list-empty': /No saved sessions yet/,
    'list-failed': /Could not load saved interview history\.Retry/,
    'list-unreadable': /not valid JSON.*Clear saved history/s,
    'detail-saved': /Play recording.*ATTEMPT COMPARISON.*Compared against prior attempt.*Repeat this question.*Delete session/s,
    'detail-expired': /Audio expired on device/,
    'detail-failed': /Couldn’t load this session.*Retry/s,
    'detail-not-found': /Session not found.*Back to history/s,
  };
  assert.deepEqual([...fixtures.SL14_PREVIEW_STATES].sort(), Object.keys(expected).sort());
  for (const [state, pattern] of Object.entries(expected)) {
    assert.match(textContent(render(fixtures.sl14PreviewState(state))), pattern, state);
  }
});

test('history list only offers clearing when the saved data is unreadable', () => {
  const { fixtures, render } = loadViews();
  assert.equal(button(render(fixtures.sl14PreviewState('list-failed')), 'Clear saved history'), undefined);
  assert.ok(button(render(fixtures.sl14PreviewState('list-unreadable')), 'Clear saved history'));
});

test('history list opens the tapped session and labels empty answers neutrally', () => {
  const { fixtures, render } = loadViews();
  const opened = [];
  const preview = fixtures.sl14PreviewState('list-saved');
  preview.state.onOpenSession = id => opened.push(id);
  const tree = render(preview);
  nodes(tree, 'Pressable')[0].props.onPress();
  assert.deepEqual(opened, ['fixture-s2']);
  assert.doesNotMatch(textContent(tree), /Status: empty|Analysis failed/);
});

test('comparison table shows a dash, not “n/a”, when there is no earlier attempt', () => {
  const { render, fixtures } = loadViews();
  const first = fixtures.historyFixtureSessions[2];
  const preview = fixtures.sl14PreviewState('detail-saved');
  preview.state.comparison = history.compareAttempts(first, null);
  const tree = render(preview);
  assert.match(textContent(tree), /No prior completed attempt/);
  assert.match(textContent(tree), /PreviousThis attemptΔ/);
  assert.doesNotMatch(textContent(tree), /Unavailable/);
});

test('session detail forwards one playback object to the evidence and only enables Play when audio is ready', () => {
  const { fixtures, render } = loadViews();
  const preview = fixtures.sl14PreviewState('detail-saved');
  const tree = render(preview);
  assert.equal(nodes(tree, 'AnalysisResultView')[0].props.playback, preview.state.playback);
  assert.notEqual(button(tree, 'Play recording').props.disabled, true);

  preview.state.playback = { ...preview.state.playback, status: { status: 'loading' } };
  const loading = render(preview);
  assert.equal(button(loading, 'Play recording').props.disabled, true);
  assert.match(textContent(loading), /Loading audio…/);
});
