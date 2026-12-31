import type { TranscriptResults } from "@/scripts/types/types";
import { labelByRule, type AnswerPart } from "./rules";
import { splitSentences, type Sentence, type SplitBy } from "./sentences";

export const ANSWER_MAP_RULES_VERSION = "answer-map-2026-12";

export type MappedSentence = Sentence & {
    label: AnswerPart | "unsure";
    source: "rule" | "ai" | "none";
    confidence: number | null; // null means unknown; rules never make one up
    reason: string;
};

export type AnswerMap = {
    rulesVersion: string;
    splitBy: SplitBy;
    sentences: MappedSentence[];
};

// Say which part of the answer each sentence is, using rules only.
// Sentences the rules cannot settle stay "unsure".
export function mapAnswer(transcript: TranscriptResults): AnswerMap {
    const { sentences, splitBy } = splitSentences(transcript);

    return {
        rulesVersion: ANSWER_MAP_RULES_VERSION,
        splitBy,
        sentences: sentences.map(sentence => {
            const match = labelByRule(sentence.text);
            const opensTheAnswer = sentence.number === 1 && sentences.length > 1;

            // An opening like "Sales fell by half" may be the problem, not the outcome.
            // "In the end we won the account" is an outcome wherever it comes.
            return match && !(opensTheAnswer && match.couldBeTheProblem)
                ? { ...sentence, label: match.label, source: "rule", confidence: null, reason: match.reason }
                : { ...sentence, label: "unsure", source: "none", confidence: null, reason: "no single clear cue" };
        })
    };
}
