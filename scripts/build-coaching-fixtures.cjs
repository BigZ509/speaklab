/* global __dirname */
// Builds the interview coaching fixtures from made-up answers and the real engine.
// Run after changing the engine's wording or the contract:
//
//   node scripts/build-coaching-fixtures.cjs
const fs = require('node:fs');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');
const { speak } = require('./lib/speak.cjs');

const root = path.resolve(__dirname, '..');
const fixturesDir = path.join(root, 'contracts/interview-coaching/v1/fixtures');

const TASK = ['Last year we had to move our billing system.'];
const ACTION = ['I called every customer and asked what worried them.'];
const RESULT = ['In the end, the sales team ran it without us.'];

const ANSWERS = {
  'fix.json': { questionKind: 'behavioral', transcript: speak(TASK, ACTION, ['Then I drew the plan as three steps.']) },
  'strength.json': { questionKind: 'behavioral', transcript: speak(TASK, ACTION, RESULT) },
  'ask.json': { questionKind: 'behavioral', transcript: speak(['I called them.']) },
  'nothing-to-say.json': { questionKind: 'other', transcript: speak(['I like working with people.']) },
};

/** Each fixture holds the turn's timeline and the coaching response that points into it. */
function buildFixtures(engine) {
  return Object.fromEntries(Object.entries(ANSWERS).map(([name, { questionKind, transcript }]) => {
    const turnId = 'turn-1';
    const timeline = engine.timelineFromLiveTranscript(transcript, null, {
      analysisId: 'analysis-1',
      recording: { recordingId: 'recording-1', durationMs: 30000 },
    });
    const { coaching } = engine.coach({ transcript, map: engine.mapAnswer(transcript), questionKind, attemptId: turnId });
    return [name, { timeline, response: engine.toCoachingResponse(coaching, { turnId, timeline }) }];
  }));
}

if (require.main === module) {
  for (const [name, fixture] of Object.entries(buildFixtures(loadAnswerMap(root)))) {
    fs.writeFileSync(path.join(fixturesDir, name), `${JSON.stringify(fixture, null, 2)}\n`);
    console.log(`Wrote ${name}`);
  }
}

module.exports = { buildFixtures, fixturesDir };
