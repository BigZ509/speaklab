# SpeakLab annotation guidelines v1.0

Status: pilot protocol for English interview speech. Numeric thresholds marked provisional must be reviewed against the pilot.

## Procedure and labels

Listen to audio while reading the verbatim transcript. Label only audible content. Hide system output until independent labels are saved. Record clip-relative span, verbatim text, category, reviewer alias, confidence, and rationale. Never guess inaudible words or commit restricted audio, source recording IDs, or private notes.

| Label | Definition | Headline filled-pause count |
|---|---|---:|
| FILLED_PAUSE | Clear non-lexical uh, um, er, erm and lengthened forms. One per vocalization. | Yes |
| REPETITION | Abandoned repeated word or phrase. Mark the reparandum. One event per run. | No |
| RESTART | Abandoned fragment or wording replaced by a different continuation. Mark reparandum only. | No |
| DISCOURSE_MARKER | Pragmatic or structuring use such as well, so, actually. | No |
| CONTEXTUAL_FILLER | like, you know, I mean, sort of, kind of, basically, literally, only if all tests below pass. | No, separate diagnostic |
| NORMAL_WORD | Grammatical, propositional, comparative, quotative, emphatic or ordinary discourse use. | No |
| SILENCE | Acoustic interval without speech. Annotate only if acoustic timing is in scope. | No |
| UNCLEAR | Inaudible, clipped, masked or overlapping content. Exclude from scores. | Excluded |

Backchannels such as uh-huh, mm-hm, mm-mm, responsive oh, breaths, laughter,
coughs and clicks are not FILLED_PAUSE. Do not infer silence from text.

### Contextual-filler test

V1 candidate list: like, you know, I mean, sort of, kind of, basically,
literally. Label CONTEXTUAL_FILLER only when all conditions hold:

1. Removing it leaves a grammatical utterance with the same stated meaning.
2. It is not serving an ordinary grammatical, comparative, quotative or
   propositional role.
3. Audio supports hesitation or parenthetical use, such as prosodic
   detachment, lengthening, a pause or a mid-phrase stall.

If unsure, choose NORMAL_WORD or DISCOURSE_MARKER, mark low confidence and
adjudicate. V1 excludes so, well, actually, really, just, maybe, probably, now,
then, right and okay from the candidate list.

## Repairs and counterexamples

- “I—I owned it.” The first I is one REPETITION.
- “We built—actually, we redesigned it.” “We built” is one RESTART.
- “The, the, the service failed.” One continuous abandoned run is one repetition
  event, not three fillers.
- “Very, very stable” is emphatic, not a repair unless audio shows abandonment.
- “Had had downtime” may be grammatical past perfect. Repeated spelling alone
  does not prove a repair.
- “I mean” inside an edit is not a filled pause and is not double counted.
- “It works like a queue” is NORMAL_WORD. Detached “we should, like, move”
  is CONTEXTUAL_FILLER only if audio supports hesitation.

The reparandum is material abandoned or repeated, ending at the audible
interruption. Exclude the replacement. If its boundary is uncertain, retain
the event with unknown time and low confidence.

## Unclear audio and review

Mark the smallest unclear span. Never guess. Exclude unclear regions from WER,
event precision/recall/F1 and count MAE. Also mask predictions centered within
the unclear span plus a 200 ms buffer. Report exclusions.

Two reviewers annotate independently and blind to each other and system output
until both save. Compare event presence, category and boundaries. Replay
disagreements together or use a designated adjudicator. Preserve both original
judgments and record resolution. Unresolved items remain uncertain and leave
the gold denominator.

For the five-example calibration, proposed targets are exact agreement on at
least 90% of clear filled pauses and at least 80% on repair and contextual
decisions. These are operational pilot targets, not literature guarantees. If
missed, clarify and recalibrate before pilot annotation.

## Transcript normalization and WER

Keep a verbatim reference. Normalize reference and hypothesis identically:
Unicode normalize; lowercase; standardize curly apostrophe and dash variants;
remove surrounding punctuation while retaining internal apostrophes and
meaningful hyphens (uh-huh, mm-mm); collapse whitespace; tokenize on spaces.

- Verbatim WER retains filled pauses and repair words.
- Content WER removes only reference-labeled FILLED_PAUSE tokens from both
  aligned sequences. Do not remove ordinary like or so.

WER = (substitutions + deletions + insertions) / reference token count, with the
same documented edit alignment every run. Zero reference tokens means undefined,
not zero. Include denominators and unclear exclusions.

## Event matching and metrics

Primary event score is FILLED_PAUSE precision, recall and F1. Report repetitions,
restarts and contextual fillers separately. Never sum them into the headline.

Match one-to-one within category. Each prediction/reference can match once.
Timestamped pairs are eligible when midpoint distance is at most 250 ms
(provisional), or spans overlap for a multiword repair. Choose an assignment
minimizing total midpoint error. Matches=TP, unmatched predictions=FP,
unmatched references=FN.

- Precision = TP / (TP + FP)
- Recall = TP / (TP + FN)
- F1 = 2TP / (2TP + FP + FN)

A zero denominator is undefined and must show the counts. No references and no
predictions gives undefined per-clip F1. Aggregate TP/FP/FN across scorable clips
before corpus P/R/F1.

Count MAE is mean per-scorable-clip absolute difference between predicted and
reference filled-pause counts after unclear masking. One reference, zero
predictions gives 1. Zero references, one prediction gives 1. Both zero gives
0. Report denominator and exclusions. Pair MAE with event F1 because MAE misses
localization.

For audible events with unknown times, retain the label and mark time unknown.
If both sides have token offsets, monotonically align tokens and match only
overlapping event spans. Report token-aligned and timestamped scores separately.
If alignment is impossible, exclude and report it. Missing time is never a match
or a timing error.

The 250 ms collar and 200 ms unclear buffer are pilot choices. Validate against
pilot timestamp jitter and reviewer agreement before using them as gates.

## Splits and worked example

Where reliable speaker metadata exists, keep speakers disjoint between train,
development and evaluation, with a deterministic recorded seed. Otherwise
disclose that speaker independence cannot be claimed. Keep audio local under
applicable terms and share sanitized aggregates by alias only.

Hand calculation: references at 1.00 and 4.00 s, predictions at 1.10 and 6.00.
With a 250 ms collar, first pair matches. TP=1, FP=1, FN=1, P=.5, R=.5,
F1=2/(2+1+1)=.5. Both counts are two, so count MAE=0. If 4.00 s is unclear,
mask it and nearby predictions before scoring.

## Sources and limits

Switchboard guidelines separate filled pauses, discourse markers and repairs,
and exclude uh-huh. Trouvain et al. (2025) report only 8/31 like tokens
unanimously identified as disfluencies by six reviewers judging that category.
These findings support conservative headline scoring and separate contextual
diagnostics. They do not validate SpeakLab thresholds.

- [Switchboard Dysfluency Annotation Stylebook](https://www.cs.brandeis.edu/~cs140b/CS140b_docs/DysfluencyGuide.pdf), §§3.1 and 3.3.
- [Trouvain et al. (2025), annotation variability](https://www.isca-archive.org/diss_2025/trouvain25_diss.pdf), contextual like agreement.
- [Bies et al. (2006), Linguistic Resources for Speech Parsing](https://aclanthology.org/L06-1471.pdf), categories and audio-informed annotation.
- [Hough et al. (2015), lightweight dialogue markup](https://clp.ling.uni-potsdam.de/publications/Hough-2015-3.pdf), annotation and agreement.
- [Makhoul et al. (1999), performance measures](https://aclanthology.org/J99-2004.pdf), precision, recall and F measures.
