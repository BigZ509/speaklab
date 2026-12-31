// AI may make a line sound more natural, but may not change what it says.
// Anything doubtful is thrown away and the engine's own line is used.

const friendly = new Set((
    "a an the and or but so then now just here there this that these those it its it's is are was were be been " +
    "i i'm i'd i'll me my you you're you'd you'll your we we'll let's to of in on at for from with as by up out if when " +
    "how what which who where why do did does can could would will have had has one bit little maybe okay alright hey oh " +
    "well really actually right again more some any about like get got go let make say said tell told hear heard want " +
    "know think see try back before after into over"
).split(" "));

const quotes = (text: string) => (text.match(/“[^”]*”/g) ?? []).sort();
const withoutQuotes = (text: string) => text.replace(/“[^”]*”/g, " ");
const wordsIn = (text: string) => (withoutQuotes(text).toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu) ?? []);
const negatives = (text: string) => wordsIn(text).filter(word => /^(?:no|not|never|nothing|nobody|without|cannot)$|n't$/.test(word)).length;
// "stopped" and "stops" count as "stop", so tense may change but meaning may not.
const stem = (word: string) => word.replace(/'(?:s|re|ve|ll|d)$/, "").replace(/(?:ing|ed|es|s|ly)$/, "").replace(/(.)\1$/, "$1").slice(0, 6);

export function isFaithfulRewrite(original: string, rewrite: string): boolean {
    const known = new Set(wordsIn(original).map(stem));
    const added = wordsIn(rewrite).filter(word => !friendly.has(word) && !known.has(stem(word)));
    const sameQuotes = quotes(original).join("\n") === quotes(rewrite).join("\n") && !/["]/.test(rewrite);
    const length = wordsIn(rewrite).length / Math.max(1, wordsIn(original).length);

    return sameQuotes && added.length === 0 && negatives(original) === negatives(rewrite) && length >= 0.5 && length <= 1.5;
}

export function chooseLine(original: string, rewrite: unknown): { line: string; source: "engine" | "ai" } {
    return typeof rewrite === "string" && isFaithfulRewrite(original, rewrite)
        ? { line: rewrite.trim(), source: "ai" }
        : { line: original, source: "engine" };
}
