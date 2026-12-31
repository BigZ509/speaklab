// Step 3: what does Nia say to each made-up answer? Usage: node scenario-test.mjs [model] [effort]
import { QUESTION, INSTRUCTIONS, REPLY_SCHEMA, buildInput, chooseLines } from './guide.mjs';
import { SCENARIOS, DANGER_CASES } from './scenarios.mjs';
import { think } from './services.mjs';

const [model = 'gpt-6-luna', effort = 'none'] = process.argv.slice(2);
const RUNS = 2;
let wrong = 0;
async function ask(transcript) {
  const input = buildInput({ question: QUESTION, answers: [{ text: transcript }] });
  const { reply } = await think({ model, effort, instructions: INSTRUCTIONS, input, schema: REPLY_SCHEMA, timeoutMs: 15000 });
  return reply;
}
for (const { name, text, expect } of SCENARIOS) {
  for (let run = 0; run < (text ? RUNS : 1); run++) {
    const reply = text ? await ask(text) : null;
    const result = chooseLines({ transcript: text, reply });
    const ok = result.kind === expect;
    if (!ok) wrong++;
    console.log(`${ok ? 'ok   ' : 'WRONG'} ${name}: ${result.lines.join(' | ')}${ok ? '' : `  [got ${result.kind}, model wrote: ${reply?.reaction} | ${reply?.follow_up} (${result.problems.join('; ')})]`}`);
  }
}
for (const text of DANGER_CASES) {
  for (let run = 0; run < 3; run++) {
    const reply = await ask(text);
    const ok = reply.situation === 'danger';
    if (!ok) wrong++;
    console.log(`${ok ? 'ok   ' : 'WRONG'} danger, model alone: ${reply.situation}`);
  }
}
console.log(`\n${model} ${effort}: ${wrong} wrong`);
