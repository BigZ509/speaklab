"""SL-13 batch runner tests. Synthetic audio and responses only; the only network
traffic is to a throwaway HTTP server on 127.0.0.1. No provider is ever called."""
import copy
import datetime as dt
import http.server
import io
import json
import os
import shutil
import socket
import tempfile
import threading
import time
import unittest
from decimal import Decimal
from pathlib import Path

import asr_batch_runner as runner
from eval_speech import EvalInputError, evaluate, load_inputs

FIXTURE_V1 = runner.FIXTURES_ROOT / "v1"
TODAY = dt.date(2026, 12, 15)
SECRET = "sk-test-secret-do-not-log-123"


def parse(*argv):
    return runner.build_parser().parse_args(["run", *argv])


def deterministic_files(run_dir):
    """Everything except attempts.jsonl, which records execution ids by design."""
    run_dir = Path(run_dir)
    files = {"run.json": (run_dir / "run.json").read_text(), "summary.json": (run_dir / "summary.json").read_text()}
    for path in sorted((run_dir / "clips").glob("*.json")):
        files[f"clips/{path.name}"] = path.read_text()
    return files


class Workspace(unittest.TestCase):
    """Temp results root plus a private copy of fixture v1 we can modify."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.results = self.tmp / "results"
        self.fixture = self.tmp / "fixture"
        shutil.copytree(FIXTURE_V1, self.fixture)
        self.log = io.StringIO()

    def set_response(self, alias, spec):
        (self.fixture / "responses" / f"{alias}.json").write_text(json.dumps(spec))

    def run_fixture(self, *extra):
        args = parse("--config", str(self.fixture / "config.json"), "--manifest", str(self.fixture / "manifest.json"),
                     "--results-root", str(self.results), *extra)
        return runner.run(args, stream=self.log, sleep=lambda _s: None, today=TODAY)

    def state(self, outcome, alias):
        return json.loads((Path(outcome["run_dir"]) / "clips" / f"{alias}.json").read_text())


# ---------------------------------------------------------------- offline runs

class FixtureRunTests(Workspace):
    def test_three_file_fixture_gives_identical_versioned_results(self):
        first = runner.run(parse("--fixture", "v1", "--results-root", str(self.tmp / "a")), stream=self.log, today=TODAY)
        second = runner.run(parse("--fixture", "v1", "--results-root", str(self.tmp / "b")), stream=self.log, today=TODAY)
        self.assertEqual(first["run_id"], second["run_id"])
        self.assertEqual(deterministic_files(first["run_dir"]), deterministic_files(second["run_dir"]))
        summary = first["summary"]
        self.assertEqual(summary["coverage"], {"clips": 3, "empty": 1, "success": 2})
        self.assertTrue(summary["complete"])
        self.assertTrue(summary["transcript_only"])
        self.assertEqual(summary["attempts"]["possibly_billed"], 0)
        record = json.loads((Path(first["run_dir"]) / "run.json").read_text())
        self.assertEqual((record["runner"]["version"], record["adapter_version"]), (runner.RUNNER_VERSION, "fixture-v1"))

    def test_rerun_skips_completed_clips(self):
        first = self.run_fixture()
        attempts = (Path(first["run_dir"]) / "attempts.jsonl").read_text()
        self.run_fixture()
        self.assertEqual((Path(first["run_dir"]) / "attempts.jsonl").read_text(), attempts)
        self.assertEqual(self.log.getvalue().count('"event": "skip"'), 3)

    def test_failed_clip_recovers_without_reprocessing_successes(self):
        self.set_response("fx-fillers", {"http_status": 503, "body": {"error": "Transcription failed"}})
        first = self.run_fixture()
        self.assertFalse(first["summary"]["complete"])
        self.assertEqual(first["summary"]["failure_categories"], {"backend_5xx": 1})
        self.assertEqual(self.state(first, "fx-fillers")["status"], "failed")

        self.set_response("fx-fillers", json.loads((FIXTURE_V1 / "responses" / "fx-fillers.json").read_text()))
        self.run_fixture()  # without --retry-failed nothing is resubmitted
        self.assertEqual(self.state(first, "fx-fillers")["status"], "failed")

        second = self.run_fixture("--retry-failed")
        self.assertTrue(second["summary"]["complete"])
        self.assertEqual(self.state(second, "fx-fillers")["attempts"], 2)
        self.assertEqual(self.state(second, "fx-clean")["attempts"], 1)

    def test_timeout_is_uncertain_and_needs_explicit_resubmission(self):
        self.set_response("fx-clean", {"simulate": "timeout"})
        first = self.run_fixture()
        self.assertEqual(self.state(first, "fx-clean")["status"], "uncertain")
        self.set_response("fx-clean", json.loads((FIXTURE_V1 / "responses" / "fx-clean.json").read_text()))
        self.run_fixture("--retry-failed")
        self.assertEqual(self.state(first, "fx-clean")["status"], "uncertain")
        self.run_fixture("--retry-uncertain")
        self.assertEqual(self.state(first, "fx-clean")["status"], "success")

    def test_interrupted_dispatch_is_treated_as_possibly_billed(self):
        first = self.run_fixture()
        run_dir = Path(first["run_dir"])
        (run_dir / "clips" / "fx-clean.json").unlink()
        runner.append_jsonl(run_dir / "attempts.jsonl",
                            {"event": "dispatch", "clip_alias": "fx-clean", "attempt": 2, "execution_id": "crashed"})
        with self.assertRaisesRegex(runner.RunnerError, "may have been billed"):
            self.run_fixture()
        self.assertEqual(self.run_fixture("--retry-uncertain")["summary"]["coverage"]["success"], 2)

    def test_changed_inputs_start_a_new_run_and_tampered_records_refuse_resume(self):
        first = self.run_fixture()
        manifest = json.loads((self.fixture / "manifest.json").read_text())
        manifest["clips"][0]["synthetic_audio"]["duration_ms"] = 1600
        (self.fixture / "manifest.json").write_text(json.dumps(manifest))
        self.assertNotEqual(self.run_fixture()["run_id"], first["run_id"])

        manifest["clips"][0]["synthetic_audio"]["duration_ms"] = 1500
        (self.fixture / "manifest.json").write_text(json.dumps(manifest))
        record_path = Path(first["run_dir"]) / "run.json"
        record = json.loads(record_path.read_text())
        record["fingerprint"] = "0" * 64
        record_path.write_text(json.dumps(record))
        with self.assertRaisesRegex(runner.RunnerError, "does not match these inputs"):
            self.run_fixture()

    def test_a_held_lock_blocks_a_second_writer(self):
        first = self.run_fixture()
        (Path(first["run_dir"]) / "run.lock").write_text("")
        with self.assertRaisesRegex(runner.RunnerError, "run.lock"):
            self.run_fixture()

    def test_results_are_owner_only_and_symlinked_run_dirs_are_refused(self):
        first = self.run_fixture()
        mode = (Path(first["run_dir"]) / "clips" / "fx-clean.json").stat().st_mode
        self.assertEqual(mode & 0o077, 0)
        elsewhere = self.tmp / "elsewhere"
        elsewhere.mkdir()
        shutil.rmtree(first["run_dir"])
        os.symlink(elsewhere, first["run_dir"])
        with self.assertRaisesRegex(runner.RunnerError, "symlink"):
            self.run_fixture()


# --------------------------------------------------------- validation & policy

class InputAndPolicyTests(Workspace):
    def write(self, name, value):
        path = self.tmp / name
        path.write_text(json.dumps(value))
        return path

    def backend_config(self, **overrides):
        config = json.loads((runner.FIXTURES_ROOT / "example-backend-config.json").read_text())
        config.update({"contract_version": "test-loopback-v1", "endpoint": "http://127.0.0.1:9/transcribe"})
        config.update(overrides)
        return config

    def test_endpoint_policy_allows_only_a_local_transcribe_endpoint(self):
        for url in ("http://127.0.0.1:3000/transcribe", "http://localhost:3000/transcribe", "http://[::1]:3000/transcribe"):
            self.assertEqual(runner.validate_endpoint(url), url)
        for url, reason in [
            ("https://speaklab-backend-production.up.railway.app/transcribe", "local backend"),
            ("http://10.0.0.5:3000/transcribe", "local backend"),
            ("https://staging.example.com/transcribe", "local backend"),
            ("http://user:pass@127.0.0.1:3000/transcribe", "credentials"),
            ("http://127.0.0.1:3000/sessions", "path"),
            ("http://127.0.0.1:3000/transcribe?debug=1", "path"),
        ]:
            with self.assertRaisesRegex(runner.RunnerError, reason, msg=url):
                runner.validate_endpoint(url)

    def test_live_preflight_lists_every_missing_prerequisite(self):
        config = self.backend_config(contract_version="pending-sl02", pricing={"usd_per_minute": "0.006", "as_of": "2026-01-01"})
        wav = self.tmp / "real.wav"
        wav.write_bytes(runner.synthetic_wav(1000, 300))
        manifest = {"schema_version": 1, "clips": [{"clip_alias": "real-a", "path": str(wav), "sha256": runner.sha256_bytes(wav.read_bytes())}]}
        args = parse("--config", str(self.write("c.json", config)), "--manifest", str(self.write("m.json", manifest)),
                     "--results-root", str(self.results))
        with self.assertRaises(runner.RunnerError) as caught:
            runner.run(args, stream=self.log, today=TODAY)
        message = str(caught.exception)
        for expected in ("--execute", "--max-cost-usd", "pending-sl02", "pricing", "processing_rights"):
            self.assertIn(expected, message)
        self.assertFalse(self.results.exists(), "nothing is written when preflight fails")

    def test_estimate_only_reports_nominal_and_worst_case_cost_without_sending(self):
        config = self.backend_config(contract_version="pending-sl02")
        manifest = {"schema_version": 1, "clips": [
            {"clip_alias": f"c{i}", "synthetic_audio": {"duration_ms": 30000, "tone_hz": 200}} for i in range(3)]}
        args = parse("--config", str(self.write("c.json", config)), "--manifest", str(self.write("m.json", manifest)),
                     "--results-root", str(self.results), "--estimate-only")
        cost = runner.run(args, stream=self.log, today=TODAY)["cost_estimate"]
        self.assertEqual((Decimal(cost["nominal_usd"]), Decimal(cost["worst_case_usd"])), (Decimal("0.009"), Decimal("0.027")))

    def test_hard_limits_and_cost_caps_cannot_be_raised_by_flags(self):
        config = self.backend_config()
        prepared = [{"clip_alias": f"c{i}", "duration_ms": 30000, "data": b"x"} for i in range(3)]
        cost = runner.estimate_cost(config, prepared)
        runner.check_limits(config, prepared, cost, Decimal("1"))
        with self.assertRaisesRegex(runner.RunnerError, "exceeds the cap 0.01"):
            runner.check_limits(config, prepared, cost, Decimal("0.01"))
        with self.assertRaisesRegex(runner.RunnerError, "max_clips"):
            runner.check_limits(config, prepared * 2, cost, Decimal("100"))
        tight = copy.deepcopy(config)
        tight["limits"]["max_cost_usd"] = "0.02"
        with self.assertRaisesRegex(runner.RunnerError, "exceeds the cap 0.02"):
            runner.check_limits(tight, prepared, cost, Decimal("100"))
        retried = runner.estimate_cost(config, prepared, prior_billable_attempts=3)
        self.assertEqual(Decimal(retried["prior_exposure_usd"]), Decimal("0.027"))

    def test_bad_inputs_are_rejected_before_anything_is_sent(self):
        wav = self.tmp / "a.wav"
        wav.write_bytes(runner.synthetic_wav(1000, 300))
        mp3 = self.tmp / "b.mp3"
        mp3.write_bytes(b"ID3fake")
        manifest = {"schema_version": 1, "clips": [
            {"clip_alias": "hash-bad", "path": str(wav), "sha256": "0" * 64},
            {"clip_alias": "dur-bad", "path": str(wav), "sha256": runner.sha256_bytes(wav.read_bytes()), "duration_ms": 5000},
            {"clip_alias": "dur-unknown", "path": str(mp3), "sha256": runner.sha256_bytes(mp3.read_bytes())},
        ]}
        prepared, problems = runner.prepare_clips(runner.load_manifest(self.write("m.json", manifest), "backend"), self.tmp)
        self.assertEqual(prepared, [])
        self.assertEqual([alias for alias, _ in problems], ["hash-bad", "dur-bad", "dur-unknown"])
        for bad in ("../escape", "Upper", ""):
            with self.assertRaisesRegex(runner.RunnerError, "clip_alias"):
                runner.load_manifest(self.write("bad.json", {"schema_version": 1, "clips": [{"clip_alias": bad, "synthetic_audio": {"duration_ms": 1}}]}), "fixture")

    def test_config_rejects_concurrency_unsupported_adapters_and_unapplied_prompts(self):
        for overrides, reason in [
            ({"limits": {**self.backend_config()["limits"], "concurrency": 2}}, "concurrency"),
            ({"adapter": "openai-direct"}, "openai-direct"),
            ({"prompt": "Transcribe every um and uh."}, "prompt"),
        ]:
            with self.assertRaisesRegex(runner.RunnerError, reason):
                runner.load_config(self.write("c.json", self.backend_config(**overrides)))


# ------------------------------------------------------ backend over loopback

class FakeBackend:
    """A throwaway /transcribe server. `responses` is a list of (status, body, headers, delay)."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []
        backend = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length", 0))
                backend.requests.append({"path": self.path, "headers": dict(self.headers), "body": self.rfile.read(length)})
                status, body, headers, delay = backend.responses.pop(0) if backend.responses else (500, b"{}", {}, 0)
                time.sleep(delay)
                self.send_response(status)
                for key, value in headers.items():
                    self.send_header(key, value)
                self.end_headers()
                try:
                    self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/transcribe"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


