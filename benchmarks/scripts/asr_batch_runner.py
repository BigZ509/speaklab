#!/usr/bin/env python3
"""SL-13 ASR batch runner: repeatable, bounded, privacy-safe transcription runs.

Offline by default. `--fixture v1` replays versioned synthetic responses with no
network and no cost. The `backend` adapter posts clips to a LOCAL SpeakLab backend
only, and live runs are locked behind explicit preflight checks (verified contract,
approved endpoint, processing rights, current pricing, budget). There is no way to
target the production API.

Output is transcript-only ASR results ({text, words}). It contains no filler
classification: the SL-08 export is marked `transcript_only` so event metrics are
never computed from empty event lists. Python standard library only.
"""
import argparse
import datetime as dt
import hashlib
import io
import ipaddress
import json
import math
import os
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave
from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal
from pathlib import Path

RUNNER_NAME = "speaklab-asr-batch-runner"
RUNNER_VERSION = "0.1.0"
CONFIG_SCHEMA_VERSION = 1
MANIFEST_SCHEMA_VERSION = 1

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RESULTS_ROOT = REPO_ROOT / "benchmarks" / "results"
FIXTURES_ROOT = REPO_ROOT / "benchmarks" / "fixtures" / "asr"

ALIAS_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")
LOOPBACK_HOSTS = {"localhost"}
# Exact HTTPS staging hosts approved for research runs. Empty until a dedicated,
# log-sanitised research backend exists (see #9, #32, #33).
APPROVED_STAGING_HOSTS = frozenset()
TRANSCRIBE_PATH = "/transcribe"
PRICING_MAX_AGE_DAYS = 90
MAX_RETRY_AFTER_SECONDS = 30
AUDIO_TYPES = {".wav": "audio/wav", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".webm": "audio/webm"}

# Attempt statuses: "success" and "empty" returned a usable transcript; "failed"
# did not; "uncertain" got no answer after sending, so it may have been billed.
FINISHED_STATUSES = ("success", "empty")

# Failure categories the runner can actually observe from the outside.
# billed: the provider may have charged for it; retryable: safe to retry automatically;
# stop_run: no further clip should be sent until someone fixes the cause.
FAILURES = {
    "invalid_input": {"billed": False, "retryable": False, "stop_run": False},
    "connect_error": {"billed": False, "retryable": True, "stop_run": False},  # refused / DNS: nothing was sent
    "connection_lost": {"billed": True, "retryable": False, "stop_run": False},  # dropped after sending
    "tls_error": {"billed": False, "retryable": False, "stop_run": True},
    "redirect_refused": {"billed": False, "retryable": False, "stop_run": True},
    "timeout": {"billed": True, "retryable": False, "stop_run": False},
    "client_error": {"billed": False, "retryable": False, "stop_run": False},
    "auth_error": {"billed": False, "retryable": False, "stop_run": True},
    "rate_limited": {"billed": False, "retryable": True, "stop_run": False},
    "backend_5xx": {"billed": True, "retryable": False, "stop_run": False},
    "contract_error": {"billed": True, "retryable": False, "stop_run": False},
}

# Only these fields ever reach the log; anything else is dropped.
LOG_FIELDS = ("run_id", "clip_alias", "attempt", "status", "category", "http_status", "latency_ms", "message")

# Config fields that change what a run produces. Limits, pricing, endpoint, timeouts and
# the rights record are operational and do not start a new run when they change.
IDENTITY_KEYS = ("condition", "adapter", "contract_version", "backend_revision", "model",
                 "model_version", "preprocessing", "prompt", "settings")


class RunnerError(Exception):
    """A refusal or configuration problem; the run does not start or stops safely."""


@dataclass(frozen=True)
class PreparedClip:
    """One clip ready to send: verified audio bytes and where its duration came from."""
    clip_alias: str
    data: bytes
    sha256: str
    duration_ms: int
    duration_source: str  # "synthetic", "wav-header" or "inventory"
    suffix: str
    synthetic: bool


@dataclass(frozen=True)
class Outcome:
    """What one attempt produced. `category` is a FAILURES key, or None when finished."""
    status: str
    result: dict | None = None
    category: str | None = None
    http_status: int | None = None
    retry_after: int | None = None
    latency_ms: int | None = None


def may_have_been_billed(category):
    """Finished attempts (no category) were billed; failures say whether they could have been."""
    return category is None or FAILURES[category]["billed"]


def is_retryable(category):
    return category is not None and FAILURES[category]["retryable"]


def stops_run(category):
    return category is not None and FAILURES[category]["stop_run"]


# --------------------------------------------------------------------- logging

