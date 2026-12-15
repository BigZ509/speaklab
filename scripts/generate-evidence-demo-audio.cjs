/* global __dirname */
// Generates the SYNTHETIC demo audio for the SL-18 evidence preview from the
// SL-16 timeline fixtures. No voice is used: each word is a soft low tone, each
// filler or repetition event a distinct louder tone, and pauses stay silent, so
// a screen recording shows where each tap-to-seek lands.
//
// Run with: node scripts/generate-evidence-demo-audio.cjs
// The test suite checks the committed files still match this output.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const SAMPLE_RATE = 16000;
const FADE_MS = 5;
const WORD_TONE = { hz: 220, amplitude: 0.12 };
const EVENT_TONES = {
  FILLED_PAUSE: { hz: 660, amplitude: 0.45 },
  CONTEXTUAL_FILLER: { hz: 660, amplitude: 0.45 },
  FILLER_CANDIDATE: { hz: 660, amplitude: 0.45 },
  REPETITION: { hz: 880, amplitude: 0.45 },
};

const DEMOS = {
  typical: 'contracts/speech-timeline/v1/fixtures/typical.json',
  'vad-conflict': 'contracts/speech-timeline/v1/fixtures/vad-conflict.json',
};

function renderTimeline(timeline) {
  const samples = new Float32Array(Math.round((timeline.recording.durationMs / 1000) * SAMPLE_RATE));
  const add = (startMs, endMs, { hz, amplitude }) => {
    const start = Math.round((startMs / 1000) * SAMPLE_RATE);
    const end = Math.round((endMs / 1000) * SAMPLE_RATE);
    const fade = Math.round((FADE_MS / 1000) * SAMPLE_RATE);
    for (let i = start; i < end && i < samples.length; i++) {
      const envelope = Math.min(1, (i - start) / fade, (end - i) / fade);
      samples[i] = amplitude * envelope * Math.sin((2 * Math.PI * hz * (i - start)) / SAMPLE_RATE);
    }
  };

  const eventWordIds = new Set(timeline.events.flatMap(event => event.wordIds));
  if (timeline.transcript.status === 'available') {
    for (const word of timeline.transcript.words) {
      if (word.timeStatus === 'known' && !eventWordIds.has(word.id)) add(word.startMs, word.endMs, WORD_TONE);
    }
  }
  for (const event of timeline.events) {
    const tone = EVENT_TONES[event.type];
    if (tone && event.timeStatus === 'known') add(event.startMs, event.endMs, tone);
  }
  return samples;
}

function encodeWav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function demoAudio() {
  return Object.entries(DEMOS).map(([name, fixture]) => ({
    file: `assets/audio/evidence-demo-${name}.wav`,
    bytes: encodeWav(renderTimeline(JSON.parse(fs.readFileSync(path.join(root, fixture), 'utf8')))),
  }));
}

module.exports = { demoAudio, SAMPLE_RATE };

if (require.main === module) {
  fs.mkdirSync(path.join(root, 'assets/audio'), { recursive: true });
  for (const { file, bytes } of demoAudio()) {
    fs.writeFileSync(path.join(root, file), bytes);
    console.log(`wrote ${file} (${bytes.length} bytes)`);
  }
}
