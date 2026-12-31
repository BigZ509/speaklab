// Rules for sentences whose part in the answer is clear from the wording.
// They are meant to miss some sentences rather than label them wrongly.

export const ANSWER_PARTS = ["setup", "task", "action", "result", "reflection", "off_topic"] as const;
export type AnswerPart = (typeof ANSWER_PARTS)[number];

export type RuleMatch = {
    label: AnswerPart;
    reason: string;
    // True when the same words could describe the problem: "Sales fell by half."
    couldBeTheProblem: boolean;
};

const fillers = /\b(?:u+h+|u+m+|erm?|hmm+|you know|i mean)\b/g;

// "I called", "we then rewrote", "I quickly built", but not "when I called".
const doer = "(?<!\\b(?:when|while|before|after|if|because|once|until|since|what|where) )\\b(?:i|we)(?: (?:then|also|just|first|finally|personally|actually|\\w+ly))* ";
const irregularVerbs = "built|rebuilt|wrote|rewrote|made|led|ran|drew|spoke|told|met|took|set|sat|brought|chose|began|gave|taught|found|put|held|went|kept|sent|split|broke|cut|did";
// Past-tense words that describe a state or a job, not a step someone took.
const notSteps = "needed|wanted|worked|joined|learned|realized|realised|noticed|loved|hoped|believed|liked|seemed|used to|lived|graduated|studied|started at|started in|moved to|ended|failed|succeeded|missed|had";
const action = new RegExp(`${doer}(?!(?:${notSteps})\\b)(?:${irregularVerbs}|\\w{2,}ed)\\b|\\bmy part was\\b`);

// The amount has to belong to the change: "cut wait times by 30 percent" is an
// outcome, but "raised three issues" is a step. A drop "the year before" is background.
const amount = "(?:by [\\w$]|\\$\\d|\\d[\\d.]*%|[\\w.]+ percent\\b)";
const change = new RegExp(`(?<!\\bto )\\b(?:increased|rose|grew|gained|dropped|fell|cut|reduced|lowered|saved|improved|went up|went down) (?:[\\w']+ ){0,4}${amount}`);
const background = /\b(?:the (?:year|month|quarter|week) before|had been|was losing|were losing)\b/;

const cues: { label: AnswerPart; pattern: RegExp; reason: string }[] = [
    { label: "setup", pattern: /^(?:so |well |okay )?(?:last (?:year|month|week|summer|spring|fall|winter|semester)|(?:a few|two|three|several) (?:years|months) ago|at my (?:last|previous|old|current|first) (?:job|company|role)|in my (?:last|previous|old|current|first) (?:job|role)|when (?:i|we) (?:joined|started|was|were)|back when|during my)\b/, reason: "opens with a time or place" },
    { label: "task", pattern: /\b(?:i|we|team|teams) (?:had to|needed to)\b|\b(?:asked|told) (?:me|us) to\b|\b(?:my|our|the) (?:job|role|task|goal|challenge|responsibility) was\b|\b(?:i|we) (?:was|were) (?:asked|told|assigned|responsible|tasked)\b|\bteams? (?:was|were) (?:asked|told) to\b/, reason: "says what had to be done" },
    { label: "action", pattern: action, reason: "says what the speaker did" },
    { label: "result", pattern: /\b(?:as a result|in the end|by the end|which led to|this led to|that led to|resulted in|the (?:result|outcome) was|ended up)\b/, reason: "names an outcome" },
    { label: "reflection", pattern: /\b(?:i|we) (?:\w+ly )?(?:learned|learnt|realized|realised)\b|\btaught (?:me|us)\b|\blooking back\b|\bnext time\b|\bin hindsight\b/, reason: "says what was learned" }
];

export function labelByRule(text: string): RuleMatch | null {
    const plain = text.toLowerCase()
        .replace(/[‘’]/g, "'")
        .replace(fillers, " ")
        .replace(/[^\p{L}\p{N}'%$.]+/gu, " ")
        .trim();

    if (/\?\s*$/.test(text)) return null;

    const found = new Map<AnswerPart, string>();
    for (const cue of cues) {
        if (cue.pattern.test(plain)) found.set(cue.label, cue.reason);
    }

    const namesOutcome = found.has("result") && !/^by the end of\b/.test(plain);
    const saysWhoDidIt = found.has("action");

    // "We cut wait times by 30 percent" is something they did, told as an outcome.
    if (change.test(plain) && !background.test(plain)) {
        found.set("result", "gives a change with a figure");
        found.delete("action");
    }

    // An opening like "last year" only sets the scene for a stronger cue.
    if (found.size > 1) found.delete("setup");
    if (found.size !== 1) return null;

    const [[label, reason]] = found;
    return { label, reason, couldBeTheProblem: label === "result" && !namesOutcome && !saysWhoDidIt };
}
