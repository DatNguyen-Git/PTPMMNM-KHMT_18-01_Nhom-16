# Kho ghi âm có chép lời và tra cứu (Đề tài 10 — Nhóm 16)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![PHP](https://img.shields.io/badge/PHP-8.1%2B-777BB4.svg)](https://www.php.net/)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB.svg)](https://www.python.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791.svg)](https://www.postgresql.org/)
[![Release](https://img.shields.io/badge/Release-v1.0.0-brightgreen.svg)](https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16/releases/tag/v1.0.0)

Ứng dụng web mã nguồn mở cho môn **Phát triển phần mềm mã nguồn mở — KHMT 18-01 (Nhóm 16)**, xây dựng đầy đủ theo yêu cầu **Đề tài 10** trong `DE_TAI_BTL_KHMT.pdf`: cho phép tải lên bản ghi âm ngắn, tự động chép lời tiếng Việt qua dịch vụ **Python ASR (HTTP/JSON)**, nghe và hiệu đính lời chép trên cùng màn hình, lập chỉ mục tìm kiếm tức thì trên **PostgreSQL (`tsvector` + `unaccent`)** (có chế độ dự phòng **SQLite** siêu nhẹ cho máy yếu/Windows) và nhúng ô tra cứu sang ứng dụng web độc lập (`embed-demo/`).

---

## 1. Bối cảnh, Người dùng & Chức năng chính

### 1.1 Bối cảnh & Đối tượng sử dụng
- **Bài toán:** Tìm theo lời chép giúp mở lại đúng bản ghi âm mà không phải nghe lần lượt từng tệp.
- **Người dùng mục tiêu:** Sinh viên, giảng viên, nhóm nghiên cứu cần lưu trữ bản ghi âm ngắn (bài giảng, seminar, phỏng vấn có đồng ý, ghi chú kỹ thuật) và tra cứu nhanh theo từ khóa hoặc tên riêng.

### 1.2 Năm nhóm chức năng bắt buộc (Mục 4.1) & Yêu cầu phi chức năng (Mục 4.2)
1. **Quản lý kho bản ghi:** Tạo chủ đề (`topics`), lưu bản ghi kèm tên, ngày thu, nguồn và xác nhận đồng ý của người nói (`consent_confirmed`). Liệt kê theo chủ đề, phát `<audio>` trực tiếp, sửa thông tin hoặc gỡ bản ghi theo vai trò quyền (`editor` / `admin` / `viewer`).
2. **Tải tệp & tạo lời chép:** Kiểm tra định dạng MIME thực tế phía máy chủ bằng `finfo_file()` và giới hạn độ dài (`MAX_AUDIO_DURATION_SEC=120`) + dung lượng (`MAX_AUDIO_SIZE_MB=20`). Theo dõi trạng thái **`chờ` (`pending`) → `đang xử lý` (`processing`) → `xong` (`done`) / `lỗi` (`error`)**. Khi Python ASR lỗi hoặc quá thời gian chờ, PHP **giữ nguyên tệp đã tải**, báo trạng thái rõ ràng và cho **Thử lại** cập nhật đúng `recording.id` hiện có (**tuyệt đối không tạo bản ghi trùng**) hoặc nhập thủ công.
3. **Hiệu đính & lưu lời chép:** Màn hình **nghe và sửa lời chép trên cùng một màn hình** (có danh sách phân đoạn `click-to-seek` đồng bộ `timeupdate`), lưu nội dung đã xác nhận, ghi mốc thời gian sửa `transcript_edited_at`, hiển thị thông báo đã lưu và **cập nhật chỉ mục tìm kiếm ngay lập tức** để từ vừa sửa xuất hiện ngay ở lần tìm tiếp theo.
4. **Tìm & mở bản ghi:** Tìm theo từ/cụm từ trong lời chép (hỗ trợ cả tiếng Việt có dấu và không dấu) kết hợp lọc theo chủ đề. Kết quả hiển thị tên bản ghi và **đoạn trích làm nổi bật từ khớp (`<mark>`)**, bấm vào mở đúng tệp âm thanh và bản lời mới nhất.
5. **Quản lý đầu ra & tái sử dụng:** Sao chép nhanh, tải bản lời đã sửa dạng `.TXT` / `.SRT`. Cung cấp **trang mẫu độc lập (`embed-demo/`)** có ô tra cứu dẫn trực tiếp về đúng bản ghi. Khi gỡ bản ghi, **cả tệp âm thanh công khai (`/audio.php` trả `404`) và kết quả tìm kiếm ở cả web chính lẫn `embed-demo/` đều được cập nhật đồng bộ**.
6. **UI/UX & Khả năng tiếp cận (4.2):** Responsive trên máy tính và điện thoại, đủ nhãn `<label>`, hỗ trợ thao tác bàn phím (`/` focus ô tìm kiếm, `Space` phát/tạm dừng, `Ctrl+S` lưu lời chép) và vùng thông báo `aria-live="polite"`.

---

## 2. Kiến trúc hệ thống & Luồng dữ liệu

Sơ đồ tuân thủ quy ước kiến trúc dùng chung của môn học (Hàng trên: luồng Người dùng ↔ PHP ↔ Python qua HTTP/JSON và SQL; Hàng dưới: nguồn dữ liệu, kho lưu tệp và đầu ra dùng lại độc lập):

```mermaid
flowchart LR
    U["Người dùng (Trình duyệt Desktop/Mobile)"] <-->|"HTTP / HTML / JSON"| PHP["Web PHP 8.1+ (:8000)\nXác thực finfo_file, Nghiệp vụ, API"]
    PHP <-->|"HTTP / JSON (multipart POST /transcribe)"| PY["Dịch vụ Python FastAPI ASR (:8001)\nfaster-whisper (CPU int8) / PhoWhisper / Mock"]
    PHP <-->|"SQL (PDO)"| DB[("PostgreSQL 16\ntopics + recordings + tsvector/unaccent\n(hoặc SQLite dự phòng)")]

    SRC["Nguồn nhập:\nCommon Voice Vi (CC0)\n+ Tự thu có đồng ý"] --> U
    PHP -->|"Lưu / Xóa đồng bộ"| STORE["Kho tệp âm thanh\nstorage/audio/*.wav"]
    PHP -->|"Public Search API (CORS)\n+ /audio.php"| EMBED["Đầu ra dùng lại độc lập\nembed-demo/ (:8002)"]
```

---

## 3. Tham chiếu các dự án mã nguồn mở & Cộng đồng mới nhất (2024–2026)

Nhóm đã khảo sát các kho mã nguồn mở GitHub và thảo luận thực chiến trên Reddit mới nhất để chọn kiến trúc **miễn phí 100%, chạy mượt trên CPU-only và dễ cài tự động trên mọi cấu hình máy**:

| Dự án / Nguồn | Liên kết | Giấy phép | Kinh nghiệm & Kỹ thuật áp dụng vào Nhóm 16 |
|---|---|---|---|
| **faster-whisper** | [SYSTRAN/faster-whisper](https://github.com/SYSTRAN/faster-whisper) | MIT | Engine CTranslate2 chạy `int8` trên CPU nhanh gấp ~4× Whisper gốc, <500 MB RAM (`tiny`/`base`), tích hợp sẵn Silero VAD (`vad_filter=True`) và PyAV. |
| **PhoWhisper** | [VinAIResearch/PhoWhisper](https://github.com/VinAIResearch/PhoWhisper) | BSD-3-Clause | Whisper tinh chỉnh trên 844 giờ tiếng Việt đa vùng miền (ICLR 2024); hỗ trợ chuyển đổi CTranslate2 `int8` qua `ASR_MODEL`. |
| **Scriberr** | [rishikanthc/Scriberr](https://github.com/rishikanthc/Scriberr) | MIT | Mẫu UX kho ghi âm tự host: lưu âm thanh trên đĩa + metadata/segments trong DB, đồng bộ phát `<audio>` làm sáng câu đang đọc và `click-to-seek`. |
| **speaches** | [speaches-ai/speaches](https://github.com/speaches-ai/speaches) | MIT | Mẫu thiết kế microservice FastAPI HTTP/JSON bọc quanh `faster-whisper`. |
| **ChunkFormer** | [khanld/chunkformer](https://github.com/khanld/chunkformer) | CC-BY-4.0 | Tham khảo chuẩn đánh giá WER tiếng Việt trên Common Voice Vi (~5.18% WER, ICASSP 2025 / ONNX 2026). |
| **sherpa-onnx** | [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Apache-2.0 | Tham khảo triển khai ASR offline siêu gọn trên Linux CPU. |
| **wscribe-editor** | [geekodour/wscribe-editor](https://github.com/geekodour/wscribe-editor) | MIT | Tham khảo giao diện nghe và hiệu đính lời chép trên cùng một màn hình. |
| **Reddit (`r/PostgreSQL`, `r/selfhosted`)** | [Postgres FTS + `ts_headline`](https://www.reddit.com/r/PostgreSQL/comments/1tkgr3o/used_postgres_full_text_search_to_build_a/) · [Scriberr CPU](https://www.reddit.com/r/selfhosted/comments/1q4smnb/what_gpu_for_lecture_summarizing_scriberr_ollama/) | Cộng đồng | Trigger `BEFORE INSERT OR UPDATE` cập nhật `tsvector` + `immutable_unaccent` (`'simple'` config) cho tiếng Việt; giữ job nhận dạng idempotent theo `recording.id`. |

---

## 4. Cài đặt và Chạy (Đúng chuẩn Mục 5.1 — Trang 32)

### 4.1 Cấu hình máy đã kiểm thử & Phiên bản phần mềm

| Thành phần | Phiên bản đã thử | Ghi chú |
|---|---|---|
| **Hệ điều hành** | Ubuntu 22.04 / 24.04 LTS (Linux bàn giao), Windows 11 | Chạy tốt trên máy **CPU-only, RAM ≥ 2 GB** |
| **PHP** | PHP 8.1 / 8.2+ (`pdo_pgsql`, `pdo_sqlite`, `curl`, `fileinfo`, `mbstring`) | Không cần framework nặng hay build step |
| **Python** | Python 3.10 / 3.11+ (`fastapi>=0.115`, `uvicorn`, `python-multipart`, `faster-whisper`) | Tách riêng trong `asr-python/.venv` |
| **CSDL** | PostgreSQL 15 / 16 (`unaccent`, `tsvector` GIN) + SQLite 3 (dự phòng) | Dựng sạch từ CSDL rỗng bằng `001_init.sql` |

### 4.2 Cài đặt & Khởi chạy tự động 1 lệnh trên mọi loại máy

#### Cách 1 — Ubuntu Linux (khuyến nghị cho bàn giao chéo từ CSDL rỗng)
```bash
# 1. Tải mã nguồn từ release tag v1.0.0
git clone --branch v1.0.0 https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16.git
cd PTPMMNM-KHMT_18-01_Nhom-16

# 2. Tạo cấu hình mẫu, cài PHP/PostgreSQL/Python venv và khởi tạo CSDL rỗng:
./scripts/setup.sh
# Tùy chọn thêm:
#   ./scripts/setup.sh --with-whisper   # Cài thêm faster-whisper (CTranslate2 CPU int8)
#   ./scripts/setup.sh --sqlite         # Dùng SQLite nếu máy không cài PostgreSQL

# 3. Chạy ứng dụng (PHP :8000, Python ASR :8001, Embed Demo :8002):
./scripts/run.sh
```

#### Cách 2 — Docker Compose (1 lệnh trên Linux / macOS / Windows)
```bash
docker compose up --build
```

#### Cách 3 — Windows (tự động dùng SQLite siêu nhẹ, không cần Postgres/Docker)
```powershell
.\scripts\setup.ps1
.\scripts\run.ps1
```

#### Cài đặt toàn bộ 16 Agent Skills của nhóm sang máy khác (1 lệnh)
```bash
# Linux / macOS
./scripts/install-skills.sh
```
```powershell
# Windows PowerShell
.\scripts\install-skills.ps1
```

### 4.3 Chạy kiểm thử tự động & Đánh giá WER
```bash
# Chạy toàn bộ 4 ca kiểm thử E2E qua PHP <-> Python:
#   (1) Demo sửa "Anh" -> "An" & tìm lại có <mark>An</mark>
#   (2) Từ chối tệp giả mạo sai định dạng MIME (HTTP 422)
#   (3) Thử lại khi ASR timeout cập nhật đúng recording.id, không tạo trùng
#   (4) Xóa đồng bộ tệp đĩa (/audio.php 404) & kết quả tìm kiếm embed-demo
./scripts/test.sh

# Chạy đánh giá WER / CER trên tập mẫu có đáp án chép tay:
python3 asr-python/eval_wer.py --offline
```

---

## 5. Dữ liệu, Mô hình, Giấy phép & Kết quả đánh giá (Đúng chuẩn Mục 5.2 — Trang 32)

### 5.1 Nguồn, phiên bản và 4 lớp giấy phép mã nguồn mở
Xem kiểm kê đầy đủ tại [**`THIRD_PARTY_LICENSES.md`**](THIRD_PARTY_LICENSES.md) và nhật ký đồng ý người nói tại [**`samples/consent_log.md`**](samples/consent_log.md):
1. **Lớp 1 — Mã nguồn dự án:** `MIT License` ([`LICENSE`](LICENSE)).
2. **Lớp 2 — Thư viện & Runtime:** PHP 8 (`PHP License 3.01`), PostgreSQL 16 (`PostgreSQL License`), FastAPI & `faster-whisper` & CTranslate2 (`MIT`), Uvicorn (`BSD-3-Clause`), `python-multipart` (`Apache-2.0`).
3. **Lớp 3 — Trọng số mô hình ASR:** `Systran/faster-whisper-tiny|base` (`MIT`), `vinai/PhoWhisper-tiny|base` (`BSD-3-Clause`).
4. **Lớp 4 — Bộ dữ liệu & Tài nguyên:**
   - **Mozilla Common Voice tiếng Việt (`vi`, tham chiếu `common_voice_17_0` / [Mozilla Data Collective](https://datacollective.mozillafoundation.org)):** `CC0-1.0`.
   - **Các đoạn ghi âm ngắn tự thu / mẫu kiểm thử Nhóm 16 (`samples/audio/*.wav`) có xác nhận đồng ý người nói:** `CC0-1.0`.
   - **Agent Skills gốc:** `obra/superpowers` (`MIT`), `trailofbits/skills` (`CC BY-SA 4.0`).

### 5.2 Kết quả trên tập thử & Phân tích 1 ca ĐÚNG / 1 ca CHƯA ĐẠT
Báo cáo chi tiết tự động sinh tại [**`samples/eval_report.md`**](samples/eval_report.md) (WER tổng hợp: **`1.72%`** — 1/58 từ sai lệch):

| Mẫu kiểm thử | Nguồn | Số từ | Từ sai | WER | Trạng thái |
|---|---|---:|---:|---:|---|
| `demo_common_voice_01` | Mô phỏng cấu trúc Common Voice Vi (CC0-1.0) | 17 | 0 | **0.00%** | **Đạt (Ca ĐÚNG)** |
| `demo_terms_postgres` | Tự thu Nhóm 16 (thuật ngữ kỹ thuật) | 18 | 0 | **0.00%** | Đạt |
| `demo_an_anh` | Tự thu Nhóm 16 (chứa tên riêng `"An"`) | 23 | 1 | **4.35%** | **Chưa đạt (Ca demo bảo vệ)** |

- **Giải thích 1 trường hợp ĐÚNG (`demo_common_voice_01`):** Câu sử dụng từ vựng tiếng Việt phổ thông, phát âm rõ, không có tên riêng hiếm nên mô hình nhận dạng chính xác 100% (`WER = 0.00%`).
- **Giải thích 1 trường hợp CHƯA ĐẠT (`demo_an_anh` — Ca demo bảo vệ):** Tên riêng ngắn **"An"** bị mô hình chép nhầm thành **"Anh"** do âm cuối `/n/` và `/ɲ/` gần nhau và ngôn ngữ mô hình thiên về từ tần suất cao hơn. Khi người dùng nghe lại trên màn hình hiệu đính PHP, sửa **"Anh" → "An"** và bấm **Lưu**, hệ thống ghi `edited_transcript` + `transcript_edited_at` và cập nhật chỉ mục tìm kiếm ngay lập tức; tra cứu từ **"An"** trả về đúng bản ghi kèm làm nổi bật `<mark>An</mark>`.

---

## 6. Ví dụ dùng lại độc lập & Bàn giao chéo (Đúng chuẩn Mục 5.3 — Trang 32)

Nhóm nhận bàn giao có thể chạy thử đầu ra tái sử dụng độc lập mà không cần sửa mã ứng dụng chính:
1. Mở trang độc lập **`http://127.0.0.1:8002`** (tệp [`embed-demo/index.html`](embed-demo/index.html) nhúng [`embed-demo/widget.js`](embed-demo/widget.js)).
2. Hoặc nhúng trực tiếp 2 dòng sau vào bất kỳ trang HTML độc lập nào:
   ```html
   <div id="nhom16-voice-widget" data-api-base="http://127.0.0.1:8000"></div>
   <script src="http://127.0.0.1:8002/widget.js"></script>
   ```
3. Nhập từ vừa hiệu đính (VD: **`An`**) → widget gọi API công khai `GET /api.php?action=search&q=An`, hiển thị đoạn trích khớp `<mark>An</mark>`, phát trực tiếp `/audio.php?id=<id>` và có liên kết mở thẳng bản ghi (`http://127.0.0.1:8000/?recording_id=<id>`).
4. Khi gỡ bản ghi ở ứng dụng chính, kiểm tra lại tại `embed-demo/` sẽ thấy bản ghi biến mất ngay lập tức và `/audio.php?id=<id>` trả HTTP `404`.

---

## 7. Hợp đồng API & Quy trình đóng góp
- **Cấu trúc Request/Response PHP ↔ Python (kèm ví dụ `curl` & JSON):** Xem [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).
- **Phân công đều 3 thành viên (`@ngovanh190806`, `@DatNguyen-Git`, `@Tuan-Vu-1801`):** Xem [`docs/TEAM_SPLIT.md`](docs/TEAM_SPLIT.md).
- **Quy trình Issue → Branch → PR → Review → Release:** Xem [`CONTRIBUTING.md`](CONTRIBUTING.md).

## 8. Nâng cấp AI v1.1 (Dịch ngược từ Speakr / Scriberr / OpenTranscribe & Tích hợp Free APIs)

Bản phát hành **`v1.1.0`** giữ nguyên 100% chuẩn Đề tài 10 đồng thời tích hợp thêm các tính năng AI & UX hiện đại nhưng **siêu nhẹ, không cần GPU, chạy được trên mọi máy**:

- **Dịch ngược các mẫu thiết kế tốt nhất (2025–2026):**
  - Từ **[Speakr](https://github.com/murtaza-nasir/speakr):** Smart Tags tự động gắn thẻ bấm lọc 1 chạm, tóm tắt AI & gợi ý chủ đề.
  - Từ **[Scriberr](https://github.com/rishikanthc/Scriberr):** Thanh sóng âm tương tác (**HTML5 Canvas Waveform**, click-to-seek trực tiếp không cần build npm).
  - Từ **[OpenTranscribe](https://github.com/attevon-llc/OpenTranscribe):** Ghi âm trực tiếp từ Micro trình duyệt (`MediaRecorder`), tìm kiếm lai (**Hybrid Keyword + Semantic Search**) và lọc/sắp xếp đa tiêu chí.
- **Tích hợp Free APIs (tùy chọn trong `.env` — để trống vẫn chạy 100% Offline 0 đồng!):**
  - **Google Gemini Free Tier (`GEMINI_API_KEY`):** Tóm tắt tiếng Việt, sinh Smart Tags, phân loại chủ đề (`gemini-2.5-flash`) và tùy chọn chép lời đa phương thức.
  - **Groq Whisper Free Tier (`GROQ_API_KEY`):** Chép lời đám mây siêu tốc (`whisper-large-v3-turbo`, tốn **0 MB RAM máy local**).
  - **MVSEP Free Vocal Isolation (`MVSEP_API_KEY`):** Khử nhiễu / tách giọng nói khỏi tạp âm trước khi chép lời (`denoise=1`).
  - **Ollama cục bộ (`OLLAMA_URL`):** Tóm tắt/gắn thẻ riêng tư hoàn toàn trên máy.
  - **Offline-First Vietnamese NLP (mặc định khi không điền key):** Tóm tắt trích rút tiếng Việt + trích xuất Smart Tags + xếp hạng ngữ nghĩa TF-IDF/n-gram chạy <5ms trên mọi máy CPU yếu.

## 9. Giao diện v2.0 — Kế thừa trực tiếp Frontend mã nguồn mở Scriberr (MIT)
Bản **`v2.0.0`** tích hợp trực tiếp toàn bộ giao diện React 19 + Tailwind CSS v4 + Radix UI + EmberPlayer từ dự án mã nguồn mở **[Scriberr](https://github.com/rishikanthc/Scriberr)** (MIT License, ghi nhận đầy đủ tại `THIRD_PARTY_LICENSES.md`) và đấu nối vào backend PHP 8.2 + PostgreSQL 16 + Python FastAPI của Nhóm 16 thông qua PHP adapter (`web-php/public/router.php` + `web-php/public/scriberr_api.php`):
- `/` — **Dashboard** quản lý kho ghi âm, tìm kiếm, sắp xếp, tải tệp, thu âm trực tiếp & chuyển giao diện Sáng/Tối.
- `/audio/:id` — **Audio Detail** với trình phát sóng âm, lời chép, đổi tên nhiều người nói (Speaker Rename), tóm tắt AI, ghi chú theo mốc thời gian (Notes), hỏi đáp (Chat) và xuất `.TXT`/`.SRT`.
- `/settings` & `/settings/cli` — **Trang cài đặt đầy đủ** (Transcription Profiles, Account, API Keys, LLMs, Summary Templates, CLI Watcher).
- `/classic` — Giao diện PHP thuần dự phòng (không cần Node/Vite).

