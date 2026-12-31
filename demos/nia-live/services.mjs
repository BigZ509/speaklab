// The only file that talks to outside services. Keys come from the environment.
const VOICE = 'cgSgspJ2msm6clMCkdW9'; // Jessica
const VOICE_MODEL = 'eleven_flash_v2_5';

async function request(name, url, options, timeoutMs) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${name} returned ${response.status}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

const eleven = () => ({ 'xi-api-key': process.env.ELEVENLABS_API_KEY });
const openai = () => ({ Authorization: `Bearer ${process.env.OPENAI_API_KEY}` });

function audioForm(audio, type, fields) {
  const form = new FormData();
  const extension = type.includes('mp4') ? 'm4a' : type.includes('mpeg') ? 'mp3' : type.includes('wav') ? 'wav' : 'webm';
  form.append('file', new Blob([audio], { type }), `answer.${extension}`);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
}

export const transcribers = {
  async scribe_v3(audio, type) {
    const body = audioForm(audio, type, { model_id: 'scribe_v3', timestamps_granularity: 'word', tag_audio_events: 'false', language_code: 'en' });
    const data = await request('Scribe', 'https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: eleven(), body }, 15000);
    return { text: data.text ?? '', words: (data.words ?? []).filter((w) => w.type === 'word') };
  },
  async 'gpt-transcribe'(audio, type) {
    const body = audioForm(audio, type, { model: 'gpt-transcribe' });
    const data = await request('gpt-transcribe', 'https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: openai(), body }, 15000);
    return { text: data.text ?? '', words: [] };
  },
};

// Reads an answer for the coaching engine.
export const ask = async (instructions, input, schema) => (await think({ instructions, input, schema, timeoutMs: 6000 })).reply;

export async function think({ model = 'gpt-6-luna', effort = 'none', instructions, input, schema, timeoutMs = 4000 }) {
  const data = await request('GPT', 'https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { ...openai(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, instructions, input, store: false, max_output_tokens: 1500, reasoning: { effort },
      text: { format: { type: 'json_schema', name: 'nia_reply', strict: true, schema } },
    }),
  }, timeoutMs);
  const text = (data.output ?? []).flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  return { reply: JSON.parse(text), usage: data.usage };
}

// Opens the connection to GPT while the answer is still being transcribed. Costs nothing.
export const warmUp = () => fetch('https://api.openai.com/v1/models/gpt-6-luna', { headers: openai(), signal: AbortSignal.timeout(3000) }).then((r) => r.text()).catch(() => {});

export async function speak(text) {
  const data = await request('Voice', `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { ...eleven(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: VOICE_MODEL }),
  }, 8000);
  return { text, audio: data.audio_base64, starts: data.alignment?.character_start_times_seconds ?? [] };
}
