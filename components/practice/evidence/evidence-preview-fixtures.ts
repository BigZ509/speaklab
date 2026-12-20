/**
 * Fixture states for the dev-only SL-18 preview (/sl-18-preview). Timelines are
 * the SL-16 contract fixtures, which the test suite validates against the schema;
 * the matching audio is synthetic tones (scripts/generate-evidence-demo-audio.cjs).
 */
import invalidTimeline from '@/contracts/speech-timeline/v1/fixtures/invalid/dangling-word-reference.json';
import typicalTimeline from '@/contracts/speech-timeline/v1/fixtures/typical.json';
import unknownTimingTimeline from '@/contracts/speech-timeline/v1/fixtures/unknown-timing.json';
import vadConflictTimeline from '@/contracts/speech-timeline/v1/fixtures/vad-conflict.json';
import type { SpeechTimeline } from '@/speechEngine/timeline/speech-timeline';
import { evidenceFromTimeline, type EvidenceModel } from './evidence-model';
import type { AudioAvailability } from './evidence-playback';

export const EVIDENCE_PREVIEW_STATES = [
  'typical',
  'vad-conflict',
  'unknown-timing',
  'expired-audio',
  'invalid',
] as const;

export type EvidencePreviewState = (typeof EVIDENCE_PREVIEW_STATES)[number];

/** Which synthetic audio file plays for a state (matched to the fixture's duration). */
export type DemoAudio = 'typical' | 'vad-conflict';

export type EvidencePreview = {
  model: EvidenceModel;
  audio: AudioAvailability;
  demoAudio: DemoAudio | null;
  description: string;
};

// JSON imports are typed loosely; these files are schema-validated by scripts/speech-timeline.test.cjs.
const timeline = (json: unknown) => json as SpeechTimeline;

export function evidencePreview(state: EvidencePreviewState): EvidencePreview {
  switch (state) {
    case 'typical':
      return {
        model: evidenceFromTimeline(timeline(typicalTimeline)),
        audio: 'available',
        demoAudio: 'typical',
        description: 'Filler at 0.20 s, pause at 0.50 s, repetition at 0.90 s.',
      };
    case 'vad-conflict':
      return {
        model: evidenceFromTimeline(timeline(vadConflictTimeline)),
        audio: 'available',
        demoAudio: 'vad-conflict',
        description: 'Filler at 0.80 s that the speech detector heard as silence.',
      };
    case 'unknown-timing':
      return {
        model: evidenceFromTimeline(timeline(unknownTimingTimeline)),
        audio: 'available',
        demoAudio: 'vad-conflict',
        description: 'Mixed: “um” has no timestamp, so it can be read but not played; “like” is playable.',
      };
    case 'expired-audio':
      return {
        model: evidenceFromTimeline(timeline(typicalTimeline)),
        audio: 'expired',
        demoAudio: null,
        description: 'Same events, but the audio is gone: times stay visible, nothing is playable.',
      };
    case 'invalid':
      return {
        model: evidenceFromTimeline(timeline(invalidTimeline)),
        audio: 'available',
        demoAudio: 'typical',
        description: 'An event points at a word that doesn’t exist, so evidence is withheld.',
      };
  }
}
