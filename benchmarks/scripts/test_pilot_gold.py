"""SL-09 pilot tooling tests. Synthetic inventory, audio bytes and annotations only."""
import csv
import hashlib
import json
import re
import shutil
import tempfile
import unittest
from pathlib import Path

import asr_batch_runner as runner
import pilot_gold as pg
from eval_speech import load_inputs

DURATIONS = (8_000, 25_000, 60_000)  # one per duration band
REGULAR = pg.REGULAR_SOURCE


def record(index, speaker, duration, split="train", cue=False, **overrides):
    value = {
        "recording_id": f"rec-{index:04d}", "audio_file": f"synthetic-{index:04d}.mp3",
        "audio_sha256": hashlib.sha256(f"audio-{index}".encode()).hexdigest(), "duration_ms": duration,
        "speaker_id": hashlib.sha256(f"speaker-{speaker}".encode()).hexdigest(), "source_split": split,
        "metadata_source": REGULAR, "audio_present": True, "reference_status": "validated", "report_count": 0,
        "exclusions": [], "textual_filled_pause": cue, "textual_repetition": False,
    }
    value.update(overrides)
    return value


def synthetic_inventory(speakers_per_band=30):
    """Each speaker has two recordings in one band; a third of speakers are in the source test split."""
    rows, index = [], 0
    for band, duration in enumerate(DURATIONS):
        for s in range(speakers_per_band):
            speaker = f"{band}-{s}"
            for take in range(2):
                index += 1
                rows.append(record(index, speaker, duration + take * 100, split="test" if s % 3 == 0 else "train",
                                   cue=s % 2 == 0))
    # Ineligible rows that must never be chosen.
    for overrides in ({"report_count": 1}, {"reference_status": "pending"}, {"exclusions": ["duplicate_audio"]},
                      {"speaker_id": None}, {"audio_present": False}, {"metadata_source": "ss-reported-audios-en.tsv"},
                      {"duration_ms": 0}):
        index += 1
        rows.append(record(index, f"bad-{index}", 8_000, **overrides))
    return rows


