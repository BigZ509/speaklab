# Nia live demo

A private page where you talk to Nia through a real microphone. She reacts to
what you said, asks one follow-up, then gives you one note and lets you retry
just that part. It is not part of the app.

Plan: `docs/superpowers/plans/2026-12-30-nia-live-demo.md`. Rules she follows:
`docs/design/NIA_GUIDE.md`.

## Run it

Needs Node 24, `ELEVENLABS_API_KEY` and `OPENAI_API_KEY`. No packages to install.

    node --env-file=<app .env> --env-file=<backend .env> server.mjs

Open http://localhost:4321 in Chrome.

## Files

| File | What it does |
| --- | --- |
| `guide.mjs` | Her prompt, fixed lines, and the checks every line must pass |
| `engine.mjs` | Loads the app's feedback engine from `speechEngine/`, unchanged |
| `coaching.mjs` | Picks her one note and checks the retry |
| `services.mjs` | Calls to Scribe, GPT and Jessica |
| `server.mjs` | Local server. Holds the keys |
| `public/index.html` | The page |
| `scenarios.mjs`, `scenario-test.mjs` | Ten made-up answers, plus danger cases. Uses paid services |
| `note-test.mjs` | Which note she gives on nine made-up stories. Uses paid services |
| `speed-test.mjs` | Times each service. Uses paid services |
| `*.test.mjs` | `node --test *.test.mjs`. Free |

## Good to know

- Recordings and transcripts are never written to disk. `.data/` holds reply
  times, the answer count and Nia's fixed lines, and Git ignores it.
- The page keeps your recordings in memory so you can hear a moment again. They
  are gone when you start again or close the tab.
- Nia only says something is missing when the engine and a second AI reader agree.
  The second reader must quote your words, and code checks the quote.
- It stops after 100 answers in total. Set `NIA_MAX_ANSWERS` to raise that.
- The danger screen's wording is a placeholder. It needs qualified review before
  anyone outside the team uses it.
