/* global __dirname */
// Run with: node --test scripts/submission.test.cjs
// Native audio and networking are isolated; the actual service and hook execute below.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.SPEAKLAB_ROOT || path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
function load(file, dependencies = {}, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    exports, require: name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    }, console: { log() {}, error() {} }, Error, ...globals,
  });
  return exports;
}
const transcript = { text: 'um hello', words: [
  { word: 'um', start: 0, end: 0.3 }, { word: 'hello', start: 0.4, end: 1 },
] };
// Signed-in Firebase user used by every service load unless a test overrides it.
function signedIn(token = 'test-id-token') {
  return { auth: { currentUser: { getIdToken: async () => token } } };
}
function service(response, firebase = signedIn()) {
  return load('services/transcription-services.ts', {
    'expo-file-system': { File: class extends Blob { constructor() { super(['audio']); } } },
    '@/firebase/config': firebase,
  }, {
    Blob, FormData: class { append() {} }, fetch: async () => response,
  }).transcribeAudio;
}
test('uploads recording bytes as a standard multipart file with the existing backend contract', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const transcribe = load('services/transcription-services.ts', {
    'expo-file-system': { File: class extends Blob { constructor(uri) { assert.equal(uri, 'file:///recording.m4a'); super([bytes], { type: 'audio/mp4' }); } slice() { throw new Error('Native File.slice relies on unsupported React Native typed-array blobs'); } } },
    '@/firebase/config': signedIn('native-id-token'),
  }, {
    Blob, FormData,
    fetch: async (url, options) => {
      assert.equal(url, 'https://speaklab-backend-production.up.railway.app/transcribe');
      assert.equal(options.method, 'POST');
      // Only Authorization is set; fetch adds the multipart Content-Type boundary.
      assert.deepEqual(Object.keys(options.headers), ['Authorization']);
      assert.equal(options.headers.Authorization, 'Bearer native-id-token');
      const audio = options.body.get('audio');
      assert.ok(audio instanceof Blob);
      assert.equal(audio.name, 'recording.m4a');
      assert.equal(audio.type, 'audio/mp4');
      assert.deepEqual(new Uint8Array(await audio.arrayBuffer()), bytes);
      return { ok: true, json: async () => transcript };
    },
  }).transcribeAudio;
  assert.equal(await transcribe('file:///recording.m4a'), transcript);
});

test('uploads a browser recording blob without invoking the native file API', async () => {
  const recording = new Blob(['browser audio'], { type: 'audio/webm' });
  const transcribe = load('services/transcription-services.ts', {
    'expo-file-system': { File: class { constructor() { throw new Error('Native file API used for a browser recording'); } } },
    '@/firebase/config': signedIn('browser-id-token'),
  }, {
    Blob, FormData,
    fetch: async (url, options) => {
      if (url === 'blob:recording') return { blob: async () => recording };
      assert.equal(options.headers.Authorization, 'Bearer browser-id-token');
      assert.equal(options.body.get('audio').name, 'recording.m4a');
      assert.equal(await options.body.get('audio').text(), 'browser audio');
      return { ok: true, json: async () => transcript };
    },
  }).transcribeAudio;
  assert.equal(await transcribe('blob:recording'), transcript);
});

