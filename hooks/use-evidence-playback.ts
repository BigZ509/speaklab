import { useAudioPlayerStatus, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useState } from 'react';
import type { EvidencePlaybackView } from '@/components/practice/evidence/evidence-panel';
import {
  createSeekController,
  derivePlaybackStatus,
  type AudioAvailability,
} from '@/components/practice/evidence/evidence-playback';
import { configureAudioSession } from '@/utils/audio-session';

/** Status updates this often while evidence is shown, so a 100 ms event isn't skipped. */
export const EVIDENCE_STATUS_INTERVAL_MS = 100;

/**
 * Connects an expo-audio player to the evidence panel: tap-to-seek with a lead-in,
 * pause, selection, and failure states. Uses the screen's existing player.
 */
export function useEvidencePlayback(player: AudioPlayer, audio: AudioAvailability): EvidencePlaybackView {
  const status = useAudioPlayerStatus(player);
  // After the source changes, the hook can briefly report the previous player's status.
  const current = status.id === player.id ? status : null;

  const [controller] = useState(() => createSeekController({ prepareAudio: configureAudioSession }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seekFailed, setSeekFailed] = useState(false);

  // A new player means a new recording: forget the old selection and failures.
  const [trackedPlayer, setTrackedPlayer] = useState(player);
  if (trackedPlayer !== player) {
    setTrackedPlayer(player);
    setSelectedId(null);
    setSeekFailed(false);
  }
  // ...and drop any seek still in flight for the old one.
  useEffect(() => () => controller.invalidate(), [controller, player]);

  const onSeek = useCallback(
    async (itemId: string, targetSeconds: number) => {
      setSelectedId(itemId);
      const outcome = await controller.seek(player, targetSeconds);
      if (outcome === 'failed') setSeekFailed(true);
    },
    [controller, player],
  );

  const onPause = useCallback(() => controller.pause(player), [controller, player]);

  const onPlayFromStart = useCallback(async () => {
    setSelectedId(null);
    const outcome = await controller.seek(player, 0);
    if (outcome === 'failed') setSeekFailed(true);
  }, [controller, player]);

  // Retrying from a user tap also recovers web playback that the browser blocked.
  const onRetry = useCallback(() => {
    setSeekFailed(false);
    if (current?.error) player.play();
  }, [current?.error, player]);

  return {
    status: derivePlaybackStatus(
      audio,
      current && { isLoaded: current.isLoaded, durationSeconds: current.duration, error: current.error ?? null },
      seekFailed,
    ),
    positionMs: current ? Math.round(current.currentTime * 1000) : null,
    playing: current?.playing ?? false,
    selectedId,
    onSeek,
    onPause,
    onRetry,
    onPlayFromStart,
  };
}
