import { TranscriptResults } from "@/scripts/types/types";

export type PaceSection = {
    wordCount: number;
    startTime: number;
    endTime: number;
    wpm: number;
};

// Fewer words than this give a speed that jumps around too much to be useful.
const MIN_WORDS = 15;
const WORDS_PER_SECTION = 15;
const MIN_SECTIONS = 3;
const MAX_SECTIONS = 6;

// Split an answer into 3 to 6 even sections and measure each one's speaking
// rate in words per minute. Silence between sections is not counted.
export function pace(transcript: TranscriptResults): PaceSection[] {
    const sections: PaceSection[] = [];
    const totalWords = transcript.words.length;

    if (totalWords < MIN_WORDS) {
        return sections;
    }

    const wanted = Math.round(totalWords / WORDS_PER_SECTION);
    const sectionCount = Math.min(Math.max(wanted, MIN_SECTIONS), MAX_SECTIONS);

    for (let i = 0; i < sectionCount; i++) {
        // Rounding each edge spreads leftover words, so sizes differ by at most one.
        const from = Math.round((i * totalWords) / sectionCount);
        const to = Math.round(((i + 1) * totalWords) / sectionCount);
        const words = transcript.words.slice(from, to);
        const startTime = words[0].start;
        const endTime = words[words.length - 1].end;
        const duration = endTime - startTime;

        // Broken timing cannot give a speed, so leave the section out.
        if (!(duration > 0)) {
            continue;
        }

        sections.push({
            wordCount: words.length,
            startTime,
            endTime,
            wpm: (words.length / duration) * 60
        });
    }

    return sections;
}
