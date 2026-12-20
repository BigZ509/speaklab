/**
 * Pure playback rules for evidence items: when an item can be played, where the
 * seek lands, and which items are under the playhead. The hook that talks to the
 * real player is hooks/use-evidence-playback.ts.
 */
import type { EvidenceItem } from './evidence-model';

/** Playback starts this long before an event so it is heard in context. The card still shows the event's own time. */
export const SEEK_LEAD_IN_MS = 300;

export type AudioAvailability = 'available' | 'expired' | 'not-saved' | 'none';

export type PlaybackStatus =
  | { status: 'unavailable'; reason: 'expired' | 'not-saved' | 'none' }
  | { status: 'loading' }
  | { status: 'failed'; reason: 'load-failed' | 'seek-failed' }
  /** durationMs is null when the player can't report a finite length (e.g. some web streams). */
  | { status: 'ready'; durationMs: number | null };

export type SeekUnavailableReason =
  | 'timing-unknown'
  | 'no-audio'
  | 'audio-expired'
  | 'audio-not-saved'
  | 'loading'
  | 'playback-failed'
  | 'seek-unsupported'
  | 'beyond-audio';

export type SeekAction =
  | { enabled: true; targetSeconds: number; audioEndsEarly: boolean }
  | { enabled: false; reason: SeekUnavailableReason };

/** Inputs read from the player, already checked to belong to the current player. */
export type PlayerSnapshot = {
  isLoaded: boolean;
  durationSeconds: number;
  error: string | null;
};

export function derivePlaybackStatus(
  audio: AudioAvailability,
  player: PlayerSnapshot | null,
  seekFailed: boolean,
): PlaybackStatus {
  if (audio !== 'available') return { status: 'unavailable', reason: audio };
  if (seekFailed) return { status: 'failed', reason: 'seek-failed' };
  if (player?.error) return { status: 'failed', reason: 'load-failed' };
  if (!player?.isLoaded) return { status: 'loading' };
  const { durationSeconds } = player;
  return {
    status: 'ready',
    durationMs: Number.isFinite(durationSeconds) && durationSeconds > 0 ? Math.round(durationSeconds * 1000) : null,
  };
}

export function resolveSeekAction(item: EvidenceItem, playback: PlaybackStatus): SeekAction {
  if (item.timing.timeStatus !== 'known') return { enabled: false, reason: 'timing-unknown' };

  switch (playback.status) {
    case 'unavailable':
      return {
        enabled: false,
        reason: playback.reason === 'expired' ? 'audio-expired' : playback.reason === 'not-saved' ? 'audio-not-saved' : 'no-audio',
      };
    case 'loading':
      return { enabled: false, reason: 'loading' };
    case 'failed':
      return { enabled: false, reason: playback.reason === 'seek-failed' ? 'seek-unsupported' : 'playback-failed' };
    case 'ready': {
      const { startMs, endMs } = item.timing;
      const { durationMs } = playback;
      if (durationMs !== null && startMs >= durationMs) return { enabled: false, reason: 'beyond-audio' };
      return {
        enabled: true,
        targetSeconds: Math.max(0, startMs - SEEK_LEAD_IN_MS) / 1000,
        audioEndsEarly: durationMs !== null && endMs > durationMs,
      };
    }
  }
}

/** Items whose half-open [start, end) contains the playhead. */
export function activeItemIds(items: readonly EvidenceItem[], positionMs: number | null): string[] {
  if (positionMs === null) return [];
  return items
    .filter(item => item.timing.timeStatus === 'known' && item.timing.startMs <= positionMs && positionMs < item.timing.endMs)
    .map(item => item.id);
}

/** The slice of an expo-audio player the seek controller uses. */
export type SeekablePlayer = {
  seekTo: (seconds: number, toleranceMillisBefore?: number, toleranceMillisAfter?: number) => Promise<void>;
  play: () => void;
  pause: () => void;
};

export type SeekOutcome = 'played' | 'superseded' | 'failed';

/**
 * Serialises seeks so only the latest request may start playback. A newer tap,
 * a pause, or a new recording (invalidate) supersedes any seek still in flight.
 */
export function createSeekController({ prepareAudio }: { prepareAudio: () => Promise<unknown> }) {
  let generation = 0;

  return {
    invalidate() {
      generation += 1;
    },

    pause(player: SeekablePlayer) {
      generation += 1;
      player.pause();
    },

    async seek(player: SeekablePlayer, targetSeconds: number): Promise<SeekOutcome> {
      const request = ++generation;
      try {
        await prepareAudio();
        // Zero tolerance: without it iOS may land anywhere near the target.
        await player.seekTo(targetSeconds, 0, 0);
        if (request !== generation) return 'superseded';
        player.play();
        return 'played';
      } catch {
        return request === generation ? 'failed' : 'superseded';
      }
    },
  };
}

export type SeekController = ReturnType<typeof createSeekController>;
