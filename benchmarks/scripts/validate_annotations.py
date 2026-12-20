#!/usr/bin/env python3
"""Validate local SL-07 clip and event CSV exports. Uses only synthetic-safe schemas."""
import argparse
import csv
from pathlib import Path

CLIP_FIELDS = ["clip_alias", "local_audio_path", "duration_ms", "duration_provenance", "split_label", "reviewer_alias", "annotation_status", "playback_notes"]
EVENT_FIELDS = ["clip_alias", "event_id", "start_ms", "end_ms", "time_status", "verbatim_text", "label", "reviewer_alias", "confidence", "rationale", "guideline_version"]
LABELS = {"FILLED_PAUSE", "REPETITION", "RESTART", "DISCOURSE_MARKER", "CONTEXTUAL_FILLER", "NORMAL_WORD", "UNCLEAR", "SILENCE"}
CONFIDENCE = {"high", "medium", "low"}


def read_csv(path, fields):
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != fields:
            raise ValueError(f"{path}: header must be {','.join(fields)}")
        rows = list(reader)
        if any(None in row or any(value is None for value in row.values()) for row in rows):
            raise ValueError(f"{path}: malformed row width")
        return rows


def validate(clips_path, events_path):
    clips = read_csv(clips_path, CLIP_FIELDS)
    events = read_csv(events_path, EVENT_FIELDS)
    errors = []
    clip_keys, durations = set(), {}
    for line, row in enumerate(clips, 2):
        key = (row["clip_alias"], row["reviewer_alias"])
        if not all(key) or key in clip_keys:
            errors.append(f"clips row {line}: missing or duplicate alias/reviewer")
            continue
        clip_keys.add(key)
        try:
            duration = int(row["duration_ms"])
            if duration <= 0:
                raise ValueError
            durations[key] = duration
        except ValueError:
            errors.append(f"clips row {line}: duration_ms must be a positive integer")
        if row["split_label"] not in {"train", "dev", "evaluation", "unspecified"}:
            errors.append(f"clips row {line}: invalid split_label")
        if row["annotation_status"] not in {"in_progress", "complete"}:
            errors.append(f"clips row {line}: invalid annotation_status")

    seen = set()
    for line, row in enumerate(events, 2):
        key = (row["clip_alias"], row["reviewer_alias"])
        identity = (*key, row["event_id"])
        if key not in clip_keys:
            errors.append(f"events row {line}: no matching clip/reviewer manifest row")
        if not row["event_id"] or identity in seen:
            errors.append(f"events row {line}: missing or duplicate event_id")
        seen.add(identity)
        if row["label"] not in LABELS:
            errors.append(f"events row {line}: invalid label")
        if row["confidence"] not in CONFIDENCE:
            errors.append(f"events row {line}: invalid confidence")
        if row["guideline_version"] != "v1.0":
            errors.append(f"events row {line}: guideline_version must be v1.0")
        if row["time_status"] == "unknown":
            if row["start_ms"] or row["end_ms"]:
                errors.append(f"events row {line}: unknown time requires blank bounds")
        elif row["time_status"] == "known":
            try:
                start, end = int(row["start_ms"]), int(row["end_ms"])
                duration = durations.get(key, 0)
                if start < 0 or start >= end or end > duration:
                    raise ValueError
            except ValueError:
                errors.append(f"events row {line}: known time must satisfy 0 <= start < end <= clip duration")
        else:
            errors.append(f"events row {line}: time_status must be known or unknown")
        if not row["verbatim_text"]:
            errors.append(f"events row {line}: verbatim_text is required")
    return clips, events, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clips")
    parser.add_argument("events")
    args = parser.parse_args()
    try:
        clips, events, errors = validate(args.clips, args.events)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    if errors:
        for error in errors:
            print(error)
        raise SystemExit(1)
    event_noun = "event" if len(events) == 1 else "events"
    print(f"Valid import: {len(clips)} clip-review rows, {len(events)} {event_noun}")


if __name__ == "__main__":
    main()
