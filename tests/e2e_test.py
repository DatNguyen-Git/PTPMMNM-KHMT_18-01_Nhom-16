#!/usr/bin/env python3
"""End-to-End automated tests covering all 4 Topic 10 defense demo scenarios + Case 5 AI Insights/Sort/Hybrid Search."""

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
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{file_path.name}"\r\n'
        f'Content-Type: application/octet-stream\r\n\r\n'.encode("utf-8") + file_path.read_bytes() + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    req = urllib.request.Request(
        url,
        data=b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "X-User-Role": "editor"},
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
    print("[PASS] Health checks (PHP + Python ASR/AI)")


def test_case1_demo_an_anh_edit_and_search() -> int:
    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {"title": "Demo Sinh viên An", "topic_id": "1", "recorded_at": "2026-04-15", "source_info": "Tự thu Nhóm 16", "consent_confirmed": "1"},
        "audio",
        SAMPLES / "demo_an_anh.wav",
    )
    assert st == 201 and res.get("ok"), f"Upload failed: {st} {res}"
    rec = res["data"]
    rec_id = rec["id"]
    assert rec["status"] == "done" and "Anh" in rec["raw_transcript"]

    fixed_text = rec["raw_transcript"].replace("tên là Anh", "tên là An")
    st_upd, upd = http_json(f"{PHP_BASE}/api.php?action=update_transcript&id={rec_id}", method="POST", payload={"edited_transcript": fixed_text})
    assert st_upd == 200 and upd.get("ok") and upd["data"]["transcript_edited_at"] is not None

    st_s, search = http_json(f"{PHP_BASE}/api.php?action=search&q=" + urllib.parse.quote("An"))
    assert st_s == 200 and search.get("ok")
    matched = [item for item in search["data"] if item["id"] == rec_id]
    assert matched and "<mark>An</mark>" in matched[0]["snippet_html"]
    print(f"[PASS] Case 1: Demo 'Anh' -> 'An' edit, re-index & highlighted search (recording #{rec_id})")
    return rec_id


def test_case2_invalid_audio_rejected() -> None:
    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {"title": "Fake WAV", "topic_id": "1", "recorded_at": "2026-04-15", "consent_confirmed": "1"},
        "audio",
        SAMPLES / "invalid_fake.wav",
    )
    assert st == 422 and res.get("ok") is False
    print("[PASS] Case 2: Invalid disguised WAV rejected via finfo_file() with HTTP 422")


def test_case3_idempotent_retry_no_duplicate() -> int:
    _, before = http_json(f"{PHP_BASE}/api.php?action=recordings")
    count_before = before["count"]

    st, res = http_multipart(
        f"{PHP_BASE}/api.php?action=upload",
        {"title": "Demo Retry Timeout", "topic_id": "1", "recorded_at": "2026-04-15", "source_info": "Common Voice Vi", "consent_confirmed": "1", "simulate_error": "timeout"},
        "audio",
        SAMPLES / "demo_common_voice_01.wav",
    )
    assert st == 201 and res.get("ok") and res["data"]["status"] == "error"
    rec_id = res["data"]["id"]

    st_r, retried = http_json(f"{PHP_BASE}/api.php?action=retry&id={rec_id}", method="POST")
    assert st_r == 200 and retried.get("ok") and retried["data"]["id"] == rec_id and retried["data"]["status"] == "done"

    _, after = http_json(f"{PHP_BASE}/api.php?action=recordings")
    assert after["count"] == count_before + 1
    print(f"[PASS] Case 3: Idempotent retry on ASR timeout updated #{rec_id} without duplicates")
    return rec_id


def test_case4_delete_sync_public_audio_and_embed_search(rec_id: int) -> None:
    with urllib.request.urlopen(f"{PHP_BASE}/audio.php?id={rec_id}", timeout=10) as resp:
        assert resp.status == 200
    st_d, deleted = http_json(f"{PHP_BASE}/api.php?action=delete&id={rec_id}", method="POST")
    assert st_d == 200 and deleted.get("ok")
    try:
        urllib.request.urlopen(f"{PHP_BASE}/audio.php?id={rec_id}", timeout=10)
        raise AssertionError("Expected 404 after delete")
    except urllib.error.HTTPError as e:
        assert e.code == 404
    _, search = http_json(f"{PHP_BASE}/api.php?action=search&q=")
    assert rec_id not in [item["id"] for item in search["data"]]
    print(f"[PASS] Case 4: Synchronous deletion removed #{rec_id} from disk (/audio.php 404) & embed search")


