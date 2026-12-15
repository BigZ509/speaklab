import csv
import tempfile
import unittest
from pathlib import Path

from validate_annotations import EVENT_FIELDS, validate

ROOT = Path(__file__).resolve().parents[1]


class AnnotationValidationTests(unittest.TestCase):
    def test_synthetic_demo_imports_utf8_unknown_unclear_repair_disagreement_empty_clip(self):
        clips, events, errors = validate(
            ROOT / "manifests/annotation-demo-clips.csv",
            ROOT / "manifests/annotation-demo-events.csv",
        )
        self.assertEqual(errors, [])
        self.assertEqual(len(clips), 6)
        self.assertEqual(len(events), 5)
        self.assertEqual(clips[-1]["annotation_status"], "complete")
        self.assertTrue(any(row["annotation_status"] == "complete" and row["clip_alias"] == "clip-b" for row in clips))
        self.assertEqual(events[1]["time_status"], "known")
        self.assertIn("—", events[1]["verbatim_text"])
        self.assertIn("’", events[1]["verbatim_text"])
        self.assertIn(",", events[1]["verbatim_text"])
        self.assertIn('"', events[1]["verbatim_text"])
        self.assertEqual(events[2]["label"], "UNCLEAR")
        self.assertEqual(events[2]["start_ms"], "")

    def test_adjudicated_synthetic_export_imports(self):
        clips, events, errors = validate(
            ROOT / "manifests/annotation-demo-clips.csv",
            ROOT / "manifests/annotation-demo-adjudicated-events.csv",
        )
        self.assertEqual(errors, [])
        self.assertEqual(len(clips), 6)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["reviewer_alias"], "adjudicated")

    def test_rejects_invalid_time_label_confidence_and_foreign_clip(self):
        with tempfile.TemporaryDirectory() as tmp:
            clips_path = ROOT / "manifests/annotation-demo-clips.csv"
            with (ROOT / "manifests/annotation-demo-events.csv").open(encoding="utf-8", newline="") as source:
                rows = list(csv.DictReader(source))
            rows[0]["end_ms"] = "99999"
            rows[1]["label"] = "OTHER"
            rows[2]["confidence"] = "maybe"
            rows[3]["clip_alias"] = "foreign"
            event_path = Path(tmp) / "events.csv"
            with event_path.open("w", encoding="utf-8", newline="") as out:
                writer = csv.DictWriter(out, fieldnames=EVENT_FIELDS)
                writer.writeheader()
                writer.writerows(rows)
            _, _, errors = validate(clips_path, event_path)
            self.assertTrue(any("clip duration" in error for error in errors))
            self.assertTrue(any("invalid label" in error for error in errors))
            self.assertTrue(any("invalid confidence" in error for error in errors))
            self.assertTrue(any("matching clip" in error for error in errors))

    def test_rejects_partial_unknown_time_and_duplicate_event_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            clips_path = ROOT / "manifests/annotation-demo-clips.csv"
            with (ROOT / "manifests/annotation-demo-events.csv").open(encoding="utf-8", newline="") as source:
                rows = list(csv.DictReader(source))
            rows[2]["end_ms"] = "200"
            rows[1]["event_id"] = rows[0]["event_id"]
            event_path = Path(tmp) / "events.csv"
            with event_path.open("w", encoding="utf-8", newline="") as out:
                writer = csv.DictWriter(out, fieldnames=EVENT_FIELDS)
                writer.writeheader()
                writer.writerows(rows)
            _, _, errors = validate(clips_path, event_path)
            self.assertTrue(any("unknown time requires blank bounds" in error for error in errors))
            self.assertTrue(any("duplicate event_id" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
