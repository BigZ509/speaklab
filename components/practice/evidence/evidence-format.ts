/**
 * User-facing copy for evidence items. Wording stays honest about what each item
 * is: a model prediction, a rule match or a derived value. Never a measurement,
 * and never a coaching judgement.
 */
import type { Producer, Timing } from '@/speechEngine/timeline/speech-timeline';
import type { EvidenceItem } from './evidence-model';
import type { SeekAction, SeekUnavailableReason } from './evidence-playback';

/** "0.25 s". Two decimals so a 100 ms event isn't shown as "0.0–0.1 s". */
export function formatSecondsMs(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatTimeRange(timing: Timing): string {
  if (timing.timeStatus !== 'known') return 'Timing unavailable';
  return `${(timing.startMs / 1000).toFixed(2)}–${formatSecondsMs(timing.endMs)}`;
}

const KIND_LABELS: Record<EvidenceItem['sourceType'], string> = {
  FILLED_PAUSE: 'Filled pause',
  CONTEXTUAL_FILLER: 'Contextual filler',
  FILLER_CANDIDATE: 'Possible filler',
  LEGACY_FILLER: 'Possible filler',
  REPETITION: 'Repetition',
  PAUSE: 'Pause',
  LEGACY_PAUSE: 'Pause',
  RESTART: 'Restart',
  DISCOURSE_MARKER: 'Discourse marker',
};

export function kindLabel(item: EvidenceItem): string {
  return KIND_LABELS[item.sourceType];
}

/** What kind of claim this is, e.g. "Model prediction" or "Rule-based candidate". */
export function provenanceLabel(item: EvidenceItem): string {
  if (item.candidate) return 'Rule-based candidate';
  if (item.basis === 'model-prediction') return 'Model prediction';
  if (item.basis === 'derived-rule') return item.kind === 'pause' ? 'Derived pause' : 'Derived by rule';
  return 'Source not recorded';
}

export function producerLabel(producer: Producer | null): string | null {
  if (!producer) return null;
  const parts = [producer.model ?? producer.provider, producer.modelVersion && `v${producer.modelVersion}`].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : null;
}

export function confidenceLabel(confidence: number | null): string {
  return confidence === null ? 'Confidence not provided' : `Confidence ${Math.round(confidence * 100)}%`;
}

/** Reasons to be careful with this item, derived from its fields so they can't drift. */
export function uncertaintyNotes(item: EvidenceItem, action?: SeekAction): string[] {
  const notes: string[] = [];
  if (item.timing.timeStatus !== 'known') notes.push('Timing unavailable — this event can be read but not played.');
  if (item.conflictCount > 0) notes.push('Timing uncertain — speech detection heard silence where a word was placed.');
  if (item.candidate) notes.push('Matched a filler-word rule; it may be an ordinary use of the word.');
  if (action?.enabled && action.audioEndsEarly) notes.push('The saved audio ends before this event does.');
  return notes;
}

const UNAVAILABLE_COPY: Record<SeekUnavailableReason, string> = {
  'timing-unknown': 'Timing unavailable',
  'no-audio': 'No audio attached',
  'audio-expired': 'Audio expired on this device',
  'audio-not-saved': 'Audio was not saved',
  loading: 'Loading audio…',
  'playback-failed': 'Playback isn’t available',
  'seek-unsupported': 'Jumping to a moment isn’t supported here',
  'beyond-audio': 'After the end of the saved audio',
};

export function unavailableCopy(reason: SeekUnavailableReason): string {
  return UNAVAILABLE_COPY[reason];
}

export function accessibilityLabel(item: EvidenceItem, action: SeekAction): string {
  const parts = [kindLabel(item)];
  if (item.text) parts.push(`“${item.text}”`);
  parts.push(formatTimeRange(item.timing), provenanceLabel(item));
  parts.push(...uncertaintyNotes(item, action));
  if (!action.enabled && action.reason !== 'timing-unknown') parts.push(unavailableCopy(action.reason));
  return parts.join('. ');
}
