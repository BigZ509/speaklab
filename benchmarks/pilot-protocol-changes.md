# SL-09 pilot protocol-change log

Any change to how pilot clips are selected, transcribed, labelled, compared or
adjudicated is recorded here **before** it is applied. Bump `PROTOCOL_VERSION`
in [`scripts/pilot_gold.py`](scripts/pilot_gold.py) with each row. If a change
alters a label definition, the guideline version (`v1.0`) also changes, and
both validators must be updated together.

| Protocol version | Date | Old rule | New rule | Rationale | Labels / clips affected | Re-review needed | Decided by |
|---|---|---|---|---|---|---|---|
| sl-09-pilot-v1 | 2026-12-15 | — | Initial pilot protocol: SL-05 guidelines v1.0, audio-first independent transcription, one clip per speaker, 30 clips (10 development / 20 held-out), 10 double-labelled | Plan review of #16 | — | — | — |