test('returns a valid transcript', async () => {
  assert.equal(await service({ ok: true, json: async () => transcript })('recording'), transcript);
});
test('rejects HTTP failure before interpreting its body as a transcript', async () => {
  await assert.rejects(service({ ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) })('recording'), /503/);
});
test('no signed-in user is rejected before reading the recording or uploading', async () => {
  let fetches = 0;
  const transcribe = load('services/transcription-services.ts', {
    'expo-file-system': { File: class { constructor() { throw new Error('Recording read without a signed-in user'); } } },
    '@/firebase/config': { auth: { currentUser: null } },
  }, {
    Blob, FormData, fetch: async () => { fetches++; return { ok: true, json: async () => transcript }; },
  }).transcribeAudio;
  await assert.rejects(transcribe('blob:recording'), /sign in/i);
  await assert.rejects(transcribe('file:///recording.m4a'), /sign in/i);
  assert.equal(fetches, 0);
});
test('token refresh failure gets safe sign-in copy and never uploads', async () => {
  let fetches = 0;
  const networkDetail = 'auth/network-request-failed sentinel';
  const transcribe = load('services/transcription-services.ts', {
    'expo-file-system': { File: class extends Blob { constructor() { super(['audio']); } } },
    '@/firebase/config': { auth: { currentUser: { getIdToken: async () => { throw new Error(networkDetail); } } } },
  }, {
    Blob, FormData, fetch: async () => { fetches++; return { ok: true, json: async () => transcript }; },
  }).transcribeAudio;
  const error = await transcribe('file:///recording.m4a').then(() => null, e => e);
  assert.match(error.message, /sign in/i);
  assert.equal(error.message.includes(networkDetail), false);
  assert.equal(fetches, 0);
});
test('empty ID token is treated as a sign-in failure', async () => {
  await assert.rejects(service({ ok: true, json: async () => transcript }, signedIn(''))('recording'), /sign in/i);
});
test('HTTP 401 asks the user to sign in again', async () => {
  const error = await service({ ok: false, status: 401, json: async () => ({ error: 'Authentication required' }) })('recording')
    .then(() => null, e => e);
  assert.match(error.message, /sign in again/i);
  assert.doesNotMatch(error.message, /401/);
});
for (const [name, data] of [
  ['missing words', { text: 'hello' }],
  ['null response', null],
  ['non-string text', { text: 42, words: [] }],
  ['invalid word timestamps', { text: 'hello', words: [{ word: 'hello', start: '0', end: 1 }] }],
  ['reversed timestamps', { text: 'hello', words: [{ word: 'hello', start: 2, end: 1 }] }],
]) test(`rejects ${name}`, async () => {
  await assert.rejects(service({ ok: true, json: async () => data })('recording'), /invalid.*transcript/i);
});
function hookHarness(transcribeAudio) {
  // Small synchronous hook harness: state persists between explicit renders.
  // Device recording/React lifecycle integration still requires a device test.
  const slots = []; let cursor = 0;
  const react = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = value; }]; },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
    useEffect() {},
    useCallback(fn) { return fn; },
  };
  const recorder = { uri: 'recording.m4a', prepareToRecordAsync: async () => {}, record() {}, stop: async () => {} };
  const analyzer = load('speechEngine/fillers.ts', { react });
  const useHook = load('hooks/use-audio-recording.ts', {
    react, 'react-native': { Alert: { alert() {} } },
    'expo-audio': {
      RecordingPresets: { HIGH_QUALITY: {} }, useAudioRecorder: () => recorder,
      useAudioRecorderState: () => ({}), useAudioPlayer: () => ({ play() {} }),
      useAudioPlayerStatus: () => ({ isLoaded: true }),
    },
    '@/services/transcription-services': { transcribeAudio },
    '@/utils/audio-session': { configureAudioSession: async () => true },
    '@/utils/handle-error': { errorHandling() {} }, '@/speechEngine/fillers': analyzer,
  }).default;
  // This harness intentionally invokes the hook with controlled React state.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return { render() { cursor = 0; return useHook(); } };
}
async function recorded(transcribe) {
  const harness = hookHarness(transcribe);
  await harness.render().stopRecording();
  return harness;
}
test('successful submission exposes transcript and filler results', async () => {
  const h = await recorded(async () => transcript);
  await h.render().submitRecording(); const state = h.render();
  assert.equal(state.transcriptText, transcript);
  assert.equal(state.isSubmitted, true);
  assert.equal(state.fillerResults.get('um').length, 1);
});
test('failed submission is not successful and allows retry', async () => {
  let fail = true;
  const h = await recorded(async () => { if (fail) throw new Error('Network unavailable'); return transcript; });
  await h.render().submitRecording();
  assert.equal(h.render().isSubmitted, false);
  assert.equal(h.render().submissionStatus, 'error');
  assert.match(h.render().submissionError, /Network unavailable/);
  fail = false; await h.render().submitRecording();
  assert.equal(h.render().isSubmitted, true);
  assert.equal(h.render().submissionError, null);
});
test('duplicate taps share one pending submission and block recording replacement', async () => {
  let resolve; let calls = 0;
  const pending = new Promise(r => { resolve = r; });
  const h = await recorded(() => { calls++; return pending; });
  const state = h.render(); const first = state.submitRecording(); const second = state.submitRecording();
  assert.equal(calls, 1);
  assert.equal(h.render().submissionStatus, 'submitting');
  await h.render().startRecording();
  assert.equal(h.render().recordingAudio, 'recording.m4a');
  resolve(transcript); await Promise.all([first, second]);
  assert.equal(h.render().isSubmitted, true);
});
test('starting a new recording clears previous results', async () => {
  const h = await recorded(async () => transcript);
  await h.render().submitRecording(); await h.render().startRecording();
  assert.equal(h.render().transcriptText, null);
  assert.equal(h.render().isSubmitted, false);
  assert.equal(h.render().fillerResults, null);
});
test('no recording does not submit', async () => {
  let calls = 0; const h = hookHarness(async () => { calls++; return transcript; });
  await h.render().submitRecording(); assert.equal(calls, 0);
  assert.equal(h.render().isSubmitted, false);
});
test('resetSession clears a finished attempt but never discards an in-progress submission', async () => {
  const done = await recorded(async () => transcript);
  await done.render().submitRecording();
  done.render().resetSession();
  const cleared = done.render();
  assert.equal(cleared.recordingAudio, null);
  assert.equal(cleared.transcriptText, null);
  assert.equal(cleared.submissionStatus, 'idle');

  let resolve;
  const pending = await recorded(() => new Promise(r => { resolve = r; }));
  const submitting = pending.render().submitRecording();
  pending.render().resetSession();
  assert.equal(pending.render().recordingAudio, 'recording.m4a');
  assert.equal(pending.render().submissionStatus, 'submitting');
  resolve(transcript); await submitting;
  assert.equal(pending.render().isSubmitted, true);
});