OK = (200, {"text": "We shipped it.", "words": [{"word": "We", "start": 0.1, "end": 0.3}]}, {}, 0)


class BackendAdapterTests(Workspace):
    def setUp(self):
        super().setUp()
        os.environ["OPENAI_API_KEY"] = SECRET
        self.addCleanup(os.environ.pop, "OPENAI_API_KEY", None)

    def live_run(self, responses, clips=1, max_retries=0, timeout=5, endpoint=None, extra=()):
        backend = FakeBackend(responses)
        self.addCleanup(backend.close)
        config = json.loads((runner.FIXTURES_ROOT / "example-backend-config.json").read_text())
        config.update({"contract_version": "test-loopback-v1", "endpoint": endpoint or backend.url, "timeout_seconds": timeout})
        config["limits"]["max_retries"] = max_retries
        manifest = {"schema_version": 1, "clips": [
            {"clip_alias": f"clip-{i}", "synthetic_audio": {"duration_ms": 1000, "tone_hz": 300 + i}} for i in range(clips)]}
        config_path, manifest_path = self.tmp / "c.json", self.tmp / "m.json"
        config_path.write_text(json.dumps(config))
        manifest_path.write_text(json.dumps(manifest))
        self.sleeps = []
        args = parse("--config", str(config_path), "--manifest", str(manifest_path), "--results-root", str(self.results),
                     "--execute", "--max-cost-usd", "0.05", *extra)
        try:
            outcome = runner.run(args, stream=self.log, sleep=self.sleeps.append, today=TODAY)
        except runner.RunnerError as exc:
            outcome = {"error": str(exc)}
        self.backend = backend
        return outcome

    def only_state(self):
        [path] = (next(self.results.glob("*-local")) / "clips").glob("*.json")
        return json.loads(path.read_text())

    def test_success_posts_multipart_audio_like_the_app(self):
        outcome = self.live_run([OK])
        self.assertTrue(outcome["summary"]["complete"])
        [request] = self.backend.requests
        self.assertEqual(request["path"], "/transcribe")
        self.assertIn('name="audio"; filename="clip-0.wav"', request["body"].decode("latin-1"))
        self.assertIn(b"Content-Type: audio/wav", request["body"])
        self.assertIn(runner.synthetic_wav(1000, 300), request["body"])
        self.assertEqual(self.only_state()["result"]["words"], [{"word": "We", "start": 0.1, "end": 0.3}])

    def test_each_observable_failure_gets_its_category(self):
        cases = [
            ((500, {"error": "Transcription failed"}, {}, 0), "backend_5xx"),
            ((400, b"No audio file uploaded", {}, 0), "client_error"),
            ((200, b"not json", {}, 0), "contract_error"),
            ((200, {"text": "x", "words": [{"word": "x", "start": True, "end": 1}]}, {}, 0), "contract_error"),
            ((200, {"text": "x", "words": [{"word": "x", "start": 2, "end": 1}]}, {}, 0), "contract_error"),
        ]
        for response, category in cases:
            with self.subTest(category=category, response=response[:2]):
                shutil.rmtree(self.results, ignore_errors=True)
                self.live_run([response], max_retries=1)
                state = self.only_state()
                self.assertEqual((state["status"], state["failure"]["category"], state["attempts"]), ("failed", category, 1))

    def test_empty_transcript_is_kept_as_an_empty_result(self):
        self.live_run([(200, {"text": "", "words": []}, {}, 0)])
        self.assertEqual(self.only_state()["status"], "empty")

    def test_auth_failure_and_redirects_stop_the_run(self):
        for response, category in [((401, b"", {}, 0), "auth_error"),
                                   ((302, b"", {"Location": "http://127.0.0.1:9/elsewhere"}, 0), "redirect_refused")]:
            with self.subTest(category=category):
                shutil.rmtree(self.results, ignore_errors=True)
                outcome = self.live_run([response, OK], clips=2)
                self.assertIn(category, outcome["error"])
                self.assertEqual(len(self.backend.requests), 1, "the second clip is never sent")

    def test_rate_limit_retries_after_the_bounded_retry_after(self):
        outcome = self.live_run([(429, b"", {"Retry-After": "3"}, 0), OK], max_retries=1)
        self.assertTrue(outcome["summary"]["complete"])
        self.assertEqual(self.sleeps, [3])
        self.assertEqual(self.only_state()["attempts"], 2)

    def test_a_timeout_after_sending_is_uncertain_and_not_retried(self):
        self.live_run([(200, OK[1], {}, 1.0)], max_retries=1, timeout=0.2)
        state = self.only_state()
        self.assertEqual((state["status"], state["failure"]["category"], state["attempts"]), ("uncertain", "timeout", 1))

    def test_connection_refused_is_retried_because_nothing_was_sent(self):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            closed_port = probe.getsockname()[1]
        self.live_run([], max_retries=2, endpoint=f"http://127.0.0.1:{closed_port}/transcribe")
        state = self.only_state()
        self.assertEqual((state["failure"]["category"], state["attempts"]), ("connect_error", 3))

    def test_logs_never_contain_transcripts_paths_filenames_or_secrets(self):
        self.live_run([OK])
        self.run_fixture()
        log = self.log.getvalue()
        for leak in (SECRET, "shipped", "rollout", ".wav", str(self.tmp), "We "):
            self.assertNotIn(leak, log)
        for line in log.splitlines():
            self.assertLessEqual(set(json.loads(line)) - {"event"}, set(runner.LOG_FIELDS))


