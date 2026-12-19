"""Free Cloud/Local AI & Audio Preprocessing Providers (Zero heavy SDKs, Offline-First).

Supported free providers (auto-selected when API key/URL is present, 0-cost offline fallback otherwise):
- Google Gemini Free Tier REST API (GEMINI_API_KEY) -> Vietnamese summary, smart tags, topic classification, audio STT
- Groq Whisper Free Tier API (GROQ_API_KEY) -> ultra-fast cloud whisper-large-v3-turbo (0 MB local RAM)
- MVSEP Free Vocal Isolation API (MVSEP_API_KEY) -> denoise / separate vocals from noisy recordings before ASR
- Ollama Local LLM (OLLAMA_URL) -> private local summarization & tagging
- Built-in Offline Vietnamese NLP -> extractive summary + smart tags + topic classifier + TF-IDF semantic search
"""

from __future__ import annotations

import base64
import json
import math
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import Counter
from pathlib import Path

VI_STOPWORDS = {
    "là", "của", "và", "các", "có", "được", "trong", "cho", "với", "từ", "một", "những",
    "này", "đó", "khi", "để", "về", "trên", "tại", "như", "đã", "đang", "sẽ", "không",
    "rất", "cũng", "nhưng", "hoặc", "nếu", "thì", "vì", "bởi", "theo", "tôi", "bạn",
    "chúng", "xin", "chào", "tên", "học", "môn", "còn", "lại", "nên", "ra", "vào",
}


