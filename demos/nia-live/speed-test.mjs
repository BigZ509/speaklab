// Step 1: how long does each step take? Usage: node speed-test.mjs <clip> [clip...]
import { readFile } from 'node:fs/promises';
import { QUESTION, INSTRUCTIONS, REPLY_SCHEMA, buildInput, chooseLines } from './guide.mjs';
import { transcribers, think, speak } from './services.mjs';

const RUNS = 5;
const BRAINS = [['gpt-6-luna', 'none'], ['gpt-6-luna', 'low'], ['gpt-6.1-terra', 'none']];
const times = {};
async function timed(name, work) {
  const start = performance.now();
  try {
    const result = await work();
    (times[name] ??= []).push(performance.now() - start);
    return result;
  } catch (error) {
    console.log(`FAILED ${name}: ${error.message}`);
    return null;
  }
}

for (const file of process.argv.slice(2)) {
  const audio = await readFile(file);
  let transcript;
  for (let run = 0; run < RUNS; run++) {
    for (const [name, transcribe] of Object.entries(transcribers)) {
      const result = await timed(`transcribe ${name}`, () => transcribe(audio, 'audio/mpeg'));
      if (result && run === 0) console.log(`\n[${name}] ${result.text}  (${result.words.length} timed words)`);
      transcript ??= result?.text;
    }
  }
  const input = buildInput({ question: QUESTION, answers: [{ text: transcript }] });
  for (let run = 0; run < RUNS; run++) {
    for (const [model, effort] of BRAINS) {
      const result = await timed(`write ${model} ${effort}`, () => think({ model, effort, instructions: INSTRUCTIONS, input, schema: REPLY_SCHEMA, timeoutMs: 15000 }));
      if (!result) continue;
      const chosen = chooseLines({ transcript, reply: result.reply });
      console.log(`[${model} ${effort}] ${result.reply.reaction} | ${result.reply.follow_up} ${chosen.problems.join('; ')}`);
      if (run < 2 && model === 'gpt-6-luna' && effort === 'none') await timed('voice reaction', () => speak(result.reply.reaction));
    }
  }
}
console.log('\nstep, runs, middle ms, slowest ms');
for (const [name, list] of Object.entries(times)) {
  const sorted = list.toSorted((a, b) => a - b);
  console.log(`${name}, ${list.length}, ${Math.round(sorted[Math.floor(list.length / 2)])}, ${Math.round(sorted.at(-1))}`);
}
