// Scores sentence labels against labels written by people. Returns totals only,
// never what a person said.
const share = (part, whole) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 1000);
const fail = message => { throw new Error(message); };

/** Every sentence a person could label, with the engine's label beside theirs. */
function labelPairs(engine, answers, humanSheet, aiReplies = []) {
  const humanLabels = new Map(humanSheet.map(item => [item.id, item.sentences]));
  const replies = new Map(aiReplies.map(item => [item.id, item.reply]));
  const pairs = [];
  let humanUnsure = 0;
  let rejectedReplies = 0;

  for (const { id, transcript } of answers) {
    let map = engine.mapAnswer(transcript);
    if (replies.has(id)) {
      const result = engine.applyAiLabels(map, replies.get(id));
      if (result.status === 'rejected') rejectedReplies += 1;
      map = result.map;
    }

    const labels = humanLabels.get(id) ?? fail(`No human labels for answer ${id}.`);
    if (labels.length !== map.sentences.length) fail(`Answer ${id} was split differently. Prepare a new sheet.`);

    map.sentences.forEach((sentence, i) => {
      const human = labels[i].label;
      if (human !== 'unsure' && !engine.ANSWER_PARTS.includes(human)) fail(`Answer ${id}, sentence ${i + 1} has no valid label.`);
      if (human === 'unsure') humanUnsure += 1;
      else pairs.push({ human, engine: sentence.label });
    });
  }

  return { pairs, humanUnsure, rejectedReplies };
}

function scoreLabels(engine, answers, humanSheet, aiReplies) {
  const { pairs, humanUnsure, rejectedReplies } = labelPairs(engine, answers, humanSheet, aiReplies);
  const labeled = pairs.filter(pair => pair.engine !== 'unsure');
  const correct = labeled.filter(isRight);
  const count = (list, side, label) => list.filter(pair => pair[side] === label).length;

  return {
    answers: answers.length,
    sentences: pairs.length,
    humanUnsure,
    labeled: labeled.length,
    correct: correct.length,
    rejectedReplies,
    coverage: share(labeled.length, pairs.length),
    accuracyWhenLabeled: share(correct.length, labeled.length),
    byLabel: Object.fromEntries(engine.ANSWER_PARTS.map(label => [label, {
      human: count(pairs, 'human', label),
      engine: count(labeled, 'engine', label),
      correct: count(correct, 'human', label),
    }])),
  };
}

/** Compares two models on the same sentences. Being unsure counts as not right. */
function compareModels(engine, answers, humanSheet, repliesA, repliesB) {
  requireEveryReply(engine, answers, repliesA, repliesB);

  const pairsA = labelPairs(engine, answers, humanSheet, repliesA).pairs;
  const pairsB = labelPairs(engine, answers, humanSheet, repliesB).pairs;
  const sameSentence = { bothRight: 0, onlyARight: 0, onlyBRight: 0, neitherRight: 0 };

  pairsA.forEach((pairA, i) => {
    const aRight = isRight(pairA);
    const bRight = isRight(pairsB[i]);
    if (aRight && bRight) sameSentence.bothRight += 1;
    else if (aRight) sameSentence.onlyARight += 1;
    else if (bRight) sameSentence.onlyBRight += 1;
    else sameSentence.neitherRight += 1;
  });

  return {
    modelA: scoreLabels(engine, answers, humanSheet, repliesA),
    modelB: scoreLabels(engine, answers, humanSheet, repliesB),
    sameSentence,
  };
}

const isRight = pair => pair.engine === pair.human;

// A model that skipped a hard answer would look better than it is.
function requireEveryReply(engine, answers, ...replySets) {
  for (const { id, question, transcript } of answers) {
    const needsReply = engine.buildLabelRequest(question, engine.mapAnswer(transcript)) !== null;
    if (needsReply && !replySets.every(replies => replies.some(item => item.id === id))) {
      fail(`Both models need a reply for answer ${id}.`);
    }
  }
}

module.exports = { scoreLabels, compareModels };
