"""Hand-worked SL-08 harness tests. Synthetic values only; no audio or network."""
import csv
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from eval_speech import (
    EvalInputError, align, evaluate, main, match_events, normalize_tokens,
    score_events, score_transcript,
)

ROOT = Path(__file__).resolve().parents[1]
GOLD = ROOT / "manifests/eval-demo-gold.json"
PREDICTIONS = ROOT / "manifests/eval-demo-predictions.json"


def ev(start, end, label="FILLED_PAUSE", event_id=None, time_status="known"):
    return {"event_id": event_id or f"{label}-{start}", "label": label, "time_status": time_status,
            "start_ms": start, "end_ms": end, "verbatim_text": "x"}


def at(seconds, label="FILLED_PAUSE"):
    """A 100 ms event centered on ``seconds``."""
    mid = round(seconds * 1000)
    return ev(mid - 50, mid + 50, label)


def unknown(label="FILLED_PAUSE", event_id="u"):
    return ev(None, None, label, event_id, "unknown")


def headline(result):
    return result["categories"]["FILLED_PAUSE"]


class NormalizationTests(unittest.TestCase):
    def test_unicode_case_apostrophes_dashes_and_punctuation(self):
        self.assertEqual(normalize_tokens("“We’ll” SHIP—it, uh-huh; mm‑mm."),
                         ["we'll", "ship", "it", "uh-huh", "mm-mm"])
        self.assertEqual(normalize_tokens("I—I  owned   it"), ["i", "i", "owned", "it"])
        self.assertEqual(normalize_tokens(" -- ... "), [])

    def test_alignment_counts_substitutions_deletions_insertions(self):
        ops = align(["a", "b", "c"], ["a", "x", "c", "d"])
        self.assertEqual([op for op, _, _ in ops], ["match", "sub", "match", "ins"])
        self.assertEqual([op for op, _, _ in align(["a", "b"], ["b"])], ["del", "match"])
        self.assertEqual(align(["a"], ["a"]), align(["a"], ["a"]))


class WerTests(unittest.TestCase):
    def test_verbatim_vs_content_wer(self):
        segments = [{"text": "Um,", "label": "FILLED_PAUSE"}, {"text": "it works like a queue"}]
        result = score_transcript(segments, "it works a queue")
        # Verbatim: um and like deleted -> 2 / 6.
        self.assertEqual(result["verbatim"]["deletions"], 2)
        self.assertAlmostEqual(result["verbatim"]["wer"], 2 / 6)
        # Content: only the labeled um leaves; ordinary like stays an error -> 1 / 5.
        self.assertEqual(result["content"]["ref_tokens"], 5)
        self.assertEqual(result["content"]["errors"], 1)
        self.assertAlmostEqual(result["content"]["wer"], 1 / 5)

    def test_content_wer_keeps_unlabeled_so_and_hypothesis_insertions(self):
        segments = [{"text": "so we", "label": None}, {"text": "uh", "label": "FILLED_PAUSE"},
                    {"text": "ship"}]
        result = score_transcript(segments, "we um ship it")
        self.assertEqual(result["verbatim"]["errors"], 3)  # del so, sub uh/um, ins it
        self.assertEqual(result["content"]["ref_tokens"], 3)
        self.assertEqual(result["content"]["errors"], 2)  # del so, ins it

    def test_zero_reference_tokens_is_undefined(self):
        result = score_transcript([], "uh")
        self.assertIsNone(result["verbatim"]["wer"])
        self.assertIsNone(result["content"]["wer"])
        self.assertEqual(result["verbatim"]["insertions"], 1)
        self.assertIsNone(score_transcript([{"text": "x", "label": "UNCLEAR"}], "")["verbatim"]["wer"])

    def test_unclear_segment_is_excluded_from_wer(self):
        segments = [{"text": "we built"}, {"text": "[unclear]", "label": "UNCLEAR"}, {"text": "it"}]
        result = score_transcript(segments, "we built mumble mumble it")
        self.assertEqual(result["verbatim"]["ref_tokens"], 3)
        self.assertEqual(result["verbatim"]["errors"], 0)
        self.assertEqual(result["unclear_ref_spans"], 1)
        self.assertEqual(result["unclear_hyp_tokens_excluded"], 2)


