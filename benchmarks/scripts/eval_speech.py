#!/usr/bin/env python3
"""SL-08 baseline speech-evaluation harness (annotation guidelines v1.0).

Scores ASR transcripts and predicted disfluency events against adjudicated
gold. Standard library only, deterministic, offline. Inputs are JSON:

gold::

    {"guideline_version": "v1.0",
     "clips": [{"clip_alias": "clip-a", "duration_ms": 8000,
                "annotation_status": "complete",
                "reference_segments": [{"text": "Um,", "label": "FILLED_PAUSE"},
                                       {"text": "I owned it."},
                                       {"text": "[unclear]", "label": "UNCLEAR"}],
                "events": [{"event_id": "g-1", "start_ms": 950, "end_ms": 1050,
                            "time_status": "known", "label": "FILLED_PAUSE",
                            "verbatim_text": "Um,"}]}]}

predictions::

    {"system": "name", "clips": [{"clip_alias": "clip-a",
      "hypothesis_transcript": "um i owned it",
      "events": [{"event_id": "p-1", "start_ms": 1050, "end_ms": 1150,
                  "time_status": "known", "label": "FILLED_PAUSE"}]}]}

Event fields follow the SL-07 CSV schema. Undefined ratios (zero
denominators) are ``None`` in Python, ``null`` in JSON and ``undefined`` in
CSV and console output; raw counts are always reported beside them.
"""
import argparse
import csv
import json
import sys
import unicodedata
from pathlib import Path

HARNESS_NAME = "speaklab-speech-eval"
HARNESS_VERSION = "0.1.0"
GUIDELINE_VERSION = "v1.0"
DEFAULT_COLLAR_MS = 250
DEFAULT_UNCLEAR_BUFFER_MS = 200

HEADLINE = "FILLED_PAUSE"
SCORED = ["FILLED_PAUSE", "REPETITION", "RESTART", "DISCOURSE_MARKER", "CONTEXTUAL_FILLER"]
REPAIRS = {"REPETITION", "RESTART"}  # multiword repairs may also match by span overlap
GOLD_LABELS = set(SCORED) | {"NORMAL_WORD", "UNCLEAR", "SILENCE"}
UNDEFINED = "undefined"
NOT_EVALUATED = {
    "status": "not_evaluated",
    "reason": "transcript-only predictions (ASR output without a filler classifier); "
              "empty event lists are not zero detections",
}

_APOSTROPHES = "‘’‛ʼ′＇`"
_HYPHENS = "‐‑‒−﹣－"
_DASHES = "–—―⸺⸻"  # pause dashes separate words


class EvalInputError(ValueError):
    """Raised when gold or prediction inputs are malformed."""


# ---------------------------------------------------------------- transcripts

def normalize_tokens(text):
    """Normalize per guideline v1.0 and return tokens."""
    text = unicodedata.normalize("NFKC", text or "").lower()
    for char in _APOSTROPHES:
        text = text.replace(char, "'")
    for char in _HYPHENS:
        text = text.replace(char, "-")
    for char in _DASHES:
        text = text.replace(char, " ")
    text = text.replace("--", " ")
    tokens = []
    for raw in text.split():
        start, end = 0, len(raw)
        while start < end and not raw[start].isalnum():
            start += 1
        while end > start and not raw[end - 1].isalnum():
            end -= 1
        if start < end:
            tokens.append(raw[start:end])
    return tokens


def reference_tokens(segments):
    """Return [(token, label)]; UNCLEAR emits one wildcard and SILENCE emits no tokens."""
    tokens = []
    for segment in segments:
        label = segment.get("label")
        if label == "UNCLEAR":
            tokens.append((None, "UNCLEAR"))
        elif label == "SILENCE":
            continue
        else:
            tokens.extend((token, label) for token in normalize_tokens(segment.get("text", "")))
    return tokens


