# Labeling interview answers (#58, #60)

We compare the engine's answer map with labels written by people. Use only your
own answers or answers from people who agreed in writing
([draft consent note](answer-consent-note.md)). Keep every file in
`benchmarks/datasets/`, which Git ignores. This repository is public.

## Labels

| Label | Meaning | Example |
| --- | --- | --- |
| `setup` | When, where, who | "Last year I was on the support team." |
| `task` | The problem, goal or duty | "We had to move everyone by June." |
| `action` | A step the speaker or team took | "I drew it as three steps." |
| `result` | What changed because of it | "They were teaching each other." |
| `reflection` | What they learned or would change | "I'd ask sooner next time." |
| `off_topic` | Does not help answer the question | "I like working with people." |
| `unsure` | Two labels fit equally well | |

If a sentence does two things, choose the one the answer would miss most. A
number is not automatically a result: "I raised three issues" is an action.

## Steps

1. Put answers in `benchmarks/datasets/answers.json`:
   `[{ "id": "a1", "question": "...", "transcript": { "text": "...", "words": [{ "word": "...", "start": 0, "end": 0.3 }] } }]`
2. Make a sheet: `node scripts/score-answer-map.cjs prepare benchmarks/datasets/answers.json benchmarks/datasets/labels-1.json`
3. Two people fill in separate sheets without seeing each other's labels or the
   engine's.
4. Settle differences, then score: `node scripts/score-answer-map.cjs score benchmarks/datasets/answers.json benchmarks/datasets/labels-final.json`

The report prints totals only. `accuracyWhenLabeled` shows how often a label was
right; `coverage` shows how many sentences got one. Add a file of saved AI replies
as a last argument to score rules plus AI.
## Comparing two AI models (#60)

1. Ask both models about the same answers, using `buildLabelRequest()`. Save each
   model's replies as `[{ "id": "a1", "reply": { "labels": [...] } }]`.
2. Run `node scripts/score-answer-map.cjs compare benchmarks/datasets/answers.json benchmarks/datasets/labels-final.json benchmarks/datasets/replies-1.json benchmarks/datasets/replies-2.json benchmarks/datasets/key.json`
3. Choose a model from the report, which only says `modelA` and `modelB`. Write
   the choice down, then open `key.json` to see the names.

`sameSentence` counts the sentences only one model got right. If those two numbers
are close, the models are not clearly different. Being unsure counts as not right.
