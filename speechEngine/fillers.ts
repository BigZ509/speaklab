import { TranscriptResults } from "@/scripts/types/types";

export type TranscriptWords = {
    word: string;
    start: number;
    end: number;
};
export type Occurence = { start: number; end: number };

const unambigousSet = new Set([
    // obvious fillers
    "uh",
    "um",
    "umm",
    "uhh",
    "uhhh",
    "er",
    "err",
    "erm",
    "hmm",
    "hmmm",
    "mm",
    "mhm"
 ]);
const ambigousSet = new Set([
    // need context checked
    "like",
    "so",
    "well",
    "actually",
    "basically",
    "literally",
    "right",
    "okay",
    "ok",
    "you know",
    "i mean",
    "kind of",
    "sort of",
    "just",
    "really",
    "maybe",
    "probably",
    "anyway",
    "anyways",
    "now",
    "then",
    "well then",
    "you see"
 ]);

// Phrases that count on their own when punctuation sets them off from the
// sentence: "customers would notice, you know, before I...".
const setOffPhrases = [["you", "know"], ["i", "mean"]];

function cleanWord(word: string): string {
    return word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
}

function cleanTranscript(transcript: TranscriptResults): TranscriptWords[] {
    const words: TranscriptWords[] = [];

    for (const item of transcript.words) {
        words.push({
            word: cleanWord(item.word),
            start: item.start,
            end: item.end
        });
    }

    return words;
}

function addFiller(
    fillerOccurence: Map<string, Occurence[]>,
    word: string,
    start: number,
    end: number
) {
    if (!fillerOccurence.has(word)) {
        fillerOccurence.set(word, []);
    }

    fillerOccurence.get(word)?.push({ start, end });
}

function findUnambigous(
    words: TranscriptWords[],
    fillerOccurence: Map<string, Occurence[]>
) {
    for (const word of words) {
        if (unambigousSet.has(word.word)) {
            addFiller(fillerOccurence, word.word, word.start, word.end);
        }
    }
}

function getPhraseAt(
    words: TranscriptWords[],
    index: number,
    phrase: string[]
): TranscriptWords[] | undefined {
    const phraseWords: TranscriptWords[] = [];

    for (let offset = 0; offset < phrase.length; offset++) {
        const word = words[index + offset];

        if (!word || word.word !== phrase[offset]) {
            return undefined;
        }

        phraseWords.push(word);
    }

    return phraseWords;
}

function hasObviousFillerBeside(
    words: TranscriptWords[],
    startIndex: number,
    phraseLength: number
): boolean {
    const wordBefore = words[startIndex - 1];
    const wordAfter = words[startIndex + phraseLength];

    return Boolean(
        (wordBefore && unambigousSet.has(wordBefore.word)) ||
        (wordAfter && unambigousSet.has(wordAfter.word))
    );
}

type SpokenToken = { word: string; punctuationAfter: string };

// Split text into words, keeping the punctuation that follows each one.
function tokenize(text: string): SpokenToken[] {
    const tokens: SpokenToken[] = [];

    for (const piece of text.replace(/[—–]/g, " — ").split(/\s+/)) {
        const word = cleanWord(piece);
        const punctuation = piece.match(/[^\p{L}\p{N}]*$/u)?.[0] ?? "";
        const previous = tokens[tokens.length - 1];

        if (/[\p{L}\p{N}]/u.test(piece)) {
            tokens.push({ word, punctuationAfter: punctuation });
        } else if (previous) {
            previous.punctuationAfter += piece; // a dash standing alone
        }
    }

    return tokens;
}

function findPhraseStarts(tokens: SpokenToken[], phrase: string[]): number[] {
    const starts: number[] = [];

    for (let index = 0; index + phrase.length <= tokens.length; index++) {
        if (phrase.every((word, offset) => tokens[index + offset].word === word)) {
            starts.push(index);
        }
    }

    return starts;
}

// "Do you know, ..." has no break before it, and "Yes, you know." is an
// ordinary sentence, so a full stop afterwards does not count.
function isSetOff(tokens: SpokenToken[], start: number, phraseLength: number): boolean {
    const breakBefore = start === 0 || /[,;:.!?…—]/.test(tokens[start - 1].punctuationAfter);
    const breakAfter = /[,;?…—]|\.\./.test(tokens[start + phraseLength - 1].punctuationAfter);

    return breakBefore && breakAfter;
}

// Find where set-off phrases start in the word list. Transcription can return
// words without punctuation, so the full text is checked too, but only when
// both show the phrase the same number of times beside the same words.
function findSetOffStarts(transcript: TranscriptResults, words: TranscriptWords[]): Set<number> {
    const found = new Set<number>();
    const textTokens = tokenize(transcript.text);
    const wordTokens = transcript.words.map((item, index) => ({
        word: words[index].word,
        punctuationAfter: item.word.trim().match(/[^\p{L}\p{N}]*$/u)?.[0] ?? ""
    }));

    for (const phrase of setOffPhrases) {
        const inWords = findPhraseStarts(wordTokens, phrase);
        const inText = findPhraseStarts(textTokens, phrase);

        inWords.forEach((start, occurrence) => {
            if (isSetOff(wordTokens, start, phrase.length)) {
                found.add(start);
                return;
            }

            const textStart = inText[occurrence];
            const sameNeighbours = inText.length === inWords.length &&
                wordTokens[start - 1]?.word === textTokens[textStart - 1]?.word &&
                wordTokens[start + phrase.length]?.word === textTokens[textStart + phrase.length]?.word;

            if (sameNeighbours && isSetOff(textTokens, textStart, phrase.length)) {
                found.add(start);
            }
        });
    }

    return found;
}

function findAmbigous(
    words: TranscriptWords[],
    setOffStarts: Set<number>,
    fillerOccurence: Map<string, Occurence[]>
) {
    const phrases = Array.from(ambigousSet).sort(
        (first, second) => second.split(" ").length - first.split(" ").length
    );

    for (let index = 0; index < words.length; index++) {
        for (const phrase of phrases) {
            const phraseWords = getPhraseAt(words, index, phrase.split(" "));

            if (!phraseWords) {
                continue;
            }

            const isSetOffPhrase = setOffStarts.has(index) && phraseWords.length === 2;

            if (!isSetOffPhrase && !hasObviousFillerBeside(words, index, phraseWords.length)) {
                continue;
            }

            addFiller(
                fillerOccurence,
                phrase,
                phraseWords[0].start,
                phraseWords[phraseWords.length - 1].end
            );
            index += phraseWords.length - 1;
            break;
        }
    }
}

export function fillerAnalyzer(transcript: TranscriptResults) {
    const fillerOccurence = new Map<string, Occurence[]>();
    const words = cleanTranscript(transcript);

    // Obvious fillers are always recorded.
    findUnambigous(words, fillerOccurence);

    // Ambiguous fillers need an obvious filler next to them, or, for "you know"
    // and "I mean", punctuation that sets them off from the sentence.
    findAmbigous(words, findSetOffStarts(transcript, words), fillerOccurence);

    return fillerOccurence;
}
