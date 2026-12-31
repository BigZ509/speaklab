import type { TranscriptResults } from "@/scripts/types/types";
import type { AnswerMap, MappedSentence } from "../answer-map/answer-map";
import { wordingSignals } from "../wording";

export const DETECTORS_VERSION = "detectors-2026-12";

export type CheckId = "answers_question" | "specific_story" | "clear_i" | "has_result" | "easy_to_follow";
export type QuestionKind = "behavioral" | "other";

// Positions in the transcript's word list, so feedback can quote and play them.
export type Evidence =
    | { kind: "words"; startWordIndex: number; endWordIndex: number }
    | { kind: "missing"; afterWordIndex: number };

export type Finding = {
    kind: "no_result" | "result_buried" | "we_hides_you" | "result_rushed";
    check: CheckId;
    severity: "high" | "medium";
    confidence: "high" | "low";
    confidenceReason: string;
    evidence: Evidence[];
    facts: Record<string, number>;
};

export type DetectorInput = {
    transcript: TranscriptResults;
    map: AnswerMap;
    questionKind: QuestionKind;
};

// Starting points, to be set from labeled answers (#58, #63).
const LIMITS = {
    minWords: 20,
    buriedMinSeconds: 45,
    buriedStartsAfter: 0.75,
    buriedMaxShare: 0.15,
    rushedMinWords: 8,
    rushedMinSeconds: 2,
    rushedMinOtherWords: 25,
    rushedPossible: 1.25,
    rushedSure: 1.35
};

// Look for problems in one answer. Story checks fit behavioral questions only.
export function detectFindings(input: DetectorInput): Finding[] {
    if (input.questionKind !== "behavioral" || input.transcript.words.length < LIMITS.minWords) {
        return [];
    }

    const found = [noResult(input), weHidesYou(input), resultBuried(input), resultRushed(input)]
        .filter(finding => finding !== null);

    // Without real sentences, the labels underneath are shaky too.
    return input.map.splitBy === "punctuation"
        ? found
        : found.map(finding => ({ ...finding, confidence: "low", confidenceReason: "sentences were guessed from gaps" }));
}

// Words that show an earlier problem is really gone. Null means we cannot tell:
// a finding that did not fire is not proof on its own.
// Pass the first answer when checking a retry. A retry can be one line long, and
// then its speed is compared with the rest of that first answer.
export function evidenceOfFix(kind: Finding["kind"], input: DetectorInput, firstAnswer?: DetectorInput): Evidence[] | null {
    const { map } = input;
    if (input.questionKind !== "behavioral" || map.splitBy !== "punctuation") return null;

    const results = withLabel(map, "result");
    const ownStep = withLabel(map, "action").find(step => isOwnStep(input, step));
    const place = placementOf(input);
    const speed = resultSpeed(input) ?? (firstAnswer ? resultSpeed(input, firstAnswer) : null);

    if (kind === "no_result") return results.length > 0 ? results.map(wordsOf) : null;
    if (kind === "we_hides_you") return ownStep ? [wordsOf(ownStep)] : null;
    if (kind === "result_rushed") {
        return speed && speed.timesFaster < LIMITS.rushedPossible ? results.map(wordsOf) : null;
    }

    return place && Number.isFinite(place.startsAtShare) && !place.lateAndQuick ? results.map(wordsOf) : null;
}

// An unsure finding may become a question, but never the main advice.
export function findingsThatCanLead(findings: Finding[]): Finding[] {
    return findings.filter(finding => finding.confidence === "high");
}

const withLabel = (map: AnswerMap, label: MappedSentence["label"]) =>
    map.sentences.filter(sentence => sentence.label === label);

const wordCount = (sentence: MappedSentence) => sentence.endWordIndex - sentence.startWordIndex + 1;

const wordsOf = ({ startWordIndex, endWordIndex }: MappedSentence): Evidence =>
    ({ kind: "words", startWordIndex, endWordIndex });

function noResult({ map }: DetectorInput): Finding | null {
    if (withLabel(map, "result").length > 0) return null;

    const actions = withLabel(map, "action");
    const unsure = withLabel(map, "unsure").length;
    const sure = unsure === 0 && actions.length > 0;
    const last = actions[actions.length - 1] ?? map.sentences[map.sentences.length - 1];

    return {
        kind: "no_result",
        check: "has_result",
        severity: "high",
        confidence: sure ? "high" : "low",
        confidenceReason: sure ? "every sentence was read and none is a result" : "a result may be in a part we could not read",
        evidence: [{ kind: "missing", afterWordIndex: last.endWordIndex }],
        facts: { unsureSentences: unsure }
    };
}

// "I called" and "my part was" are the speaker's step; "we showed my manager" is not.
function isOwnStep({ transcript }: Pick<DetectorInput, "transcript">, step: MappedSentence): boolean {
    const saysI = wordingSignals(transcript).firstPersonSingular.some(index =>
        index >= step.startWordIndex && index <= step.endWordIndex && /^\W*i\b/i.test(transcript.words[index].word));

    return saysI || /\bmy (?:part|role|job) was\b/i.test(step.text);
}

