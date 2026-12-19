#!/usr/bin/env python3
"""End-to-End automated tests covering all 4 Topic 10 defense demo scenarios (PHP <-> Python ASR)."""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
PHP_BASE = os.environ.get("TEST_PHP_URL", "http://127.0.0.1:8000").rstrip("/")
ASR_BASE = os.environ.get("TEST_ASR_URL", "http://127.0.0.1:8001").rstrip("/")
SAMPLES = REPO_ROOT / "samples" / "audio"


def http_json(url: str, method: str = "GET", payload: dict | None = None, headers: dict | None = None) -> tuple[int, dict]:
    hdrs = {"X-User-Role": "editor"}
    if headers:
        hdrs.update(headers)
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"ok": False, "raw": raw}


def http_multipart(url: str, fields: dict[str, str], file_field: str, file_path: Path) -> tuple[int, dict]:
    boundary = f"----Nhom16Test{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
    file_bytes = file_path.read_bytes()
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{file_path.name}\"\r\n"
        f"Content-Type: application/octet-stream\r\n\r\n".encode("utf-8") + file_bytes + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "X-User-Role": "editor",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def test_health() -> None:
    st_asr, asr = http_json(f"{ASR_BASE}/health")
    assert st_asr == 200 and asr.get("status") == "ok", f"ASR health failed: {st_asr} {asr}"
    st_php, php = http_json(f"{PHP_BASE}/api.php?action=health")
    assert st_php == 200 and php.get("ok") is True, f"PHP health failed: {st_php} {php}"
    print("[PASS] Health checks (PHP + Python ASR)")


def test_case1_demo_an_anh_edit_and_search() -> int:
    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {
            "title": "Demo Sinh viên An",
            "topic_id": "1",
            "recorded_at": "2026-04-15",
            "source_info": "Tự thu Nhóm 16",
            "consent_confirmed": "1",
        },
        "audio",
        SAMPLES / "demo_an_anh.wav",
    )
    assert st == 201 and res.get("ok"), f"Upload failed: {st} {res}"
    rec = res["data"]
    rec_id = rec["id"]
    assert rec["status"] == "done", f"Expected status done, got {rec}"
    assert "Anh" in rec["raw_transcript"], f"Expected misrecognized 'Anh' in draft: {rec['raw_transcript']}"

    # Edit "Anh" -> "An"
    fixed_text = rec["raw_transcript"].replace("tên là Anh", "tên là An")
    st_upd, upd = http_json(
        f"{PHP_BASE}/api.php?action=update_transcript&id={rec_id}",
        method="POST",
        payload={"edited_transcript": fixed_text},
    )
    assert st_upd == 200 and upd.get("ok"), f"Update transcript failed: {st_upd} {upd}"
    assert upd["data"]["transcript_edited_at"] is not None, "transcript_edited_at must be set"

    # Search for "An" -> must return this recording with highlighted <mark>An</mark>
    st_s, search = http_json(f"{PHP_BASE}/api.php?action=search&q=" + urllib.parse.quote("An"))
    assert st_s == 200 and search.get("ok"), f"Search failed: {st_s} {search}"
    ids = [item["id"] for item in search["data"]]
    assert rec_id in ids, f"Edited recording #{rec_id} not found when searching 'An': {search}"
    matched = [item for item in search["data"] if item["id"] == rec_id][0]
    assert "<mark>An</mark>" in matched["snippet_html"], f"Missing highlight in snippet: {matched['snippet_html']}"
    print(f"[PASS] Case 1: Demo 'Anh' -> 'An' edit, re-index & highlighted search (recording #{rec_id})")
    return rec_id


def test_case2_invalid_audio_rejected() -> None:
    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {
            "title": "Fake WAV",
            "topic_id": "1",
            "recorded_at": "2026-04-15",
            "consent_confirmed": "1",
        },
        "audio",
        SAMPLES / "invalid_fake.wav",
    )
    assert st == 422 and res.get("ok") is False, f"Expected 422 invalid MIME rejection, got {st} {res}"
    print("[PASS] Case 2: Invalid disguised WAV rejected via finfo_file() with HTTP 422")


def test_case3_idempotent_retry_no_duplicate() -> int:
    _, before = http_json(f"{PHP_BASE}/api.php?action=recordings")
    count_before = before["count"]

    # Upload with simulated timeout
    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {
            "title": "Demo Retry Timeout",
            "topic_id": "1",
            "recorded_at": "2026-04-15",
            "source_info": "Common Voice Vi sample",
            "consent_confirmed": "1",
            "simulate_error": "timeout",
        },
        "audio",
        SAMPLES / "demo_common_voice_01.wav",
    )
    assert st == 201 and res.get("ok"), f"Timeout upload failed unexpectedly: {st} {res}"
    rec = res["data"]
    rec_id = rec["id"]
    assert rec["status"] == "error", f"Expected error status on timeout, got {rec}"

    # Retry on SAME recording.id
    st_r, retried = http_json(f"{PHP_BASE}/api.php?action=retry&id={rec_id}", method="POST")
    assert st_r == 200 and retried.get("ok"), f"Retry failed: {st_r} {retried}"
    assert retried["data"]["id"] == rec_id, "Retry must keep the exact same recording ID"
    assert retried["data"]["status"] == "done", f"Retry should succeed: {retried}"

    _, after = http_json(f"{PHP_BASE}/api.php?action=recordings")
    assert after["count"] == count_before + 1, f"Duplicate created! before={count_before}, after={after['count']}"
    print(f"[PASS] Case 3: Idempotent retry on ASR timeout updated #{rec_id} without duplicates")
    return rec_id


def test_case4_delete_sync_public_audio_and_embed_search(rec_id: int) -> None:
    # Confirm public audio is accessible before deletion
    with urllib.request.urlopen(f"{PHP_BASE}/audio.php?id={rec_id}", timeout=10) as resp:
        assert resp.status == 200, "Audio should be playable before deletion"

    # Delete recording
    st_d, deleted = http_json(f"{PHP_BASE}/api.php?action=delete&id={rec_id}", method="POST")
    assert st_d == 200 and deleted.get("ok"), f"Delete failed: {st_d} {deleted}"

    # Public audio must now return 404
    try:
        urllib.request.urlopen(f"{PHP_BASE}/audio.php?id={rec_id}", timeout=10)
        raise AssertionError("Audio should return 404 after deletion!")
    except urllib.error.HTTPError as e:
        assert e.code == 404, f"Expected 404 after delete, got {e.code}"

    # Public search (used by embed-demo) must no longer contain rec_id
    _, search = http_json(f"{PHP_BASE}/api.php?action=search&q=")
    ids = [item["id"] for item in search["data"]]
    assert rec_id not in ids, f"Deleted recording #{rec_id} still appears in search!"
    print(f"[PASS] Case 4: Synchronous deletion removed #{rec_id} from disk (/audio.php 404) & embed search")


def main() -> int:
    test_health()
    id1 = test_case1_demo_an_anh_edit_and_search()
    test_case2_invalid_audio_rejected()
    id3 = test_case3_idempotent_retry_no_duplicate()
    test_case4_delete_sync_public_audio_and_embed_search(id3)
    # Clean up id1 as well
    http_json(f"{PHP_BASE}/api.php?action=delete&id={id1}", method="POST")
    print("\nALL 4 TOPIC 10 E2E DEFENSE DEMO TESTS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