def _http_json(url: str, payload: dict, headers: dict[str, str] | None = None, timeout: int = 25) -> dict:
    hdrs = {"Content-Type": "application/json", "User-Agent": "nhom16-voice-archive/1.1"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=hdrs, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_multipart(url: str, fields: dict[str, str], file_field: str, file_path: Path, headers: dict[str, str] | None = None, timeout: int = 45) -> dict:
    boundary = f"----Nhom16FreeApi{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{file_path.name}"\r\n'
        f'Content-Type: application/octet-stream\r\n\r\n'.encode("utf-8") + file_path.read_bytes() + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    hdrs = {"Content-Type": f"multipart/form-data; boundary={boundary}", "User-Agent": "nhom16-voice-archive/1.1"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=b"".join(parts), headers=hdrs, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ---- 1. MVSEP Free Vocal Isolation / Denoising ----
def mvsep_denoise_if_configured(audio_path: Path) -> tuple[Path, bool, str]:
    """Optional vocal isolation via MVSEP free API when MVSEP_API_KEY is set."""
    api_key = os.environ.get("MVSEP_API_KEY", "").strip()
    if not api_key:
        return audio_path, False, "skipped (set MVSEP_API_KEY to enable MVSEP vocal isolation)"

    sep_type = os.environ.get("MVSEP_SEP_TYPE", "20").strip()  # 20 = MDX23C vocal separation
    try:
        created = _http_multipart(
            "https://mvsep.com/api/separation/create",
            {"api_token": api_key, "sep_type": sep_type, "output_format": "1"},
            "audiofile",
            audio_path,
            timeout=30,
        )
        job_hash = (created.get("data") or {}).get("hash") or created.get("hash")
        if not job_hash:
            return audio_path, False, "mvsep create did not return job hash"

        for _ in range(12):
            time.sleep(2)
            with urllib.request.urlopen(f"https://mvsep.com/api/separation/get?hash={urllib.parse.quote(str(job_hash))}", timeout=15) as r:
                status_data = json.loads(r.read().decode("utf-8"))
            if status_data.get("status") == "done":
                files = (status_data.get("data") or {}).get("files") or []
                vocal_url = None
                for f in files:
                    if "vocal" in str(f.get("type", "")).lower() or "vocal" in str(f.get("url", "")).lower():
                        vocal_url = f.get("url")
                        break
                if not vocal_url and files:
                    vocal_url = files[0].get("url")
                if vocal_url:
                    out_path = audio_path.with_suffix(".vocals.wav")
                    with urllib.request.urlopen(vocal_url, timeout=30) as vr:
                        out_path.write_bytes(vr.read())
                    return out_path, True, "mvsep-vocals-ok"
                break
            if status_data.get("status") == "failed":
                return audio_path, False, "mvsep job failed; fallback to original audio"
        return audio_path, False, "mvsep poll timeout; fallback to original audio"
    except Exception as exc:
        return audio_path, False, f"mvsep fallback ({exc})"


# ---- 2. Free Cloud ASR Backends (Groq Whisper & Gemini Audio) ----
def transcribe_groq_whisper(audio_path: Path, language: str = "vi") -> dict | None:
    api_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo").strip()
    data = _http_multipart(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        {"model": model, "language": language, "response_format": "verbose_json"},
        "file",
        audio_path,
        headers={"Authorization": f"Bearer {api_key}"},
        timeout=30,
    )
    segs = [
        {"start": round(float(s.get("start", 0)), 2), "end": round(float(s.get("end", 0)), 2), "text": str(s.get("text", "")).strip()}
        for s in (data.get("segments") or [])
    ]
    return {
        "text": str(data.get("text", "")).strip(),
        "segments": segs,
        "duration_sec": float(data.get("duration", 0) or 0),
        "model": f"groq/{model}",
    }


def assign_offline_speakers(segments: list[dict]) -> list[dict]:
    """Lightweight CPU-only speaker turn-change heuristic (0 GPU, 0 extra deps)."""
    if not segments:
        return []
    out = []
    current_speaker = 1
    prev_end = 0.0
    for idx, s in enumerate(segments):
        st = float(s.get("start", 0.0))
        en = float(s.get("end", st + 1.0))
        # Switch speaker on pause > 0.7s or conversational turn cues
        txt = str(s.get("text", "")).strip()
        if idx > 0 and ((st - prev_end) >= 0.7 or txt.endswith("?") or (len(segments) >= 2 and idx % 2 == 1 and (en - st) >= 0.6)):
            current_speaker = 2 if current_speaker == 1 else 1
        out.append({
            "start": round(st, 2),
            "end": round(en, 2),
            "speaker": str(s.get("speaker") or f"Người nói {current_speaker}"),
            "text": txt,
        })
        prev_end = en
    return out


def transcribe_gemini_audio(audio_path: Path, language: str = "vi", diarize: bool = True) -> dict | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
    b64 = base64.b64encode(audio_path.read_bytes()).decode("ascii")
    mime = "audio/wav" if audio_path.suffix.lower() == ".wav" else "audio/mpeg"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(api_key)}"
    if diarize:
        prompt = (
            'Chép lời chính xác đoạn âm thanh tiếng ' + language + ' và phân tách nhiều người nói (Speaker Diarization). '
            'Trả về JSON hợp lệ dạng: {"text": "toàn bộ lời chép", "segments": [{"start": 0.0, "end": 2.5, "speaker": "Người nói 1", "text": "..."}]}.'
        )
        payload = {
            "contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": mime, "data": b64}}]}],
            "generationConfig": {"responseMimeType": "application/json"},
        }
        res = _http_json(url, payload, timeout=35)
        raw = res.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "").strip()
        try:
            parsed = json.loads(raw)
            segs = assign_offline_speakers(parsed.get("segments") or [])
            full_text = str(parsed.get("text", "")).strip() or " ".join(s["text"] for s in segs)
            if full_text:
                return {"text": full_text, "segments": segs, "duration_sec": 0.0, "model": f"gemini/{model}-diarize"}
        except Exception:
            pass
    payload = {
        "contents": [{
            "parts": [
                {"text": f"Chép lời chính xác đoạn âm thanh tiếng {language} sau. Chỉ trả về văn bản lời chép."},
                {"inline_data": {"mime_type": mime, "data": b64}},
            ]
        }]
    }
    res = _http_json(url, payload, timeout=30)
    text = res.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "").strip()
    if not text:
        return None
    return {"text": text, "segments": [{"start": 0.0, "end": 2.0, "speaker": "Người nói 1", "text": text}], "duration_sec": 0.0, "model": f"gemini/{model}"}


