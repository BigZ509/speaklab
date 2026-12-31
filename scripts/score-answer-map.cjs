/* global __dirname */
// Compares the answer map with human labels. Reads private files and prints
// totals only, never what a person said.
//
//   node scripts/score-answer-map.cjs prepare answers.json label-sheet.json
//   node scripts/score-answer-map.cjs score answers.json labels.json [ai-replies.json]
const fs = require('node:fs');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');

const engine = loadAnswerMap(path.resolve(__dirname, '..'));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const share = (part, whole) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 1000);
const fail = message => { throw new Error(message); };

/** A sheet for a reviewer: sentences only, with no hint of the engine's labels. */
function prepare(answersFile, sheetFile) {
  const sheet = read(answersFile).map(({ id, question, transcript }) => ({
    id,
    question,
    sentences: engine.mapAnswer(transcript).sentences.map(({ number, text }) => ({ number, text, label: null })),
  }));
  // "wx" fails if the file exists, so finished labels are never overwritten.
  fs.writeFileSync(sheetFile, `${JSON.stringify(sheet, null, 2)}\n`, { flag: 'wx' });
  console.log(`Wrote ${sheet.length} answers. Labels: ${engine.ANSWER_PARTS.join(', ')}, or unsure.`);
}

function score(answersFile, labelsFile, repliesFile) {
  const human = new Map(read(labelsFile).map(item => [item.id, item.sentences]));
  const replies = new Map((repliesFile ? read(repliesFile) : []).map(item => [item.id, item.reply]));
  const totals = { answers: 0, sentences: 0, humanUnsure: 0, labeled: 0, correct: 0, rejectedReplies: 0 };
  const byLabel = Object.fromEntries(engine.ANSWER_PARTS.map(label => [label, { human: 0, engine: 0, correct: 0 }]));

  for (const { id, transcript } of read(answersFile)) {
    let map = engine.mapAnswer(transcript);
    if (replies.has(id)) {
      const result = engine.applyAiLabels(map, replies.get(id));
      if (result.status === 'rejected') totals.rejectedReplies += 1;
      map = result.map;
    }

    const labels = human.get(id) ?? fail(`No human labels for answer ${id}.`);
    if (labels.length !== map.sentences.length) fail(`Answer ${id} was split differently. Prepare a new sheet.`);
    totals.answers += 1;

    map.sentences.forEach((sentence, i) => {
      const expected = labels[i].label;
      if (expected !== 'unsure' && !engine.ANSWER_PARTS.includes(expected)) fail(`Answer ${id}, sentence ${i + 1} has no valid label.`);
      if (expected === 'unsure') { totals.humanUnsure += 1; return; }

      totals.sentences += 1;
      byLabel[expected].human += 1;
      if (sentence.label === 'unsure') return;
      totals.labeled += 1;
      byLabel[sentence.label].engine += 1;
      if (sentence.label === expected) { totals.correct += 1; byLabel[expected].correct += 1; }
    });
  }

  console.log(JSON.stringify({
    rulesVersion: engine.ANSWER_MAP_RULES_VERSION,
    ...totals,
    coverage: share(totals.labeled, totals.sentences),
    accuracyWhenLabeled: share(totals.correct, totals.labeled),
    byLabel,
  }, null, 2));
}

const [command, ...files] = process.argv.slice(2);
try {
  if (command === 'prepare' && files.length === 2) prepare(...files);
  else if (command === 'score' && (files.length === 2 || files.length === 3)) score(...files);
  else fail('Use: prepare answers.json label-sheet.json, or score answers.json labels.json [ai-replies.json]');
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'That label sheet already exists.' : error.message);
  process.exitCode = 1;
}
