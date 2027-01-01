# Nia interview UI

Status: look approved by Marc on 2027-01-01, "good enough now" and open to change.
Development only. Covers #66, most of #67, and the movable art in #56.
Code: `components/nia/`. Preview route: `/nia`.

## The idea

You and Nia are sitting at a table.

- **Purple is Nia's side:** the room and her words.
- **Yellow is your side:** the table, your voice, your words.
- **Feedback goes on your words.** The one fix is marked on your answer, at the
  spot where it belongs.

Every screen is the same table with its edge in a different place, so moving
through the app never feels like changing pages.

## Rules

1. Yellow always means "yours". Never use it to decorate something of Nia's.
2. Nia has no frame, card or circle around her, and nothing covers her face.
3. She stays in the same place and at the same size from Home to the end of an answer.
4. One dark button per screen. Everything else is plain words with a 48pt target.
5. Her words sit on the room, never in a speech bubble.
6. While you talk, the table's edge moves with your voice. No timer, no counts.

## Tokens

In `components/nia/theme.ts`. Every text pair passes AA, checked in `scripts/nia.test.cjs`.

| Token | Value | Use |
| --- | --- | --- |
| `room` / `roomLight` | `#5A25C2` / `#6F3BDB` | Nia's side |
| `onRoom` / `unsaid` | `#FFFFFF` / `#D2BDFC` | Words she has said, and not said yet |
| `table` / `tableEdge` | `#FFD63A` / `#F2BD12` | Your side |
| `ink` / `inkSoft` | `#22103A` / `#5B4A35` | Text and buttons on the table |
| `paper` / `paperSoft` | `#FFFFFF` / `#6A6076` | Your answer |
| `shirt` / `shirtShade` | `#FF6A4D` / `#E04F35` | Nia only |

Type: Gabarito Bold for what is said and for headings, Figtree for reading.

## Where the fix goes

| Mark | When | What you see |
| --- | --- | --- |
| `move` | A good line is in the wrong place | An arrow from the line to an empty space at the top |
| `missing` | Something was never said | An empty space after the last thing you said |
| `again` | A line hides who did it, or went by too fast | An empty space under that line |
| `keep` | A line worked | The line highlighted, with nothing to fix |

After a retry, your new words fill the same space and the old version stays for
comparison. The coaching contract has no `mark` yet. It sends evidence, so agree
how to choose the mark before this is connected (#54).

## Nia's art

Drawn in code with `react-native-svg` as a separate head and body. She blinks,
breathes, tilts, looks down and away, smiles, and has six mouth shapes driven by
ElevenLabs letter timing. She could replace the Rive step in #56 if Marc likes her.

## Opening it

- Browser: `npx expo start --web`, then open `/nia`. Add `?at=coach&t=9` and
  similar to jump to one moment.
- iPhone: Expo Go, with `EXPO_PUBLIC_OPEN_ON=/nia` in your local `.env`. Expo Go
  drops a link's path while sign-in loads, so the app opens there instead.
- With Reduce Motion on, Nia still blinks and talks, but doesn't breathe, tilt
  or glide. The table edge rises and falls with your voice but doesn't ripple.

## What is real

- **Microphone:** `use-recorder.ts`. The table edge follows its level. Answers are
  copied to the phone before anything is sent, and "Try again" resends the same file.
- **Transcript:** the existing `/transcribe` service, so it needs a signed-in account.
- **Coaching:** `read-answer.ts` runs the feedback engine on the phone and places its
  decision on the page. Move this to the backend with #64.
- **Saved on the phone, per account:** job title, practices, finished answers with
  their recordings, and which notes Nia has given. Recordings from interviews left
  early are deleted the next time the app opens.

## Nia's voice

`lines.json` holds every line she can say. `scripts/voice/record_lines.py` records
new or changed ones with ElevenLabs "Jessica" and saves the letter timing.

## Not done yet

- Her reactions and follow-ups are a fixed set chosen by rules. Replies written for
  each answer need #64.
- An interview is not recovered if the app closes partway through (#68).
- Recordings are not deleted after 30 days, and accounts cannot be deleted (#27, #65).
- Light only. Not tested with VoiceOver or large text.
