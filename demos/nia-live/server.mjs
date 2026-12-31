// Small local server for the Nia demo. It holds the keys; the page never sees them.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as services from './services.mjs';
import { checkRetry, chooseNote, readAnswer, toTranscript } from './coaching.mjs';
import { FIXED, INSTRUCTIONS, QUESTION, REPLY_SCHEMA, buildInput, chooseLines, opening, soundsDangerous, words } from './guide.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const MAX_AUDIO = 10 * 1024 * 1024;
const SESSION_LIFE_MS = 30 * 60 * 1000;
const PAGE_FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/nia.jpg': ['nia.jpg', 'image/jpeg'] };
const PAGE_LINES = ['hello', 'question', 'nudge', 'unheard', 'keepGoing', 'another', 'dropped', 'wrap'];
const MAX_RETRIES = 2;

export function createServer({ transcribe, think, speak, ask, warmUp = () => {}, dataDir = `${HERE}.data`, maxAnswers = 100 }) {
  const sessions = new Map();
  const memories = new Map(); // which notes each visitor has had, never what they said
  let fixedLines;
  let usage = Promise.resolve();

  // Fixed lines are voiced once, then read from disk.
  const loadFixedLines = () => (fixedLines ??= (async () => {
    await mkdir(dataDir, { recursive: true });
    const file = `${dataDir}/fixed-lines.json`;
    const saved = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
    for (const [name, text] of Object.entries(FIXED)) {
      if (saved[name]?.text === text) continue;
      saved[name] = await speak(text);
      await writeFile(file, JSON.stringify(saved));
    }
    return saved;
  })().catch((error) => { fixedLines = null; throw error; }));

  // Counts answers across restarts. One at a time, so two requests can't both take the last one.
  const takeAnswer = () => (usage = usage.catch(() => {}).then(async () => {
    await mkdir(dataDir, { recursive: true });
    const file = `${dataDir}/answers-used.txt`;
    const used = Number(await readFile(file, 'utf8').catch(() => '0'));
    if (!(used < maxAnswers)) return false;
    await writeFile(file, String(used + 1));
    return true;
  }));

  async function voice(text) {
    try {
      const saved = Object.values(await loadFixedLines()).find((line) => line.text === text);
      return saved ?? await speak(text);
    } catch (error) {
      console.error(`Voice failed: ${error.message}`);
      return { text, audio: null, starts: [] };
    }
  }

  async function takeTurn(session, audio, type, send) {
    const started = performance.now();
    const timings = {};
    const mark = async (name, work) => {
      const from = performance.now();
      try { return await work(); } finally { timings[name] = Math.round(performance.now() - from); }
    };
    let transcript, heard;
    warmUp();
    try {
      heard = toTranscript(await mark('transcribe', () => transcribe(audio, type)));
      transcript = heard.text.trim();
    } catch (error) {
      console.error(`Transcription failed: ${error.message}`);
      return send({ type: 'failed', message: "Nia couldn't hear that because the transcription service failed. Try again." });
    }
    send({ type: 'heard', text: transcript });

    const read = () => readAnswer(heard, session.question, ask);
    if (session.note) return takeRetry({ session, transcript, read, mark, timings, send, started });

    const answers = [...session.answers, { text: transcript }];
    let reply = null;
    if (words(transcript).length >= 2 && !soundsDangerous(transcript)) {
      try {
        reply = (await mark('write', () => think({
          instructions: INSTRUCTIONS, schema: REPLY_SCHEMA,
          input: buildInput({ question: session.question, answers, usedOpenings: session.openings }),
        }))).reply;
      } catch (error) {
        console.error(`Writing failed: ${error.message}`);
      }
    }
    const isLast = session.answers.length === 1;
    const result = chooseLines({ transcript, reply, usedOpenings: session.openings, isLast, painfulOk: session.painfulOk });
    if (result.problems.length) console.warn(`Used a plain line: ${result.problems.join('; ')}`);

    const counts = result.kind === 'live' || result.kind === 'plain';
    if (counts) {
      // Reading starts now, while Nia talks, so her note is ready sooner.
      session.reads.push(read());
      session.answers.push({ text: transcript, followUp: result.lines[1] });
      if (result.kind === 'live') session.openings.push(opening(result.lines[0]));
    }
    // Both lines are voiced together, and the reaction is sent as soon as it's ready.
    const from = performance.now();
    const coaching = counts && isLast;
    const clips = (coaching ? result.lines.slice(0, 1) : result.lines).map((line) => voice(line));
    for (const [index, clip] of clips.entries()) {
      send({ type: 'line', ...(await clip) });
      timings[index === 0 ? 'voiceFirst' : 'voiceSecond'] = Math.round(performance.now() - from);
      if (index === 0) timings.firstLineReady = Math.round(performance.now() - started);
    }
    const next = result.kind === 'danger' ? 'end' : coaching ? await giveNote(session, mark, send) : 'answer';
    if (next === 'end') sessions.delete(session.id);
    send({ type: 'done', kind: result.kind, next, over: next === 'end', timings });
  }

  async function sayAll(lines, send) {
    for (const clip of lines.filter(Boolean).map((line) => voice(line))) send({ type: 'line', ...(await clip) });
  }

  // One note after both answers. Returns what the page should offer next.
  async function giveNote(session, mark, send) {
    if (session.painfulOk) { // nobody gets coached on how they told a painful story
      await sayAll([FIXED.gentle], send);
      return 'end';
    }
    const { note, memory, story } = await mark('note', async () => {
      const [first, second] = await Promise.all(session.reads);
      session.first = first;
      return chooseNote({ first, second, memory: memories.get(session.person) ?? { entries: [] }, attemptId: session.id });
    });
    memories.set(session.person, memory);
    if (!note) {
      await sayAll(story ? [FIXED.noNote, FIXED.wrap] : [FIXED.noStory], send);
      return 'end';
    }
    send({ type: 'note', ...note });
    await sayAll([note.kind === 'fix' && FIXED.beforeNote, note.say, note.tryThis, note.kind === 'strength' && FIXED.wrap], send);
    if (note.kind === 'strength') return 'end';
    session.note = note;
    return 'retry';
  }

  async function takeRetry({ session, transcript, read, mark, timings, send, started }) {
    if (words(transcript).length < 2) {
      await sayAll([FIXED.unheard], send);
      return send({ type: 'done', kind: 'unheard', next: 'retry', over: false, timings });
    }
    // Every answer gets the danger check, a retry too.
    const [retry, situation] = await mark('write', () => Promise.all([
      read(),
      soundsDangerous(transcript) ? 'danger' : think({
        instructions: INSTRUCTIONS, schema: REPLY_SCHEMA,
        input: buildInput({ question: session.question, answers: [{ text: transcript }] }),
      }).then(({ reply }) => reply.situation, (error) => console.error(`Safety check failed: ${error.message}`)),
    ]));
    if (situation === 'danger') {
      sessions.delete(session.id);
      return send({ type: 'done', kind: 'danger', next: 'end', over: true, timings });
    }
    const { fixed, say, moment } = checkRetry({ note: session.note, retry, first: session.first });
    const over = fixed || ++session.retries >= MAX_RETRIES;
    send({ type: 'checked', fixed, moment });
    timings.firstLineReady = Math.round(performance.now() - started);
    await sayAll([fixed || !over ? say : null, fixed ? FIXED.wrap : over ? FIXED.enough : null], send);
    if (over) sessions.delete(session.id);
    send({ type: 'done', kind: fixed ? 'fixed' : 'not yet', next: over ? 'end' : 'retry', over, timings });
  }

  const json = (response, status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  async function readBody(request, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > limit) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://localhost');
    // Only this Mac's own page may use the paid services.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? '')) return json(response, 403, { error: 'Local use only' });
    if (request.method === 'GET' && PAGE_FILES[url.pathname]) {
      const [file, type] = PAGE_FILES[url.pathname];
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return response.end(await readFile(`${HERE}public/${file}`));
    }
    if (request.method !== 'POST') return json(response, 404, { error: 'Not found' });
    if (request.headers['x-nia-demo'] !== '1') return json(response, 403, { error: 'Local use only' });

    if (url.pathname === '/start') {
      const now = Date.now();
      for (const [id, session] of sessions) if (now - session.at > SESSION_LIFE_MS) sessions.delete(id);
      const session = { id: randomUUID(), at: now, person: url.searchParams.get('person') ?? 'someone', question: QUESTION, answers: [], reads: [], openings: [], note: null, retries: 0, painfulOk: false, busy: false };
      sessions.set(session.id, session);
      const lines = await loadFixedLines().catch((error) => {
        console.error(`Voice failed: ${error.message}`);
        return Object.fromEntries(Object.entries(FIXED).map(([name, text]) => [name, { text, audio: null, starts: [] }]));
      });
      return json(response, 200, { id: session.id, lines: Object.fromEntries(PAGE_LINES.map((name) => [name, lines[name]])) });
    }
    if (url.pathname === '/timing') {
      const body = JSON.parse((await readBody(request, 2000)) ?? '{}');
      const number = (value) => (Number.isFinite(value) ? Math.round(value) : null);
      const row = { at: new Date().toISOString(), kind: String(body.kind).slice(0, 10), waitMs: number(body.waitMs), answerMs: number(body.answerMs) };
      for (const name of ['transcribe', 'write', 'voiceFirst', 'voiceSecond', 'firstLineReady', 'note']) row[name] = number(body.timings?.[name]);
      await mkdir(dataDir, { recursive: true });
      await appendFile(`${dataDir}/timings.jsonl`, `${JSON.stringify(row)}\n`);
      return json(response, 200, {});
    }
    const session = sessions.get(url.searchParams.get('id'));
    if (!session) return json(response, 404, { error: 'This conversation ended. Start again.' });
    if (url.pathname === '/choice') {
      const pick = url.searchParams.get('pick');
      if (pick === 'another') Object.assign(session, { question: FIXED.another, answers: [], reads: [], painfulOk: false });
      else if (pick === 'keep') session.painfulOk = true;
      else if (pick === 'finish') sessions.delete(session.id);
      return json(response, 200, {});
    }
    if (url.pathname !== '/turn') return json(response, 404, { error: 'Not found' });
    if (session.busy) return json(response, 409, { error: 'Nia is still working on your last answer.' });
    session.busy = true;
    try {
      const audio = await readBody(request, MAX_AUDIO);
      if (!audio) return json(response, 413, { error: 'That recording is too long. Keep it under three minutes.' });
      if (!audio.length) return json(response, 400, { error: 'The recording was empty. Try again.' });
      if (!(await takeAnswer())) return json(response, 429, { error: `The demo reached its limit of ${maxAnswers} answers.` });
      response.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
      await takeTurn(session, audio, request.headers['content-type'] ?? 'audio/webm', (event) => response.write(`${JSON.stringify(event)}\n`));
      response.end();
    } finally {
      session.busy = false;
    }
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) json(response, 500, { error: 'Something broke in the demo server.' });
      else response.end(`${JSON.stringify({ type: 'failed', message: 'Something broke in the demo server.' })}\n`);
    });
  });
  server.keepAliveTimeout = 5 * 60 * 1000; // people talk for longer than the 5 second default
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const key of ['ELEVENLABS_API_KEY', 'OPENAI_API_KEY']) if (!process.env[key]) throw new Error(`${key} is missing`);
  const port = Number(process.env.PORT ?? 4321);
  createServer({
    transcribe: services.transcribers.scribe_v3, think: services.think, speak: services.speak, ask: services.ask, warmUp: services.warmUp,
    maxAnswers: Number(process.env.NIA_MAX_ANSWERS ?? 100),
  }).listen(port, '127.0.0.1', () => console.log(`Nia is at http://localhost:${port}`));
}
