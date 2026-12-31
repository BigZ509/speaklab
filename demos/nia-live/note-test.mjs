// Which note does Nia give on natural made-up answers? Uses GPT for labels.
// Usage: node note-test.mjs   (`expect` is Marc's to argue with)
import { createRequire } from 'node:module';
import { checkRetry, chooseNote, readAnswer } from './coaching.mjs';
import { QUESTION } from './guide.mjs';
import { ask } from './services.mjs';

const { speak } = createRequire(import.meta.url)('../../scripts/lib/speak.cjs');
const CASES = [
  { name: 'Bike shop, complete', expect: ['clear_result', 'own_step'],
    first: "So last year I was working at a small bike shop, and repairs were always late. I thought we should put every repair on a whiteboard with a promised date. The two mechanics really didn't like it, because they felt watched. So, um, I asked them to help me design the board instead of just putting one up. We tried it for three weeks. By the end of the third week, late repairs went from around ten a week to two, and Dana was updating the board on my day off.",
    second: 'I figured if it was their board they would actually use it.' },
  { name: 'Kitchen, no ending', expect: ['no_result'],
    first: "I wanted our kitchen to prep the night before instead of in the morning. The head cook hated the idea. So I came in at ten at night for a week and did the prep myself to show him.",
    second: 'I just kept showing up and he kept seeing everything ready.', retry: 'In the end he moved the whole team to night prep.' },
  { name: 'Kitchen, ending only when asked', expect: ['no_result'],
    first: "I wanted our kitchen to prep the night before instead of in the morning. The head cook hated the idea. So I came in at ten at night for a week and did the prep myself to show him.",
    second: 'He switched everyone to night prep the next month, and we stopped running out of things at lunch.', retry: 'I did night prep myself for a week, and the head cook moved everyone over the next month.' },
  { name: 'Clinic, all "we"', expect: ['we_hides_you'],
    first: "We moved the whole clinic to online booking. We trained the front desk in small groups. We called every patient who still used the paper book. By spring nobody was using the paper book anymore.",
    second: 'We just worked through it together as a team.', retry: 'I ran the training for the front desk myself, two people at a time.' },
  { name: 'Vague', expect: ['no_story'], retry: 'In March I had to move our team to a new calendar. I sat down with each person for ten minutes and set it up with them.',
    first: "I think I'm generally pretty good at getting people on board. I just communicate a lot and keep everyone aligned and make sure we're all on the same page.",
    second: 'Yeah, I mean it happens all the time really, I just talk to people.' },
  { name: 'One line, then a story', expect: ['clear_result', 'own_step'],
    first: 'I got my team to switch to Slack.',
    second: 'I set up three channels and moved our daily update there. After two weeks people had stopped emailing me and they were answering each other.' },
  { name: 'Step and result in one sentence', expect: ['clear_result', 'own_step'],
    first: "Our book club kept fizzling out because nobody finished the book. I suggested we read short stories instead and I picked the first four, and suddenly ten people were showing up every month.",
    second: 'I just wanted something people could finish on the train.' },
  { name: 'Hope, not a result', expect: ['no_result'],
    first: "I wanted our lab group to share notes in one document. I made the document and I wrote up the first two weeks. I showed everyone how to add to it. I was hoping it would save us all time before the exam.",
    second: 'I think they liked the idea, they said it looked useful.', retry: 'By the exam all five of us were adding notes, and nobody had to borrow anyone else\'s.' },
  { name: 'Failure story', expect: ['clear_result', 'own_step'],
    first: "I tried to get our volunteers to use a sign up sheet online. I built the form and I emailed everyone twice. Only four people out of thirty used it, so I went back to paper and I put the form on a tablet at the desk instead.",
    second: 'It turned out most of them only decide to come on the day.' },
];

const read = (text) => readAnswer(speak(...text.split(/(?<=[.!?])\s+/).map((s) => [s])), QUESTION, ask);
let off = 0;
for (const { name, first, second, retry, expect } of CASES) {
  for (let run = 0; run < 3; run++) {
    const [a, b] = await Promise.all([read(first), read(second)]);
    const { note, story } = chooseNote({ first: a, second: b, memory: { entries: [] }, attemptId: 'x' });
    const about = note?.about ?? 'none';
    const ok = expect.includes(about) && !(note?.say.includes('liked the idea'));
    if (!ok) off++;
    console.log(`\n${ok ? 'ok   ' : 'CHECK'} ${name} -> ${note?.kind ?? (story ? 'no note' : 'no story')} ${about}\n      ${note ? `${note.say} / ${note.tryThis ?? ''}` : ''}`);
    if (!ok || run === 0) console.log(`      labels: ${[...a.map.sentences, ...b.map.sentences].map((s) => `${s.label}${s.source === 'ai' ? '*' : ''}`).join(', ')}`);
    if (note && retry && note.kind !== 'strength') {
      const checked = checkRetry({ note, retry: await read(retry), first: a });
      if (!checked.fixed) off++;
      console.log(`      retry: ${checked.fixed ? 'fixed' : 'CHECK not yet'}: ${checked.say}`);
    }
  }
}
console.log(`\n${off} to check`);
