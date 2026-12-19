"""FastAPI ASR service for De tai 10 (Kho Ghi Am Co Chep Loi Va Tra Cuu)."""

from __future__ import annotations

import importlib.util
import io
import os
import tempfile
import time
import wave
from functools import lru_cache
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse

ASR_ENGINE_ENV = os.getenv("ASR_ENGINE", "auto").strip().lower() or "auto"
ASR_MODEL = os.getenv("ASR_MODEL", "tiny").strip() or "tiny"
MAX_AUDIO_DURATION_SEC = float(os.getenv("MAX_AUDIO_DURATION_SEC", "120"))

app = FastAPI(
    title="Nhom 16 Vietnamese ASR Service",
    version="1.0.0",
    description="CPU-friendly ASR microservice supporting faster-whisper (int8) and deterministic mock fixtures.",
)


def _has_faster_whisper() -> bool:
    return importlib.util.find_spec("faster_whisper") is not None


def _resolve_engine() -> str:
    if ASR_ENGINE_ENV == "mock":
        return "mock"
    if ASR_ENGINE_ENV == "faster-whisper":
        return "faster-whisper"
    return "faster-whisper" if _has_faster_whisper() else "mock"


@lru_cache(maxsize=2)
def _load_whisper_model(model_name: str) -> Any:
    from faster_whisper import WhisperModel

    return WhisperModel(model_name, device="cpu", compute_type="int8")


def _validate_audio_and_duration(payload: bytes, filename: str) -> float:
    """Validate non-empty audio header; return duration in seconds (0.0 if unknown non-WAV container)."""
    if not payload:
        raise HTTPException(status_code=400, detail="Empty audio file")

    is_riff = payload.startswith(b"RIFF")
    if is_riff or filename.lower().endswith(".wav"):
        if not (len(payload) >= 12 and payload[:4] == b"RIFF" and payload[8:12] == b"WAVE"):
            raise HTTPException(status_code=400, detail="Invalid WAV header")
        try:
            with wave.open(io.BytesIO(payload), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate <= 0 or frames <= 0:
                    raise HTTPException(status_code=400, detail="Invalid WAV audio stream")
                duration = frames / float(rate)
        except HTTPException:
            raise
        except (wave.Error, EOFError) as exc:
            raise HTTPException(status_code=400, detail=f"Corrupted WAV file: {exc}") from exc

        if duration > MAX_AUDIO_DURATION_SEC:
            raise HTTPException(
                status_code=400,
                detail=f"Audio duration {duration:.2f}s exceeds limit {MAX_AUDIO_DURATION_SEC:.0f}s",
            )
        return round(duration, 3)

    is_mp3 = payload.startswith(b"ID3") or (len(payload) >= 2 and payload[0] == 0xFF and (payload[1] & 0xE0) == 0xE0)
    is_ogg = payload.startswith(b"OggS")
    is_flac = payload.startswith(b"fLaC")
    is_mp4 = len(payload) >= 12 and payload[4:8] == b"ftyp"
    is_webm = payload.startswith(b"\x1a\x45\xdf\xa3")

    if not (is_mp3 or is_ogg or is_flac or is_mp4 or is_webm):
        raise HTTPException(status_code=400, detail="Unsupported or invalid audio file format")
    return 0.0


def _split_two_segments(first: str, second: str, duration_sec: float) -> list[dict[str, Any]]:
    dur = duration_sec if duration_sec > 0 else 2.0
    mid = round(dur / 2.0, 2)
    return [
        {"id": 0, "start": 0.0, "end": mid, "text": first},
        {"id": 1, "start": mid, "end": round(dur, 2), "text": second},
    ]


def mock_transcribe(filename: str, duration_sec: float) -> tuple[str, list[dict[str, Any]]]:
    """Deterministic Vietnamese transcripts for offline tests and Topic 10 defense fixtures."""
    name = Path(filename or "audio.wav").name.lower()

    if "demo_an" in name or "an_anh" in name:
        p1 = "Xin chào, tôi tên là Anh,"
        p2 = "sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở."
        return f"{p1} {p2}", _split_two_segments(p1, p2, duration_sec)

    if "demo_cv" in name or "common_voice" in name:
        p1 = "Hệ thống lưu trữ và tra cứu bản ghi âm tiếng Việt"
        p2 = "hoạt động ổn định trên Linux."
        return f"{p1} {p2}", _split_two_segments(p1, p2, duration_sec)

    if "demo_terms" in name or "postgres" in name:
        p1 = "Cơ sở dữ liệu PostgreSQL hỗ trợ tìm kiếm toàn văn tiếng Việt"
        p2 = "kết hợp với Faster-Whisper."
        return f"{p1} {p2}", _split_two_segments(p1, p2, duration_sec)

    stem = Path(name).stem.replace("_", " ").strip() or "mẫu thử"
    p1 = f"Bản ghi âm kiểm thử {stem}"
    p2 = "được xử lý thành công bằng dịch vụ nhận dạng tiếng nói tiếng Việt."
    return f"{p1} {p2}", _split_two_segments(p1, p2, duration_sec)


def _run_faster_whisper(payload: bytes, suffix: str, language: str) -> tuple[str, list[dict[str, Any]], float]:
    if not _has_faster_whisper():
        raise HTTPException(
            status_code=503,
            detail="faster-whisper is not installed; install requirements-whisper.txt or set ASR_ENGINE=mock",
        )

    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix or ".wav", delete=False) as tmp:
            tmp.write(payload)
            tmp_path = tmp.name

        model = _load_whisper_model(ASR_MODEL)
        raw_segments, info = model.transcribe(tmp_path, language=language, vad_filter=True)
        segments: list[dict[str, Any]] = []
        texts: list[str] = []
        for idx, seg in enumerate(raw_segments):
            clean = seg.text.strip()
            if clean:
                texts.append(clean)
            segments.append(
                {
                    "id": idx,
                    "start": round(float(seg.start), 2),
                    "end": round(float(seg.end), 2),
                    "text": clean,
                }
            )
        full_text = " ".join(texts).strip()
        duration = round(float(getattr(info, "duration", 0.0) or 0.0), 3)
        return full_text, segments, duration
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "engine": _resolve_engine(),
        "model": ASR_MODEL,
        "device": "cpu",
    }


