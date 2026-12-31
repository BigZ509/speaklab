# Nia live demo

A private page where you talk to Nia through a real microphone. She reacts to
what you said, asks one follow-up, then wraps up. It is not part of the app.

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
| `services.mjs` | Calls to Scribe, GPT and Jessica |
| `server.mjs` | Local server. Holds the keys |
| `public/index.html` | The page |
| `scenarios.mjs`, `scenario-test.mjs` | Ten made-up answers, plus danger cases. Uses paid services |
| `speed-test.mjs` | Times each service. Uses paid services |
| `nia-live.test.mjs` | `node --test nia-live.test.mjs`. Free |

## Good to know

- Recordings and transcripts are never written to disk. `.data/` holds reply
  times, the answer count and Nia's fixed lines, and Git ignores it.
- It stops after 100 answers in total. Set `NIA_MAX_ANSWERS` to raise that.
- The danger screen's wording is a placeholder. It needs qualified review before
  anyone outside the team uses it.