class EventTests(unittest.TestCase):
    def test_guideline_worked_example(self):
        result = score_events([at(1.0), at(4.0)], [at(1.1), at(6.0)])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (1, 1, 1))
        self.assertEqual((fp["precision"], fp["recall"], fp["f1"]), (0.5, 0.5, 0.5))
        self.assertEqual(fp["midpoint_errors_ms"], [100.0])
        self.assertEqual(result["count_abs_error"], 0)
        self.assertEqual(result["headline_errors"]["insertions"], 1)
        self.assertEqual(result["headline_errors"]["omissions"], 1)

    def test_worked_example_with_unclear_four_seconds(self):
        gold = [at(1.0), ev(3900, 4100, "UNCLEAR")]
        result = score_events(gold, [at(1.1), at(6.0)])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (1, 1, 0))
        self.assertEqual(fp["recall"], 1.0)
        self.assertAlmostEqual(fp["f1"], 2 / 3)
        self.assertEqual(result["count_abs_error"], 1)
        # A prediction near the unclear span (within 200 ms buffer) is masked.
        result = score_events(gold, [at(1.1), at(4.25)])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (1, 0, 0))
        self.assertEqual(result["exclusions"]["pred_events_masked"], 1)
        # A gold filler inside the unclear span is masked too.
        result = score_events([at(1.0), at(4.0), ev(3900, 4100, "UNCLEAR")], [at(1.1)])
        self.assertEqual(headline(result)["fn"], 0)
        self.assertEqual(result["exclusions"]["gold_events_masked"], 1)

    def test_zero_event_clip_is_undefined_with_zero_mae(self):
        result = score_events([], [])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (0, 0, 0))
        self.assertIsNone(fp["precision"])
        self.assertIsNone(fp["recall"])
        self.assertIsNone(fp["f1"])
        self.assertEqual(result["count_abs_error"], 0)

    def test_insertion_and_omission_counts(self):
        inserted = score_events([], [at(1.0)])
        self.assertEqual((headline(inserted)["fp"], headline(inserted)["precision"]), (1, 0.0))
        self.assertIsNone(headline(inserted)["recall"])
        self.assertEqual(inserted["count_abs_error"], 1)
        omitted = score_events([at(1.0)], [])
        self.assertEqual((headline(omitted)["fn"], headline(omitted)["recall"]), (1, 0.0))
        self.assertIsNone(headline(omitted)["precision"])
        self.assertEqual(omitted["count_abs_error"], 1)

    def test_duplicate_predictions_match_once(self):
        result = score_events([at(1.0)], [at(1.0), at(1.05)])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (1, 1, 0))
        self.assertEqual(fp["midpoint_errors_ms"], [0.0])

    def test_competing_events_maximize_matches_before_error(self):
        # Greedy nearest would pair 1.15 with 1.20 and lose 1.00.
        pairs = match_events([at(1.0), at(1.2)], [at(1.15), at(1.4)], 250)
        self.assertEqual(pairs, [(0, 0, 150.0), (1, 1, 200.0)])

    def test_competing_events_minimize_total_midpoint_error(self):
        pairs = match_events([at(1.0), at(1.3)], [at(1.2), at(1.1)], 250)
        self.assertEqual(pairs, [(0, 1, 100.0), (1, 0, 100.0)])

    def test_collar_boundary_and_repair_overlap(self):
        self.assertEqual(len(match_events([at(1.0)], [at(1.25)], 250)), 1)
        self.assertEqual(match_events([at(1.0)], [at(1.251)], 250), [])
        ref, pred = ev(1000, 2000, "RESTART"), ev(1500, 2600, "RESTART")  # midpoints 550 ms apart
        self.assertEqual(match_events([ref], [pred], 250), [])
        self.assertEqual(len(match_events([ref], [pred], 250, allow_overlap=True)), 1)
        self.assertEqual(headline(score_events([ref], [pred]))["tp"], 0)
        self.assertEqual(score_events([ref], [pred])["categories"]["RESTART"]["tp"], 1)

    def test_categories_are_matched_separately_and_not_summed(self):
        result = score_events([at(1.0, "DISCOURSE_MARKER")], [at(1.0)])
        self.assertEqual(headline(result)["fp"], 1)
        self.assertEqual(result["categories"]["DISCOURSE_MARKER"]["fn"], 1)
        self.assertEqual(result["headline_errors"]["fp_confused_with"], {"DISCOURSE_MARKER": 1})
        self.assertEqual(result["headline_errors"]["insertions"], 0)

    def test_unknown_time_is_never_a_match_or_timing_error(self):
        result = score_events([unknown()], [at(1.0)])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (0, 1, 0))
        self.assertEqual((fp["ref_unknown_time"], fp["midpoint_errors_ms"]), (1, []))
        self.assertEqual(result["count_abs_error"], 0)
        result = score_events([at(1.0)], [unknown()])
        fp = headline(result)
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"], fp["pred_unknown_time"]), (0, 0, 1, 1))


