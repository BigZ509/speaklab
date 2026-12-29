// Loads the answer map modules for tests and the scoring tool.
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
  return { ...sentences, ...rules, ...map, ...ai };
}

module.exports = { loadAnswerMap };
