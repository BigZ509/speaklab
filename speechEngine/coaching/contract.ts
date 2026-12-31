import type { CheckId, Evidence } from "../findings/detectors";
import type { SpeechTimeline, TimelineWord } from "../timeline/speech-timeline";
import type { CheckStatus, Coaching, Focus } from "./coach";

// What the coaching endpoint sends to the app (#54).
// Meaning and open questions: docs/contracts/interview-coaching-v1.md.

export const COACHING_SCHEMA_VERSION = 1;

// The engine counts words by position. The app uses ids from the turn's speech
// timeline, so it can highlight and play the same moment.
export type EvidenceRef =
    | { kind: "words"; turnId: string; wordIds: string[] }
    | { kind: "event"; turnId: string; eventId: string } // for pauses and fillers; not sent yet
    | { kind: "missing"; turnId: string; afterWordId: string | null }; // null means before the first word

export type CoachingResponse = {
    schemaVersion: typeof COACHING_SCHEMA_VERSION;
    engineVersion: string;
    checks: { id: CheckId; status: CheckStatus }[];
    focus: {
        findingId: string;
        kind: Focus["kind"];
        say: string;
        tryThis: string | null;
        evidence: EvidenceRef[];
    } | null; // null when there is nothing true and useful to say
};

// `timeline` must come from the same transcript that was coached.
export function toCoachingResponse(
    { engineVersion, checks, focus }: Coaching,
    { turnId, timeline }: { turnId: string; timeline: SpeechTimeline }
): CoachingResponse {
    return {
        schemaVersion: COACHING_SCHEMA_VERSION,
        engineVersion,
        checks,
        focus: focus && {
            findingId: `${turnId}:${focus.about}`,
            kind: focus.kind,
            say: focus.say,
            tryThis: focus.tryThis,
            evidence: focus.evidence.map(item => toEvidenceRef(item, turnId, wordsOf(timeline)))
        }
    };
}

function toEvidenceRef(evidence: Evidence, turnId: string, words: TimelineWord[]): EvidenceRef {
    if (evidence.kind === "missing") {
        const { afterWordIndex } = evidence;
        return { kind: "missing", turnId, afterWordId: afterWordIndex === -1 ? null : wordIdAt(words, afterWordIndex) };
    }

    const { startWordIndex, endWordIndex } = evidence;
    const wordIds = [];
    for (let index = startWordIndex; index <= endWordIndex; index++) {
        wordIds.push(wordIdAt(words, index));
    }

    return { kind: "words", turnId, wordIds };
}

function wordsOf({ transcript }: SpeechTimeline): TimelineWord[] {
    if (transcript.status !== "available") {
        throw new Error("Coaching needs a timeline with a transcript.");
    }

    return transcript.words;
}

// Pointing at the wrong moment is worse than failing, so do not guess.
function wordIdAt(words: TimelineWord[], index: number): string {
    const word = words[index];
    if (!word) {
        throw new Error(`Coaching points at word ${index}, but the timeline has ${words.length} words.`);
    }

    return word.id;
}
