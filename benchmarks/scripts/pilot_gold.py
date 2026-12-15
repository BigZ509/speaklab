#!/usr/bin/env python3
"""SL-09 pilot gold-set tooling (#47, #48): select clips, prepare reviewer packets,
validate reviews, measure annotator agreement and export SL-08 gold.

Everything this script reads or writes about real recordings is PRIVATE and must
stay in git-ignored folders (names ending in `-local`, or `benchmarks/datasets/`).
Speaker keys are used in memory only, to keep speakers out of both splits; they
are never written. Python standard library only.

    pilot_gold.py select   --inventory manifest.jsonl --seed S --out-dir <...-local> [--check-capacity]
    pilot_gold.py packets  --selection selection.json --clearance clearance.json --audio-root DIR \\
                           --reviewers reviewer-a,reviewer-b --out-dir <...-local>
    pilot_gold.py validate --clips C.csv --events E.csv --transcripts T.csv
    pilot_gold.py agree    --review-a DIR --review-b DIR --out-dir <...-local>
    pilot_gold.py export   --selection selection.json --review DIR [--review DIR ...] --audio-root DIR \\
                           --out-dir <...-local>
"""
import argparse
import csv
import datetime as dt
import hashlib
import json
import secrets
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path

import validate_annotations as sl07
from eval_speech import (DEFAULT_COLLAR_MS, DEFAULT_UNCLEAR_BUFFER_MS, GUIDELINE_VERSION, REPAIRS, SCORED,
                         align, load_inputs, match_events, normalize_tokens)

TOOL_VERSION = "0.1.0"
SELECTION_SCHEMA_VERSION = 1
PROTOCOL_VERSION = "sl-09-pilot-v1"  # bump with a row in benchmarks/pilot-protocol-changes.md
PILOT_STATEMENT = "This is a targeted pilot, not a representative benchmark."

REGULAR_SOURCE = "ss-corpus-en.tsv"  # SL-03 regular metadata (not reported or orphan rows)
DEFAULT_BAND_EDGES_MS = (15_000, 45_000)  # short < 15 s <= medium < 45 s <= long
SPLITS = ("held_out", "development")  # held-out is filled first so it gets first pick
SL07_SPLIT_LABELS = {"development": "dev", "held_out": "evaluation"}
ADJUDICATED = "adjudicated"

TRANSCRIPT_FIELDS = ["clip_alias", "reviewer_alias", "segment_index", "text", "label", "event_id"]
# Only these labels appear inline in transcripts: SL-08 removes FILLED_PAUSE tokens for Content
# WER and treats UNCLEAR as a wildcard. SILENCE is acoustic-only, so it has no transcript text.
TRANSCRIPT_LABELS = {"FILLED_PAUSE", "UNCLEAR"}

CLEARANCE_FIELDS = ("corpus_release", "confirmed_by", "confirmed_on", "reviewer_access",
                    "derived_annotation_retention", "deletion_owner", "delete_by")


class PilotError(Exception):
    """A refusal: inputs are invalid, incomplete, or not cleared for this step."""


# ------------------------------------------------------------------ helpers