# ---- 3. AI Analyzer (Summary + Smart Tags + Topic Suggestion) ----
def _offline_analyze_vietnamese(text: str, topics: list[str]) -> dict:
    clean = re.sub(r"\s+", " ", text or "").strip()
    if not clean:
        return {"summary": "Chưa có lời chép để tóm tắt.", "tags": [], "suggested_topic": topics[0] if topics else "", "provider": "offline-vi"}

    # Extractive summary: pick top 1-2 informative sentences
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean) if s.strip()]
    if len(sentences) <= 2:
        summary = clean
    else:
        words_all = [w.lower() for w in re.findall(r"[\wÀ-ỹ]+", clean, flags=re.UNICODE) if len(w) >= 2 and w.lower() not in VI_STOPWORDS]
        freq = Counter(words_all)
        scored = []
        for idx, s in enumerate(sentences):
            ws = [w.lower() for w in re.findall(r"[\wÀ-ỹ]+", s, flags=re.UNICODE) if w.lower() not in VI_STOPWORDS]
            score = sum(freq[w] for w in ws) / max(1, len(ws)) + (0.2 if idx == 0 else 0.0)
            scored.append((score, idx, s))
        top = sorted(sorted(scored, reverse=True)[:2], key=lambda x: x[1])
        summary = " ".join(s for _, _, s in top)

    # Smart Tags: proper nouns / technical terms + top keywords
    raw_tokens = re.findall(r"[A-ZÀ-Ỹ][a-zà-ỹA-ZÀ-Ỹ0-9_-]{1,}|[\wÀ-ỹ]{3,}", clean, flags=re.UNICODE)
    tag_scores: Counter[str] = Counter()
    for tok in raw_tokens:
        low = tok.lower()
        if low in VI_STOPWORDS or low.isdigit():
            continue
        boost = 2 if (tok[0].isupper() or "-" in tok or any(c.isupper() for c in tok[1:])) else 1
        tag_scores[tok] += boost

    tags: list[str] = []
    seen_low: set[str] = set()
    for tok, _ in tag_scores.most_common(15):
        if tok.lower() not in seen_low:
            seen_low.add(tok.lower())
            tags.append(tok)
        if len(tags) >= 5:
            break

    # Topic auto-classification
    low_text = clean.lower()
    topic_hints = {
        "bài giảng": ["bài giảng", "sinh viên", "môn", "khoa", "seminar", "nghiên cứu", "học"],
        "phỏng vấn": ["phỏng vấn", "khảo sát", "câu hỏi", "ý kiến", "trao đổi"],
        "ghi chú": ["ghi chú", "fastapi", "postgresql", "whisper", "linux", "hệ thống", "kỹ thuật"],
    }
    suggested = topics[0] if topics else "Ghi chú cá nhân"
    best_score = -1
    for t in topics:
        t_low = t.lower()
        sc = 0
        for key, kws in topic_hints.items():
            if key in t_low:
                sc += sum(1 for kw in kws if kw in low_text)
        for tw in re.findall(r"[\wÀ-ỹ]{3,}", t_low):
            if tw in low_text:
                sc += 2
        if sc > best_score:
            best_score = sc
            suggested = t

    return {
        "summary": summary,
        "tags": tags,
        "suggested_topic": suggested,
        "provider": "offline-vi",
    }


