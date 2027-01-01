"""Records Nia's fixed lines in Jessica's voice, with per-letter timing for her mouth.

Reads ELEVENLABS_API_KEY from the environment. Only lines that are new or changed
are recorded, so running it again costs nothing. Never pass anything a user said.
"""
import base64
import json
import os
import sys
import urllib.request
from pathlib import Path

VOICE = "cgSgspJ2msm6clMCkdW9"  # Jessica
MODEL = "eleven_flash_v2_5"
MAX_CHARACTERS = 2500  # hard stop for one run
ROOT = Path(__file__).resolve().parents[2]
AUDIO = ROOT / "assets/audio/nia"
LINES = json.loads((ROOT / "components/nia/lines.json").read_text())
TIMING = ROOT / "components/nia/voice-timing.json"

timing = json.loads(TIMING.read_text())
todo = {k: t for k, t in LINES.items() if timing.get(k, {}).get("text") != t or not (AUDIO / f"{k}.mp3").exists()}
total = sum(map(len, todo.values()))
if total > MAX_CHARACTERS:
    sys.exit(f"Refusing to run: {total} characters")
for key, text in todo.items():
    request = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}/with-timestamps?output_format=mp3_44100_64",
        data=json.dumps({"text": text, "model_id": MODEL}).encode(),
        headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        data = json.load(response)
    a = data["alignment"]
    if "".join(a["characters"]) != text:
        sys.exit(f"{key}: timing does not match the text")
    (AUDIO / f"{key}.mp3").write_bytes(base64.b64decode(data["audio_base64"]))
    timing[key] = {"text": text, "starts": a["character_start_times_seconds"], "end": a["character_end_times_seconds"][-1]}
    TIMING.write_text(json.dumps(timing, separators=(",", ":")))
    print(f"{key}: {timing[key]['end']:.1f}s")
print(f"{len(todo)} lines, {total} characters")