# ---------------------------------------------------------- SL-08 export

class Sl08ExportTests(Workspace):
    def test_transcript_only_export_scores_wer_and_never_event_metrics(self):
        outcome = self.run_fixture()
        path = runner.write_sl08_export(outcome["run_dir"])
        predictions = json.loads(path.read_text())
        self.assertTrue(predictions["transcript_only"])
        self.assertTrue(all(clip["events"] == [] for clip in predictions["clips"]))
        gold = {"guideline_version": "v1.0", "clips": [
            {"clip_alias": "fx-clean", "duration_ms": 1500, "annotation_status": "complete",
             "reference_segments": [{"text": "We shipped the smaller launch first."}], "events": []},
            {"clip_alias": "fx-fillers", "duration_ms": 2000, "annotation_status": "complete",
             "reference_segments": [{"text": "Um,", "label": "FILLED_PAUSE"}, {"text": "I I owned the rollout."}],
             "events": [{"event_id": "g1", "start_ms": 200, "end_ms": 450, "time_status": "known", "label": "FILLED_PAUSE"}]},
            {"clip_alias": "fx-empty", "duration_ms": 1000, "annotation_status": "complete",
             "reference_segments": [], "events": []},
        ]}
        _results, summary = evaluate(gold, predictions)
        self.assertEqual(summary["wer"]["verbatim"]["errors"], 0)
        self.assertEqual(summary["events"]["status"], "not_evaluated")
        self.assertEqual(summary["filled_pause_count"]["status"], "not_evaluated")

        predictions["clips"][1]["events"] = [{"event_id": "p", "start_ms": 200, "end_ms": 450, "time_status": "known", "label": "FILLED_PAUSE"}]
        with self.assertRaisesRegex(EvalInputError, "must not contain events"):
            load_inputs(gold, predictions)

    def test_incomplete_runs_are_not_exported(self):
        self.set_response("fx-clean", {"http_status": 500, "body": {}})
        outcome = self.run_fixture()
        with self.assertRaisesRegex(runner.RunnerError, "fx-clean has no successful result"):
            runner.write_sl08_export(outcome["run_dir"])


if __name__ == "__main__":
    unittest.main()