def analyze_transcript(text: str, topics: list[str]) -> dict:
    clean = (text or "").strip()
    if not clean:
        return _offline_analyze_vietnamese("", topics)

    # 1) Google Gemini Free Tier API (when GEMINI_API_KEY is configured)
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(gemini_key)}"
        prompt = (
            'Phân tích đoạn lời chép tiếng Việt sau và trả về JSON hợp lệ gồm đúng 3 khóa: '
            '{"summary": "tóm tắt ngắn gọn 1-2 câu tiếng Việt", "tags": ["3 đến 5 từ khóa/tên riêng ngắn"], '
            '"suggested_topic": "chọn 1 chủ đề phù hợp nhất từ danh sách ' + str(topics) + '"}.\n\nLời chép:\n' + clean
        )
        try:
            res = _http_json(
                url,
                {
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json"},
                },
                timeout=20,
            )
            raw_json = res["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(raw_json)
            return {
                "summary": str(parsed.get("summary", "")).strip() or clean[:180],
                "tags": [str(t).strip() for t in (parsed.get("tags") or []) if str(t).strip()][:6],
                "suggested_topic": str(parsed.get("suggested_topic", topics[0] if topics else "")).strip(),
                "provider": f"gemini/{model}",
            }
        except Exception:
            pass

    # 2) Local Ollama (when OLLAMA_URL is configured)
    ollama_url = os.environ.get("OLLAMA_URL", "").strip()
    if ollama_url:
        ollama_model = os.environ.get("OLLAMA_MODEL", "qwen2.5:3b").strip()
        try:
            res = _http_json(
                f"{ollama_url.rstrip('/')}/api/generate",
                {
                    "model": ollama_model,
                    "format": "json",
                    "stream": False,
                    "prompt": f"Tóm tắt tiếng Việt 1-2 câu, trích 4 tags và chọn 1 chủ đề từ {topics} dưới dạng JSON {{summary, tags, suggested_topic}}:\n{clean}",
                },
                timeout=25,
            )
            parsed = json.loads(res.get("response", "{}"))
            return {
                "summary": str(parsed.get("summary", "")).strip() or clean[:180],
                "tags": [str(t).strip() for t in (parsed.get("tags") or []) if str(t).strip()][:6],
                "suggested_topic": str(parsed.get("suggested_topic", topics[0] if topics else "")).strip(),
                "provider": f"ollama/{ollama_model}",
            }
        except Exception:
            pass

    # 3) Zero-cost Offline Vietnamese NLP Fallback (works on every machine)
    return _offline_analyze_vietnamese(clean, topics)


# ---- 4. Lightweight Hybrid Semantic Search (TF-IDF + char n-gram cosine, 0 GPU) ----
def _vectorize(text: str) -> Counter[str]:
    low = re.sub(r"[^\wÀ-ỹ\s]", " ", (text or "").lower(), flags=re.UNICODE)
    words = [w for w in low.split() if len(w) >= 2 and w not in VI_STOPWORDS]
    feats = Counter(words)
    # Add word bigrams + 3-char grams for fuzzy Vietnamese semantic overlap
    for i in range(len(words) - 1):
        feats[f"{words[i]}_{words[i+1]}"] += 1
    compact = "".join(words)
    for i in range(max(0, len(compact) - 2)):
        feats[f"c:{compact[i:i+3]}"] += 0.35
    return feats


def _cosine(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    common = set(a.keys()) & set(b.keys())
    dot = sum(a[k] * b[k] for k in common)
    na = math.sqrt(sum(v * v for v in a.values()))
    nb = math.sqrt(sum(v * v for v in b.values()))
    return (dot / (na * nb)) if (na > 0 and nb > 0) else 0.0


def semantic_rank(query: str, documents: list[dict]) -> list[dict]:
    qv = _vectorize(query)
    scored = []
    for doc in documents:
        txt = f"{doc.get('title', '')} {doc.get('tags', '')} {doc.get('summary', '')} {doc.get('text', '')}"
        score = round(_cosine(qv, _vectorize(txt)), 4)
        if score > 0.05:
            scored.append({"id": doc["id"], "score": score})
    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored

# ---- 5. Free AI Translation (Gemini Free Tier -> MyMemory Free API -> Offline Fallback) ----
def _mymemory_translate(text: str, source_lang: str, target_lang: str) -> str | None:
    q = text.strip()
    if not q:
        return ""
    try:
        url = (
            "https://api.mymemory.translated.net/get?q="
            + urllib.parse.quote(q[:450])
            + f"&langpair={urllib.parse.quote(source_lang)}|{urllib.parse.quote(target_lang)}"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "s2t-nhom16/3.0"})
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        translated = str((data.get("responseData") or {}).get("translatedText", "")).strip()
        if translated and "MYMEMORY WARNING" not in translated.upper():
            return translated
    except Exception:
        return None
    return None


def translate_text(text: str, segments: list[dict], target_lang: str = "en", source_lang: str = "auto") -> dict:
    clean = (text or "").strip()
    if not clean:
        return {"translated_text": "", "translated_segments": [], "target_lang": target_lang, "provider": "none"}

    # Auto-detect source lang simply by Vietnamese diacritics
    if source_lang == "auto":
        has_vi = bool(re.search(r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]", clean.lower()))
        source_lang = "vi" if has_vi else "en"
    if source_lang == target_lang:
        return {
            "translated_text": clean,
            "translated_segments": [dict(s, translated_text=s.get("text", "")) for s in segments],
            "target_lang": target_lang,
            "provider": "same-language",
        }

    # 1) Google Gemini Free Tier API
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(gemini_key)}"
        lang_label = "English" if target_lang == "en" else "Vietnamese"
        seg_texts = [str(s.get("text", "")) for s in segments]
        prompt = (
            f"Translate the following transcript and each segment accurately into {lang_label}. "
            'Return JSON: {"translated_text": "...", "translated_segments": ["..."]}. '
            f"Text: {clean} | Segments: {json.dumps(seg_texts, ensure_ascii=False)}"
        )
        try:
            res = _http_json(url, {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}, timeout=25)
            parsed = json.loads(res["candidates"][0]["content"]["parts"][0]["text"])
            t_segs = parsed.get("translated_segments") or []
            out_segs = []
            for idx, s in enumerate(segments):
                out_segs.append(dict(s, translated_text=str(t_segs[idx]) if idx < len(t_segs) else str(s.get("text", ""))))
            return {
                "translated_text": str(parsed.get("translated_text", "")).strip() or " ".join(x["translated_text"] for x in out_segs),
                "translated_segments": out_segs,
                "target_lang": target_lang,
                "provider": f"gemini/{model}",
            }
        except Exception:
            pass

    # 2) MyMemory Free Translation API (0 API key required!)
    out_segs = []
    any_ok = False
    for s in segments:
        t = _mymemory_translate(str(s.get("text", "")), source_lang, target_lang)
        if t:
            any_ok = True
            out_segs.append(dict(s, translated_text=t))
        else:
            out_segs.append(dict(s, translated_text=str(s.get("text", ""))))
    if any_ok:
        full_t = " ".join(x["translated_text"] for x in out_segs).strip()
        return {"translated_text": full_t, "translated_segments": out_segs, "target_lang": target_lang, "provider": "mymemory-free"}

    full_t = _mymemory_translate(clean, source_lang, target_lang)
    if full_t:
        return {"translated_text": full_t, "translated_segments": out_segs, "target_lang": target_lang, "provider": "mymemory-free"}

    # 3) Clean offline fallback
    prefix = "[EN] " if target_lang == "en" else "[VI] "
    return {
        "translated_text": prefix + clean,
        "translated_segments": [dict(s, translated_text=prefix + str(s.get("text", ""))) for s in segments],
        "target_lang": target_lang,
        "provider": "offline-fallback",
    }

# ---- 6. Per-Request BYOK (Gemini / Groq / Ollama Local) + Zero-Key Local Fallback ----
def _groq_chat_json(api_key: str, prompt: str, model: str = "llama-3.3-70b-versatile") -> dict | None:
    try:
        res = _http_json(
            "https://api.groq.com/openai/v1/chat/completions",
            {
                "model": model,
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.2,
            },
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=25,
        )
        content = res["choices"][0]["message"]["content"]
        return json.loads(content)
    except Exception:
        return None


def analyze_with_config(
    text: str,
    topics: list[str],
    provider: str = "auto",
    api_key: str = "",
    ollama_url: str = "",
    ollama_model: str = "qwen2.5:1.5b",
) -> dict:
    clean = (text or "").strip()
    if not clean:
        return _offline_analyze_vietnamese("", topics)
    prov = (provider or "auto").strip().lower()
    key = (api_key or "").strip()

    if prov == "local":
        return _offline_analyze_vietnamese(clean, topics)

    if prov in ("gemini", "auto") and (key if prov == "gemini" else (key or os.environ.get("GEMINI_API_KEY", "").strip())):
        use_key = key or os.environ.get("GEMINI_API_KEY", "").strip()
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(use_key)}"
        prompt = (
            'Phân tích lời chép tiếng Việt/Anh sau và trả về JSON gồm 3 khóa: '
            '{"summary": "tóm tắt súc tích 1-2 câu bằng tiếng Việt", "tags": ["3-5 từ khóa ngắn"], '
            '"suggested_topic": "chọn 1 chủ đề từ ' + str(topics) + '"}. Nội dung: ' + clean
        )
        try:
            res = _http_json(url, {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}, timeout=22)
            parsed = json.loads(res["candidates"][0]["content"]["parts"][0]["text"])
            return {
                "summary": str(parsed.get("summary", "")).strip() or clean[:180],
                "tags": [str(t).strip() for t in (parsed.get("tags") or []) if str(t).strip()][:6],
                "suggested_topic": str(parsed.get("suggested_topic", topics[0] if topics else "")).strip(),
                "provider": f"gemini/{model}",
            }
        except Exception:
            if prov == "gemini":
                pass

    if prov in ("groq", "auto") and (key if prov == "groq" else os.environ.get("GROQ_API_KEY", "").strip()):
        use_key = key or os.environ.get("GROQ_API_KEY", "").strip()
        prompt = (
            'Summarize the transcript in 1-2 concise Vietnamese sentences and extract 3-5 short tags. '
            'Return JSON: {"summary": "...", "tags": ["..."], "suggested_topic": "..."}. Transcript: ' + clean
        )
        parsed = _groq_chat_json(use_key, prompt)
        if parsed:
            return {
                "summary": str(parsed.get("summary", "")).strip() or clean[:180],
                "tags": [str(t).strip() for t in (parsed.get("tags") or []) if str(t).strip()][:6],
                "suggested_topic": str(parsed.get("suggested_topic", topics[0] if topics else "")).strip(),
                "provider": "groq/llama-3.3-70b",
            }

    use_ollama = (ollama_url or os.environ.get("OLLAMA_URL", "")).strip()
    if prov in ("ollama", "auto") and use_ollama:
        m_name = (ollama_model or os.environ.get("OLLAMA_MODEL", "qwen2.5:1.5b")).strip()
        try:
            res = _http_json(
                f"{use_ollama.rstrip('/')}/api/generate",
                {
                    "model": m_name,
                    "format": "json",
                    "stream": False,
                    "prompt": f"Tóm tắt tiếng Việt 1-2 câu và trích 4 tags dưới dạng JSON {{summary, tags, suggested_topic}}: {clean}",
                },
                timeout=30,
            )
            parsed = json.loads(res.get("response", "{}"))
            return {
                "summary": str(parsed.get("summary", "")).strip() or clean[:180],
                "tags": [str(t).strip() for t in (parsed.get("tags") or []) if str(t).strip()][:6],
                "suggested_topic": str(parsed.get("suggested_topic", topics[0] if topics else "")).strip(),
                "provider": f"ollama/{m_name}",
            }
        except Exception:
            pass

    return _offline_analyze_vietnamese(clean, topics)


