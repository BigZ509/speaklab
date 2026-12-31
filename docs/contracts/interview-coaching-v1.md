# Interview coaching v1 contract (#54)

Status: **draft. Marc and Ralph both need to approve it before #64 is built.**
It covers the coaching reply only. The other interview calls are still in the
implementation plan.

`POST /interviews/:id/coaching` returns one thing for Nia to say about an answer,
and the words that prove it.

| What | Where |
| --- | --- |
| JSON Schema | `contracts/interview-coaching/v1/interview-coaching.schema.json` |
| Fixtures, all made up | `contracts/interview-coaching/v1/fixtures/` |
| Types and adapter | `speechEngine/coaching/contract.ts` |
| Tests | `scripts/interview-coaching.test.cjs` |

Each success fixture holds a turn's `timeline` and the `response` that points into it.
The endpoint returns only the `response` part. Rebuild them with
`node scripts/build-coaching-fixtures.cjs`.

## The reply

- **`checks`** always lists all five. `unsure` means we could not tell. Do not show it
  as a failure.
- **`focus`** is a `fix`, a `strength` or an `ask`. It is `null` when there is nothing
  true and useful to say, so the app needs a state for that.
- **`findingId`** is stable for the same turn and finding. The app should send it back
  as it is, without reading meaning into it.
- **`evidence`** uses word ids from the speech timeline of the turn in `turnId`.
  - `words`: highlight or play these words.
  - `missing`: something is absent after this word. `null` means before the first word.
  - `event`: a pause or filler. Allowed, but the engine does not send it yet.

## Errors

Errors look like today's `/transcribe` errors: `{ "error": string }`.

| Status | When |
| --- | --- |
| `401` | Not signed in, or the token is invalid |
| `404` | No such interview, or it belongs to someone else. Both look the same on purpose |
| `409` | No answer has been transcribed yet |
| `500` | The engine failed |

## On the server

```ts
const { coaching, memory } = coach({ transcript, map, questionKind, attemptId: turnId }, savedMemory);
const request = buildRewriteRequest(coaching);                 // null: nothing to reword
const reply = request && await askAi(request);                 // may fail; pass null then
const { coaching: final } = applyRewrite(coaching, reply);     // unsafe wording is dropped
return toCoachingResponse(final, { turnId, timeline });
```

Build the timeline from the same transcript that was coached. The adapter throws if a
word id does not exist, because playing the wrong moment is worse than an error.

To check a retry, use `evidenceOfFix(kind, retry, firstAnswer)` instead of `coach()`.
A retry can be a single line, which `coach()` would call too short.

## Questions to settle

1. The plan's draft does not allow `focus: null`. The engine needs it. Agreed?
2. The engine can also say that an earlier problem is fixed (`progress`). The draft has
   no field for it, so it is **not sent**. Add it to v1?
3. A retry needs the finding's kind and the first answer. Should the server save the
   coaching result with the turn?
4. Should asking twice return the saved reply? That keeps Nia's words the same and
   avoids paying for a second rewording.
5. Are the `404` and `409` cases right?