def sha256_text(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    path.chmod(0o600)


def write_csv(path, fields, rows):
    with open(path, "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    path.chmod(0o600)


def private_dir(path):
    """Private outputs only go to folders named *-local (git-ignored), never a symlink."""
    path = Path(path)
    if not path.name.endswith("-local") or path.is_symlink():
        raise PilotError(f"output folder must be a real directory named *-local (got {path.name})")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


def split_evenly(total, parts):
    """[7, 7, 6] for 20 over 3: earlier bands get the remainder."""
    return [total // parts + (1 if i < total % parts else 0) for i in range(parts)]


# ---------------------------------------------------------------- selection

@dataclass(frozen=True)
class Candidate:
    recording_id: str
    audio_file: str
    audio_sha256: str
    duration_ms: int
    speaker: str  # corpus-scoped hash; in memory only, never written
    source_split: str | None
    textual_cue: bool  # the community reference contains a filler or repetition
    band: int
    rank: str  # seeded, repeatable order


@dataclass(frozen=True)
class SelectionPlan:
    seed: str
    count: int = 30
    development: int = 10
    double_label: int = 10
    random_audit: int = 3
    dev_cue_share: float = 0.5  # cue enrichment is allowed for development only
    band_edges_ms: tuple = DEFAULT_BAND_EDGES_MS

    @property
    def held_out(self):
        return self.count - self.development


def is_eligible(record):
    """Regular, present, validated, unreported recordings with a duration, a speaker and no exclusions."""
    duration = record.get("duration_ms")
    return (
        record.get("metadata_source") == REGULAR_SOURCE
        and record.get("audio_present") is True
        and record.get("reference_status") == "validated"
        and not record.get("report_count")
        and isinstance(duration, int) and not isinstance(duration, bool) and duration > 0
        and bool(record.get("speaker_id"))
        and bool(record.get("audio_sha256"))
        and not record.get("exclusions")
    )


def band_of(duration_ms, edges):
    return sum(duration_ms >= edge for edge in edges)


def load_candidates(inventory_path, plan):
    candidates = []
    with open(inventory_path, encoding="utf-8") as handle:
        for line in handle:
            record = json.loads(line)
            if not is_eligible(record):
                continue
            candidates.append(Candidate(
                recording_id=record["recording_id"],
                audio_file=record["audio_file"],
                audio_sha256=record["audio_sha256"],
                duration_ms=record["duration_ms"],
                speaker=record["speaker_id"],
                source_split=record.get("source_split"),
                textual_cue=bool(record.get("textual_filled_pause") or record.get("textual_repetition")),
                band=band_of(record["duration_ms"], plan.band_edges_ms),
                rank=sha256_text(f"{plan.seed}:{record['recording_id']}"),
            ))
    return candidates


def capacity(candidates, reserved_speakers, bands):
    """Distinct eligible speakers per duration band: aggregate counts only."""
    report = []
    for band in range(bands):
        in_band = [c for c in candidates if c.band == band]
        report.append({
            "band": band,
            "speakers_any": len({c.speaker for c in in_band}),
            "speakers_held_out_eligible": len({c.speaker for c in in_band if c.speaker not in reserved_speakers}),
            "speakers_with_textual_cue": len({c.speaker for c in in_band if c.textual_cue}),
        })
    return report


def take_one_per_speaker(ordered, quota, used_speakers):
    picked = []
    for candidate in ordered:
        if len(picked) == quota:
            break
        if candidate.speaker not in used_speakers:
            picked.append(candidate)
            used_speakers.add(candidate.speaker)
    return picked


def select_clips(candidates, plan, reserved_ids=frozenset()):
    """30 clips from 30 distinct speakers, balanced over duration bands.

    Held-out: never cue-enriched, never a reserved (calibration / previously inspected)
    speaker, source test split preferred. Development: source dev/train preferred,
    up to `dev_cue_share` of each band chosen from clips whose reference shows a cue.
    """
    reserved_speakers = {c.speaker for c in candidates if c.recording_id in reserved_ids}
    pool = [c for c in candidates if c.recording_id not in reserved_ids]
    bands = len(plan.band_edges_ms) + 1
    used_speakers, chosen, shortfalls = set(), [], []

    for split in SPLITS:
        quota_total = plan.held_out if split == "held_out" else plan.development
        for band, quota in enumerate(split_evenly(quota_total, bands)):
            in_band = [c for c in pool if c.band == band]
            if split == "held_out":
                ordered = sorted((c for c in in_band if c.speaker not in reserved_speakers),
                                 key=lambda c: (c.source_split != "test", c.rank))
                picked = take_one_per_speaker(ordered, quota, used_speakers)
            else:
                by_rank = sorted(in_band, key=lambda c: (c.source_split == "test", c.rank))
                cue_quota = round(quota * plan.dev_cue_share)
                picked = take_one_per_speaker([c for c in by_rank if c.textual_cue], cue_quota, used_speakers)
                picked += take_one_per_speaker(by_rank, quota - len(picked), used_speakers)
            if len(picked) < quota:
                shortfalls.append(f"{split} band {band}: {len(picked)} of {quota} distinct speakers available")
            chosen += [(split, c) for c in picked]

    if shortfalls:
        raise PilotError("not enough eligible speakers (nothing was written):\n- " + "\n- ".join(shortfalls))
    return chosen


def mark_review_modes(chosen, plan):
    """Which clips are double-labelled (also the #22 pause subset) and which get the random audit."""
    def order(tag):
        return lambda item: sha256_text(f"{plan.seed}:{tag}:{item[1].recording_id}")

    dev_share = round(plan.double_label * plan.development / plan.count)
    double = set()
    for split, share in (("development", dev_share), ("held_out", plan.double_label - dev_share)):
        in_split = sorted((item for item in chosen if item[0] == split), key=order("double"))
        double |= {c.recording_id for _, c in in_split[:share]}
    single = sorted((item for item in chosen if item[1].recording_id not in double), key=order("audit"))
    audit = {c.recording_id for _, c in single[:plan.random_audit]}
    return double, audit


def new_alias():
    return f"pl-{secrets.token_hex(4)}"


def build_selection(inventory_path, plan, reserved_ids=frozenset(), alias_factory=new_alias, today=None):
    candidates = load_candidates(inventory_path, plan)
    chosen = select_clips(candidates, plan, reserved_ids)
    double, audit = mark_review_modes(chosen, plan)

    # Aliases are random and assigned in a shuffled order, so they reveal nothing about selection order.
    aliases = set()
    clips = []
    for split, candidate in sorted(chosen, key=lambda item: sha256_text(f"{plan.seed}:alias:{item[1].recording_id}")):
        alias = alias_factory()
        while alias in aliases:
            alias = alias_factory()
        aliases.add(alias)
        clips.append({
            "clip_alias": alias,
            "recording_id": candidate.recording_id,
            "audio_file": candidate.audio_file,
            "audio_sha256": candidate.audio_sha256,
            "duration_ms": candidate.duration_ms,
            "duration_source": "inventory",
            "split": split,
            "duration_band": candidate.band,
            "cue_selected": split == "development" and candidate.textual_cue,
            "review_mode": "double" if candidate.recording_id in double else "single",
            "pause_subset": candidate.recording_id in double,  # #22 pause intervals, on independently reviewed clips
            "random_audit": candidate.recording_id in audit,
        })
    return {
        "schema_version": SELECTION_SCHEMA_VERSION,
        "tool_version": TOOL_VERSION,
        "protocol_version": PROTOCOL_VERSION,
        "guideline_version": GUIDELINE_VERSION,
        "created_on": str(today or dt.date.today()),
        "inventory_sha256": sha256_file(inventory_path),
        "corpus_release": "sps-corpus-5.0-2026-09-11",
        "plan": {"seed": plan.seed, "count": plan.count, "development": plan.development,
                 "held_out": plan.held_out, "double_label": plan.double_label, "random_audit": plan.random_audit,
                 "dev_cue_share": plan.dev_cue_share, "band_edges_ms": list(plan.band_edges_ms),
                 "reserved_recordings": len(reserved_ids)},
        "limitations": [
            "One clip per corpus-scoped speaker key; the corpus cannot prove two keys are different people.",
            "Textual cues come from community references and cannot detect fillers the reference omitted.",
            "Prompt overlap and possible model-training contamination are unknown (SL-03 audit).",
        ],
        "clips": clips,
    }


# ------------------------------------------------------------------ packets

def check_clearance(path, reviewer_count):
    """Real packets need a complete private clearance record (#47); copying to another device needs approval."""
    record = read_json(path)
    missing = [key for key in CLEARANCE_FIELDS if not record.get(key)]
    if record.get("local_review_permitted") is not True:
        missing.append("local_review_permitted=true")
    if reviewer_count > 1 and record.get("reviewer_device_copies_permitted") is not True:
        missing.append("reviewer_device_copies_permitted=true (a second reviewer receives copies)")
    if missing:
        raise PilotError("clearance record incomplete; no packets were made. Missing: " + ", ".join(missing))
    return record


def build_packets(selection, clearance_path, audio_root, reviewers, out_dir):
    """Primary reviewer gets every clip; the second gets only double-labelled clips.

    Packets never include the selection, other reviewers' files, recording IDs or audit flags.
    """
    check_clearance(clearance_path, len(reviewers))
    out_dir = private_dir(out_dir)
    for index, reviewer in enumerate(reviewers):
        clips = [c for c in selection["clips"] if index == 0 or c["review_mode"] == "double"]
        packet = out_dir / reviewer
        (packet / "audio").mkdir(mode=0o700, parents=True, exist_ok=True)
        rows = []
        for clip in clips:
            source = Path(audio_root) / clip["audio_file"]
            if sha256_file(source) != clip["audio_sha256"]:
                raise PilotError(f"{clip['clip_alias']}: audio does not match the selected hash")
            target = packet / "audio" / f"{clip['clip_alias']}{source.suffix.lower()}"
            shutil.copyfile(source, target)
            target.chmod(0o600)
            rows.append({
                "clip_alias": clip["clip_alias"], "local_audio_path": f"audio/{target.name}",
                "duration_ms": clip["duration_ms"], "duration_provenance": "inventory",
                "split_label": SL07_SPLIT_LABELS[clip["split"]], "reviewer_alias": reviewer,
                "annotation_status": "in_progress", "playback_notes": "",
            })
        write_csv(packet / "clips.csv", sl07.CLIP_FIELDS, sorted(rows, key=lambda r: r["clip_alias"]))
        write_csv(packet / "events.csv", sl07.EVENT_FIELDS, [])
        write_csv(packet / "transcripts.csv", TRANSCRIPT_FIELDS, [])
    return out_dir


# --------------------------------------------------------------- validation

@dataclass
class Review:
    clips: list
    events: list
    transcripts: list
    errors: list = field(default_factory=list)

    def complete_clips(self):
        return {(r["clip_alias"], r["reviewer_alias"]) for r in self.clips if r["annotation_status"] == "complete"}

    def events_for(self, alias, reviewer):
        return [e for e in self.events if e["clip_alias"] == alias and e["reviewer_alias"] == reviewer]

    def segments_for(self, alias, reviewer):
        rows = [t for t in self.transcripts if t["clip_alias"] == alias and t["reviewer_alias"] == reviewer]
        return sorted(rows, key=lambda t: int(t["segment_index"]))


def load_review(clips_path, events_path, transcripts_path):
    """SL-07 checks, plus transcript structure and transcript/event correspondence."""
    try:
        clips, events, errors = sl07.validate(clips_path, events_path)
        transcripts = sl07.read_csv(transcripts_path, TRANSCRIPT_FIELDS)
    except ValueError as exc:
        raise PilotError(str(exc)) from None
    review = Review(clips, events, transcripts, list(errors))
    review.errors += transcript_errors(review)
    return review


def load_review_dir(path):
    path = Path(path)
    return load_review(path / "clips.csv", path / "events.csv", path / "transcripts.csv")


def transcript_errors(review):
    errors = []
    clip_keys = {(r["clip_alias"], r["reviewer_alias"]) for r in review.clips}
    events = {(e["clip_alias"], e["reviewer_alias"], e["event_id"]): e for e in review.events}
    referenced = {}
    indexes = {}
    for line, row in enumerate(review.transcripts, 2):
        key = (row["clip_alias"], row["reviewer_alias"])
        where = f"transcripts row {line}"
        if key not in clip_keys:
            errors.append(f"{where}: no matching clip/reviewer manifest row")
            continue
        try:
            indexes.setdefault(key, []).append(int(row["segment_index"]))
        except ValueError:
            errors.append(f"{where}: segment_index must be an integer")
        if not row["text"].strip():
            errors.append(f"{where}: text is required (omit the row for a clip with no speech)")
        label, event_id = row["label"], row["event_id"]
        if label and label not in TRANSCRIPT_LABELS:
            errors.append(f"{where}: label must be blank, FILLED_PAUSE or UNCLEAR")
        elif label:
            event = events.get((*key, event_id))
            if event is None or event["label"] != label:
                errors.append(f"{where}: {label} segment must name an event_id with the same label")
            else:
                referenced[(*key, event_id)] = referenced.get((*key, event_id), 0) + 1
        elif event_id:
            errors.append(f"{where}: unlabelled segments must not name an event")
    for key, values in indexes.items():
        if sorted(values) != list(range(1, len(values) + 1)):
            errors.append(f"transcripts {key[0]}/{key[1]}: segment_index must run 1..n without gaps")
    for key, event in events.items():
        if event["label"] in TRANSCRIPT_LABELS and referenced.get(key) != 1:
            errors.append(f"events {key[0]}/{key[1]}/{key[2]}: each {event['label']} event needs exactly "
                          "one transcript segment")
    return errors


def require_valid(review, name):
    if review.errors:
        raise PilotError(f"{name} has validation errors:\n- " + "\n- ".join(review.errors))
    return review


# ---------------------------------------------------------------- agreement

def parse_time(event):
    known = event["time_status"] == "known"
    return {**event, "start_ms": int(event["start_ms"]) if known else None,
            "end_ms": int(event["end_ms"]) if known else None}


def unclear_spans(*event_lists):
    return [(e["start_ms"], e["end_ms"]) for events in event_lists for e in events
            if e["label"] == "UNCLEAR" and e["time_status"] == "known"]


def is_masked(event, spans, buffer_ms):
    mid2 = event["start_ms"] + event["end_ms"]
    return any(2 * (start - buffer_ms) <= mid2 <= 2 * (end + buffer_ms) for start, end in spans)


def compare_clip(events_a, events_b, collar_ms, buffer_ms):
    """Symmetric per-category comparison of two independent reviews of one clip.

    Both reviewers' known UNCLEAR spans are masked (with the buffer) from both sides;
    unknown-time events count toward totals but are never matched on time.
    """
    a = [parse_time(e) for e in events_a]
    b = [parse_time(e) for e in events_b]
    spans = unclear_spans(a, b)
    result = {}
    for category in SCORED:
        side = {}
        for name, events in (("a", a), ("b", b)):
            in_category = [e for e in events if e["label"] == category]
            known = [e for e in in_category if e["time_status"] == "known"]
            side[name] = {
                "total": len(in_category),
                "unknown_time": len(in_category) - len(known),
                "known": [e for e in known if not is_masked(e, spans, buffer_ms)],
                "masked": sum(is_masked(e, spans, buffer_ms) for e in known),
            }
        pairs = match_events(side["a"]["known"], side["b"]["known"], collar_ms, allow_overlap=category in REPAIRS)
        matched_a = {i for i, _, _ in pairs}
        matched_b = {j for _, j, _ in pairs}
        result[category] = {
            "side": side,
            "pairs": [(side["a"]["known"][i], side["b"]["known"][j], error) for i, j, error in pairs],
            "a_only": [e for i, e in enumerate(side["a"]["known"]) if i not in matched_a],
            "b_only": [e for j, e in enumerate(side["b"]["known"]) if j not in matched_b],
        }
    return result


def ratio(numerator, denominator):
    return None if denominator == 0 else round(numerator / denominator, 6)


def transcript_tokens(review, alias, reviewer):
    return normalize_tokens(" ".join(s["text"] for s in review.segments_for(alias, reviewer)))


def measure_agreement(review_a, review_b, collar_ms=DEFAULT_COLLAR_MS, buffer_ms=DEFAULT_UNCLEAR_BUFFER_MS):
    """Agreement before adjudication, on clips both reviewers marked complete.

    Returns (summary, disagreements). The summary is aggregate counts only; the
    disagreements list names clips and events and is private, for the adjudicator.
    """
    reviewer_a = {r for _, r in review_a.complete_clips()}
    reviewer_b = {r for _, r in review_b.complete_clips()}
    if len(reviewer_a) != 1 or len(reviewer_b) != 1 or reviewer_a == reviewer_b:
        raise PilotError("each review folder must hold one reviewer, and the two reviewers must differ")
    (name_a,), (name_b,) = reviewer_a, reviewer_b
    aliases = sorted({c for c, _ in review_a.complete_clips()} & {c for c, _ in review_b.complete_clips()})
    totals = {c: {"a_total": 0, "b_total": 0, "a_unknown_time": 0, "b_unknown_time": 0, "a_masked": 0,
                  "b_masked": 0, "matched": 0, "a_only": 0, "b_only": 0, "both_zero_clips": 0,
                  "midpoint_error_ms": [], "boundary_error_ms": []} for c in SCORED}
    disagreements, transcript = [], {"clips_compared": 0, "clips_differing": 0, "token_edits": 0, "tokens_a": 0}

    for alias in aliases:
        compared = compare_clip(review_a.events_for(alias, name_a), review_b.events_for(alias, name_b),
                                collar_ms, buffer_ms)
        for category, part in compared.items():
            t, side = totals[category], part["side"]
            for key in ("total", "unknown_time", "masked"):
                t[f"a_{key}"] += side["a"][key]
                t[f"b_{key}"] += side["b"][key]
            t["matched"] += len(part["pairs"])
            t["a_only"] += len(part["a_only"])
            t["b_only"] += len(part["b_only"])
            t["both_zero_clips"] += side["a"]["total"] == 0 and side["b"]["total"] == 0
            for event_a, event_b, error in part["pairs"]:
                t["midpoint_error_ms"].append(error)
                t["boundary_error_ms"].append(max(abs(event_a["start_ms"] - event_b["start_ms"]),
                                                  abs(event_a["end_ms"] - event_b["end_ms"])))
            for reviewer, unmatched in ((name_a, part["a_only"]), (name_b, part["b_only"])):
                disagreements += [disagreement(alias, category, reviewer, e, "no matching event from the other "
                                               "reviewer within the collar") for e in unmatched]
            if side["a"]["unknown_time"] != side["b"]["unknown_time"]:
                disagreements.append({"clip_alias": alias, "category": category, "reviewer": "both",
                                      "event_id": "", "start_ms": "", "end_ms": "", "verbatim_text": "",
                                      "reason": f"unknown-time counts differ ({side['a']['unknown_time']} vs "
                                                f"{side['b']['unknown_time']})"})

        tokens_a, tokens_b = transcript_tokens(review_a, alias, name_a), transcript_tokens(review_b, alias, name_b)
        edits = sum(op != "match" for op, *_ in align(tokens_a, tokens_b))
        transcript["clips_compared"] += 1
        transcript["tokens_a"] += len(tokens_a)
        transcript["token_edits"] += edits
        if edits:
            transcript["clips_differing"] += 1
            disagreements.append({"clip_alias": alias, "category": "TRANSCRIPT", "reviewer": "both", "event_id": "",
                                  "start_ms": "", "end_ms": "", "verbatim_text": "",
                                  "reason": f"{edits} token edits between the two transcripts"})

    summary = {
        "tool_version": TOOL_VERSION, "protocol_version": PROTOCOL_VERSION, "guideline_version": GUIDELINE_VERSION,
        "measured": "before adjudication",
        "collar_ms": collar_ms, "unclear_buffer_ms": buffer_ms,
        "method": "one-to-one matching within clip and category (max pairs, then min midpoint error); span "
                  "overlap also matches REPETITION/RESTART (SL-08 rule; SL-05 limits this to multiword repairs); "
                  "both reviewers' known UNCLEAR spans masked symmetrically; unknown-time events counted, "
                  "never matched; agreement = 2M / (A + B) over matchable events",
        "clips_compared": len(aliases),
        "categories": {c: summarize_category(t) for c, t in totals.items()},
        "transcripts": {**transcript, "token_edit_rate": ratio(transcript["token_edits"], transcript["tokens_a"])},
    }
    return summary, disagreements


def summarize_category(t):
    # Only timed, unmasked events can be matched; unknown-time and masked ones are reported separately.
    matchable = sum(t[f"{s}_total"] - t[f"{s}_unknown_time"] - t[f"{s}_masked"] for s in ("a", "b"))
    errors, boundaries = t.pop("midpoint_error_ms"), t.pop("boundary_error_ms")
    return {
        **t,
        "pooled_agreement": ratio(2 * t["matched"], matchable),
        "denominator": matchable,
        "mean_midpoint_error_ms": ratio(sum(errors), len(errors)),
        "max_boundary_error_ms": max(boundaries) if boundaries else None,
    }


def disagreement(alias, category, reviewer, event, reason):
    return {"clip_alias": alias, "category": category, "reviewer": reviewer, "event_id": event["event_id"],
            "start_ms": event["start_ms"], "end_ms": event["end_ms"], "verbatim_text": event["verbatim_text"],
            "reason": reason}


DISAGREEMENT_FIELDS = ["clip_alias", "category", "reviewer", "event_id", "start_ms", "end_ms", "verbatim_text",
                       "reason"]


# ------------------------------------------------------------------- export

def final_review_for(clip, reviews_by_key):
    """(reviewer whose judgment becomes gold, None) or (None, reason it can't be exported yet)."""
    alias = clip["clip_alias"]
    complete = sorted(r for (a, r) in reviews_by_key if a == alias)
    independent = [r for r in complete if r != ADJUDICATED]
    if clip["review_mode"] == "single":
        if len(independent) == 1:
            return independent[0], None
        return None, ("no complete review" if not independent else
                      "more than one review for a single-review clip; adjudicate or mark it double")
    if len(independent) < 2:
        return None, f"double review needs two complete independent reviews ({len(independent)} found)"
    if ADJUDICATED not in complete:
        return None, "double review is not adjudicated yet"
    return ADJUDICATED, None


def gold_clip(clip, review, reviewer):
    segments = [{"text": s["text"], **({"label": s["label"]} if s["label"] else {})}
                for s in review.segments_for(clip["clip_alias"], reviewer)]
    events = []
    for event in review.events_for(clip["clip_alias"], reviewer):
        parsed = parse_time(event)
        events.append({key: parsed[key] for key in ("event_id", "start_ms", "end_ms", "time_status", "label")}
                      | {"verbatim_text": event["verbatim_text"]})
    return {"clip_alias": clip["clip_alias"], "duration_ms": clip["duration_ms"], "annotation_status": "complete",
            "reference_segments": segments, "events": events}


def export_gold(selection, reviews, audio_root, out_dir, allow_incomplete=False, today=None):
    """Writes split-specific SL-08 gold, matching SL-13 runner manifests, and private provenance."""
    merged = Review([], [], [])
    for review in reviews:
        merged.clips += review.clips
        merged.events += review.events
        merged.transcripts += review.transcripts
    owner = {}
    for review in reviews:
        for key in review.complete_clips():
            owner[key] = review

    gold = {split: [] for split in SPLITS}
    manifests = {split: [] for split in SPLITS}
    provenance, problems = {}, []
    for clip in sorted(selection["clips"], key=lambda c: c["clip_alias"]):
        reviewer, problem = final_review_for(clip, owner)
        reviewers = sorted(r for (a, r) in owner if a == clip["clip_alias"] and r != ADJUDICATED)
        provenance[clip["clip_alias"]] = {"split": clip["split"], "review_mode": clip["review_mode"],
                                          "reviewers": reviewers, "final_source": reviewer, "excluded": problem}
        if problem:
            problems.append(f"{clip['clip_alias']}: {problem}")
            gold[clip["split"]].append({"clip_alias": clip["clip_alias"], "duration_ms": clip["duration_ms"],
                                        "annotation_status": "in_progress", "reference_segments": [], "events": []})
        else:
            gold[clip["split"]].append(gold_clip(clip, owner[(clip["clip_alias"], reviewer)], reviewer))
        manifests[clip["split"]].append({
            "clip_alias": clip["clip_alias"], "path": str(Path(audio_root) / clip["audio_file"]),
            "sha256": clip["audio_sha256"], "duration_ms": clip["duration_ms"], "duration_source": "inventory",
        })
    if problems and not allow_incomplete:
        raise PilotError("export refused; these clips are not ready (use --allow-incomplete to export them as "
                         "in_progress, which SL-08 skips):\n- " + "\n- ".join(problems))

    out_dir = private_dir(out_dir)
    for split in SPLITS:
        document = {"guideline_version": GUIDELINE_VERSION, "pilot_statement": PILOT_STATEMENT,
                    "split": split, "clips": gold[split]}
        check_gold_compatibility(document)
        write_json(out_dir / f"gold-{split.replace('_', '-')}.json", document)
        write_json(out_dir / f"runner-manifest-{split.replace('_', '-')}.json",
                   {"schema_version": 1, "note": "Private. Same aliases, hashes and durations for every ASR condition.",
                    "clips": manifests[split]})
    write_json(out_dir / "provenance.json", {
        "tool_version": TOOL_VERSION, "protocol_version": PROTOCOL_VERSION, "guideline_version": GUIDELINE_VERSION,
        "pilot_statement": PILOT_STATEMENT, "exported_on": str(today or dt.date.today()),
        "corpus_release": selection["corpus_release"], "inventory_sha256": selection["inventory_sha256"],
        "selection_sha256": sha256_text(json.dumps(selection, sort_keys=True)), "plan": selection["plan"],
        "transcription_method": "audio-first, independent; community reference revealed only after submissions froze",
        "clips": provenance,
    })
    return out_dir, problems


def check_gold_compatibility(gold):
    """Gold must load in the SL-08 harness. Placeholder predictions stay in memory and are never written."""
    placeholders = {"system": "compatibility-check", "transcript_only": True,
                    "clips": [{"clip_alias": c["clip_alias"], "hypothesis_transcript": "", "events": []}
                              for c in gold["clips"] if c["annotation_status"] == "complete"]}
    load_inputs(gold, placeholders)


# ---------------------------------------------------------------------- CLI

def build_parser():
    parser = argparse.ArgumentParser(description="SL-09 pilot gold-set tooling (private data stays in *-local)")
    sub = parser.add_subparsers(dest="command", required=True)

    select = sub.add_parser("select", help="choose pilot clips from the private SL-03 inventory manifest")
    select.add_argument("--inventory", required=True, help="private manifest.jsonl from inventory_corpus.py")
    select.add_argument("--seed", required=True)
    select.add_argument("--out-dir", help="private *-local folder for selection.json")
    select.add_argument("--reserved", help="private file of recording IDs already used (calibration, #11)")
    select.add_argument("--count", type=int, default=30)
    select.add_argument("--development", type=int, default=10)
    select.add_argument("--double-label", type=int, default=10)
    select.add_argument("--check-capacity", action="store_true", help="print speaker counts per band; write nothing")

    packets = sub.add_parser("packets", help="make reviewer packets (needs a complete clearance record)")
    packets.add_argument("--selection", required=True)
    packets.add_argument("--clearance", required=True)
    packets.add_argument("--audio-root", required=True)
    packets.add_argument("--reviewers", required=True, help="comma-separated; the first reviews every clip")
    packets.add_argument("--out-dir", required=True)

    validate = sub.add_parser("validate", help="check one review's clips, events and transcripts CSVs")
    validate.add_argument("--clips", required=True)
    validate.add_argument("--events", required=True)
    validate.add_argument("--transcripts", required=True)

    agree = sub.add_parser("agree", help="annotator agreement before adjudication")
    agree.add_argument("--review-a", required=True)
    agree.add_argument("--review-b", required=True)
    agree.add_argument("--out-dir", required=True)

    export = sub.add_parser("export", help="SL-08 gold, SL-13 runner manifests and provenance per split")
    export.add_argument("--selection", required=True)
    export.add_argument("--review", action="append", required=True, help="review folder; repeat for each")
    export.add_argument("--audio-root", required=True)
    export.add_argument("--out-dir", required=True)
    export.add_argument("--allow-incomplete", action="store_true")
    return parser


def read_reserved(path):
    if not path:
        return frozenset()
    return frozenset(line.strip() for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip())


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        if args.command == "select":
            plan = SelectionPlan(seed=args.seed, count=args.count, development=args.development,
                                 double_label=args.double_label)
            reserved = read_reserved(args.reserved)
            if args.check_capacity:
                candidates = load_candidates(args.inventory, plan)
                reserved_speakers = {c.speaker for c in candidates if c.recording_id in reserved}
                print(json.dumps(capacity(candidates, reserved_speakers, len(plan.band_edges_ms) + 1), indent=2))
                return 0
            if not args.out_dir:
                raise PilotError("--out-dir is required unless --check-capacity is given")
            selection = build_selection(args.inventory, plan, reserved)
            out_dir = private_dir(args.out_dir)
            write_json(out_dir / "selection.json", selection)
            print(f"Selected {len(selection['clips'])} clips into {out_dir.name}/selection.json")
        elif args.command == "packets":
            reviewers = [r.strip() for r in args.reviewers.split(",") if r.strip()]
            out_dir = build_packets(read_json(args.selection), args.clearance, args.audio_root, reviewers, args.out_dir)
            print(f"Wrote packets for {', '.join(reviewers)} into {out_dir.name}")
        elif args.command == "validate":
            review = load_review(args.clips, args.events, args.transcripts)
            if review.errors:
                print("\n".join(review.errors))
                return 1
            print(f"Valid review: {len(review.clips)} clip rows, {len(review.events)} events, "
                  f"{len(review.transcripts)} transcript segments")
        elif args.command == "agree":
            review_a = require_valid(load_review_dir(args.review_a), "review A")
            review_b = require_valid(load_review_dir(args.review_b), "review B")
            summary, disagreements = measure_agreement(review_a, review_b)
            out_dir = private_dir(args.out_dir)
            write_json(out_dir / "agreement.json", summary)
            write_csv(out_dir / "disagreements.csv", DISAGREEMENT_FIELDS, disagreements)
            print(json.dumps(summary["categories"]["FILLED_PAUSE"], indent=2))
        elif args.command == "export":
            reviews = [require_valid(load_review_dir(path), f"review {path}") for path in args.review]
            out_dir, problems = export_gold(read_json(args.selection), reviews, args.audio_root, args.out_dir,
                                            args.allow_incomplete)
            print(f"Exported gold, runner manifests and provenance into {out_dir.name}"
                  + (f" ({len(problems)} clips left in_progress)" if problems else ""))
        return 0
    except PilotError as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