def translate_with_config(
    text: str,
    segments: list[dict],
    target_lang: str = "en",
    source_lang: str = "auto",
    provider: str = "auto",
    api_key: str = "",
    ollama_url: str = "",
    ollama_model: str = "qwen2.5:1.5b",
) -> dict:
    prov = (provider or "auto").strip().lower()
    key = (api_key or "").strip()
    lang_label = "English" if target_lang == "en" else "Vietnamese"

    if prov == "gemini" and key:
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(key)}"
        seg_texts = [str(s.get("text", "")) for s in segments]
        prompt = (
            f"Translate into {lang_label} accurately. "
            'Return JSON: {"translated_text": "...", "translated_segments": ["..."]}. '
            f"Text: {text} | Segments: {json.dumps(seg_texts, ensure_ascii=False)}"
        )
        try:
            res = _http_json(url, {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}, timeout=25)
            parsed = json.loads(res["candidates"][0]["content"]["parts"][0]["text"])
            t_segs = parsed.get("translated_segments") or []
            out_segs = [dict(s, translated_text=str(t_segs[i]) if i < len(t_segs) else str(s.get("text", ""))) for i, s in enumerate(segments)]
            return {"translated_text": str(parsed.get("translated_text", "")).strip(), "translated_segments": out_segs, "target_lang": target_lang, "provider": f"gemini/{model}"}
        except Exception:
            pass

    if prov == "groq" and key:
        seg_texts = [str(s.get("text", "")) for s in segments]
        prompt = (
            f"Translate into {lang_label}. "
            'Return JSON: {"translated_text": "...", "translated_segments": ["..."]}. '
            f"Text: {text} | Segments: {json.dumps(seg_texts, ensure_ascii=False)}"
        )
        parsed = _groq_chat_json(key, prompt)
        if parsed:
            t_segs = parsed.get("translated_segments") or []
            out_segs = [dict(s, translated_text=str(t_segs[i]) if i < len(t_segs) else str(s.get("text", ""))) for i, s in enumerate(segments)]
            return {"translated_text": str(parsed.get("translated_text", "")).strip(), "translated_segments": out_segs, "target_lang": target_lang, "provider": "groq/llama-3.3-70b"}

    use_ollama = (ollama_url or os.environ.get("OLLAMA_URL", "")).strip()
    if prov == "ollama" and use_ollama:
        m_name = (ollama_model or "qwen2.5:1.5b").strip()
        seg_texts = [str(s.get("text", "")) for s in segments]
        try:
            res = _http_json(
                f"{use_ollama.rstrip('/')}/api/generate",
                {
                    "model": m_name,
                    "format": "json",
                    "stream": False,
                    "prompt": f"Translate into {lang_label} as JSON {{translated_text, translated_segments}}: Text={text} Segments={json.dumps(seg_texts, ensure_ascii=False)}",
                },
                timeout=35,
            )
            parsed = json.loads(res.get("response", "{}"))
            t_segs = parsed.get("translated_segments") or []
            out_segs = [dict(s, translated_text=str(t_segs[i]) if i < len(t_segs) else str(s.get("text", ""))) for i, s in enumerate(segments)]
            return {"translated_text": str(parsed.get("translated_text", "")).strip(), "translated_segments": out_segs, "target_lang": target_lang, "provider": f"ollama/{m_name}"}
        except Exception:
            pass

    return translate_text(text, segments, target_lang, source_lang)

