import {
    detectFindings,
    evidenceOfFix,
    findingsThatCanLead,
    type CheckId,
    type DetectorInput,
    type Evidence,
    type Finding
} from "../findings/detectors";
import { ASKS, DRILLS, NOTES, PROGRESS, STRENGTHS, TOO_SHORT, type FixKind, type Pattern, type StrengthKind } from "./patterns";

export const COACH_VERSION = "coach-2026-12";

export type CheckStatus = "met" | "not_met" | "unsure" | "not_applicable";

export type Focus = {
    kind: "fix" | "strength" | "ask";
    about: FixKind | StrengthKind | "too_short";
    patternId: string;
    say: string;
    tryThis: string | null;
    evidence: Evidence[];
};

export type Coaching = {
    engineVersion: string;
    checks: { id: CheckId; status: CheckStatus }[];
    focus: Focus | null; // null when there is nothing true and useful to say
    progress: { about: FixKind; say: string; evidence: Evidence[] } | null;
};

// What Nia remembers. Pattern names only, never what the person said.
export type CoachingMemory = {
    entries: { attemptId: string; kind: Focus["kind"]; about: Focus["about"]; patternId: string; fixed: FixKind | null }[];
};

const MEMORY_LIMIT = 50;
const NOTES_BEFORE_DRILLS = 2;
const IMPORTANCE: Record<FixKind, number> = { no_result: 40, we_hides_you: 30, result_buried: 25, result_rushed: 20 };
// Enough to let the next problem go first, not enough to drop a big one for good.
const JUST_SAID = 15;

// Choose one thing to say about an answer and remember that it was said.
// Running it again for the same attempt gives the same coaching.
export function coach(
    input: DetectorInput & { attemptId: string },
    memory: CoachingMemory = { entries: [] }
): { coaching: Coaching; memory: CoachingMemory } {
    const repeated = memory.entries.findIndex(entry => entry.attemptId === input.attemptId);
    const past = repeated === -1 ? memory.entries : memory.entries.slice(0, repeated);

    const findings = detectFindings(input);
    const progress = findProgress(input, past);
    const focus = chooseFocus(input, findings, past);
    const coaching = { engineVersion: COACH_VERSION, checks: checksFor(input, findings), focus, progress };

    if (!focus || repeated !== -1) return { coaching, memory };

    const { kind, about, patternId } = focus;
    const entry = { attemptId: input.attemptId, kind, about, patternId, fixed: progress?.about ?? null };

    return { coaching, memory: { entries: [...past, entry].slice(-MEMORY_LIMIT) } };
}

type Past = CoachingMemory["entries"];

function chooseFocus(input: DetectorInput, findings: Finding[], past: Past): Focus | null {
    if (input.questionKind !== "behavioral" || input.transcript.words.length === 0) return null;
    if (input.transcript.words.length < 20) {
        return toFocus("ask", "too_short", leastUsed(TOO_SHORT, past), "", [{ kind: "missing", afterWordIndex: input.transcript.words.length - 1 }]);
    }

    const last = past[past.length - 1];
    const score = (finding: Finding) =>
        IMPORTANCE[finding.kind] - (last?.kind === "fix" && last.about === finding.kind ? JUST_SAID : 0);
    const [top] = findingsThatCanLead(findings).sort((a, b) => score(b) - score(a));
    if (top) return fixFocus(input, top, past);

    // Not sure there was a result, so ask. Do not ask twice running if there
    // is something true to say instead.
    const strength = strengthFocus(input, past);
    const unsureResult = findings.find(finding => finding.kind === "no_result");
    if (unsureResult && !(last?.kind === "ask" && strength)) {
        return toFocus("ask", "no_result", leastUsed(ASKS, past), "", unsureResult.evidence);
    }

    return strength;
}

function fixFocus(input: DetectorInput, finding: Finding, past: Past): Focus {
    const lastFixed = past.map(entry => entry.fixed).lastIndexOf(finding.kind);
    const timesSaid = past.slice(lastFixed + 1).filter(entry => entry.kind === "fix" && entry.about === finding.kind).length;

    // After two notes, explaining again will not help. Give something to do.
    const groups = [NOTES[finding.kind], DRILLS[finding.kind]];
    const [first, second] = timesSaid < NOTES_BEFORE_DRILLS ? groups : groups.reverse();
    const unused = first.filter(pattern => !past.some(entry => entry.patternId === pattern.id));
    const pattern = unused[0] ?? leastUsed([...second, ...first], past);

    return toFocus("fix", finding.kind, pattern, quoteFor(input, finding.evidence[0]), finding.evidence);
}

