# Danh mục giấy phép mã nguồn mở (4-Layer OSS License Inventory)

Dự án tuân thủ đầy đủ kiểm kê **4 lớp giấy phép** theo yêu cầu bàn giao Đề tài 10 và skill `nhom16-audio-security-license`.

---

## Lớp 1: Giấy phép dự án (Project License)
| Thành phần | Tác giả | Giấy phép | Tệp |
|---|---|---|---|
| Kho ghi âm có chép lời và tra cứu (PTPMMNM KHMT 18-01 Nhóm 16) | Ngô Việt Anh, Nguyễn Tấn Đạt, Nguyễn Tuấn Vũ | **MIT License** | `LICENSE` |

---

## Lớp 2: Thư viện & Môi trường thực thi (Libraries & Runtime)
| Thành phần | Phiên bản tham chiếu | Nguồn | Giấy phép |
|---|---|---|---|
| PHP Runtime & PDO/Fileinfo/cURL | 8.1+ / 8.2+ | <https://www.php.net> | PHP License 3.01 |
| PostgreSQL (`unaccent`, `tsvector`) | 15 / 16 | <https://www.postgresql.org> | PostgreSQL License |
| SQLite (chế độ dự phòng siêu nhẹ) | 3.x | <https://www.sqlite.org> | Public Domain |
| Python | 3.10+ | <https://www.python.org> | PSF License 2.0 |
| FastAPI | >= 0.115.0 | <https://github.com/fastapi/fastapi> | MIT |
| Uvicorn | >= 0.30.0 | <https://github.com/encode/uvicorn> | BSD-3-Clause |
| Pydantic | >= 2.7.0 | <https://github.com/pydantic/pydantic> | MIT |
| python-multipart | >= 0.0.9 | <https://github.com/Kludex/python-multipart> | Apache-2.0 |
| `faster-whisper` (CTranslate2 engine) | >= 1.1.0 | <https://github.com/SYSTRAN/faster-whisper> | MIT |
| CTranslate2 | >= 4.0 | <https://github.com/OpenNMT/CTranslate2> | MIT |
| PyAV (bundled decoding in faster-whisper) | >= 12.0 | <https://github.com/PyAV-Org/PyAV> | BSD-3-Clause |

---

## Lớp 3: Mô hình nhận dạng giọng nói (ASR Models / Weights)
| Mô hình | Nguồn (Hugging Face / GitHub) | Phiên bản / Kích thước | Giấy phép | Ghi chú sử dụng |
|---|---|---|---|---|
| `Systran/faster-whisper-tiny` | <https://huggingface.co/Systran/faster-whisper-tiny> | CTranslate2 `int8` (~75 MB) | **MIT** | Mặc định tối ưu cho CPU-only mọi loại máy |
| `Systran/faster-whisper-base` | <https://huggingface.co/Systran/faster-whisper-base> | CTranslate2 `int8` (~145 MB) | **MIT** | Tùy chọn độ chính xác tiếng Việt cao hơn (`ASR_MODEL=base`) |
| `vinai/PhoWhisper-tiny` / `base` | <https://huggingface.co/vinai/PhoWhisper-tiny> | 39M / 74M (VinAI ICLR 2024) | **BSD-3-Clause** | Tùy chọn chuyên sâu tiếng Việt (chuyển sang CT2 bằng `ct2-transformers-converter --quantization int8`) |

---

## Lớp 4: Bộ dữ liệu, Tài nguyên & Agent Skills (Datasets & Resources)
| Tài nguyên | Nguồn | Giấy phép | Ghi chú |
|---|---|---|---|
| Mozilla Common Voice (Vietnamese `vi`) | <https://datacollective.mozillafoundation.org> (tham chiếu `common_voice_17_0`) | **CC0-1.0** | Dữ liệu thử nghiệm nhận dạng giọng nói tiếng Việt |
| Mẫu ghi âm tự thu / tự tạo Nhóm 16 (`samples/audio/*.wav`) | Nhóm 16 (có xác nhận đồng ý trong `samples/consent_log.md`) | **CC0-1.0** | Phục vụ kiểm thử tự động & ca demo bảo vệ (`"An"`/`"Anh"`) |
| Upstream Agent Skills (`obra/superpowers`) | <https://github.com/obra/superpowers> | **MIT** | Tùy biến tại `.agents/skills/nhom16-*` |
| Upstream Agent Skills (`trailofbits/skills`) | <https://github.com/trailofbits/skills> | **CC BY-SA 4.0** | Tùy biến tại `.agents/skills/nhom16-*` |

## Tùy chọn Free Cloud/Local APIs (v1.1 — không bắt buộc khi chạy offline)
| Dịch vụ | Mục đích | Điều khoản / Chế độ |
|---|---|---|
| Google Gemini API (`gemini-2.5-flash`) | Tóm tắt, Smart Tags, phân loại, STT tùy chọn | Free Tier API (Google AI Studio Terms) |
| Groq Cloud API (`whisper-large-v3-turbo`) | Chép lời siêu tốc 0 MB RAM local | Free Tier API (Groq Terms of Use) |
| MVSEP API (`mvsep.com`) | Tách giọng nói / khử nhiễu trước ASR | Free API Tier (MVSEP Terms) |
| Ollama (`ollama.com`) | LLM cục bộ tùy chọn | MIT License |

## Giao diện Frontend kế thừa trực tiếp (Upstream MIT UI)
- **Scriberr Frontend (`web-frontend/`):** <https://github.com/rishikanthc/Scriberr> — **MIT License** (Copyright (c) Rishikanth Chigrupaati). Tích hợp nguyên bản giao diện React 19 + Tailwind CSS v4 + Radix UI + EmberPlayer và đấu nối qua PHP adapter `web-php/public/scriberr_api.php`.

## v5.0.0 — Neural Speech Enhancement & Real Human Speech Datasets

| Thành phần | Tác giả / Dự án | Giấy phép | Nguồn |
|---|---|---|---|
| **DeepFilterNet3** (`deep-filter` v0.5.6 static Rust binary) | Hendrik Schröter (`Rikorose/DeepFilterNet`) | MIT / Apache-2.0 | https://github.com/Rikorose/DeepFilterNet |
| **Google FLEURS** (`vi_vn`, `en_us` real human speech) | Google Research | CC-BY-4.0 | https://huggingface.co/datasets/google/fleurs |
| **Microsoft DNS-Challenge** (Interspeech 2020 real noisy recordings) | Microsoft Corporation | CC-BY-4.0 | https://github.com/microsoft/DNS-Challenge |
| **WeSpeaker / 3D-Speaker ONNX Diarization** (kiến trúc tham khảo phân tách người nói theo đặc trưng giọng) | `FoxNoseTech/diarize` & `k2-fsa/sherpa-onnx` | Apache-2.0 | https://github.com/FoxNoseTech/diarize |
| **Luna-Translator** (kiến trúc tham khảo phiên dịch đồng thời, OBS `/overlay`, đa ngôn ngữ & Glossary) | `VUILabsAI/Luna-Translator` | Apache-2.0 | https://github.com/VUILabsAI/Luna-Translator |
| **LiveCaptions-Translator / WhisperLive** (tham khảo phụ đề nổi & streaming) | `SakiRinn` / `Collabora` | MIT | https://github.com/SakiRinn/LiveCaptions-Translator |