def test_case5_ai_summary_tags_sort_and_hybrid_search(rec_id: int) -> None:
    st_a, ai = http_json(f"{PHP_BASE}/api.php?action=analyze&id={rec_id}", method="POST")
    assert st_a == 200 and ai.get("ok"), f"AI analyze failed: {st_a} {ai}"
    rec = ai["data"]
    assert rec["ai_summary"] and len(rec["ai_tags"]) >= 1, f"Missing AI summary/tags: {rec}"

    # Filter by first AI tag + sort=title_asc
    first_tag = rec["ai_tags"][0]
    st_f, flt = http_json(f"{PHP_BASE}/api.php?action=search&sort=title_asc&tag=" + urllib.parse.quote(first_tag))
    assert st_f == 200 and rec_id in [x["id"] for x in flt["data"]]

    # Hybrid semantic search
    st_h, hyb = http_json(f"{PHP_BASE}/api.php?action=search&mode=hybrid&q=" + urllib.parse.quote("sinh viên máy tính"))
    assert st_h == 200 and rec_id in [x["id"] for x in hyb["data"]]
    print(f"[PASS] Case 5: AI Summary, Smart Tags ({rec['ai_tags'][:3]}), Sort & Hybrid Semantic Search")



def test_case6_multi_speaker_rename(rec_id: int) -> None:
    st, rec_res = http_json(f"{PHP_BASE}/api.php?action=recording&id={rec_id}")
    assert st == 200 and rec_res.get("ok")
    segs = rec_res["data"]["segments"]
    speakers = {s.get("speaker") for s in segs}
    assert "Người nói 1" in speakers and "Người nói 2" in speakers, f"Expected 2 speakers, got {segs}"

    st_r, renamed = http_json(
        f"{PHP_BASE}/api.php?action=rename_speaker&id={rec_id}",
        method="POST",
        payload={"old_speaker": "Người nói 2", "new_speaker": "Sinh viên An"},
    )
    assert st_r == 200 and renamed.get("ok")
    new_speakers = {s.get("speaker") for s in renamed["data"]["segments"]}
    assert "Sinh viên An" in new_speakers and "Người nói 2" not in new_speakers

    with urllib.request.urlopen(f"{PHP_BASE}/api.php?action=export&id={rec_id}&format=srt", timeout=10) as resp:
        srt = resp.read().decode("utf-8")
        assert "[Sinh viên An]" in srt, f"Missing renamed speaker in SRT: {srt}"
    print("[PASS] Case 6: Multi-speaker diarization, batch speaker rename & speaker-labeled SRT export")


def test_case7_translate_and_schedules(rec_id: int) -> None:
    # 1. AI Translation (VI -> EN)
    st_t, tr = http_json(f"{PHP_BASE}/api.php?action=translate&id={rec_id}", method="POST", payload={"target_lang": "en"})
    assert st_t == 200 and tr.get("ok") and tr["data"].get("translated_text"), f"Translate failed: {st_t} {tr}"

    # 2. Schedules CRUD
    st_s, sc = http_json(
        f"{PHP_BASE}/api.php?action=schedules",
        method="POST",
        payload={"title": "Họp Google Meet Nhóm 16", "platform": "Google Meet", "scheduled_at": "2026-12-20T09:00", "duration_min": 45},
    )
    assert st_s == 201 and sc.get("ok"), f"Schedule create failed: {st_s} {sc}"
    sid = sc["data"]["id"]
    st_l, lst = http_json(f"{PHP_BASE}/api.php?action=schedules")
    assert st_l == 200 and sid in [x["id"] for x in lst["data"]]
    http_json(f"{PHP_BASE}/api.php?action=schedule_delete&id={sid}", method="POST")
    print(f"[PASS] Case 7: AI Translation ({tr['data'].get('provider')}) & Meeting Schedules CRUD")


def test_case8_speech_enhance(rec_id: int) -> None:
    st_e, enh = http_json(f"{PHP_BASE}/api.php?action=enhance&id={rec_id}", method="POST")
    assert st_e == 200 and enh.get("ok"), f"Enhance failed: {st_e} {enh}"
    with urllib.request.urlopen(f"{PHP_BASE}/audio.php?id={rec_id}&enhanced=1", timeout=10) as resp:
        assert resp.status == 200 and len(resp.read()) > 100
    print(f"[PASS] Case 8: Speech Enhancement (FFmpeg highpass+afftdn+loudnorm) & enhanced audio stream (#{rec_id})")

def main() -> int:
    test_health()
    id1 = test_case1_demo_an_anh_edit_and_search()
    test_case2_invalid_audio_rejected()
    id3 = test_case3_idempotent_retry_no_duplicate()
    test_case5_ai_summary_tags_sort_and_hybrid_search(id1)
    test_case6_multi_speaker_rename(id1)
    test_case7_translate_and_schedules(id1)
    test_case8_speech_enhance(id1)
    test_case4_delete_sync_public_audio_and_embed_search(id3)
    http_json(f"{PHP_BASE}/api.php?action=delete&id={id1}", method="POST")
    print("\nALL 8 S2T v4.0 E2E TESTS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
