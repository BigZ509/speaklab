import { TranscriptResults } from "@/scripts/types/types";

export type WordSpan = { phrase: string; startWordIndex: number; endWordIndex: number };

// Facts about word choice. Lists hold positions in the transcript's word list,
// so any feedback built on them can point at what was actually said.
export type WordingSignals = {
    firstPersonSingular: number[];
    firstPersonPlural: number[];
    numbers: number[];
    hedges: WordSpan[];
};

const singular = new Set(["i", "me", "my", "mine", "myself"]);
const plural = new Set(["we", "us", "our", "ours", "ourselves"]);

// "one" is left out: "the one who called" is not a figure.
const numberWords = new Set([
    "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "fifteen", "twenty", "thirty", "forty", "fifty",
    "sixty", "seventy", "eighty", "ninety", "hundred", "thousand", "million",
    "billion", "percent", "half", "doubled", "tripled"
]);

const hedgePhrases = [
    ["i", "think"], ["i", "guess"], ["i", "suppose"], ["kind", "of"], ["sort", "of"],
    ["maybe"], ["probably"], ["hopefully"]
];

export const isNumberWord = (word: string) => /\p{N}/u.test(word) || numberWords.has(word);

// "the kind of project" and "a new sort of tool" name a type, not a doubt.
const typeWords = new Set(["a", "an", "the", "this", "that", "these", "those", "what", "which", "some", "any", "every", "same"]);

function clean(word: string): string {
    return word.toLowerCase().replace(/[‘’]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function namesAType(words: string[], index: number): boolean {
    const isTypePhrase = words[index] === "kind" || words[index] === "sort";

    return isTypePhrase && words.slice(Math.max(0, index - 2), index).some(word => typeWords.has(word));
}

function findHedges(words: string[]): WordSpan[] {
    const hedges: WordSpan[] = [];

    for (let index = 0; index < words.length; index++) {
        const phrase = hedgePhrases.find(parts => parts.every((part, offset) => words[index + offset] === part));

        if (!phrase || namesAType(words, index)) {
            continue;
        }

        const endWordIndex = index + phrase.length - 1;
        hedges.push({ phrase: phrase.join(" "), startWordIndex: index, endWordIndex });
        index = endWordIndex;
    }

    return hedges;
}

export function wordingSignals(transcript: TranscriptResults): WordingSignals {
    const words = transcript.words.map(item => clean(item.word));
    const signals: WordingSignals = {
        firstPersonSingular: [],
        firstPersonPlural: [],
        numbers: [],
        hedges: findHedges(words)
    };

    words.forEach((word, index) => {
        const base = word.split("'")[0]; // "I'm" and "we've" count as "I" and "we"
        const isCountry = /\bUS\b/.test(transcript.words[index].word);

        if (singular.has(base)) {
            signals.firstPersonSingular.push(index);
        } else if (plural.has(base) && !isCountry) {
            signals.firstPersonPlural.push(index);
        } else if (isNumberWord(word)) {
            signals.numbers.push(index);
        }
    });

    return signals;
}