def align(reference, hypothesis):
    """Levenshtein alignment; ``None`` reference tokens are UNCLEAR wildcards.

    A wildcard absorbs zero or more hypothesis tokens at zero cost. Backtrace
    ties prefer wildcard absorption, then match/substitution, deletion,
    insertion. Returns ordered ops (op, ref_index, hyp_index) where op is one
    of match, sub, del, ins, unclear.
    """
    n, m = len(reference), len(hypothesis)
    dist = [[0] * (m + 1) for _ in range(n + 1)]
    for j in range(1, m + 1):
        dist[0][j] = j
    for i in range(1, n + 1):
        ref = reference[i - 1]
        dist[i][0] = dist[i - 1][0] + (0 if ref is None else 1)
        for j in range(1, m + 1):
            if ref is None:
                dist[i][j] = min(dist[i - 1][j], dist[i][j - 1])
            else:
                dist[i][j] = min(
                    dist[i - 1][j - 1] + (ref != hypothesis[j - 1]),
                    dist[i - 1][j] + 1,
                    dist[i][j - 1] + 1,
                )
    ops, i, j = [], n, m
    while i > 0 or j > 0:
        ref = reference[i - 1] if i > 0 else ""
        if i > 0 and ref is None:
            if j > 0 and dist[i][j] == dist[i][j - 1]:
                ops.append(("unclear", i - 1, j - 1))
                j -= 1
            else:
                ops.append(("unclear", i - 1, None))
                i -= 1
        elif i > 0 and j > 0 and dist[i][j] == dist[i - 1][j - 1] + (ref != hypothesis[j - 1]):
            ops.append(("match" if ref == hypothesis[j - 1] else "sub", i - 1, j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and dist[i][j] == dist[i - 1][j] + 1:
            ops.append(("del", i - 1, None))
            i -= 1
        else:
            ops.append(("ins", None, j - 1))
            j -= 1
    ops.reverse()
    return ops


def _ratio(numerator, denominator):
    return None if denominator == 0 else numerator / denominator


def _wer_counts(ops, ref_tokens):
    counts = {
        "substitutions": sum(op == "sub" for op, _, _ in ops),
        "deletions": sum(op == "del" for op, _, _ in ops),
        "insertions": sum(op == "ins" for op, _, _ in ops),
        "ref_tokens": ref_tokens,
    }
    counts["errors"] = counts["substitutions"] + counts["deletions"] + counts["insertions"]
    counts["wer"] = _ratio(counts["errors"], ref_tokens)
    return counts


def score_transcript(segments, hypothesis_text):
    """Verbatim and Content WER for one clip, with UNCLEAR exclusions."""
    ref = reference_tokens(segments)
    hyp = normalize_tokens(hypothesis_text)
    ops = align([token for token, _ in ref], hyp)
    scorable = [label for token, label in ref if token is not None]
    verbatim = _wer_counts(ops, len(scorable))
    # Content WER drops only reference-labeled FILLED_PAUSE tokens, together
    # with any hypothesis token aligned to them; insertions are kept.
    content_ops = [op for op in ops if op[1] is None or ref[op[1]][1] != "FILLED_PAUSE"]
    content = _wer_counts(content_ops, sum(label != "FILLED_PAUSE" for label in scorable))
    content["filled_pause_ref_tokens_removed"] = len(scorable) - content["ref_tokens"]
    return {
        "verbatim": verbatim,
        "content": content,
        "unclear_ref_spans": sum(token is None for token, _ in ref),
        "unclear_hyp_tokens_excluded": sum(op == "unclear" and h is not None for op, _, h in ops),
    }


# --------------------------------------------------------------------- events

def _mid2(event):
    """Doubled midpoint in ms, keeping arithmetic in integers."""
    return event["start_ms"] + event["end_ms"]


def _eligible(ref, pred, collar_ms, allow_overlap):
    if abs(_mid2(ref) - _mid2(pred)) <= 2 * collar_ms:
        return True
    return allow_overlap and ref["start_ms"] < pred["end_ms"] and pred["start_ms"] < ref["end_ms"]


def _hungarian(cost):
    """Minimum-cost perfect assignment on a square integer matrix."""
    size = len(cost)
    inf = float("inf")
    u, v = [0] * (size + 1), [0] * (size + 1)
    owner, way = [0] * (size + 1), [0] * (size + 1)
    for row in range(1, size + 1):
        owner[0], col0 = row, 0
        minv, used = [inf] * (size + 1), [False] * (size + 1)
        while True:
            used[col0] = True
            row0, delta, col1 = owner[col0], inf, 0
            for col in range(1, size + 1):
                if not used[col]:
                    current = cost[row0 - 1][col - 1] - u[row0] - v[col]
                    if current < minv[col]:
                        minv[col], way[col] = current, col0
                    if minv[col] < delta:
                        delta, col1 = minv[col], col
            for col in range(size + 1):
                if used[col]:
                    u[owner[col]] += delta
                    v[col] -= delta
                else:
                    minv[col] -= delta
            col0 = col1
            if owner[col0] == 0:
                break
        while col0:
            col1 = way[col0]
            owner[col0] = owner[col1]
            col0 = col1
    assignment = [None] * size
    for col in range(1, size + 1):
        if owner[col]:
            assignment[owner[col] - 1] = col - 1
    return assignment


def match_events(refs, preds, collar_ms, allow_overlap=False):
    """One-to-one matching: maximum eligible pairs, then minimum total midpoint error.

    Returns sorted (ref_index, pred_index, midpoint_error_ms) tuples.
    """
    if not refs or not preds:
        return []
    eligible = {
        (r, p): abs(_mid2(ref) - _mid2(pred))
        for r, ref in enumerate(refs)
        for p, pred in enumerate(preds)
        if _eligible(ref, pred, collar_ms, allow_overlap)
    }
    if not eligible:
        return []
    big = 1 + sum(eligible.values())  # any extra match outweighs all error
    size = max(len(refs), len(preds))
    cost = [[0] * size for _ in range(size)]
    for (r, p), error in eligible.items():
        cost[r][p] = error - big
    pairs = []
    for r, p in enumerate(_hungarian(cost)):
        if (r, p) in eligible:
            pairs.append((r, p, eligible[(r, p)] / 2))
    return sorted(pairs)


def prf(tp, fp, fn):
    return {
        "tp": tp, "fp": fp, "fn": fn,
        "precision": _ratio(tp, tp + fp),
        "recall": _ratio(tp, tp + fn),
        "f1": _ratio(2 * tp, 2 * tp + fp + fn),
    }


def _sort_key(event):
    return (event["start_ms"] if event["start_ms"] is not None else -1,
            event["end_ms"] if event["end_ms"] is not None else -1,
            event["event_id"])


def _nearest_other(event, others, collar_ms):
    best = None
    for other in others:
        if other["label"] == event["label"]:
            continue
        error = abs(_mid2(event) - _mid2(other))
        if error <= 2 * collar_ms and (best is None or (error, other["label"]) < best):
            best = (error, other["label"])
    return None if best is None else best[1]


def score_events(gold_events, pred_events, collar_ms=DEFAULT_COLLAR_MS,
                 unclear_buffer_ms=DEFAULT_UNCLEAR_BUFFER_MS):
    """Per-clip event scores with UNCLEAR masking and unknown-time separation."""
    spans = [(e["start_ms"], e["end_ms"]) for e in gold_events
             if e["label"] == "UNCLEAR" and e["time_status"] == "known"]

    def masked(event, buffer_ms):
        mid2 = _mid2(event)
        return any(2 * (start - buffer_ms) <= mid2 <= 2 * (end + buffer_ms) for start, end in spans)

    gold_known, pred_known = [], []
    exclusions = {
        "unclear_spans_known_time": len(spans),
        "unclear_spans_unknown_time": sum(e["label"] == "UNCLEAR" and e["time_status"] == "unknown"
                                          for e in gold_events),
        "gold_events_masked": 0,
        "pred_events_masked": 0,
    }
    unknown = {cat: {"ref": 0, "pred": 0} for cat in SCORED}
    for event in sorted(gold_events, key=_sort_key):
        if event["label"] == "UNCLEAR":
            continue
        if event["time_status"] == "unknown":
            if event["label"] in unknown:
                unknown[event["label"]]["ref"] += 1
        elif masked(event, 0):
            exclusions["gold_events_masked"] += event["label"] in unknown
        else:
            gold_known.append(event)
    for event in sorted(pred_events, key=_sort_key):
        if event["time_status"] == "unknown":
            unknown[event["label"]]["pred"] += 1
        elif masked(event, unclear_buffer_ms):
            exclusions["pred_events_masked"] += 1
        else:
            pred_known.append(event)

    categories, matched = {}, {}
    for cat in SCORED:
        refs = [e for e in gold_known if e["label"] == cat]
        preds = [e for e in pred_known if e["label"] == cat]
        pairs = match_events(refs, preds, collar_ms, allow_overlap=cat in REPAIRS)
        scores = prf(len(pairs), len(preds) - len(pairs), len(refs) - len(pairs))
        scores.update({
            "ref_unknown_time": unknown[cat]["ref"],
            "pred_unknown_time": unknown[cat]["pred"],
            "ref_count": len(refs) + unknown[cat]["ref"],
            "pred_count": len(preds) + unknown[cat]["pred"],
            "midpoint_errors_ms": [error for _, _, error in pairs],
        })
        categories[cat] = scores
        matched[cat] = ({r for r, _, _ in pairs}, {p for _, p, _ in pairs}, refs, preds)

    # Headline error breakdown: unmatched filled-pause predictions near a gold
    # event of another label are confusions, otherwise insertions; unmatched
    # filled-pause references near another predicted label are relabels,
    # otherwise omissions.
    ref_hit, pred_hit, refs, preds = matched[HEADLINE]
    breakdown = {"insertions": 0, "omissions": 0, "fp_confused_with": {}, "fn_predicted_as": {}}
    for p, pred in enumerate(preds):
        if p not in pred_hit:
            label = _nearest_other(pred, gold_known, collar_ms)
            if label is None:
                breakdown["insertions"] += 1
            else:
                breakdown["fp_confused_with"][label] = breakdown["fp_confused_with"].get(label, 0) + 1
    for r, ref in enumerate(refs):
        if r not in ref_hit:
            label = _nearest_other(ref, pred_known, collar_ms)
            if label is None:
                breakdown["omissions"] += 1
            else:
                breakdown["fn_predicted_as"][label] = breakdown["fn_predicted_as"].get(label, 0) + 1
    headline = categories[HEADLINE]
    return {
        "categories": categories,
        "count_abs_error": abs(headline["pred_count"] - headline["ref_count"]),
        "headline_errors": breakdown,
        "exclusions": exclusions,
    }


# ---------------------------------------------------------------------- inputs

def _parse_event(raw, where, labels, duration_ms, errors):
    if not isinstance(raw, dict):
        errors.append(f"{where}: event must be an object")
        return {"event_id": "", "label": None, "time_status": "invalid",
                "start_ms": None, "end_ms": None, "verbatim_text": ""}
    raw_id = raw.get("event_id")
    event_id = "" if raw_id is None or isinstance(raw_id, bool) else str(raw_id).strip()
    event = {
        "event_id": event_id,
        "label": raw.get("label"),
        "time_status": raw.get("time_status"),
        "start_ms": raw.get("start_ms"),
        "end_ms": raw.get("end_ms"),
        "verbatim_text": raw.get("verbatim_text", ""),
    }
    if not event["event_id"]:
        errors.append(f"{where}: event_id is required")
    if event["label"] not in labels:
        errors.append(f"{where}: invalid label {event['label']!r}")
    if event["time_status"] == "unknown":
        if event["start_ms"] not in (None, "") or event["end_ms"] not in (None, ""):
            errors.append(f"{where}: unknown time requires blank bounds")
        event["start_ms"] = event["end_ms"] = None
    elif event["time_status"] == "known":
        try:
            start, end = int(event["start_ms"]), int(event["end_ms"])
            if str(start) != str(event["start_ms"]).strip() or str(end) != str(event["end_ms"]).strip():
                raise ValueError
            if not 0 <= start < end <= duration_ms:
                raise ValueError
            event["start_ms"], event["end_ms"] = start, end
        except (TypeError, ValueError):
            errors.append(f"{where}: known time must satisfy 0 <= start_ms < end_ms <= duration_ms (integers)")
            event["time_status"] = "invalid"
    else:
        errors.append(f"{where}: time_status must be known or unknown")
    return event


def _check_ids(events, where, errors):
    seen = set()
    for event in events:
        if event["event_id"] in seen:
            errors.append(f"{where}: duplicate event_id {event['event_id']!r}")
        seen.add(event["event_id"])


def load_inputs(gold, predictions):
    """Validate parsed gold and prediction objects. Returns (clips, system)."""
    if not isinstance(gold, dict) or not isinstance(predictions, dict):
        raise EvalInputError("gold and predictions roots must be JSON objects")
    errors = []
    if gold.get("guideline_version") != GUIDELINE_VERSION:
        errors.append(f"gold: guideline_version must be {GUIDELINE_VERSION}")
    gold_clips = gold.get("clips", [])
    pred_clips = predictions.get("clips", [])
    if not isinstance(gold_clips, list):
        raise EvalInputError("gold: clips must be a list")
    if not isinstance(pred_clips, list):
        raise EvalInputError("predictions: clips must be a list")
    clips = {}
    for index, raw in enumerate(gold_clips):
        if not isinstance(raw, dict):
            errors.append(f"gold clip {index}: clip must be an object")
            continue
        alias = raw.get("clip_alias")
        where = f"gold clip {alias or index}"
        if not isinstance(alias, str) or not alias or alias in clips:
            errors.append(f"{where}: missing or duplicate clip_alias")
            continue
        status = raw.get("annotation_status")
        if status not in {"complete", "in_progress"}:
            errors.append(f"{where}: annotation_status must be complete or in_progress")
        duration = raw.get("duration_ms")
        if not isinstance(duration, int) or isinstance(duration, bool) or duration <= 0:
            errors.append(f"{where}: duration_ms must be a positive integer")
            duration = 0
        segments = raw.get("reference_segments", [])
        if not isinstance(segments, list):
            errors.append(f"{where}: reference_segments must be a list")
            segments = []
        for seg_idx, seg in enumerate(segments):
            if not isinstance(seg, dict):
                errors.append(f"{where} segment {seg_idx}: segment must be an object")
                continue
            if seg.get("label") not in (None, "") and seg.get("label") not in GOLD_LABELS:
                errors.append(f"{where}: invalid segment label {seg.get('label')!r}")
            if seg.get("text") is not None and not isinstance(seg.get("text"), str):
                errors.append(f"{where} segment {seg_idx}: text must be a string")
        raw_events = raw.get("events", [])
        if not isinstance(raw_events, list):
            errors.append(f"{where}: events must be a list")
            raw_events = []
        events = [_parse_event(e, f"{where} event {e.get('event_id') if isinstance(e, dict) else idx}",
                               GOLD_LABELS, duration, errors)
                  for idx, e in enumerate(raw_events)]
        _check_ids(events, where, errors)
        clips[alias] = {"clip_alias": alias, "annotation_status": status, "duration_ms": duration,
                        "reference_segments": segments, "events": events, "prediction": None}
    for index, raw in enumerate(pred_clips):
        if not isinstance(raw, dict):
            errors.append(f"prediction clip {index}: clip must be an object")
            continue
        alias = raw.get("clip_alias")
        where = f"prediction clip {alias or index}"
        if not isinstance(alias, str) or alias not in clips:
            errors.append(f"{where}: no matching gold clip")
            continue
        if clips[alias]["prediction"] is not None:
            errors.append(f"{where}: duplicate prediction")
            continue
        hyp = raw.get("hypothesis_transcript", "")
        if not isinstance(hyp, str):
            errors.append(f"{where}: hypothesis_transcript must be a string")
            hyp = ""
        raw_events = raw.get("events", [])
        if not isinstance(raw_events, list):
            errors.append(f"{where}: events must be a list")
            raw_events = []
        events = [_parse_event(e, f"{where} event {e.get('event_id') if isinstance(e, dict) else idx}",
                               set(SCORED), clips[alias]["duration_ms"], errors)
                  for idx, e in enumerate(raw_events)]
        _check_ids(events, where, errors)
        clips[alias]["prediction"] = {"hypothesis_transcript": hyp, "events": events}
    for alias, clip in clips.items():
        if clip["annotation_status"] == "complete" and clip["prediction"] is None:
            errors.append(f"prediction clip {alias}: missing prediction for complete gold clip")
    system = predictions.get("system")
    if system is not None and not isinstance(system, str):
        errors.append("predictions: system must be a string")
    transcript_only = predictions.get("transcript_only", False)
    if not isinstance(transcript_only, bool):
        errors.append("predictions: transcript_only must be true or false")
    elif transcript_only:
        for alias, clip in clips.items():
            if clip["prediction"] is not None and clip["prediction"]["events"]:
                errors.append(f"prediction clip {alias}: transcript_only predictions must not contain events")
    if errors:
        raise EvalInputError("\n".join(errors))
    return [clips[alias] for alias in sorted(clips)], system or "unspecified"


# -------------------------------------------------------------------- scoring

def evaluate(gold, predictions, collar_ms=DEFAULT_COLLAR_MS,
             unclear_buffer_ms=DEFAULT_UNCLEAR_BUFFER_MS):
    """Score all clips; returns (per_clip_results, summary).

    Predictions marked `"transcript_only": true` (raw ASR output with no filler
    classifier) are scored for WER only; event metrics are reported as not evaluated.
    """
    clips, system = load_inputs(gold, predictions)
    transcript_only = predictions.get("transcript_only") is True
    results, excluded = [], []
    for clip in clips:
        if clip["annotation_status"] != "complete":
            reason = f"annotation_status={clip['annotation_status']}"
            excluded.append({"clip_alias": clip["clip_alias"], "reason": reason})
            results.append({"clip_alias": clip["clip_alias"], "status": "excluded", "exclusion_reason": reason})
            continue
        pred = clip["prediction"]
        result = {"clip_alias": clip["clip_alias"], "status": "scored", "exclusion_reason": ""}
        result["transcript"] = score_transcript(clip["reference_segments"], pred["hypothesis_transcript"])
        result["events"] = (None if transcript_only
                            else score_events(clip["events"], pred["events"], collar_ms, unclear_buffer_ms))
        results.append(result)
    scored = [r for r in results if r["status"] == "scored"]
    summary = _summarize(scored, excluded, len(clips), system, collar_ms, unclear_buffer_ms, transcript_only)
    return results, summary


def _sum(items, key):
    return sum(item[key] for item in items)


def _summarize(scored, excluded, total, system, collar_ms, unclear_buffer_ms, transcript_only=False):
    wer = {}
    for kind in ("verbatim", "content"):
        parts = [r["transcript"][kind] for r in scored]
        counts = {key: _sum(parts, key) for key in
                  ("substitutions", "deletions", "insertions", "errors", "ref_tokens")}
        counts["wer"] = _ratio(counts["errors"], counts["ref_tokens"])
        counts["clips_with_undefined_wer"] = sum(p["wer"] is None for p in parts)
        wer[kind] = counts
    wer["content"]["filled_pause_ref_tokens_removed"] = sum(
        r["transcript"]["content"]["filled_pause_ref_tokens_removed"] for r in scored)
    wer["unclear_ref_spans"] = sum(r["transcript"]["unclear_ref_spans"] for r in scored)
    wer["unclear_hyp_tokens_excluded"] = sum(r["transcript"]["unclear_hyp_tokens_excluded"] for r in scored)

    summary = {
        "harness": {"name": HARNESS_NAME, "version": HARNESS_VERSION},
        "config": _config_summary(collar_ms, unclear_buffer_ms),
        "system": system,
        "transcript_only": transcript_only,
        "clips": {"total": total, "scored": len(scored), "excluded": excluded},
        "wer": wer,
    }
    if transcript_only:
        summary.update({
            "events": NOT_EVALUATED,
            "filled_pause_count": NOT_EVALUATED,
            "filled_pause_errors": NOT_EVALUATED,
            "exclusions": {
                "clips_not_complete": len(excluded),
                "unclear_hyp_tokens_excluded_from_wer": wer["unclear_hyp_tokens_excluded"],
            },
        })
        return summary
    summary.update(_event_summary(scored, excluded, wer))
    return summary


def _config_summary(collar_ms, unclear_buffer_ms):
    return {
        "guideline_version": GUIDELINE_VERSION,
        "collar_ms": collar_ms,
        "unclear_buffer_ms": unclear_buffer_ms,
        "headline_category": HEADLINE,
        "wer_alignment": "Levenshtein, unit costs; UNCLEAR reference segment is a zero-cost "
                         "wildcard; backtrace ties prefer wildcard absorption, match/sub, deletion, "
                         "then insertion",
        "event_matching": "one-to-one within category; eligible if midpoint distance <= collar "
                          "or (REPETITION/RESTART) spans overlap; maximize matches, then "
                          "minimize total midpoint error",
        "undefined_value": "null (zero denominator; raw counts shown)",
    }


def _event_summary(scored, excluded, wer):
    by_category = {}
    for cat in SCORED:
        parts = [r["events"]["categories"][cat] for r in scored]
        scores = prf(_sum(parts, "tp"), _sum(parts, "fp"), _sum(parts, "fn"))
        for key in ("ref_unknown_time", "pred_unknown_time", "ref_count", "pred_count"):
            scores[key] = _sum(parts, key)
        scores["clips_with_undefined_f1"] = sum(p["f1"] is None for p in parts)
        by_category[cat] = scores

    errors = [r["events"]["count_abs_error"] for r in scored]
    signed = [r["events"]["categories"][HEADLINE]["pred_count"] - r["events"]["categories"][HEADLINE]["ref_count"]
              for r in scored]
    breakdown = {"insertions": 0, "omissions": 0, "fp_confused_with": {}, "fn_predicted_as": {}}
    for r in scored:
        part = r["events"]["headline_errors"]
        breakdown["insertions"] += part["insertions"]
        breakdown["omissions"] += part["omissions"]
        for key in ("fp_confused_with", "fn_predicted_as"):
            for label, count in part[key].items():
                breakdown[key][label] = breakdown[key].get(label, 0) + count
    for key in ("fp_confused_with", "fn_predicted_as"):
        breakdown[key] = dict(sorted(breakdown[key].items()))

    event_exclusions = {key: sum(r["events"]["exclusions"][key] for r in scored)
                        for key in ("unclear_spans_known_time", "unclear_spans_unknown_time",
                                    "gold_events_masked", "pred_events_masked")}
    return {
        "events": by_category,
        "filled_pause_count": {
            "mae": _ratio(sum(errors), len(errors)),
            "denominator_clips": len(errors),
            "total_abs_error": sum(errors),
            "clips_exact": sum(s == 0 for s in signed),
            "clips_over_count": sum(s > 0 for s in signed),
            "clips_under_count": sum(s < 0 for s in signed),
            "note": "counts include unknown-time events; timestamped events counted after UNCLEAR masking",
        },
        "filled_pause_errors": breakdown,
        "exclusions": {
            "clips_not_complete": len(excluded),
            **event_exclusions,
            "unknown_time_events": {
                "ref": sum(by_category[c]["ref_unknown_time"] for c in SCORED),
                "pred": sum(by_category[c]["pred_unknown_time"] for c in SCORED),
            },
            "unclear_hyp_tokens_excluded_from_wer": wer["unclear_hyp_tokens_excluded"],
        },
    }


# --------------------------------------------------------------------- output

def fmt(value):
    if value is None:
        return UNDEFINED
    if isinstance(value, float):
        return f"{value:.6f}"
    return str(value)


def _rounded(value):
    if isinstance(value, float):
        return round(value, 6)
    if isinstance(value, dict):
        return {key: _rounded(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_rounded(item) for item in value]
    return value


CSV_FIELDS = ["clip_alias", "status", "exclusion_reason"]
for _kind in ("verbatim", "content"):
    CSV_FIELDS += [f"{_kind}_{key}" for key in
                   ("ref_tokens", "substitutions", "deletions", "insertions", "errors", "wer")]
CSV_FIELDS += ["unclear_ref_spans", "unclear_hyp_tokens_excluded"]
CSV_FIELDS += [f"filled_pause_{key}" for key in
               ("tp", "fp", "fn", "precision", "recall", "f1", "ref_count", "pred_count",
                "count_abs_error", "ref_unknown_time", "pred_unknown_time", "insertions", "omissions")]
for _cat in SCORED[1:]:
    CSV_FIELDS += [f"{_cat.lower()}_{key}" for key in ("tp", "fp", "fn")]
CSV_FIELDS += ["gold_events_masked", "pred_events_masked"]


def csv_row(result):
    row = {field: "" for field in CSV_FIELDS}
    row.update({"clip_alias": result["clip_alias"], "status": result["status"],
                "exclusion_reason": result["exclusion_reason"]})
    if result["status"] != "scored":
        return row
    transcript, events = result["transcript"], result["events"]
    for kind in ("verbatim", "content"):
        for key in ("ref_tokens", "substitutions", "deletions", "insertions", "errors", "wer"):
            row[f"{kind}_{key}"] = fmt(transcript[kind][key])
    row["unclear_ref_spans"] = transcript["unclear_ref_spans"]
    row["unclear_hyp_tokens_excluded"] = transcript["unclear_hyp_tokens_excluded"]
    if events is None:  # transcript-only: event columns stay blank
        return row
    headline = events["categories"][HEADLINE]
    for key in ("tp", "fp", "fn", "precision", "recall", "f1", "ref_count", "pred_count",
                "ref_unknown_time", "pred_unknown_time"):
        row[f"filled_pause_{key}"] = fmt(headline[key])
    row["filled_pause_count_abs_error"] = events["count_abs_error"]
    row["filled_pause_insertions"] = events["headline_errors"]["insertions"]
    row["filled_pause_omissions"] = events["headline_errors"]["omissions"]
    for cat in SCORED[1:]:
        for key in ("tp", "fp", "fn"):
            row[f"{cat.lower()}_{key}"] = events["categories"][cat][key]
    row["gold_events_masked"] = events["exclusions"]["gold_events_masked"]
    row["pred_events_masked"] = events["exclusions"]["pred_events_masked"]
    return row


def write_outputs(results, summary, output_dir):
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    csv_path, json_path = output_dir / "per_clip.csv", output_dir / "summary.json"
    with csv_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(csv_row(result) for result in results)
    json_path.write_text(json.dumps(_rounded(summary), indent=2, sort_keys=False) + "\n", encoding="utf-8")
    return csv_path, json_path


def format_summary(summary):
    cfg, clips, wer = summary["config"], summary["clips"], summary["wer"]
    reasons = {}
    for item in clips["excluded"]:
        reasons[item["reason"]] = reasons.get(item["reason"], 0) + 1
    reason_text = ", ".join(f"{k}: {v}" for k, v in sorted(reasons.items())) or "none"
    lines = [
        f"SL-08 speech eval {summary['harness']['version']} | guideline {cfg['guideline_version']} | "
        f"collar {cfg['collar_ms']} ms | unclear buffer {cfg['unclear_buffer_ms']} ms",
        f"Clips: {clips['scored']} scored, {len(clips['excluded'])} excluded ({reason_text})",
    ]
    for kind in ("verbatim", "content"):
        part = wer[kind]
        lines.append(f"{kind.capitalize()} WER: {fmt(part['wer'])} "
                     f"({part['errors']}/{part['ref_tokens']}; S={part['substitutions']} "
                     f"D={part['deletions']} I={part['insertions']})")
    if summary.get("transcript_only"):
        lines.append("Filler events: not evaluated (transcript-only predictions, no filler classifier)")
        return "\n".join(lines)
    fp, count = summary["events"][HEADLINE], summary["filled_pause_count"]
    lines.append(f"FILLED_PAUSE: TP={fp['tp']} FP={fp['fp']} FN={fp['fn']} P={fmt(fp['precision'])} "
                 f"R={fmt(fp['recall'])} F1={fmt(fp['f1'])}")
    lines.append(f"Filled-pause count MAE: {fmt(count['mae'])} over {count['denominator_clips']} clips")
    ex = summary["exclusions"]
    lines.append(f"Exclusions: {ex['gold_events_masked']} gold / {ex['pred_events_masked']} predicted events "
                 f"masked as UNCLEAR, {ex['unknown_time_events']['ref']} gold / "
                 f"{ex['unknown_time_events']['pred']} predicted unknown-time events, "
                 f"{ex['unclear_hyp_tokens_excluded_from_wer']} hypothesis tokens excluded from WER")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="SL-08 baseline speech-evaluation harness")
    parser.add_argument("--gold", required=True, help="gold JSON (complete/in_progress clips)")
    parser.add_argument("--predictions", required=True, help="ASR prediction JSON")
    parser.add_argument("--output-dir", required=True, help="directory for per_clip.csv and summary.json")
    parser.add_argument("--collar-ms", type=int, default=DEFAULT_COLLAR_MS)
    parser.add_argument("--unclear-buffer-ms", type=int, default=DEFAULT_UNCLEAR_BUFFER_MS)
    args = parser.parse_args(argv)
    if args.collar_ms < 0 or args.unclear_buffer_ms < 0:
        parser.error("collar and buffer must be non-negative")
    try:
        gold = json.loads(Path(args.gold).read_text(encoding="utf-8"))
        predictions = json.loads(Path(args.predictions).read_text(encoding="utf-8"))
        results, summary = evaluate(gold, predictions, args.collar_ms, args.unclear_buffer_ms)
    except (OSError, json.JSONDecodeError) as exc:
        parser.error(str(exc))
    except EvalInputError as exc:
        print(exc, file=sys.stderr)
        return 1
    summary["inputs"] = {"gold": Path(args.gold).name, "predictions": Path(args.predictions).name}
    csv_path, json_path = write_outputs(results, summary, args.output_dir)
    print(format_summary(summary))
    print(f"Wrote {csv_path} and {json_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
