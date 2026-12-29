import type { TranscriptResults } from "@/scripts/types/types";
import { pauseCandidates } from "../pauses";

export type Sentence = {
    number: number; // starts at 1
    text: string;
    startWordIndex: number;
    endWordIndex: number;
};

export type SplitBy = "punctuation" | "gaps";

const abbreviations = /(?:^|\s)(?:dr|mr|mrs|ms|st|vs|etc|e\.g|i\.e)\.$/i;

const lettersOnly = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function splitText(text: string): string[] {
    const sentences: string[] = [];
    let current = "";

    // A break needs a space after it, so "3.5" and "$2.4" stay whole.
    for (const piece of text.trim().split(/(?<=[.!?…]["'”’)]*)\s+/)) {
        current = current ? `${current} ${piece}` : piece;

        if (!abbreviations.test(current)) {
            sentences.push(current);
            current = "";
        }
    }

    if (current) sentences.push(current);

    return sentences.filter(sentence => lettersOnly(sentence));
}

// Walk both versions letter by letter, so "step-by-step" as one word or three
// still lines up. Any other difference returns null rather than a guess.
function matchToWords(texts: string[], transcript: TranscriptResults): Sentence[] | null {
    const sentences: Sentence[] = [];
    const words = transcript.words.map(item => lettersOnly(item.word));
    let wordIndex = 0;

    for (const text of texts) {
        const wanted = lettersOnly(text);
        const startWordIndex = wordIndex;
        let seen = "";

        while (seen.length < wanted.length && wordIndex < words.length) {
            seen += words[wordIndex];
            wordIndex++;
        }

        if (seen !== wanted) return null;

        sentences.push({ number: sentences.length + 1, text, startWordIndex, endWordIndex: wordIndex - 1 });
    }

    return words.slice(wordIndex).some(word => word) ? null : sentences;
}

function splitAtGaps(transcript: TranscriptResults): Sentence[] {
    const ends = pauseCandidates(transcript).map(pause => pause.afterWordIndex);
    let startWordIndex = 0;

    return [...ends, transcript.words.length - 1].map((endWordIndex, index) => {
        const words = transcript.words.slice(startWordIndex, endWordIndex + 1);
        const sentence = {
            number: index + 1,
            text: words.map(item => item.word.trim()).join(" "),
            startWordIndex,
            endWordIndex
        };
        startWordIndex = endWordIndex + 1;
        return sentence;
    });
}

// Split an answer into sentences that point at its words. When the text and the
// word list disagree, long gaps are used instead and splitBy says so.
export function splitSentences(transcript: TranscriptResults): { sentences: Sentence[]; splitBy: SplitBy } {
    if (transcript.words.length === 0) {
        return { sentences: [], splitBy: "punctuation" };
    }

    const matched = matchToWords(splitText(transcript.text), transcript);

    return matched && matched.length > 0
        ? { sentences: matched, splitBy: "punctuation" }
        : { sentences: splitAtGaps(transcript), splitBy: "gaps" };
}
