/* global __dirname */
// Compares the answer map with human labels. Reads private files and prints
// totals only, never what a person said.
//
//   node scripts/score-answer-map.cjs prepare answers.json label-sheet.json
//   node scripts/score-answer-map.cjs score answers.json labels.json [ai-replies.json]
//   node scripts/score-answer-map.cjs compare answers.json labels.json replies-1.json replies-2.json key.json
const { randomInt } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadAnswerMap } = require('./lib/answer-map-stack.cjs');
const { compareModels, scoreLabels } = require('./lib/label-scoring.cjs');

const engine = loadAnswerMap(path.resolve(__dirname, '..'));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const print = report => console.log(JSON.stringify({ rulesVersion: engine.ANSWER_MAP_RULES_VERSION, ...report }, null, 2));
// "wx" fails if the file exists, so finished work is never overwritten.
const writeNew = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });

/** A sheet for a reviewer: sentences only, with no hint of the engine's labels. */
function prepare(answersFile, sheetFile) {
  const sheet = read(answersFile).map(({ id, question, transcript }) => ({
    id,
    question,
    sentences: engine.mapAnswer(transcript).sentences.map(({ number, text }) => ({ number, text, label: null })),
  }));
  writeNew(sheetFile, sheet);
  console.log(`Wrote ${sheet.length} answers. Labels: ${engine.ANSWER_PARTS.join(', ')}, or unsure.`);
}

function score(answersFile, labelsFile, repliesFile) {
  print(scoreLabels(engine, read(answersFile), read(labelsFile), repliesFile ? read(repliesFile) : []));
}

/** Shuffles the two models, so the report can be judged before the names are known. */
function compare(answersFile, labelsFile, firstFile, secondFile, keyFile) {
  const [fileA, fileB] = randomInt(2) === 0 ? [firstFile, secondFile] : [secondFile, firstFile];
  const report = compareModels(engine, read(answersFile), read(labelsFile), read(fileA), read(fileB));

  writeNew(keyFile, { modelA: path.basename(fileA), modelB: path.basename(fileB) });
  print(report);
}

const COMMANDS = {
  prepare: { run: prepare, fileCounts: [2] },
  score: { run: score, fileCounts: [2, 3] },
  compare: { run: compare, fileCounts: [5] },
};
const USAGE = `Use one of:
  prepare answers.json label-sheet.json
  score answers.json labels.json [ai-replies.json]
  compare answers.json labels.json replies-1.json replies-2.json key.json`;

const [name, ...files] = process.argv.slice(2);
try {
  const command = COMMANDS[name];
  if (!command?.fileCounts.includes(files.length)) throw new Error(USAGE);
  command.run(...files);
} catch (error) {
  console.error(error.code === 'EEXIST' ? `${path.basename(error.path)} already exists.` : error.message);
  process.exitCode = 1;
}
