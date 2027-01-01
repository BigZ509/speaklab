import type { TranscriptResults } from '@/scripts/types/types';
import { mapAnswer } from '@/speechEngine/answer-map/answer-map';
import { coach, type CoachingMemory, type Focus } from '@/speechEngine/coaching/coach';
import { detectFindings, evidenceOfFix, type DetectorInput, type Evidence } from '@/speechEngine/findings/detectors';
import { line, type LineKey, type Spoken } from './lines';
import type { Mark, Moment, Story } from './story';

/**
 * Turns real answers into a follow-up, one note and a check on the retry.
 * The feedback engine decides; this only matches its decision to a line and a place on the page.
 * It runs on the phone until the interview endpoints exist (#64).
 */
export type Reading = DetectorInput & { uri: string };

export const readAnswer = (transcript: TranscriptResults, uri: string): Reading => ({
  transcript,
  map: mapAnswer(transcript),
  questionKind: 'behavioral',
  uri,
});

const MIN_WORDS = 3;
/** Too little to work with, such as a cough or "um". */
export const heardNothing = ({ words }: TranscriptResults) => words.length < MIN_WORDS;

const SHORT_ANSWER = 20;
/** Follows Nia's guide: their own part first, then the result, then something she is curious about. */
export function followUpFor(first: Reading, asked: number): Spoken[] {
  if (first.transcript.words.length < SHORT_ANSWER) return [line('ask-more')];
  const found = detectFindings(first).map((f) => f.kind);
  const next: LineKey = found.includes('we_hides_you')
    ? 'ask-your-part'
    : found.includes('no_result')
      ? 'ask-result'
      : asked % 2
        ? 'ask-differently'
        : 'ask-hardest';
  return [line('with-you'), line(next)];
}

type About = NonNullable<Focus['about']> | 'late_result' | 'late_part';
type Coached = Pick<Story, 'answer' | 'firstAnswer' | 'moments' | 'note' | 'about' | 'mark' | 'retell' | 'retryLabel' | 'retryPrompt'>;

const plans: Record<About, { label: string; prompt: string; fixed: Spoken }> = {
  no_result: { label: 'Add the ending', prompt: 'Just the ending. What changed?', fixed: line('fixed-result') },
  we_hides_you: { label: 'Say your part', prompt: 'Just that step. What did you do?', fixed: line('fixed-part') },
  result_buried: { label: 'Try a new opening', prompt: 'Just the opening. Start with how it turned out.', fixed: line('fixed-opening') },
  result_rushed: { label: 'Say that line again', prompt: 'Just that line. Give it some room.', fixed: line('fixed-rushed') },
  too_short: { label: 'Tell me more', prompt: 'What was going on, and what did you do?', fixed: line('fixed-short') },
  late_result: { label: 'Tell it again', prompt: 'The whole story, with that line in it.', fixed: line('fixed-result') },
  late_part: { label: 'Tell it again', prompt: 'The whole story, with your part in it.', fixed: line('fixed-part') },
  clear_result: { label: '', prompt: '', fixed: line('not-yet') },
  own_step: { label: '', prompt: '', fixed: line('not-yet') },
};

/** Both answers as one, for when the first alone leaves the engine unsure. */
function join(first: Reading, second: Reading): DetectorInput {
  const offset = first.transcript.words.length;
  const gap = (first.transcript.words[offset - 1]?.end ?? 0) + 1;
  return {
    questionKind: 'behavioral',
    transcript: {
      text: `${first.transcript.text} ${second.transcript.text}`,
      words: [
        ...first.transcript.words,
        ...second.transcript.words.map((w) => ({ ...w, start: w.start + gap, end: w.end + gap })),
      ],
    },
    map: {
      ...first.map,
      splitBy: first.map.splitBy === 'punctuation' ? second.map.splitBy : 'gaps',
      sentences: [
        ...first.map.sentences,
        ...second.map.sentences.map((s) => ({
          ...s,
          number: s.number + first.map.sentences.length,
          startWordIndex: s.startWordIndex + offset,
          endWordIndex: s.endWordIndex + offset,
        })),
      ],
    },
  };
}

function sentenceOf({ map }: DetectorInput, evidence: Evidence): number {
  const word = evidence.kind === 'words' ? evidence.startWordIndex : evidence.afterWordIndex;
  return Math.max(0, map.sentences.findIndex((s) => word >= s.startWordIndex && word <= s.endWordIndex));
}