@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    recording_id: str | None = Form(None),
    language: str = Form("vi"),
    simulate_error: str | None = Form(None),
) -> JSONResponse:
    if simulate_error == "timeout":
        return JSONResponse(status_code=504, content={"detail": "ASR service timeout simulated"})
    if simulate_error == "fail":
        return JSONResponse(status_code=500, content={"detail": "ASR transcription failed simulated"})

    started = time.perf_counter()
    filename = file.filename or "audio.wav"
    payload = await file.read()
    duration_sec = _validate_audio_and_duration(payload, filename)

    resolved = _resolve_engine()
    is_demo_fixture = Path(filename).name.lower().startswith("demo_")
    use_real = (ASR_ENGINE_ENV == "faster-whisper") or (
        resolved == "faster-whisper" and not is_demo_fixture
    )

    if use_real:
        ext = Path(filename).suffix.lower() or ".wav"
        text, segments, detected_duration = _run_faster_whisper(payload, ext, language)
        if detected_duration > 0:
            duration_sec = detected_duration
        used_engine = "faster-whisper"
    else:
        text, segments = mock_transcribe(filename, duration_sec)
        used_engine = "mock"

    latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return JSONResponse(
        status_code=200,
        content={
            "recording_id": recording_id,
            "language": language,
            "engine": used_engine,
            "model": ASR_MODEL,
            "text": text,
            "segments": segments,
            "duration_sec": duration_sec,
            "latency_ms": latency_ms,
        },
    )