def log(stream, event, **fields):
    """Writes one allowlisted line. Never transcript text, paths, filenames or secrets."""
    safe = {key: fields[key] for key in LOG_FIELDS if key in fields and fields[key] is not None}
    stream.write(json.dumps({"event": event, **safe}, sort_keys=True) + "\n")


# ----------------------------------------------------------------- utilities

def canonical_json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def write_json_atomic(path, value):
    """Writes via a sibling temp file and os.replace, with owner-only permissions."""
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(json.dumps(value, indent=2, sort_keys=True) + "\n")
    os.replace(tmp, path)


def append_jsonl(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    with os.fdopen(fd, "a", encoding="utf-8") as handle:
        handle.write(canonical_json(value) + "\n")
        handle.flush()
        os.fsync(handle.fileno())


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def synthetic_wav(duration_ms, tone_hz, sample_rate=8000):
    """Deterministic synthetic audio for fixtures: a quiet tone, no voice."""
    frames = round(sample_rate * duration_ms / 1000)
    samples = bytearray()
    for i in range(frames):
        value = int(2000 * math.sin(2 * math.pi * tone_hz * i / sample_rate))
        samples += value.to_bytes(2, "little", signed=True)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(bytes(samples))
    return buffer.getvalue()


def wav_duration_ms(data):
    try:
        with wave.open(io.BytesIO(data), "rb") as wav:
            return round(wav.getnframes() * 1000 / wav.getframerate())
    except (wave.Error, EOFError, ZeroDivisionError):
        return None


# ------------------------------------------------------------- configuration

def load_config(path):
    config = read_json(path)
    if not isinstance(config, dict) or config.get("schema_version") != CONFIG_SCHEMA_VERSION:
        raise RunnerError(f"config: schema_version must be {CONFIG_SCHEMA_VERSION}")
    for key in ("condition", "adapter", "contract_version", "model", "preprocessing", "settings", "limits"):
        if key not in config:
            raise RunnerError(f"config: missing {key}")
    if config["adapter"] not in ("fixture", "backend"):
        raise RunnerError("config: adapter must be fixture or backend (openai-direct arrives with #17)")
    if not isinstance(config["condition"], str) or not ALIAS_PATTERN.match(config["condition"].lower()):
        raise RunnerError("config: condition must be a short slug (letters, digits, hyphens)")
    limits = config["limits"]
    for key in ("max_clips", "max_total_seconds", "max_bytes", "max_retries", "concurrency"):
        value = limits.get(key)
        if not isinstance(value, int) or isinstance(value, bool) or value < 0:
            raise RunnerError(f"config: limits.{key} must be a non-negative integer")
    if limits["concurrency"] != 1:
        raise RunnerError("config: limits.concurrency must be 1")
    Decimal(str(limits.get("max_cost_usd", "0")))
    if config["adapter"] == "backend" and config.get("prompt") is not None:
        raise RunnerError("config: the backend does not accept a prompt; it would be recorded but never applied")
    return config


def load_manifest(path, adapter):
    manifest = read_json(path)
    if not isinstance(manifest, dict) or manifest.get("schema_version") != MANIFEST_SCHEMA_VERSION:
        raise RunnerError(f"manifest: schema_version must be {MANIFEST_SCHEMA_VERSION}")
    clips = manifest.get("clips")
    if not isinstance(clips, list) or not clips:
        raise RunnerError("manifest: clips must be a non-empty list")
    seen = set()
    for clip in clips:
        alias = clip.get("clip_alias") if isinstance(clip, dict) else None
        if not isinstance(alias, str) or not ALIAS_PATTERN.match(alias):
            raise RunnerError("manifest: each clip_alias must be lowercase letters, digits and hyphens")
        if alias in seen:
            raise RunnerError(f"manifest: duplicate clip_alias {alias}")
        seen.add(alias)
        if "synthetic_audio" in clip:
            continue
        if adapter == "fixture":
            raise RunnerError(f"manifest: fixture runs use synthetic_audio only ({alias})")
        if not isinstance(clip.get("path"), str) or not isinstance(clip.get("sha256"), str):
            raise RunnerError(f"manifest: {alias} needs path and sha256")
    return manifest


def prepare_clips(manifest, manifest_dir):
    """Reads audio, verifies hashes and measures duration. Unknown durations are refused.

    Returns (clips, problems); problems are (alias, reason) pairs and nothing is sent if any exist.
    """
    clips, problems = [], []
    for entry in manifest["clips"]:
        alias = entry["clip_alias"]
        if "synthetic_audio" in entry:
            spec = entry["synthetic_audio"]
            data = synthetic_wav(spec["duration_ms"], spec.get("tone_hz", 440))
            clips.append(PreparedClip(alias, data, sha256_bytes(data), spec["duration_ms"], "synthetic", ".wav", True))
            continue

        path = Path(entry["path"])
        path = path if path.is_absolute() else manifest_dir / path
        try:
            data = path.read_bytes()
        except OSError:
            problems.append((alias, "audio file not readable"))
            continue
        if sha256_bytes(data) != entry["sha256"].lower():
            problems.append((alias, "sha256 does not match the manifest"))
            continue

        suffix = path.suffix.lower()
        measured = wav_duration_ms(data) if suffix == ".wav" else None
        declared = entry.get("duration_ms")
        if measured is not None:
            if isinstance(declared, int) and abs(declared - measured) > 50:
                problems.append((alias, "declared duration does not match the WAV header"))
                continue
            duration, source = measured, "wav-header"
        elif isinstance(declared, int) and declared > 0 and entry.get("duration_source") == "inventory":
            duration, source = declared, "inventory"  # hash-matched inventory metadata
        else:
            problems.append((alias, "duration unknown; give a hash-matched inventory duration"))
            continue
        if suffix not in AUDIO_TYPES:
            problems.append((alias, f"unsupported audio type {suffix or '(none)'}"))
            continue
        clips.append(PreparedClip(alias, data, entry["sha256"].lower(), duration, source, suffix, False))
    return clips, problems


def clip_identity(clip):
    return {"clip_alias": clip.clip_alias, "sha256": clip.sha256, "duration_ms": clip.duration_ms}


def run_fingerprint(config, clips, adapter_version):
    """Identity of the experiment: same inputs -> same run directory; any change -> new run."""
    identity = {
        "runner": RUNNER_VERSION,
        "adapter_version": adapter_version,
        "config": {key: config.get(key) for key in IDENTITY_KEYS},
        "clips": sorted((clip_identity(c) for c in clips), key=lambda c: c["clip_alias"]),
    }
    return sha256_bytes(canonical_json(identity).encode())


# ------------------------------------------------------------------ cost

def estimate_cost(config, clips, prior_billable_attempts=0):
    """Nominal (one pass) and worst case (every retry billed, including upstream SDK retries)."""
    if config["adapter"] == "fixture":
        return {"nominal_usd": "0", "worst_case_usd": "0", "prior_exposure_usd": "0",
                "assumptions": "fixture: no provider calls"}
    pricing = config.get("pricing") or {}
    per_minute = Decimal(str(pricing["usd_per_minute"]))
    billed_seconds = sum(math.ceil(c.duration_ms / 1000) for c in clips)  # assumes per-second rounding up
    nominal = per_minute * Decimal(billed_seconds) / Decimal(60)
    upstream = int(config.get("upstream_retries_assumed", 2))
    attempts_per_clip = (1 + config["limits"]["max_retries"]) * (1 + upstream)

    # Attempts already made on earlier executions of this run (when resuming). Each one may
    # itself have been retried upstream, so it is costed like a clip's attempt. The average
    # clip cost is used because the attempt log records which clip, not its billed length.
    average_clip = nominal / len(clips) if clips else Decimal(0)
    prior = average_clip * prior_billable_attempts * (1 + upstream)

    quant = Decimal("0.000001")
    return {
        "nominal_usd": str(nominal.quantize(quant, ROUND_CEILING)),
        "worst_case_usd": str((nominal * attempts_per_clip).quantize(quant, ROUND_CEILING)),
        "prior_exposure_usd": str(prior.quantize(quant, ROUND_CEILING)),
        "assumptions": (
            f"{pricing.get('usd_per_minute')} USD/min as of {pricing.get('as_of')} ({pricing.get('source')}); "
            f"per-second rounding up; worst case = {attempts_per_clip} billed attempts per clip "
            f"({config['limits']['max_retries']} runner retries x {upstream} assumed upstream SDK retries)"
        ),
    }


def check_limits(config, clips, cost, cli_max_cost):
    """Hard limits always apply; the cost cap is the lower of the config cap and --max-cost-usd."""
    limits = config["limits"]
    total_seconds = sum(c.duration_ms for c in clips) / 1000
    total_bytes = sum(len(c.data) for c in clips)
    if len(clips) > limits["max_clips"]:
        raise RunnerError(f"limit: {len(clips)} clips exceeds max_clips {limits['max_clips']}")
    if total_seconds > limits["max_total_seconds"]:
        raise RunnerError(f"limit: {total_seconds:.1f} s of audio exceeds max_total_seconds "
                          f"{limits['max_total_seconds']}")
    if total_bytes > limits["max_bytes"]:
        raise RunnerError(f"limit: {total_bytes} bytes exceeds max_bytes {limits['max_bytes']}")
    if config["adapter"] == "fixture":
        return
    config_cap = Decimal(str(limits.get("max_cost_usd", "0")))
    cap = min(config_cap, Decimal(str(cli_max_cost))) if cli_max_cost is not None else config_cap
    exposure = Decimal(cost["worst_case_usd"]) + Decimal(cost["prior_exposure_usd"])
    if exposure > cap:
        raise RunnerError(f"cost: worst-case exposure {exposure} USD exceeds the cap {cap} USD")


# --------------------------------------------------------------- live gating

def validate_endpoint(url):
    """Loopback /transcribe only, or an exact approved HTTPS staging host. Never production."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.username or parsed.password:
        raise RunnerError("endpoint: credentials in the URL are not allowed")
    if parsed.path != TRANSCRIBE_PATH or parsed.query or parsed.fragment:
        raise RunnerError(f"endpoint: path must be exactly {TRANSCRIBE_PATH}")
    host = (parsed.hostname or "").lower()
    if host in APPROVED_STAGING_HOSTS and parsed.scheme == "https":
        return url
    try:
        loopback = ipaddress.ip_address(host).is_loopback
    except ValueError:
        loopback = host in LOOPBACK_HOSTS
    if not loopback or parsed.scheme not in ("http", "https"):
        raise RunnerError("endpoint: only a local backend (127.0.0.1, ::1 or localhost) is allowed")
    return url


def preflight_live(config, clips, args, today):
    """Lists every unmet prerequisite for sending audio, so they can all be fixed at once."""
    problems = []
    if not args.execute:
        problems.append("pass --execute to send audio to a backend (use --estimate-only to preview)")
    if args.max_cost_usd is None:
        problems.append("pass --max-cost-usd for live runs")
    contract = str(config.get("contract_version", ""))
    if not contract or contract.startswith("pending"):
        problems.append(f"contract_version {contract!r} is not verified (needs the versioned #9 contract)")
    try:
        validate_endpoint(str(config.get("endpoint", "")))
    except RunnerError as exc:
        problems.append(str(exc))
    pricing = config.get("pricing") or {}
    try:
        as_of = dt.date.fromisoformat(str(pricing.get("as_of")))
        Decimal(str(pricing["usd_per_minute"]))
        if (today - as_of).days > PRICING_MAX_AGE_DAYS or not pricing.get("source"):
            problems.append(f"pricing is older than {PRICING_MAX_AGE_DAYS} days or has no source; re-check it")
    except (KeyError, ValueError, ArithmeticError):
        problems.append("pricing needs usd_per_minute, as_of (YYYY-MM-DD) and source")
    if any(not c.synthetic for c in clips):
        rights = config.get("processing_rights") or {}
        if not all(rights.get(key) for key in ("confirmed_by", "confirmed_on", "scope")):
            problems.append("processing_rights (confirmed_by, confirmed_on, scope) must record approval "
                            "to send these recordings to a third-party transcription provider")
    if problems:
        raise RunnerError("live preflight failed:\n- " + "\n- ".join(problems))


# ------------------------------------------------------------------ adapters

def validate_transcript(body):
    """Same rules as the mobile client: text string; words with finite, ordered, non-negative times."""
    if not isinstance(body, dict) or not isinstance(body.get("text"), str) or not isinstance(body.get("words"), list):
        return None
    words = []
    for word in body["words"]:
        if not isinstance(word, dict) or not isinstance(word.get("word"), str):
            return None
        start, end = word.get("start"), word.get("end")
        if not (is_time(start) and is_time(end)) or end < start:
            return None
        words.append({"word": word["word"], "start": start, "end": end})
    return {"text": body["text"], "words": words}


def is_time(value):
    """A finite, non-negative number of seconds. Booleans are not numbers here."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0


def outcome_from_response(http_status, body_bytes, headers, latency_ms):
    def failed(category, retry_after=None):
        return Outcome("failed", category=category, http_status=http_status, retry_after=retry_after,
                       latency_ms=latency_ms)

    if http_status in (401, 403):
        return failed("auth_error")
    if http_status == 429:
        retry_after = headers.get("Retry-After") if headers else None
        return failed("rate_limited", int(retry_after) if retry_after and retry_after.isdigit() else None)
    if 300 <= http_status < 400:
        return failed("redirect_refused")
    if 400 <= http_status < 500:
        return failed("client_error")
    if http_status >= 500:
        return failed("backend_5xx")
    try:
        result = validate_transcript(json.loads(body_bytes.decode("utf-8")))
    except (UnicodeDecodeError, json.JSONDecodeError):
        result = None
    if result is None:
        return failed("contract_error")
    empty = not result["text"].strip() and not result["words"]
    return Outcome("empty" if empty else "success", result=result, http_status=http_status, latency_ms=latency_ms)


class FixtureAdapter:
    """Replays versioned synthetic responses; no network, no cost, fixed latency."""

    def __init__(self, fixture_dir):
        self.fixture_dir = Path(fixture_dir)
        self.version = f"fixture-{read_json(self.fixture_dir / 'fixture.json')['fixture_version']}"

    def transcribe(self, clip, timeout):
        spec = read_json(self.fixture_dir / "responses" / f"{clip.clip_alias}.json")
        if spec.get("simulate") == "timeout":
            return Outcome("uncertain", category="timeout", latency_ms=0)
        if spec.get("simulate") == "connect_error":
            return Outcome("failed", category="connect_error", latency_ms=0)
        body = json.dumps(spec.get("body")).encode("utf-8")
        return outcome_from_response(spec.get("http_status", 200), body, spec.get("headers", {}), 0)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # never follow redirects
        return None


class BackendAdapter:
    """POSTs one clip as multipart field `audio` to an approved local /transcribe endpoint."""

    version = "backend-multipart-v1"

    def __init__(self, endpoint):
        self.endpoint = validate_endpoint(endpoint)
        # No proxies (they could forward audio elsewhere) and no redirects.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())

    def transcribe(self, clip, timeout):
        request = self._multipart_request(clip)
        started = time.monotonic()

        def elapsed_ms():
            return round((time.monotonic() - started) * 1000)

        try:
            with self.opener.open(request, timeout=timeout) as response:
                return outcome_from_response(response.status, response.read(), response.headers, elapsed_ms())
        except urllib.error.HTTPError as exc:
            with exc:  # close the error response
                return outcome_from_response(exc.code, exc.read() if exc.fp else b"", exc.headers, elapsed_ms())
        except urllib.error.URLError as exc:
            return self._network_failure(exc.reason, elapsed_ms())
        except (ConnectionResetError, BrokenPipeError, socket.timeout, TimeoutError) as exc:
            return self._network_failure(exc, elapsed_ms())

    @staticmethod
    def _network_failure(reason, latency_ms):
        """A failure with no HTTP response. Only refused/DNS errors prove nothing was sent."""
        if isinstance(reason, ssl.SSLError):
            return Outcome("failed", category="tls_error", latency_ms=latency_ms)
        if isinstance(reason, (socket.timeout, TimeoutError)):
            return Outcome("uncertain", category="timeout", latency_ms=latency_ms)
        if isinstance(reason, (ConnectionRefusedError, socket.gaierror)):
            return Outcome("failed", category="connect_error", latency_ms=latency_ms)
        return Outcome("uncertain", category="connection_lost", latency_ms=latency_ms)

    def _multipart_request(self, clip):
        boundary = f"speaklab-{uuid.uuid4().hex}"
        filename = f"{clip.clip_alias}{clip.suffix}"  # the alias, never the original file name
        body = b"".join([
            f"--{boundary}\r\n".encode(),
            f'Content-Disposition: form-data; name="audio"; filename="{filename}"\r\n'.encode(),
            f"Content-Type: {AUDIO_TYPES[clip.suffix]}\r\n\r\n".encode(),
            clip.data,
            f"\r\n--{boundary}--\r\n".encode(),
        ])
        return urllib.request.Request(
            self.endpoint, data=body, method="POST",
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )


# --------------------------------------------------------- run folder & state

class RunLock:
    def __init__(self, run_dir):
        self.path = run_dir / "run.lock"

    def __enter__(self):
        try:
            fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            raise RunnerError("another run holds run.lock; if none is running, delete the lock file") from None
        os.close(fd)
        return self

    def __exit__(self, *exc):
        self.path.unlink(missing_ok=True)


def run_dir_for(results_root, run_id):
    return Path(results_root) / f"{run_id}-local"


def create_run_dir(results_root, run_id):
    """Creates <results>/<run-id>-local (owner-only). Symlinks and paths elsewhere are refused."""
    run_dir = run_dir_for(results_root, run_id)
    if run_dir.is_symlink() or (run_dir.exists() and not run_dir.is_dir()):
        raise RunnerError("results: the run directory must be a real directory, not a symlink")
    run_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    (run_dir / "clips").mkdir(mode=0o700, exist_ok=True)
    if run_dir.resolve().parent != Path(results_root).resolve():
        raise RunnerError("results: run directory must be <results>/<run-id>-local")
    return run_dir


def attempt_history(run_dir):
    """Per clip alias: dispatched attempts, possibly-billed attempts, and attempts with no outcome."""
    history = {}
    path = run_dir / "attempts.jsonl"
    if not path.exists():
        return history
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            entry = json.loads(line)
            item = history.setdefault(entry["clip_alias"], {"dispatched": 0, "billable": 0, "open": set()})
            key = (entry["execution_id"], entry["attempt"])
            if entry["event"] == "dispatch":
                item["dispatched"] += 1
                item["open"].add(key)
            elif entry["event"] == "outcome":
                item["open"].discard(key)
                if may_have_been_billed(entry.get("category")):
                    item["billable"] += 1
    for item in history.values():
        item["billable"] += len(item["open"])  # sent but interrupted: assume billed
    return history


def billable_attempts(history):
    return sum(item["billable"] for item in history.values())


def clip_state(run_dir, alias):
    path = run_dir / "clips" / f"{alias}.json"
    return read_json(path) if path.exists() else None


def is_valid_success(state, fingerprint):
    return (
        isinstance(state, dict)
        and state.get("fingerprint") == fingerprint
        and state.get("status") in FINISHED_STATUSES
        and validate_transcript(state.get("result")) is not None
    )


def write_clip_state(run_dir, clip, fingerprint, outcome, attempts):
    write_json_atomic(run_dir / "clips" / f"{clip.clip_alias}.json", {
        "clip_alias": clip.clip_alias,
        "fingerprint": fingerprint,
        "status": outcome.status,
        "result": outcome.result,
        "failure": None if outcome.result else {"category": outcome.category, "http_status": outcome.http_status},
        "attempts": attempts,
        "latency_ms": outcome.latency_ms,
        "duration_ms": clip.duration_ms,
    })


# ------------------------------------------------------------------- the run

@dataclass(frozen=True)
class Execution:
    """Settings shared by every attempt in one execution of a run."""
    execution_id: str
    run_id: str
    max_retries: int
    timeout: float
    stream: object
    sleep: object


def skip_reason(alias, state, clip_history, args, fingerprint):
    """Why a clip should not be sent on this execution, or None to send it.

    Raises if an earlier attempt was sent but never got an outcome: it may have been
    billed, so resubmitting needs --retry-uncertain.
    """
    if is_valid_success(state, fingerprint):
        return "already complete"
    if clip_history["open"] and not args.retry_uncertain:
        raise RunnerError(f"{alias}: a previous attempt has no recorded outcome and may have been billed; "
                          "rerun with --retry-uncertain to resubmit it")
    status = state.get("status") if state else None
    if status == "uncertain" and not args.retry_uncertain:
        return "needs --retry-uncertain"
    if status == "failed" and not args.retry_failed:
        return "needs --retry-failed"
    return None


def submit_with_retries(adapter, clip, run_dir, execution, first_attempt):
    """Sends one clip, retrying only failures that are safe to retry.

    Each attempt is written to attempts.jsonl before it is sent, so an interruption is
    visible on resume. Returns (final outcome, number of the last attempt).
    """
    attempts_log = run_dir / "attempts.jsonl"
    attempt = first_attempt
    retries_left = execution.max_retries
    while True:
        record = {"clip_alias": clip.clip_alias, "attempt": attempt, "execution_id": execution.execution_id}
        append_jsonl(attempts_log, {"event": "dispatch", **record})
        outcome = adapter.transcribe(clip, execution.timeout)
        append_jsonl(attempts_log, {
            "event": "outcome", **record, "status": outcome.status, "category": outcome.category,
            "http_status": outcome.http_status, "latency_ms": outcome.latency_ms,
        })
        log(execution.stream, "attempt", run_id=execution.run_id, clip_alias=clip.clip_alias, attempt=attempt,
            status=outcome.status, category=outcome.category, http_status=outcome.http_status,
            latency_ms=outcome.latency_ms)

        if outcome.status in FINISHED_STATUSES or not is_retryable(outcome.category) or retries_left == 0:
            return outcome, attempt
        retries_left -= 1
        attempt += 1
        execution.sleep(min(outcome.retry_after or 1, MAX_RETRY_AFTER_SECONDS))


def execute(config, clips, adapter, run_dir, run_id, fingerprint, args, stream, sleep=time.sleep):
    """Sends every clip that still needs it, one at a time, and records each result."""
    execution = Execution(
        execution_id=f"{dt.datetime.now(dt.timezone.utc):%Y%m%dT%H%M%SZ}-{uuid.uuid4().hex[:8]}",
        run_id=run_id,
        max_retries=config["limits"]["max_retries"],
        timeout=float(config.get("timeout_seconds", 120)),
        stream=stream,
        sleep=sleep,
    )
    history = attempt_history(run_dir)

    for clip in sorted(clips, key=lambda c: c.clip_alias):
        state = clip_state(run_dir, clip.clip_alias)
        clip_history = history.get(clip.clip_alias, {"dispatched": 0, "open": set()})
        reason = skip_reason(clip.clip_alias, state, clip_history, args, fingerprint)
        if reason:
            log(stream, "skip", run_id=run_id, clip_alias=clip.clip_alias,
                status=state["status"] if state else None, message=reason)
            continue

        outcome, last_attempt = submit_with_retries(adapter, clip, run_dir, execution, clip_history["dispatched"] + 1)
        write_clip_state(run_dir, clip, fingerprint, outcome, last_attempt)
        if stops_run(outcome.category):
            raise RunnerError(f"stopping the run: {outcome.category} needs fixing before any more requests")


def summarize(run_dir, clips, record, cost):
    """Rebuilt from the per-clip files each time, so it is always consistent with them."""
    states = {c.clip_alias: clip_state(run_dir, c.clip_alias) for c in clips}
    statuses, categories = {}, {}
    for state in states.values():
        status = state["status"] if state else "not_run"
        statuses[status] = statuses.get(status, 0) + 1
        failure = state.get("failure") if state else None
        if failure and failure.get("category"):
            categories[failure["category"]] = categories.get(failure["category"], 0) + 1
    latencies = sorted(s["latency_ms"] for s in states.values() if s and s["status"] in FINISHED_STATUSES)

    def percentile(p):
        return latencies[min(len(latencies) - 1, math.ceil(p * len(latencies)) - 1)] if latencies else None

    history = attempt_history(run_dir)
    return {
        "run_id": record["run_id"],
        "fingerprint": record["fingerprint"],
        "transcript_only": True,
        "note": "ASR transcripts and word timings only; no filler classification was run.",
        "coverage": {"clips": len(clips), **dict(sorted(statuses.items()))},
        "complete": all(s and s["status"] in FINISHED_STATUSES for s in states.values()),
        "failure_categories": dict(sorted(categories.items())),
        "attempts": {
            "dispatched": sum(item["dispatched"] for item in history.values()),
            # Fixture runs never reach a provider.
            "possibly_billed": 0 if record["adapter"] == "fixture" else billable_attempts(history),
            "max_retries": record["limits"]["max_retries"],
        },
        "latency_ms": {"p50": percentile(0.5), "p95": percentile(0.95), "measured_clips": len(latencies)},
        "cost_estimate": cost,
    }


def resolve_inputs(args):
    """Returns (config path, config, prepared clips) from --fixture or --config/--manifest."""
    if args.fixture:
        fixture_dir = FIXTURES_ROOT / args.fixture
        config_path, manifest_path = fixture_dir / "config.json", fixture_dir / "manifest.json"
    elif args.config and args.manifest:
        config_path, manifest_path = Path(args.config), Path(args.manifest)
    else:
        raise RunnerError("give --fixture, or both --config and --manifest")
    config = load_config(config_path)
    manifest = load_manifest(manifest_path, config["adapter"])
    clips, problems = prepare_clips(manifest, manifest_path.parent)
    if problems:
        raise RunnerError("invalid input (nothing was sent):\n- " + "\n- ".join(f"{a}: {p}" for a, p in problems))
    return config_path, config, clips


def choose_adapter(config, config_path, clips, args, today):
    """The adapter to send with, or None for an estimate-only backend run (nothing is sent)."""
    if config["adapter"] == "fixture":
        return FixtureAdapter(config_path.parent)
    if args.estimate_only:
        return None
    preflight_live(config, clips, args, today)
    return BackendAdapter(config["endpoint"])


def build_run_record(config, clips, run_id, fingerprint, adapter_version):
    """Immutable provenance for run.json: what was asked for, with what, on which audio."""
    return {
        "runner": {"name": RUNNER_NAME, "version": RUNNER_VERSION},
        "run_id": run_id,
        "fingerprint": fingerprint,
        "adapter_version": adapter_version,
        "condition": config["condition"],
        "adapter": config["adapter"],
        "contract_version": config["contract_version"],
        "backend_revision": config.get("backend_revision"),
        "model": config["model"],
        "model_version": config.get("model_version"),
        "preprocessing": config["preprocessing"],
        "prompt_sha256": sha256_bytes(config["prompt"].encode()) if config.get("prompt") else None,
        "settings": config["settings"],
        "limits": config["limits"],
        "clips": sorted(({**clip_identity(c), "duration_source": c.duration_source} for c in clips),
                        key=lambda c: c["clip_alias"]),
    }


def run(args, stream=sys.stderr, sleep=time.sleep, today=None):
    """Validate inputs -> choose adapter -> identify the run -> check cost -> execute -> summarize."""
    today = today or dt.date.today()
    config_path, config, clips = resolve_inputs(args)
    adapter = choose_adapter(config, config_path, clips, args, today)
    adapter_version = adapter.version if adapter else BackendAdapter.version

    fingerprint = run_fingerprint(config, clips, adapter_version)
    run_id = f"{config['condition'].lower()}-{fingerprint[:12]}"
    cost = estimate_cost(config, clips, billable_attempts(attempt_history(run_dir_for(args.results_root, run_id))))
    check_limits(config, clips, cost, args.max_cost_usd)
    log(stream, "plan", run_id=run_id,
        message=f"{len(clips)} clips; cost nominal {cost['nominal_usd']} USD, worst case {cost['worst_case_usd']} USD")
    if args.estimate_only:
        return {"run_id": run_id, "run_dir": str(run_dir_for(args.results_root, run_id)), "cost_estimate": cost}

    run_dir = create_run_dir(args.results_root, run_id)
    record = build_run_record(config, clips, run_id, fingerprint, adapter_version)
    run_path = run_dir / "run.json"
    with RunLock(run_dir):
        if run_path.exists() and read_json(run_path).get("fingerprint") != fingerprint:
            raise RunnerError("results: run.json does not match these inputs; refusing to resume")
        write_json_atomic(run_path, record)
        try:
            execute(config, clips, adapter, run_dir, run_id, fingerprint, args, stream, sleep)
        finally:
            summary = summarize(run_dir, clips, record, cost)
            write_json_atomic(run_dir / "summary.json", summary)
    log(stream, "done", run_id=run_id, status="complete" if summary["complete"] else "incomplete")
    return {"run_id": run_id, "run_dir": str(run_dir), "summary": summary}


# --------------------------------------------------------------- SL-08 export

def export_sl08(run_dir):
    """Transcript-only SL-08 predictions. Refuses incomplete runs rather than inventing transcripts."""
    run_dir = Path(run_dir)
    record = read_json(run_dir / "run.json")
    predictions = []
    for clip in record["clips"]:
        state = clip_state(run_dir, clip["clip_alias"])
        if not is_valid_success(state, record["fingerprint"]):
            raise RunnerError(f"export: {clip['clip_alias']} has no successful result; finish the run first")
        predictions.append(
            {"clip_alias": clip["clip_alias"], "hypothesis_transcript": state["result"]["text"], "events": []})
    return {
        "system": f"{record['condition']}:{record['run_id']}",
        "transcript_only": True,
        "note": "ASR output only. Event metrics are not evaluated; a versioned filler classifier is required.",
        "clips": predictions,
    }


def write_sl08_export(run_dir):
    """Exports contain transcripts, so they stay inside the run's git-ignored folder."""
    run_dir = Path(run_dir)
    if run_dir.is_symlink() or not run_dir.name.endswith("-local"):
        raise RunnerError("export: run directory must be a <run-id>-local folder")
    path = run_dir / "sl08-predictions.json"
    write_json_atomic(path, export_sl08(run_dir))
    return path


# ----------------------------------------------------------------------- CLI

def build_parser():
    parser = argparse.ArgumentParser(description="SL-13 ASR batch runner (offline by default)")
    sub = parser.add_subparsers(dest="command")

    run_parser = sub.add_parser("run", help="run or resume a batch")
    source = run_parser.add_argument_group("inputs")
    source.add_argument("--fixture", help="built-in synthetic fixture version, e.g. v1 (no network, no cost)")
    source.add_argument("--config", help="run configuration JSON")
    source.add_argument("--manifest", help="private clip manifest JSON (aliases, paths, hashes, durations)")
    run_parser.add_argument("--results-root", default=str(DEFAULT_RESULTS_ROOT))
    run_parser.add_argument("--estimate-only", action="store_true",
                            help="validate inputs and print the cost; send and write nothing")
    run_parser.add_argument("--execute", action="store_true", help="required to send audio to a backend")
    run_parser.add_argument("--max-cost-usd", type=Decimal, help="required for live runs; cannot exceed the config cap")
    run_parser.add_argument("--retry-failed", action="store_true", help="resubmit clips whose last attempt failed")
    run_parser.add_argument("--retry-uncertain", action="store_true",
                            help="resubmit clips whose last attempt timed out or was interrupted (may be billed twice)")

    export_parser = sub.add_parser(
        "export-sl08", help="write transcript-only SL-08 predictions into a finished run's folder")
    export_parser.add_argument("--run-dir", required=True)
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "run":
            outcome = run(args)
            print(json.dumps({key: value for key, value in outcome.items() if key != "summary"}, indent=2))
            return 0 if args.estimate_only or outcome["summary"]["complete"] else 2
        if args.command == "export-sl08":
            path = write_sl08_export(args.run_dir)
            print(f"Wrote transcript-only predictions to {path.name} in the run folder")
            return 0
        parser.print_help()
        return 1
    except RunnerError as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
