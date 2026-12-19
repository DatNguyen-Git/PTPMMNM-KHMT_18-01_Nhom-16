"""FastAPI Python ASR & Free-API AI Microservice for Topic 10 (Nhom 16)."""

from __future__ import annotations

import os
import tempfile
import time
import wave
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.ai_providers import (
    analyze_transcript,
    assign_offline_speakers,
    mvsep_denoise_if_configured,
    semantic_rank,
    transcribe_gemini_audio,
    transcribe_groq_whisper,
)

app = FastAPI(
    title="Nhom 16 Vietnamese ASR & AI Service",
    version="1.1.0",
    description="HTTP/JSON ASR (faster-whisper int8 CPU / Groq / Gemini / Mock) + MVSEP Denoise + AI Summary/Tags/Semantic Search",
)

_WHISPER_MODEL: Any = None


def _active_engine() -> str:
    env_engine = os.environ.get("ASR_ENGINE", "auto").strip().lower()
    if env_engine in ("mock", "faster-whisper", "groq", "gemini"):
        return env_engine
    if os.environ.get("GROQ_API_KEY", "").strip():
        return "groq"
    if os.environ.get("GEMINI_API_KEY", "").strip():
        return "gemini"
    try:
        import faster_whisper  # noqa: F401
        return "faster-whisper"
    except ImportError:
        return "mock"


def _get_whisper_model():
    global _WHISPER_MODEL
    if _WHISPER_MODEL is None:
        from faster_whisper import WhisperModel
        model_name = os.environ.get("ASR_MODEL", "tiny").strip()
        _WHISPER_MODEL = WhisperModel(model_name, device="cpu", compute_type="int8")
    return _WHISPER_MODEL


def _wav_duration(path: Path) -> float:
    try:
        with wave.open(str(path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            return round(frames / float(rate), 2) if rate > 0 else 0.0
    except Exception:
        return 0.0


def _mock_transcribe(filename: str, duration: float) -> dict:
    name = filename.lower()
    dur = duration if duration > 0 else 2.2
    if "demo_an" in name or "an_anh" in name:
        text = "Xin chào, tôi tên là Anh, sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở."
        segs = [
            {"start": 0.0, "end": round(dur * 0.45, 2), "speaker": "Người nói 1", "text": "Xin chào, tôi tên là Anh,"},
            {"start": round(dur * 0.45, 2), "end": dur, "speaker": "Người nói 2", "text": "sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở."},
        ]
    elif "common_voice" in name or "demo_cv" in name:
        text = "Hệ thống lưu trữ và tra cứu bản ghi âm tiếng Việt hoạt động ổn định trên Linux."
        segs = [{"start": 0.0, "end": dur, "speaker": "Người nói 1", "text": text}]
    elif "terms" in name or "postgres" in name:
        text = "Nhóm 16 sử dụng FastAPI, PostgreSQL và faster-whisper để chép lời và lập chỉ mục tìm kiếm."
        segs = [{"start": 0.0, "end": dur, "speaker": "Người nói 1", "text": text}]
    else:
        text = f"Bản ghi âm tiếng Việt ({filename}) đã được nhận dạng thành công và sẵn sàng hiệu đính."
        segs = [{"start": 0.0, "end": dur, "speaker": "Người nói 1", "text": text}]
    return {"text": text, "segments": segs, "duration_sec": dur, "model": "mock-deterministic-vi"}


class AnalyzeRequest(BaseModel):
    text: str
    topics: list[str] = []


class SemanticSearchRequest(BaseModel):
    query: str
    documents: list[dict[str, Any]] = []


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "version": "1.1.0",
        "engine": _active_engine(),
        "model": os.environ.get("ASR_MODEL", "tiny"),
        "device": "cpu",
        "free_apis": {
            "gemini": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
            "groq": bool(os.environ.get("GROQ_API_KEY", "").strip()),
            "mvsep": bool(os.environ.get("MVSEP_API_KEY", "").strip()),
            "ollama": bool(os.environ.get("OLLAMA_URL", "").strip()),
        },
    }


@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    recording_id: str | None = Form(None),
    language: str = Form("vi"),
    simulate_error: str | None = Form(None),
    denoise: str | None = Form(None),
) -> dict:
    if simulate_error == "timeout":
        raise HTTPException(status_code=504, detail="ASR service timeout simulated")
    if simulate_error == "fail":
        raise HTTPException(status_code=500, detail="ASR transcription failed simulated")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio upload")

    t0 = time.perf_counter()
    orig_name = file.filename or "audio.wav"
    suffix = Path(orig_name).suffix or ".wav"

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw)
        tmp_path = Path(tmp.name)

    denoised_path = tmp_path
    denoise_applied = False
    denoise_note = "not requested"
    try:
        if str(denoise or "").lower() in ("1", "true", "on", "yes"):
            denoised_path, denoise_applied, denoise_note = mvsep_denoise_if_configured(tmp_path)

        dur = _wav_duration(denoised_path)
        engine = _active_engine()
        is_demo_fixture = orig_name.lower().startswith("demo_")

        result: dict | None = None
        if is_demo_fixture or engine == "mock":
            result = _mock_transcribe(orig_name, dur)
        elif engine == "groq":
            result = transcribe_groq_whisper(denoised_path, language)
        elif engine == "gemini":
            result = transcribe_gemini_audio(denoised_path, language)
        elif engine == "faster-whisper":
            model = _get_whisper_model()
            segments_iter, info = model.transcribe(str(denoised_path), language=language, vad_filter=True)
            segs = []
            parts = []
            for s in segments_iter:
                txt = s.text.strip()
                if txt:
                    segs.append({"start": round(float(s.start), 2), "end": round(float(s.end), 2), "text": txt})
                    parts.append(txt)
            result = {
                "text": " ".join(parts).strip(),
                "segments": segs,
                "duration_sec": round(float(getattr(info, "duration", dur) or dur), 2),
                "model": f"faster-whisper/{os.environ.get('ASR_MODEL', 'tiny')}-int8",
            }

        if result is None:
            result = _mock_transcribe(orig_name, dur)

        latency_ms = int((time.perf_counter() - t0) * 1000)
        return {
            "recording_id": recording_id,
            "status": "done",
            "text": result["text"],
            "segments": assign_offline_speakers(result["segments"]),
            "language": language,
            "duration_sec": result["duration_sec"] or dur,
            "model": result["model"],
            "latency_ms": latency_ms,
            "denoise_applied": denoise_applied,
            "denoise_note": denoise_note,
        }
    finally:
        tmp_path.unlink(missing_ok=True)
        if denoised_path != tmp_path:
            denoised_path.unlink(missing_ok=True)


@app.post("/analyze")
def analyze(req: AnalyzeRequest) -> dict:
    return analyze_transcript(req.text, req.topics)


@app.post("/semantic-search")
def semantic_search(req: SemanticSearchRequest) -> dict:
    return {"matches": semantic_rank(req.query, req.documents)}
