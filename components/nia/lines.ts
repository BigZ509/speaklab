import timing from './voice-timing.json';
import type { Line } from './speech';

/** Something Nia says. Without a clip it shows as text, which is also what happens if her voice fails. */
export type Spoken = { text: string; line?: Line; audio?: number };
export type LineKey = keyof typeof timing;

// Recorded once by scripts/voice/record_lines.py. Replies written for each answer need the backend (#64).
const clips: Record<LineKey, number> = {
  welcome: require('../../assets/audio/nia/welcome.mp3'),
  question: require('../../assets/audio/nia/question.mp3'),
  reaction: require('../../assets/audio/nia/reaction.mp3'),
  'follow-up': require('../../assets/audio/nia/follow-up.mp3'),
  coaching: require('../../assets/audio/nia/coaching.mp3'),
  'fixed-opening': require('../../assets/audio/nia/fixed-opening.mp3'),
  'ask-job': require('../../assets/audio/nia/ask-job.mp3'),
  'q-complex-idea': require('../../assets/audio/nia/q-complex-idea.mp3'),
  'q-conflict-resolution': require('../../assets/audio/nia/q-conflict-resolution.mp3'),
  'q-ownership-mistake': require('../../assets/audio/nia/q-ownership-mistake.mp3'),
  'q-solve-problem': require('../../assets/audio/nia/q-solve-problem.mp3'),
  'q-help-teammate': require('../../assets/audio/nia/q-help-teammate.mp3'),
  'q-tight-deadline': require('../../assets/audio/nia/q-tight-deadline.mp3'),
  'q-hard-feedback': require('../../assets/audio/nia/q-hard-feedback.mp3'),
  'q-proud-work': require('../../assets/audio/nia/q-proud-work.mp3'),
  'with-you': require('../../assets/audio/nia/with-you.mp3'),
  'ask-more': require('../../assets/audio/nia/ask-more.mp3'),
  'ask-result': require('../../assets/audio/nia/ask-result.mp3'),
  'ask-your-part': require('../../assets/audio/nia/ask-your-part.mp3'),
  'ask-hardest': require('../../assets/audio/nia/ask-hardest.mp3'),
  'ask-differently': require('../../assets/audio/nia/ask-differently.mp3'),
  'note-no-result': require('../../assets/audio/nia/note-no-result.mp3'),
  'note-unsure-result': require('../../assets/audio/nia/note-unsure-result.mp3'),
  'note-your-part': require('../../assets/audio/nia/note-your-part.mp3'),
  'note-rushed': require('../../assets/audio/nia/note-rushed.mp3'),
  'note-late-result': require('../../assets/audio/nia/note-late-result.mp3'),
  'note-late-part': require('../../assets/audio/nia/note-late-part.mp3'),
  'note-short': require('../../assets/audio/nia/note-short.mp3'),
  'note-keep-result': require('../../assets/audio/nia/note-keep-result.mp3'),
  'note-keep-part': require('../../assets/audio/nia/note-keep-part.mp3'),
  'note-nothing': require('../../assets/audio/nia/note-nothing.mp3'),
  'fixed-result': require('../../assets/audio/nia/fixed-result.mp3'),
  'fixed-part': require('../../assets/audio/nia/fixed-part.mp3'),
  'fixed-rushed': require('../../assets/audio/nia/fixed-rushed.mp3'),
  'fixed-short': require('../../assets/audio/nia/fixed-short.mp3'),
  'not-yet': require('../../assets/audio/nia/not-yet.mp3'),
  'didnt-catch': require('../../assets/audio/nia/didnt-catch.mp3'),
  'drop-note': require('../../assets/audio/nia/drop-note.mp3'),
};

export const line = (key: LineKey): Spoken => ({
  text: timing[key].text,
  line: timing[key],
  audio: clips[key],
});
