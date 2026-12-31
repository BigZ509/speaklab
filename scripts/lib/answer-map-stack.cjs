// Loads the engine's answer map, detectors and coaching for tests and the scoring tool.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadAnswerMap(root) {
  const ts = require(path.join(root, 'node_modules/typescript'));
  const load = (file, dependencies = {}) => {
    const exports = {};
    const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInThisContext(`(function (exports, require) {${source}\n})`, { filename: file })(exports, name => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    });
    return exports;
  };
  const pauses = load('speechEngine/pauses.ts');
  const sentences = load('speechEngine/answer-map/sentences.ts', { '../pauses': pauses });
  const rules = load('speechEngine/answer-map/rules.ts');
  const map = load('speechEngine/answer-map/answer-map.ts', { './sentences': sentences, './rules': rules });
  const ai = load('speechEngine/answer-map/ai-labels.ts', { './answer-map': map });
  const wording = load('speechEngine/wording.ts');
  const detectors = load('speechEngine/findings/detectors.ts', { '../wording': wording });
  const patterns = load('speechEngine/coaching/patterns.ts');
  const coach = load('speechEngine/coaching/coach.ts', { '../findings/detectors': detectors, './patterns': patterns });
  const rewrite = load('speechEngine/coaching/rewrite.ts', { '../wording': wording });
  const contract = load('speechEngine/coaching/contract.ts');
  const timeline = loadTimeline(load);
  return { ...sentences, ...rules, ...map, ...ai, ...detectors, ...patterns, ...coach, ...rewrite, ...contract, ...timeline };
}

function loadTimeline(load) {
  const alignment = load('speechEngine/timeline/alignment.ts');
  const speechTimeline = load('speechEngine/timeline/speech-timeline.ts', { './alignment': alignment });
  const analysisResult = load('components/practice/analysis-result.ts');
  const compat = load('speechEngine/timeline/compat.ts', {
    '@/components/practice/analysis-result': analysisResult,
    './speech-timeline': speechTimeline,
  });
  return { ...speechTimeline, ...compat };
}

module.exports = { loadAnswerMap };