function strengthFocus(input: DetectorInput, past: Past): Focus | null {
    const options = [
        { about: "clear_result", evidence: evidenceOfFix("no_result", input) },
        { about: "own_step", evidence: evidenceOfFix("we_hides_you", input) }
    ] as const;
    const available = options.flatMap(({ about, evidence }) =>
        evidence ? STRENGTHS[about].map(pattern => ({ about, evidence, pattern })) : []);
    if (available.length === 0) return null;

    const pattern = leastUsed(available.map(option => option.pattern), past);
    const { about, evidence } = available.find(option => option.pattern === pattern) ?? available[0];

    return toFocus("strength", about, pattern, quoteFor(input, evidence[0]), evidence);
}

function findProgress(input: DetectorInput, past: Past): Coaching["progress"] {
    const lastFix = past.filter(entry => entry.kind === "fix").pop();
    if (!lastFix) return null;

    const about = lastFix.about as FixKind;
    const alreadySaid = past.slice(past.indexOf(lastFix) + 1).some(entry => entry.fixed === about);
    const evidence = alreadySaid ? null : evidenceOfFix(about, input);

    return evidence && { about, say: fill(PROGRESS[about], quoteFor(input, evidence[0])), evidence };
}

function checksFor(input: DetectorInput, findings: Finding[]): Coaching["checks"] {
    const ids: CheckId[] = ["answers_question", "specific_story", "clear_i", "has_result", "easy_to_follow"];
    const met: Partial<Record<CheckId, boolean>> = {
        clear_i: evidenceOfFix("we_hides_you", input) !== null,
        has_result: evidenceOfFix("no_result", input) !== null
    };
    // A quick or late result is still a result, so only a missing one fails the check.
    const failed = new Set(findingsThatCanLead(findings).filter(finding => finding.kind !== "result_buried").map(finding => finding.check));

    return ids.map(id => {
        if (input.questionKind !== "behavioral") return { id, status: "not_applicable" };
        if (failed.has(id)) return { id, status: "not_met" };
        // Nothing measures the other checks yet, so say so.
        return { id, status: met[id] ? "met" : "unsure" };
    });
}

// Prefer a pattern never used, then the one used longest ago.
function leastUsed(patterns: Pattern[], past: Past): Pattern {
    const lastUse = (pattern: Pattern) => past.map(entry => entry.patternId).lastIndexOf(pattern.id);

    return patterns.reduce((best, pattern) => (lastUse(pattern) < lastUse(best) ? pattern : best));
}

function toFocus(kind: Focus["kind"], about: Focus["about"], pattern: Pattern, quote: string, evidence: Evidence[]): Focus {
    return { kind, about, patternId: pattern.id, say: fill(pattern.say, quote), tryThis: pattern.tryThis, evidence };
}

// Drop the quote's full stop when the sentence carries on after it. The second
// argument is a function, so "$" in someone's words is not read as a code.
const fill = (pattern: string, quote: string) =>
    pattern.replace("{quote}", () => /{quote}” [a-z]/.test(pattern) ? quote.replace(/[.,;]+$/, "") : quote);

const MAX_QUOTE_WORDS = 18;
const openingFiller = /^(?:(?:so|well|okay|um+|uh+|erm?|you know|i mean)[,.…]*\s+)+(?=\S)/i;

// The speaker's own sentence, without an opening "um", shortened if long.
function quoteFor({ map }: DetectorInput, evidence: Evidence): string {
    const index = evidence.kind === "words" ? evidence.startWordIndex : evidence.afterWordIndex;
    const sentence = map.sentences.find(item => index >= item.startWordIndex && index <= item.endWordIndex);
    const words = (sentence?.text ?? "").replace(openingFiller, "").replace(/[“”"]/g, "").split(/\s+/);

    if (words.length <= MAX_QUOTE_WORDS) return words.join(" ");

    // A missing ending is about where the speaker stopped, so keep the last words.
    return evidence.kind === "missing"
        ? `…${words.slice(-MAX_QUOTE_WORDS).join(" ")}`
        : `${words.slice(0, MAX_QUOTE_WORDS).join(" ").replace(/[,.;:]+$/, "")}…`;
}