class CorpusTests(unittest.TestCase):
    def setUp(self):
        self.gold = json.loads(GOLD.read_text(encoding="utf-8"))
        self.predictions = json.loads(PREDICTIONS.read_text(encoding="utf-8"))

    def test_synthetic_fixture_summary(self):
        results, summary = evaluate(self.gold, self.predictions)
        self.assertEqual(summary["clips"]["scored"], 4)
        self.assertEqual(summary["clips"]["excluded"],
                         [{"clip_alias": "clip-d", "reason": "annotation_status=in_progress"}])
        fp = summary["events"]["FILLED_PAUSE"]
        self.assertEqual((fp["tp"], fp["fp"], fp["fn"]), (1, 3, 1))
        self.assertAlmostEqual(fp["precision"], 0.25)
        self.assertAlmostEqual(fp["recall"], 0.5)
        self.assertAlmostEqual(fp["f1"], 1 / 3)
        self.assertEqual(summary["events"]["REPETITION"]["tp"], 1)
        self.assertAlmostEqual(summary["filled_pause_count"]["mae"], 0.25)
        self.assertEqual(summary["filled_pause_count"]["denominator_clips"], 4)
        self.assertEqual((summary["wer"]["verbatim"]["errors"], summary["wer"]["verbatim"]["ref_tokens"]), (4, 22))
        self.assertEqual((summary["wer"]["content"]["errors"], summary["wer"]["content"]["ref_tokens"]), (2, 19))
        self.assertEqual(summary["wer"]["verbatim"]["clips_with_undefined_wer"], 1)
        self.assertEqual(summary["exclusions"]["pred_events_masked"], 1)
        self.assertEqual(summary["config"]["collar_ms"], 250)
        self.assertEqual(summary["config"]["guideline_version"], "v1.0")

    def test_in_progress_clip_is_never_zero_event_truth(self):
        results, summary = evaluate(self.gold, self.predictions)
        clip_d = next(r for r in results if r["clip_alias"] == "clip-d")
        self.assertEqual(clip_d["status"], "excluded")
        self.assertNotIn("events", clip_d)
        # Its predicted filler would otherwise add an FP; corpus FP excludes it.
        self.assertEqual(summary["events"]["FILLED_PAUSE"]["fp"], 3)

    def test_missing_prediction_for_complete_clip_is_an_error(self):
        self.predictions["clips"] = [c for c in self.predictions["clips"] if c["clip_alias"] != "clip-b"]
        with self.assertRaisesRegex(EvalInputError, "missing prediction"):
            evaluate(self.gold, self.predictions)

    def test_rejects_bad_time_label_and_version(self):
        self.gold["guideline_version"] = "v0.9"
        self.predictions["clips"][0]["events"][0]["end_ms"] = 99999
        self.predictions["clips"][0]["events"][1]["label"] = "NORMAL_WORD"
        with self.assertRaises(EvalInputError) as caught:
            evaluate(self.gold, self.predictions)
        message = str(caught.exception)
        self.assertIn("guideline_version", message)
        self.assertIn("known time", message)
        self.assertIn("invalid label", message)

    def test_cli_writes_deterministic_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            outputs = []
            for name in ("one", "two"):
                out = Path(tmp) / name
                with redirect_stdout(io.StringIO()) as stdout:
                    code = main(["--gold", str(GOLD), "--predictions", str(PREDICTIONS),
                                 "--output-dir", str(out)])
                self.assertEqual(code, 0)
                self.assertIn("FILLED_PAUSE: TP=1 FP=3 FN=1", stdout.getvalue())
                outputs.append(((out / "per_clip.csv").read_bytes(), (out / "summary.json").read_bytes()))
            self.assertEqual(outputs[0], outputs[1])
            rows = list(csv.DictReader(io.StringIO(outputs[0][0].decode("utf-8"))))
            self.assertEqual([r["clip_alias"] for r in rows], ["clip-a", "clip-b", "clip-c", "clip-d", "clip-e"])
            self.assertEqual(rows[1]["filled_pause_f1"], "undefined")
            self.assertEqual(rows[4]["verbatim_wer"], "undefined")
            summary = json.loads(outputs[0][1])
            self.assertEqual(summary["harness"]["version"], "0.1.0")
            self.assertEqual(summary["inputs"]["gold"], "eval-demo-gold.json")
            self.assertIsNone(summary["events"]["RESTART"]["f1"])

    def test_cli_reports_input_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "pred.json"
            bad.write_text(json.dumps({"clips": []}), encoding="utf-8")
            with redirect_stderr(io.StringIO()) as stderr:
                code = main(["--gold", str(GOLD), "--predictions", str(bad), "--output-dir", tmp])
            self.assertEqual(code, 1)
            self.assertIn("missing prediction", stderr.getvalue())

    def test_silence_segment_emits_no_tokens(self):
        gold = {
            "guideline_version": "v1.0",
            "clips": [{
                "clip_alias": "s1",
                "annotation_status": "complete",
                "duration_ms": 2000,
                "reference_segments": [
                    {"text": "hello", "label": "NORMAL_WORD"},
                    {"text": "[silence]", "label": "SILENCE"},
                    {"text": "world", "label": "NORMAL_WORD"},
                ],
                "events": [],
            }],
        }
        pred = {"system": "asr", "clips": [{"clip_alias": "s1", "hypothesis_transcript": "hello world", "events": []}]}
        _, summary = evaluate(gold, pred)
        self.assertEqual(summary["wer"]["verbatim"]["wer"], 0.0)
        self.assertEqual(summary["wer"]["verbatim"]["ref_tokens"], 2)

    def test_malformed_json_and_null_fields_raise_eval_input_error(self):
        with self.assertRaises(EvalInputError):
            evaluate([], {})
        bad_gold = {
            "guideline_version": "v1.0",
            "clips": [{
                "clip_alias": "c1",
                "annotation_status": "complete",
                "duration_ms": 2000,
                "reference_segments": [{"text": 123, "label": "NORMAL_WORD"}],
                "events": [{"event_id": None, "label": "FILLED_PAUSE", "time_status": "unknown"}],
            }],
        }
        bad_pred = {"system": None, "clips": [{"clip_alias": "c1", "hypothesis_transcript": None, "events": []}]}
        with self.assertRaises(EvalInputError):
            evaluate(bad_gold, bad_pred)


if __name__ == "__main__":
    unittest.main()
