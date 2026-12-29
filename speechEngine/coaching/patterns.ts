// Nia's sentence patterns. {quote} is always the speaker's own words.
// Notes explain a problem; drills give a short exercise when it keeps coming back.
// Write about the answer, never the person: no scores, no "great job", no blame.
// Say only what a detector measured. Do not guess at feelings or reasons.

export type FixKind = "no_result" | "result_buried" | "we_hides_you" | "result_rushed";
export type StrengthKind = "clear_result" | "own_step";
export type Pattern = { id: string; say: string; tryThis: string | null };

const pair = (id: string, say: string, tryThis: string | null = null): Pattern => ({ id, say, tryThis });

export const NOTES: Record<FixKind, Pattern[]> = {
    no_result: [
        pair("nr1", "I followed you right up to “{quote}” After that I was waiting to hear what happened.", "Say that part again and add one sentence: what was different afterwards?"),
        pair("nr2", "“{quote}” is a real step. What I'm missing is what it changed.", "Finish this out loud: “Because of that…”"),
        pair("nr3", "An interviewer would ask one thing after “{quote}” So, did it work?", "Answer that question before they have to ask it."),
        pair("nr4", "The last step I heard was “{quote}” The story still needs what came of it.", "Name one person it made a difference to, and how."),
        pair("nr5", "After “{quote}” I can't tell if things got better, worse or stayed the same.", "Give the before and the after in one breath.")
    ],
    result_buried: [
        pair("rb1", "The best part came late and only got a moment: “{quote}”", "Open with that line, then tell me how you got there."),
        pair("rb2", "I waited a while to hear “{quote}” A busy interviewer might not.", "Move it to your second sentence and see how the rest feels."),
        pair("rb3", "“{quote}” is the reason to tell this story, and it only got a moment.", "Give it two sentences: what changed, and who noticed."),
        pair("rb4", "Most of your time went to the lead-up. Then came “{quote}” and it was nearly over.", "Cut one detail from the start and spend that time here."),
        pair("rb5", "If I only remembered one line, I'd want it to be “{quote}” Right now it's easy to miss.", "Pause before it, say it slowly, and stop there.")
    ],
    we_hides_you: [
        pair("we1", "You said “{quote}” Which part of that was yours?", "Tell me that step again, starting with “I”."),
        pair("we2", "I can see what the team did: “{quote}” I can't see you in it yet.", "Keep “we” for the team, and add one thing only you did."),
        pair("we3", "From “{quote}” alone, I'd have to guess your role, and I might guess too small.", "Name the piece you owned, then what the others did."),
        pair("we4", "The steps I heard are all “we” steps, like “{quote}”", "Pick the step you remember best and say what your own hands were doing."),
        pair("we5", "Sharing credit is good. But an interviewer who hears “{quote}” still has to ask what you did.", "Try: “My part was…”")
    ],
    result_rushed: [
        pair("rr1", "You sped up right when it got good: “{quote}”", "Say just that line again, and give it the same room as the rest."),
        pair("rr2", "“{quote}” went by faster than the rest of your answer. That's the line I'd want to hear most.", "Take one breath before it."),
        pair("rr3", "The rest had an easier pace. Then “{quote}” came out in a hurry.", "Slow the first three words and let the rest follow."),
        pair("rr4", "I nearly missed “{quote}” because it was so quick.", "Say it as if I'm writing it down."),
        pair("rr5", "The result went by in a rush: “{quote}”", "Say it, stop, and count to two before you do anything else.")
    ]
};