class Temp(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.aliases = iter(f"pl-{i:08x}" for i in range(10_000))

    def write_inventory(self, rows):
        path = self.tmp / "manifest.jsonl"
        path.write_text("".join(json.dumps(r) + "\n" for r in rows))
        return path

    def select(self, rows=None, seed="seed-1", reserved=frozenset(), **plan):
        inventory = self.write_inventory(rows if rows is not None else synthetic_inventory())
        return pg.build_selection(inventory, pg.SelectionPlan(seed=seed, **plan), reserved,
                                  alias_factory=lambda: next(self.aliases))


# ---------------------------------------------------------------- selection

class SelectionTests(Temp):
    def test_thirty_distinct_speakers_balanced_over_bands_and_splits(self):
        rows = synthetic_inventory()
        clips = self.select(rows)["clips"]
        speaker_of = {r["recording_id"]: r["speaker_id"] for r in rows}
        self.assertEqual(len(clips), 30)
        self.assertEqual(len({speaker_of[c["recording_id"]] for c in clips}), 30)
        bands = lambda split: sorted(c["duration_band"] for c in clips if c["split"] == split)  # noqa: E731
        self.assertEqual(bands("held_out"), [0] * 7 + [1] * 7 + [2] * 6)
        self.assertEqual(bands("development"), [0] * 4 + [1] * 3 + [2] * 3)

    def test_selection_is_repeatable_and_depends_on_the_seed(self):
        def key(selection):
            return sorted((c["recording_id"], c["split"], c["review_mode"], c["random_audit"])
                          for c in selection["clips"])
        self.assertEqual(key(self.select(seed="a")), key(self.select(seed="a")))
        self.assertNotEqual(key(self.select(seed="a")), key(self.select(seed="b")))

    def test_ineligible_rows_are_never_chosen(self):
        rows = synthetic_inventory(speakers_per_band=12)
        ineligible = {r["recording_id"] for r in rows if not pg.is_eligible(r)}
        self.assertEqual(len(ineligible), 7)
        self.assertFalse({c["recording_id"] for c in self.select(rows)["clips"]} & ineligible)

    def test_held_out_prefers_source_test_and_ignores_textual_cues(self):
        rows = synthetic_inventory()
        held_out = lambda s: sorted(c["recording_id"] for c in s["clips"] if c["split"] == "held_out")  # noqa: E731
        first = self.select(rows)
        flipped = [dict(r, textual_filled_pause=not r["textual_filled_pause"]) for r in rows]
        self.assertEqual(held_out(first), held_out(self.select(flipped)))
        split_of = {r["recording_id"]: r["source_split"] for r in rows}
        self.assertTrue(all(split_of[c["recording_id"]] == "test" for c in first["clips"] if c["split"] == "held_out"))

    def test_development_uses_cues_for_at_most_its_share(self):
        clips = self.select()["clips"]
        dev = [c for c in clips if c["split"] == "development"]
        self.assertEqual(sum(c["cue_selected"] for c in dev), sum(round(q * 0.5) for q in (4, 3, 3)))
        self.assertFalse(any(c["cue_selected"] for c in clips if c["split"] == "held_out"))

    def test_reserved_recordings_and_their_speakers_stay_out_of_held_out(self):
        rows = synthetic_inventory()
        reserved_rows = [r for r in rows if r["source_split"] == "test"][:5]
        reserved_ids = frozenset(r["recording_id"] for r in reserved_rows)
        reserved_speakers = {r["speaker_id"] for r in reserved_rows}
        speaker_of = {r["recording_id"]: r["speaker_id"] for r in rows}
        clips = self.select(rows, reserved=reserved_ids)["clips"]
        self.assertFalse({c["recording_id"] for c in clips} & reserved_ids)
        self.assertFalse({speaker_of[c["recording_id"]] for c in clips if c["split"] == "held_out"} & reserved_speakers)

    def test_review_modes_pause_subset_and_random_audit(self):
        clips = self.select()["clips"]
        double = [c for c in clips if c["review_mode"] == "double"]
        self.assertEqual((len(double), sum(c["split"] == "development" for c in double)), (10, 3))
        self.assertTrue(all(c["pause_subset"] == (c["review_mode"] == "double") for c in clips))
        audited = [c for c in clips if c["random_audit"]]
        self.assertEqual(len(audited), 3)
        self.assertTrue(all(c["review_mode"] == "single" for c in audited))

    def test_shortfall_refuses_with_counts_only(self):
        rows = synthetic_inventory(speakers_per_band=5)
        with self.assertRaises(pg.PilotError) as caught:
            self.select(rows)
        message = str(caught.exception)
        self.assertIn("held_out band 0", message)
        self.assertIsNone(re.search(r"rec-\d|[0-9a-f]{64}", message))

    def test_selection_never_writes_speaker_keys_and_uses_random_aliases(self):
        rows = synthetic_inventory()
        selection = pg.build_selection(self.write_inventory(rows), pg.SelectionPlan(seed="s"))
        text = json.dumps(selection)
        self.assertFalse(any(r["speaker_id"] and r["speaker_id"] in text for r in rows))
        aliases = [c["clip_alias"] for c in selection["clips"]]
        self.assertEqual(len(set(aliases)), 30)
        self.assertTrue(all(re.fullmatch(r"pl-[0-9a-f]{8}", a) for a in aliases))

    def test_capacity_reports_aggregate_speaker_counts(self):
        plan = pg.SelectionPlan(seed="s")
        candidates = pg.load_candidates(self.write_inventory(synthetic_inventory()), plan)
        report = pg.capacity(candidates, set(), 3)
        self.assertEqual([b["speakers_any"] for b in report], [30, 30, 30])
        self.assertEqual([b["speakers_with_textual_cue"] for b in report], [15, 15, 15])

    def test_private_outputs_only_go_to_local_folders(self):
        with self.assertRaisesRegex(pg.PilotError, r"\*-local"):
            pg.private_dir(self.tmp / "public")
        self.assertTrue(pg.private_dir(self.tmp / "pilot-local").is_dir())


# ------------------------------------------------------------------ packets

class PacketTests(Temp):
    def setUp(self):
        super().setUp()
        self.selection = self.select()
        self.audio_root = self.tmp / "corpus"
        self.audio_root.mkdir()
        for row in synthetic_inventory():
            (self.audio_root / row["audio_file"]).write_bytes(f"audio-{int(row['recording_id'][4:])}".encode())

    def clearance(self, **overrides):
        value = {"corpus_release": "x", "confirmed_by": "lead", "confirmed_on": "2026-12-15",
                 "local_review_permitted": True, "reviewer_access": "in person",
                 "reviewer_device_copies_permitted": True,
                 "derived_annotation_retention": "pilot", "deletion_owner": "lead", "delete_by": "2027-06-30"}
        value.update(overrides)
        path = self.tmp / "clearance.json"
        path.write_text(json.dumps(value))
        return path

    def test_incomplete_clearance_makes_no_packets(self):
        template = json.loads((runner.FIXTURES_ROOT.parent / "pilot" / "clearance-template.json").read_text())
        path = self.tmp / "clearance.json"
        path.write_text(json.dumps(template))
        out = self.tmp / "packets-local"
        with self.assertRaisesRegex(pg.PilotError, "clearance record incomplete"):
            pg.build_packets(self.selection, path, self.audio_root, ["reviewer-a"], out)
        self.assertFalse(out.exists())
        with self.assertRaisesRegex(pg.PilotError, "reviewer_device_copies_permitted"):
            pg.build_packets(self.selection, self.clearance(reviewer_device_copies_permitted=False),
                             self.audio_root, ["reviewer-a", "reviewer-b"], out)

    def test_packets_give_the_second_reviewer_only_double_clips_and_hide_selection_details(self):
        out = pg.build_packets(self.selection, self.clearance(), self.audio_root, ["reviewer-a", "reviewer-b"],
                               self.tmp / "packets-local")
        rows = {}
        for reviewer in ("reviewer-a", "reviewer-b"):
            with open(out / reviewer / "clips.csv", encoding="utf-8") as handle:
                rows[reviewer] = list(csv.DictReader(handle))
        self.assertEqual((len(rows["reviewer-a"]), len(rows["reviewer-b"])), (30, 10))
        self.assertEqual(len(list((out / "reviewer-b" / "audio").iterdir())), 10)
        packet_text = "".join(p.read_text() for p in out.rglob("*.csv"))
        for clip in self.selection["clips"]:
            self.assertNotIn(clip["recording_id"], packet_text)
            self.assertNotIn(clip["audio_file"], packet_text)
        self.assertNotIn("random_audit", packet_text)
        self.assertEqual({r["split_label"] for r in rows["reviewer-a"]}, {"dev", "evaluation"})

    def test_audio_that_does_not_match_the_selected_hash_is_refused(self):
        (self.audio_root / self.selection["clips"][0]["audio_file"]).write_bytes(b"tampered")
        with self.assertRaisesRegex(pg.PilotError, "does not match"):
            pg.build_packets(self.selection, self.clearance(), self.audio_root, ["reviewer-a"], self.tmp / "p-local")


# --------------------------------------------------------------- validation

def write_review(folder, clips, events, transcripts):
    """Writes one review folder.

    clips: [(alias, reviewer, status, duration)]; events: [dict];
    transcripts: [(alias, reviewer, index, text, label, event_id)].
    """
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / "clips.csv", "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(pg.sl07.CLIP_FIELDS)
        for alias, reviewer, status, duration in clips:
            writer.writerow([alias, f"audio/{alias}.mp3", duration, "inventory", "evaluation", reviewer, status, ""])
    with open(folder / "events.csv", "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=pg.sl07.EVENT_FIELDS)
        writer.writeheader()
        for event in events:
            writer.writerow({"confidence": "high", "rationale": "synthetic", "guideline_version": "v1.0",
                             "verbatim_text": event.get("text", "x"), "start_ms": "", "end_ms": "",
                             "time_status": "known", **{k: v for k, v in event.items() if k != "text"}})
    with open(folder / "transcripts.csv", "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(pg.TRANSCRIPT_FIELDS)
        writer.writerows(transcripts)
    return folder


def ev(alias, reviewer, event_id, label, start=None, end=None, **extra):
    timed = {"start_ms": str(start), "end_ms": str(end)} if start is not None else {"time_status": "unknown"}
    return {"clip_alias": alias, "reviewer_alias": reviewer, "event_id": event_id, "label": label, **timed, **extra}


class ValidationTests(Temp):
    def test_committed_demo_reviews_are_valid(self):
        manifests = Path(pg.__file__).resolve().parents[1] / "manifests"
        pairs = (("annotation-demo-events.csv", "annotation-demo-transcripts.csv"),
                 ("annotation-demo-adjudicated-events.csv", "annotation-demo-adjudicated-transcripts.csv"))
        for events, transcripts in pairs:
            review = pg.load_review(manifests / "annotation-demo-clips.csv", manifests / events,
                                    manifests / transcripts)
            self.assertEqual(review.errors, [], events)

    def test_transcript_structure_and_event_links_are_checked(self):
        folder = write_review(
            self.tmp / "r", [("c1", "ra", "complete", 5000)],
            [ev("c1", "ra", "e1", "FILLED_PAUSE", 100, 300), ev("c1", "ra", "e2", "UNCLEAR", 900, 1100),
             ev("c1", "ra", "e3", "REPETITION", 1200, 1400)],
            [("c1", "ra", 1, "Um,", "FILLED_PAUSE", "e3"),
             ("c1", "ra", 3, "we shipped", "", "e1"),
             ("c1", "ra", 4, "", "", ""),
             ("c1", "ra", 5, "maybe", "NORMAL_WORD", ""),
             ("c9", "ra", 1, "orphan", "", "")])
        errors = "\n".join(pg.load_review_dir(folder).errors)
        for expected in ("must name an event_id with the same label", "must not name an event", "text is required",
                         "label must be blank", "no matching clip/reviewer", "segment_index must run 1..n",
                         "e1: each FILLED_PAUSE event needs exactly one", "e2: each UNCLEAR event needs exactly one"):
            self.assertIn(expected, errors)


# ---------------------------------------------------------------- agreement

class AgreementTests(Temp):
    def reviews(self, events_a, events_b, words_a=("We shipped it.",), words_b=("We shipped it.",)):
        """Two complete reviews of clips c1 and c2: labelled segments for events first, then the words."""
        def build(name, events, words):
            rows = []
            for alias in ("c1", "c2"):
                segments = [(e.get("text", "Um"), e["label"], e["event_id"]) for e in events
                            if e["clip_alias"] == alias and e["label"] in pg.TRANSCRIPT_LABELS]
                segments += [(text, "", "") for text in words]
                rows += [(alias, name, i + 1, text, label, event_id)
                         for i, (text, label, event_id) in enumerate(segments)]
            clips = [("c1", name, "complete", 10_000), ("c2", name, "complete", 10_000)]
            return pg.require_valid(pg.load_review_dir(write_review(self.tmp / name, clips, events, rows)), name)
        return build("ra", events_a, words_a), build("rb", events_b, words_b)

    def test_agreement_is_symmetric_and_counts_pairs_within_the_collar(self):
        a = [ev("c1", "ra", "a1", "FILLED_PAUSE", 1000, 1200), ev("c1", "ra", "a2", "FILLED_PAUSE", 5000, 5200),
             ev("c1", "ra", "a3", "REPETITION", 3000, 3400)]
        b = [ev("c1", "rb", "b1", "FILLED_PAUSE", 1200, 1400), ev("c1", "rb", "b2", "FILLED_PAUSE", 8000, 8200),
             ev("c1", "rb", "b3", "REPETITION", 3300, 3900)]
        review_a, review_b = self.reviews(a, b)
        forward, disagreements = pg.measure_agreement(review_a, review_b)
        backward, _ = pg.measure_agreement(review_b, review_a)
        fp = forward["categories"]["FILLED_PAUSE"]
        self.assertEqual((fp["matched"], fp["a_only"], fp["b_only"], fp["pooled_agreement"]), (1, 1, 1, 0.5))
        self.assertEqual(fp["mean_midpoint_error_ms"], 200)
        self.assertEqual(forward["categories"]["REPETITION"]["matched"], 1, "repairs also match on span overlap")
        for category in pg.SCORED:
            f, b_ = forward["categories"][category], backward["categories"][category]
            self.assertEqual((f["matched"], f["pooled_agreement"]), (b_["matched"], b_["pooled_agreement"]))
        self.assertEqual(sorted(d["event_id"] for d in disagreements if d["category"] == "FILLED_PAUSE"), ["a2", "b2"])
        self.assertEqual(fp["both_zero_clips"], 1, "c2 has no fillers from either reviewer")

    def test_either_reviewers_unclear_span_masks_both_and_unknown_times_are_counted_not_matched(self):
        a = [ev("c1", "ra", "a1", "UNCLEAR", 4000, 5000), ev("c1", "ra", "a2", "FILLED_PAUSE", 4400, 4500),
             ev("c1", "ra", "a3", "FILLED_PAUSE")]
        b = [ev("c1", "rb", "b1", "FILLED_PAUSE", 4600, 4700)]
        summary, disagreements = pg.measure_agreement(*self.reviews(a, b))
        fp = summary["categories"]["FILLED_PAUSE"]
        self.assertEqual((fp["a_masked"], fp["b_masked"], fp["a_unknown_time"], fp["matched"]), (1, 1, 1, 0))
        self.assertIsNone(fp["pooled_agreement"], "nothing matchable: undefined, with the denominator shown")
        self.assertEqual(fp["denominator"], 0)
        self.assertTrue(any("unknown-time counts differ" in d["reason"] for d in disagreements))

    def test_transcript_differences_are_listed_and_the_summary_is_aggregate_only(self):
        summary, disagreements = pg.measure_agreement(*self.reviews([], [], ("We shipped it.",),
                                                                    ("We shipped the launch.",)))
        self.assertEqual(summary["transcripts"]["clips_differing"], 2)
        self.assertEqual(sum(d["category"] == "TRANSCRIPT" for d in disagreements), 2)
        text = json.dumps(summary)
        self.assertNotIn("shipped", text)
        self.assertNotIn("c1", text)


# ------------------------------------------------------------------- export

class ExportTests(Temp):
    def setUp(self):
        super().setUp()
        self.audio_root = self.tmp / "corpus"
        self.audio_root.mkdir()
        self.selection = {"corpus_release": "synthetic", "inventory_sha256": "0" * 64, "plan": {"seed": "s"},
                          "clips": []}
        for alias, split, mode in (("pl-single", "held_out", "single"), ("pl-double", "development", "double")):
            data = f"audio-{alias}".encode()
            (self.audio_root / f"{alias}.mp3").write_bytes(data)
            self.selection["clips"].append({
                "clip_alias": alias, "audio_file": f"{alias}.mp3", "audio_sha256": hashlib.sha256(data).hexdigest(),
                "duration_ms": 10_000, "split": split, "review_mode": mode})

    def review(self, name, clips, events=(), transcripts=()):
        folder = write_review(self.tmp / name, clips, list(events), list(transcripts))
        return pg.require_valid(pg.load_review_dir(folder), name)

    def ready_reviews(self, adjudicated=True):
        reviews = [
            self.review("ra", [("pl-single", "ra", "complete", 10_000), ("pl-double", "ra", "complete", 10_000)],
                        [ev("pl-single", "ra", "a1", "FILLED_PAUSE", 1000, 1200, text="Um,")],
                        [("pl-single", "ra", 1, "Um,", "FILLED_PAUSE", "a1"),
                         ("pl-single", "ra", 2, "we shipped.", "", ""),
                         ("pl-double", "ra", 1, "That works.", "", "")]),
            self.review("rb", [("pl-double", "rb", "complete", 10_000)], [],
                        [("pl-double", "rb", 1, "That works.", "", "")]),
        ]
        if adjudicated:
            reviews.append(self.review("adj", [("pl-double", "adjudicated", "complete", 10_000)], [],
                                       [("pl-double", "adjudicated", 1, "That works.", "", "")]))
        return reviews

    def test_single_and_adjudicated_double_clips_export_to_loadable_gold_and_matching_manifests(self):
        out, problems = pg.export_gold(self.selection, self.ready_reviews(), self.audio_root, self.tmp / "gold-local")
        self.assertEqual(problems, [])
        self.assertEqual(sorted(p.name for p in out.iterdir()), [
            "gold-development.json", "gold-held-out.json", "provenance.json",
            "runner-manifest-development.json", "runner-manifest-held-out.json"])
        held_out = json.loads((out / "gold-held-out.json").read_text())
        self.assertEqual(held_out["pilot_statement"], pg.PILOT_STATEMENT)
        [clip] = held_out["clips"]
        self.assertEqual(clip["reference_segments"],
                         [{"text": "Um,", "label": "FILLED_PAUSE"}, {"text": "we shipped."}])
        self.assertEqual(clip["events"][0]["start_ms"], 1000)
        load_inputs(held_out, {"clips": [{"clip_alias": "pl-single", "hypothesis_transcript": "um we shipped"}]})

        provenance = json.loads((out / "provenance.json").read_text())["clips"]
        self.assertEqual(provenance["pl-double"]["final_source"], "adjudicated")
        self.assertEqual(provenance["pl-double"]["reviewers"], ["ra", "rb"])

        manifest_path = out / "runner-manifest-held-out.json"
        clips, problems = runner.prepare_clips(runner.load_manifest(manifest_path, "backend"), out)
        self.assertEqual(problems, [])
        self.assertEqual((clips[0].clip_alias, clips[0].duration_ms, clips[0].duration_source),
                         ("pl-single", 10_000, "inventory"))

    def test_unadjudicated_double_clips_are_refused_or_left_in_progress(self):
        reviews = self.ready_reviews(adjudicated=False)
        with self.assertRaisesRegex(pg.PilotError, "pl-double: double review is not adjudicated yet"):
            pg.export_gold(self.selection, reviews, self.audio_root, self.tmp / "gold-local")
        out, problems = pg.export_gold(self.selection, reviews, self.audio_root, self.tmp / "gold-local",
                                       allow_incomplete=True)
        [clip] = json.loads((out / "gold-development.json").read_text())["clips"]
        self.assertEqual((clip["annotation_status"], len(problems)), ("in_progress", 1))

    def test_a_single_clip_with_two_independent_reviews_is_ambiguous(self):
        reviews = self.ready_reviews()
        reviews.append(self.review("rc", [("pl-single", "rc", "complete", 10_000)], [],
                                   [("pl-single", "rc", 1, "we shipped.", "", "")]))
        with self.assertRaisesRegex(pg.PilotError, "more than one review for a single-review clip"):
            pg.export_gold(self.selection, reviews, self.audio_root, self.tmp / "gold-local")


if __name__ == "__main__":
    unittest.main()