function weHidesYou({ transcript, map }: DetectorInput): Finding | null {
    const { firstPersonSingular, firstPersonPlural } = wordingSignals(transcript);
    const inside = (sentence: MappedSentence) => (index: number) =>
        index >= sentence.startWordIndex && index <= sentence.endWordIndex;

    const actions = withLabel(map, "action");
    const weSteps = actions.filter(step => firstPersonPlural.some(inside(step)));
    const hasOwnStep = actions.some(step => isOwnStep({ transcript }, step));

    if (weSteps.length < 2 || hasOwnStep) return null;

    const maybeOwnStep = withLabel(map, "unsure").some(sentence => firstPersonSingular.some(inside(sentence)));

    return {
        kind: "we_hides_you",
        check: "clear_i",
        severity: "high",
        confidence: maybeOwnStep ? "low" : "high",
        confidenceReason: maybeOwnStep ? "a part we could not read mentions the speaker" : "no step says what the speaker did",
        evidence: weSteps.map(step => {
            const index = firstPersonPlural.find(inside(step)) as number;
            return { kind: "words", startWordIndex: index, endWordIndex: index };
        }),
        facts: { weSteps: weSteps.length }
    };
}

// Ending on the result is normal. "Buried" is for long answers that give it one
// quick line at the very end.
function placementOf({ transcript, map }: DetectorInput) {
    const results = withLabel(map, "result");
    if (results.length === 0) return null;

    const { words } = transcript;
    const first = results[0];
    const answerStart = words[0].start;
    const seconds = words[words.length - 1].end - answerStart;
    const startsAtShare = (words[first.startWordIndex].start - answerStart) / seconds;
    const share = results.reduce((sum, sentence) => sum + wordCount(sentence), 0) / words.length;

    // Written so that broken times (NaN) also give no finding.
    const lateAndQuick = startsAtShare >= LIMITS.buriedStartsAfter && share <= LIMITS.buriedMaxShare;
    const buried = lateAndQuick && seconds >= LIMITS.buriedMinSeconds;

    return { results, first, seconds, startsAtShare, share, lateAndQuick, buried };
}

function resultBuried(input: DetectorInput): Finding | null {
    const place = placementOf(input);
    if (!place?.buried) return null;

    const { results, first, seconds, startsAtShare, share } = place;
    const maybeEarlier = withLabel(input.map, "unsure").some(sentence => sentence.number < first.number);

    return {
        kind: "result_buried",
        check: "has_result",
        severity: "medium",
        confidence: maybeEarlier ? "low" : "high",
        confidenceReason: maybeEarlier ? "an earlier part we could not read may be a result" : "no earlier sentence is a result",
        evidence: results.map(wordsOf),
        facts: { startsAtShare, shareOfWords: share, answerSeconds: seconds }
    };
}

type Speed = { words: number; letters: number; seconds: number };

// Time inside sentences only, so thinking pauses between them do not count.
function speedOf(transcript: TranscriptResults, sentences: MappedSentence[]): Speed | null {
    const total: Speed = { words: 0, letters: 0, seconds: 0 };

    for (const sentence of sentences) {
        const words = transcript.words.slice(sentence.startWordIndex, sentence.endWordIndex + 1);
        const seconds = words[words.length - 1].end - words[0].start;
        const usable = seconds > 0 && words.every(word => word.end > word.start);
        if (!usable) return null;

        total.words += words.length;
        total.letters += words.reduce((sum, item) => sum + item.word.replace(/[^\p{L}\p{N}]/gu, "").length, 0);
        total.seconds += seconds;
    }

    return total;
}

// Compare the result with the rest of the speaker's own answer, never with other people.
function resultSpeed(input: DetectorInput, comparedWith: DetectorInput = input) {
    const results = withLabel(input.map, "result");
    const result = speedOf(input.transcript, results);
    const rest = speedOf(comparedWith.transcript, comparedWith.map.sentences.filter(sentence => sentence.label !== "result"));

    if (!result || !rest || result.words < LIMITS.rushedMinWords ||
        result.seconds < LIMITS.rushedMinSeconds || rest.words < LIMITS.rushedMinOtherWords) {
        return null;
    }

    // Short words raise words per minute on their own, so letters must agree.
    const byWords = (result.words / result.seconds) / (rest.words / rest.seconds);
    const byLetters = (result.letters / result.seconds) / (rest.letters / rest.seconds);

    return { results, result, rest, timesFaster: Math.min(byWords, byLetters) };
}

function resultRushed(input: DetectorInput): Finding | null {
    const speed = resultSpeed(input);
    if (!speed || speed.timesFaster < LIMITS.rushedPossible) return null;

    const { results, result, rest, timesFaster } = speed;

    const sure = timesFaster >= LIMITS.rushedSure;

    return {
        kind: "result_rushed",
        check: "easy_to_follow",
        severity: "medium",
        confidence: sure ? "high" : "low",
        confidenceReason: sure ? "clearly faster than the rest of the answer" : "only slightly faster than the rest",
        evidence: results.map(wordsOf),
        facts: {
            timesFaster,
            resultWordsPerMinute: (result.words / result.seconds) * 60,
            otherWordsPerMinute: (rest.words / rest.seconds) * 60
        }
    };
}