export const DRILLS: Record<FixKind, Pattern[]> = {
    no_result: [
        pair("nrd1", "Endings are what we're working on. The last step was “{quote}”", "Backwards drill: say only the ending, in ten seconds. Then tell the story."),
        pair("nrd2", "Let's work on the last line on its own. You left off at “{quote}”", "Three endings: one with a number, one with a person, one with a feeling. Keep the best."),
        pair("nrd3", "Different exercise today, starting from “{quote}”", "I say “So what?” You answer in one sentence. Do it twice."),
        pair("nrd4", "We'll stay with what happened after “{quote}”", "Pretend it's a month later and a friend asks how it turned out. Tell them."),
        pair("nrd5", "Try building from the end this time. You stopped at “{quote}”", "Write the last sentence first, then say the whole answer and land on it.")
    ],
    result_buried: [
        pair("rbd1", "Let's practice putting the ending first. Yours was “{quote}”", "Headline drill: say it as a news headline, then give me thirty seconds of story."),
        pair("rbd2", "You have a strong line waiting at the back: “{quote}”", "Tell the whole story in three sentences, with that one first."),
        pair("rbd3", "New exercise for “{quote}”", "Set a timer for forty seconds. Reach that line before it's half gone."),
        pair("rbd4", "Let's trim the road to “{quote}”", "Tell it once without any background. Add back only what I'd need."),
        pair("rbd5", "Today, treat “{quote}” as the opening.", "Say it, then say “Here's how that happened.” Then go.")
    ],
    we_hides_you: [
        pair("wed1", "Let's find you in the story. You said “{quote}”", "One-minute drill: list three things only you did. Start each with “I”."),
        pair("wed2", "Here's a different way into “{quote}”", "Tell it as if the team were on vacation and you had to explain your day."),
        pair("wed3", "We'll split the work in “{quote}”", "Say one sentence for the team, then one for you. Do that for each step."),
        pair("wed4", "Let's zoom in on “{quote}”", "Describe one decision you made there, and one other option you turned down."),
        pair("wed5", "Swap exercise for “{quote}”", "Say it once with every “we” changed to “I”. Then put back only the true ones.")
    ],
    result_rushed: [
        pair("rrd1", "Let's practice the landing: “{quote}”", "Whisper it once, say it once, then say it to the back of the room."),
        pair("rrd2", "One line, three speeds: “{quote}”", "Too slow, too fast, then just right. Use the last one."),
        pair("rrd3", "Today we'll work on the pause before “{quote}”", "Say the sentence before it, breathe in and out, then say it."),
        pair("rrd4", "Let's give “{quote}” some weight.", "Choose the one word that matters most and lean on it."),
        pair("rrd5", "Here's a slower way to finish: “{quote}”", "Tap the table once for each important word as you say it.")
    ]
};

export const ASKS: Pattern[] = [
    pair("ask1", "I didn't catch how it turned out. Did I miss it?"),
    pair("ask2", "Help me with the ending. What changed because of what you did?"),
    pair("ask3", "I want to be sure I understood. What was the outcome?"),
    pair("ask4", "One question before we move on: how did it end?"),
    pair("ask5", "I may have missed the result. Can you say it in one sentence?"),
    pair("ask6", "What did things look like once you were done?"),
    pair("ask7", "I heard the work. Where did it leave everyone?"),
    pair("ask8", "If I asked your team what came of it, what would they say?"),
    pair("ask9", "I'm not certain I heard the result. Which part was it?"),
    pair("ask10", "Did it work? I couldn't tell for sure.")
];

export const STRENGTHS: Record<StrengthKind, Pattern[]> = {
    clear_result: [
        pair("cr1", "“{quote}” told me exactly what changed. Keep that line."),
        pair("cr2", "I knew how the story ended because you said “{quote}”"),
        pair("cr3", "“{quote}” answers “So what?” before anyone has to ask."),
        pair("cr4", "The line I'd write down is “{quote}”"),
        pair("cr5", "You gave me something that happened, not only something you did: “{quote}”")
    ],
    own_step: [
        pair("os1", "“{quote}” put you right in the story."),
        pair("os2", "I didn't have to guess your part, because you said “{quote}”"),
        pair("os3", "“{quote}” is specific enough that I can picture it."),
        pair("os4", "When you said “{quote}” your role was clear."),
        pair("os5", "“{quote}” shows a step only you could tell me about.")
    ]
};

export const PROGRESS: Record<FixKind, string> = {
    no_result: "Earlier your story stopped before the ending. This time it had one: “{quote}”",
    result_buried: "Your result used to come at the last second. This time it had room: “{quote}”",
    we_hides_you: "Before, I couldn't find you in the story. This time I could: “{quote}”",
    result_rushed: "You used to hurry the ending. This time you took your time: “{quote}”"
};

export const TOO_SHORT: Pattern[] = [
    pair("ts1", "That was a quick one. Tell me a little more about what happened."),
    pair("ts2", "I'd like to hear more. What did you do first?"),
    pair("ts3", "Give me a bit more to go on. Where were you, and what was the problem?")
];
