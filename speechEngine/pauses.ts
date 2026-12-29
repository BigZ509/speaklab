import { TranscriptResults } from "@/scripts/types/types";

export type PauseCandidate = {
    start: number;
    end: number;
    durationSeconds: number;
    afterWordIndex: number;
    beforeWordIndex: number;
};

// Starting point only. #22 decides the real limit from human-reviewed audio.
export const PROVISIONAL_MIN_PAUSE_SECONDS = 0.7;

const roundToMs = (seconds: number) => Math.round(seconds * 1000) / 1000;

// Find long gaps between words. These are candidates, not confirmed pauses:
// transcription can stretch words over silence or drop an "um" inside a gap.
// Do not show them to users until #22 has checked their accuracy.
export function pauseCandidates(
    transcript: TranscriptResults,
    { minSeconds = PROVISIONAL_MIN_PAUSE_SECONDS }: { minSeconds?: number } = {}
): PauseCandidate[] {
    const candidates: PauseCandidate[] = [];
    let speechEnd: number | null = null;

    transcript.words.forEach((word, index) => {
        const usable = Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start;

        // An unusable time hides what happened around it, so start again after it.
        if (!usable) {
            speechEnd = null;
            return;
        }

        if (speechEnd !== null) {
            const durationSeconds = roundToMs(word.start - speechEnd);

            if (durationSeconds >= minSeconds) {
                candidates.push({
                    start: speechEnd,
                    end: word.start,
                    durationSeconds,
                    afterWordIndex: index - 1,
                    beforeWordIndex: index
                });
            }
        }

        speechEnd = speechEnd === null ? word.end : Math.max(speechEnd, word.end);
    });

    return candidates;
}