const momentsOf = ({ map, transcript, uri }: Reading): Moment[] =>
  map.sentences.map((s) => ({
    uri,
    from: transcript.words[s.startWordIndex].start,
    to: transcript.words[s.endWordIndex].end,
  }));

export const wholeMoment = ({ transcript, uri }: Reading): Moment => ({
  uri,
  from: transcript.words[0]?.start ?? 0,
  to: transcript.words[transcript.words.length - 1]?.end ?? 0,
});

/** Chooses one thing to say after both answers, and marks it on the page. */
export function coachAnswers(
  { first, second, attemptId }: { first: Reading; second: Reading; attemptId: string },
  memory: CoachingMemory,
): { coached: Coached; memory: CoachingMemory } {
  const both = join(first, second);
  const page = {
    answer: both.map.sentences.map((s) => s.text.trim()),
    firstAnswer: first.map.sentences.length,
    moments: [...momentsOf(first), ...momentsOf(second)],
  };
  const noted = (about: About | null, note: LineKey, mark: Mark | null, retell = false): Coached => ({
    ...page,
    note: line(note),
    about,
    mark,
    retell,
    retryLabel: about ? plans[about].label : '',
    retryPrompt: about ? plans[about].prompt : '',
  });

  const opening = coach({ ...first, attemptId }, memory);
  const focus = opening.coaching.focus;

  // The follow-up supplied what the first answer left out.
  if (focus?.kind === 'fix' && (focus.about === 'no_result' || focus.about === 'we_hides_you')) {
    const supplied = evidenceOfFix(focus.about, second, first);
    if (supplied) {
      const late = focus.about === 'no_result' ? 'late_result' : 'late_part';
      const sentence = page.firstAnswer + sentenceOf(second, supplied[0]);
      const note = late === 'late_result' ? 'note-late-result' : 'note-late-part';
      return { memory: opening.memory, coached: noted(late, note, { kind: 'move', sentence, slot: 'Put it in the story' }, true) };
    }
  }

  // Unsure about the first answer alone: the follow-up may settle it.
  const settled = focus?.kind === 'ask' || !focus;
  const input = settled ? both : first;
  const chosen = settled ? coach({ ...both, attemptId }, memory) : opening;
  const final = chosen.coaching.focus;
  if (!final) return { memory: chosen.memory, coached: noted(null, 'note-nothing', null) };

  const sentence = final.evidence.length ? sentenceOf(input, final.evidence[0]) : page.answer.length - 1;
  const result = (): Coached => {
    switch (final.about) {
      case 'clear_result':
        return noted(null, 'note-keep-result', { kind: 'keep', sentence });
      case 'own_step':
        return noted(null, 'note-keep-part', { kind: 'keep', sentence });
      case 'too_short':
        return noted('too_short', 'note-short', { kind: 'missing', sentence, slot: 'What else happened?' });
      case 'we_hides_you':
        return noted('we_hides_you', 'note-your-part', { kind: 'again', sentence, slot: final.tryThis ?? 'What did you do?' });
      case 'result_rushed':
        return noted('result_rushed', 'note-rushed', { kind: 'again', sentence, slot: final.tryThis ?? 'Say it slower' });
      case 'result_buried':
        return noted('result_buried', 'coaching', { kind: 'move', sentence, slot: 'Open here' });
      case 'no_result':
        return final.kind === 'fix'
          ? noted('no_result', 'note-no-result', { kind: 'missing', sentence, slot: final.tryThis ?? 'What changed?' })
          : noted('no_result', 'note-unsure-result', { kind: 'missing', sentence: page.answer.length - 1, slot: 'How did it turn out?' });
    }
  };
  return { memory: chosen.memory, coached: result() };
}

const ENOUGH_MORE = 8;
/** Whether the retry did the one thing Nia asked for. She never looks for anything new. */
export function checkRetry(about: string, retry: Reading, first: Reading): { fixed: boolean; cleared: Spoken } {
  const plan = plans[about as About];
  const base = about === 'late_result' ? 'no_result' : about === 'late_part' ? 'we_hides_you' : about;
  const fixed =
    base === 'too_short'
      ? retry.transcript.words.length >= ENOUGH_MORE
      : evidenceOfFix(base as 'no_result', retry, first) !== null;
  return { fixed, cleared: fixed ? plan.fixed : line('not-yet') };
}
