<p align="center">
  <img src="docs/assets/s2t-logo.png" alt="S2T Studio Logo" width="300" />
</p>

<h1 align="center">S2T — Hệ thống Kho ghi âm, Chép lời Tiếng Việt Realtime &amp; Tra cứu AI</h1>

<p align="center">
  <a href="https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16/releases/tag/v7.5.0"><img src="https://img.shields.io/badge/Release-v7.5.0-06B6D4.svg" alt="Release v7.5.0" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://www.php.net/"><img src="https://img.shields.io/badge/PHP-8.2%2B-777BB4.svg" alt="PHP 8.2+" /></a>
  <a href="https://www.python.org/"><img src="https://img.shields.io/badge/Python-3.11%2B-3776AB.svg" alt="Python 3.11+" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-06B6D4.svg" alt="React 19" /></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-16-336791.svg" alt="PostgreSQL 16" /></a>
  <a href="docker-compose.yml"><img src="https://img.shields.io/badge/Docker-Compose-2496ED.svg" alt="Docker Compose" /></a>
</p>

**S2T (Speech-to-Text Studio)** là hệ thống web mã nguồn mở do **Nhóm 16 — Lớp KHMT 18-01** thiết kế và phát triển cho môn **Phát triển phần mềm mã nguồn mở (Đề tài 10 — Kho ghi âm có chép lời và tra cứu)**. Hệ thống cho phép tải lên bản ghi âm/video hoặc link YouTube, tự động chép lời tiếng Việt & đa ngôn ngữ theo thời gian thực (`~120ms` trên CPU), lọc ồn giọng nói bằng mạng nơ-ron **DeepFilterNet3**, phân tách nhiều người nói, hiệu đính đồng bộ cùng sóng âm, tóm tắt & dịch thuật AI, đặt lịch họp kèm thông báo Google Calendar/Email, và nhúng ô tra cứu sang ứng dụng web độc lập (`embed-demo/`).

---

## 1. Hướng dẫn Cài đặt & Chạy nhanh (Quick Start)

### 1.1 Yêu cầu hệ thống
- **Hệ điều hành:** Windows 10/11, Ubuntu 22.04/24.04 LTS hoặc macOS.
- **Phần cứng:** Chỉ cần **CPU thông thường (không cần GPU)**, RAM tối thiểu **4 GB** (khuyến nghị 8 GB).
- **Công cụ:** Docker Desktop / Docker Compose *(khuyến nghị)* hoặc PHP 8.2+ & Python 3.11+ chạy trực tiếp.

### 1.2 Cách 1 — Khởi chạy trọn bộ bằng Docker Compose (1 lệnh — Khuyến nghị)
```bash
# 1. Tải mã nguồn dự án
git clone https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16.git
cd PTPMMNM-KHMT_18-01_Nhom-16

# 2. (Tùy chọn) Tạo tệp cấu hình .env nếu muốn dùng thêm API AI / Google OAuth / SMTP
#    Để trống hoàn toàn hệ thống vẫn chạy 100% Offline trên CPU!
cp .env.example .env

# 3. Build và khởi chạy toàn bộ 4 dịch vụ (Web PHP+React :8000, ASR Python :8001, PostgreSQL :5432, Embed Demo :8002)
docker compose up -d --build
```

Sau khi khởi động xong (~20–40 giây lần đầu), mở trình duyệt tại:
- **Ứng dụng chính S2T Studio:** `http://127.0.0.1:8000`
- **Trang Đặt lịch họp & Google Calendar/Email:** `http://127.0.0.1:8000/schedules`
- **OBS Overlay phụ đề trực tiếp:** `http://127.0.0.1:8000/overlay`
- **Dịch vụ Python ASR & AI Health:** `http://127.0.0.1:8001/health`
- **Trang nhúng tra cứu độc lập (Embed Demo):** `http://127.0.0.1:8002`

### 1.3 Cài đặt S2T Browser Extension (Chrome / Edge — Thu âm cuộc gọi & Transcript Realtime)
1. Mở trình duyệt Chrome hoặc Edge, truy cập **`chrome://extensions`** (hoặc **`edge://extensions`**).
2. Bật chế độ **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Nhấn **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục **`browser-extension/`** trong mã nguồn dự án.
4. Ghim biểu tượng **S2T** lên thanh công cụ trình duyệt:
   - Mở bất kỳ tab **YouTube, Google Meet, Discord, Zoom, Microsoft Teams** → bấm **S2T Live** hoặc icon **S2T**.
   - Bấm **Thu âm Tab** để nhận dạng trực tiếp âm thanh tab (không cần micro, dùng tai nghe bình thường), bật thêm **`+ Mic (Bạn)`** khi họp để tách riêng giọng **Bạn** vs **Đối phương**, hoặc bật **`Dịch → VI / EN`** để dịch song ngữ trực tiếp.
   - Bấm **Đóng & Lưu** để lưu toàn bộ câu thoại & tệp âm thanh vào cơ sở dữ liệu S2T.

### 1.4 Cách 2 — Cài đặt trực tiếp không dùng Docker (Ubuntu / Windows)
- **Ubuntu Linux (bàn giao chéo từ CSDL rỗng):**
  ```bash
  ./scripts/setup.sh
  ./scripts/run.sh
  ```
- **Windows PowerShell (dùng SQLite siêu nhẹ):**
  ```powershell
  .\scripts\setup.ps1
  .\scripts\run.ps1
  ```

### 1.5 Biến môi trường tùy chọn (`.env`)
| Biến môi trường | Mặc định | Mô tả |
|---|---|---|
| `ASR_MODEL` | `small` | Model `faster-whisper` (`int8` CPU) dùng cho chép lời bản ghi đầy đủ |
| `NINEROUTER_URL` / `NINEROUTER_API_KEY` | *(tùy chọn)* | Router AI mặc định cho Dịch, Phân tích tóm tắt, Chatbot & Phân loại AI |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | *(tùy chọn)* | API AI miễn phí dự phòng (có thể nhập trực tiếp trên giao diện trình duyệt) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | *(tùy chọn)* | Bật đăng nhập Google OAuth 2.0 đồng bộ Google Calendar & gửi Gmail tự động |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | *(tùy chọn)* | Gửi email nhắc lịch họp trực tiếp qua SMTP (Gmail App Password) |

---

## 2. Thông tin Nhóm 16 & Phân công thực hiện

- **Môn học:** Phát triển phần mềm mã nguồn mở — Lớp **KHMT 18-01**
- **Đề tài:** Đề tài 10 — Kho ghi âm có chép lời và tra cứu

| STT | Họ và tên | Tài khoản GitHub | Vai trò & Phụ trách chính |
|---:|---|---|---|
| 1 | **Ngô Việt Anh** | [`@ngovanh190806`](https://github.com/ngovanh190806) | **Trưởng nhóm** — Kiến trúc tổng thể, Python FastAPI ASR (`faster-whisper` + `sherpa-onnx` Zipformer-VI + DeepFilterNet3), Cửa sổ nổi PiP & Extension Dual-Stream, tích hợp AI & kiểm soát chất lượng. |
| 2 | **Nguyễn Tấn Đạt** | [`@DatNguyen-Git`](https://github.com/DatNguyen-Git) | **Backend & Database** — PHP 8.2 REST API, PostgreSQL 16 (`tsvector` + `unaccent`), xác thực MIME `finfo_file`, Đặt lịch hẹn & Google OAuth/Calendar/Email, quản trị kho GitHub & CI/Release. |
| 3 | **Nguyễn Tuấn Vũ** | [`@Tuan-Vu-1801`](https://github.com/Tuan-Vu-1801) | **Frontend & UX/UI** — Giao diện S2T Studio (React 19 + Tailwind CSS + Waveform Canvas), bố cục 2 cột chia đôi, hệ thống bảng điều khiển, OBS Overlay, Embed Widget & kiểm thử E2E. |

---

## 3. Chức năng chính của S2T Studio

### 3.1 Đáp ứng trọn vẹn 5 nhóm yêu cầu bắt buộc (Đề tài 10)
1. **Quản lý kho bản ghi:** Tạo/lọc chủ đề (`topics`), lưu bản ghi kèm tên, ngày thu, nguồn và xác nhận đồng ý của người nói (`consent_confirmed`), phân quyền (`editor` / `admin` / `viewer`).
2. **Tải tệp & tạo lời chép an toàn:** Kiểm tra định dạng MIME thực tế phía máy chủ bằng `finfo_file()`, giới hạn dung lượng/thời lượng, theo dõi trạng thái **`pending` → `processing` → `done` / `error`**. Khi dịch vụ ASR lỗi hoặc quá thời gian chờ, hệ thống **giữ nguyên tệp đã tải** và cho phép **Thử lại** cập nhật đúng `recording.id` (không tạo bản ghi trùng).
3. **Hiệu đính & lưu lời chép đồng bộ:** Giao diện 2 cột (trái: trình phát video/audio + sóng âm Canvas; phải: lời chép đồng bộ cuộn theo giọng nói), hỗ trợ sửa từng câu hoặc toàn văn, ghi `transcript_edited_at` và **cập nhật chỉ mục tìm kiếm tức thì**.
4. **Tìm kiếm & mở bản ghi:** Tìm kiếm lai (Từ khóa có/không dấu + Ngữ nghĩa) trên PostgreSQL `tsvector` + `unaccent`, hiển thị đoạn trích nổi bật `<mark>` và mở thẳng đúng đoạn thoại.
5. **Xuất bản & nhúng tái sử dụng:** Sao chép nhanh, xuất `.TXT`, `.SRT`, `.VTT`, `.ASS`; cung cấp **trang nhúng độc lập (`embed-demo/`)** đồng bộ hoàn toàn khi sửa hoặc xóa bản ghi (`/audio.php` trả HTTP `404` ngay sau khi xóa).

### 3.2 Các tính năng nâng cao đã hoàn thiện
- **Nhận dạng Tiếng Việt thời gian thực siêu tốc (`~120ms` trên CPU):** Kết hợp **`sherpa-onnx` Zipformer-VI-30M-INT8** (6.000 giờ giọng Việt) và **`faster-whisper` (`int8` + Silero VAD)**, tự động nhận diện ngôn ngữ (`AUTO`), in từng chữ mượt mà và tự ghép thành câu hoàn chỉnh.
- **Tăng cường & lọc ồn giọng nói (Speech Enhancement):** Tích hợp **DeepFilterNet3** (48kHz neural denoiser chạy CPU) + chuẩn hóa âm lượng FFmpeg, hỗ trợ so sánh A/B trực tiếp giữa bản gốc và bản đã lọc ồn.
- **Phân tách nhiều người nói (Speaker Diarization):** Tự động tách người nói theo đặc trưng giọng nói và cho phép đổi tên người nói hàng loạt trên toàn bộ phân đoạn & tệp phụ đề.
- **S2T Browser Extension & Cửa sổ nổi PiP đồng bộ:** Thu âm trực tiếp tab YouTube/Meet/Discord/Zoom (hỗ trợ Dual-Stream tách riêng **Tab** và **Mic của Bạn**), tự nhận tên người đang nói, tự phát hiện luồng `m3u8`/audio, dịch song ngữ trực tiếp và lưu thẳng về database.
- **Trợ lý AI toàn diện:** Báo cáo **Phân tích & Tóm tắt AI** có cấu trúc (Tổng quan, Ý chính, Hành động, Smart Tags), **Dịch đa ngôn ngữ đồng thời** (kèm Từ điển thuật ngữ Glossary), **Phân loại & Sắp xếp kho tự động**, và **Trợ lý Trí nhớ S2T** (tìm lại đúng bản ghi & mốc thời gian khi quên tên tệp, có rào chắn chỉ trả lời nội dung trong kho S2T).
- **Đặt lịch họp & Nhắc lịch tự động:** Đăng nhập Google (Google Identity Services / OAuth 2.0), đồng bộ **Google Calendar**, gửi **Email nhắc lịch** (Gmail API / SMTP), tải tệp lịch **`.ICS`** chuẩn RFC 5545, và bộ máy nhắc trực tiếp trên trình duyệt (Desktop Notification + chuông báo + banner nổi).

---

## 4. Kiến trúc hệ thống & Luồng dữ liệu

```mermaid
flowchart LR
    U["Người dùng (Web / Extension / Mobile)"] <-->|"HTTP / JSON / PiP"| PHP["Web PHP 8.2 + React 19 (:8000)\nXác thực MIME, Nghiệp vụ, API, Google OAuth"]
    PHP <-->|"HTTP / JSON (/transcribe, /transcribe-stream,\n/enhance, /analyze, /translate, /chat-search)"| PY["Dịch vụ Python FastAPI ASR & AI (:8001)\nsherpa-onnx Zipformer-VI / faster-whisper / DeepFilterNet3"]
    PHP <-->|"SQL (PDO)"| DB[("PostgreSQL 16\ntopics + recordings + schedules +\ntsvector/unaccent (hoặc SQLite)")]

    SRC["Nguồn nhập:\nTải tệp / Micro / YouTube /\nExtension Tab Capture"] --> U
    PHP -->|"Lưu / Xóa đồng bộ"| STORE["Kho tệp âm thanh\nstorage/audio/*.wav"]
    PHP -->|"Public Search API (CORS)\n+ /audio.php"| EMBED["Ứng dụng nhúng độc lập\nembed-demo/ (:8002)"]
```

---

## 5. Kiểm thử tự động, Đánh giá WER & Giấy phép mã nguồn mở

### 5.1 Chạy kiểm thử tự động & Đánh giá WER
```bash
# Kiểm thử E2E luồng PHP <-> Python <-> PostgreSQL:
./scripts/test.sh

# Đánh giá WER / CER trên tập mẫu:
python3 asr-python/eval_wer.py --offline
```

### 5.2 Kết quả đánh giá mẫu & Phân tích 1 ca ĐÚNG / 1 ca CHƯA ĐẠT
Báo cáo chi tiết tại [**`samples/eval_report.md`**](samples/eval_report.md) (WER tổng hợp: **`1.72%`** — 1/58 từ sai lệch):

| Mẫu kiểm thử | Nguồn | Số từ | Từ sai | WER | Trạng thái |
|---|---|---:|---:|---:|---|
| `demo_common_voice_01` | Tập chuẩn tiếng Việt (CC0-1.0) | 17 | 0 | **0.00%** | **Đạt (Ca ĐÚNG)** |
| `demo_terms_postgres` | Tự thu Nhóm 16 (thuật ngữ kỹ thuật) | 18 | 0 | **0.00%** | Đạt |
| `demo_an_anh` | Tự thu Nhóm 16 (chứa tên riêng `"An"`) | 23 | 1 | **4.35%** | **Chưa đạt (Ca demo hiệu đính)** |

- **Ca ĐÚNG (`demo_common_voice_01`):** Câu sử dụng từ vựng tiếng Việt phổ thông, phát âm rõ, nhận dạng chính xác `100%` (`WER = 0.00%`).
- **Ca CHƯA ĐẠT (`demo_an_anh`):** Tên riêng ngắn **"An"** bị nhận dạng nhầm thành **"Anh"** do âm cuối `/n/` và `/ɲ/` gần nhau. Khi hiệu đính **"Anh" → "An"** và bấm **Lưu**, hệ thống cập nhật ngay chỉ mục tìm kiếm giúp tra cứu **"An"** trả về đúng bản ghi kèm `<mark>An</mark>`.

### 5.3 Kiểm kê 4 lớp giấy phép mã nguồn mở
Chi tiết đầy đủ xem tại [**`THIRD_PARTY_LICENSES.md`**](THIRD_PARTY_LICENSES.md) và nhật ký đồng ý người nói tại [**`samples/consent_log.md`**](samples/consent_log.md):
1. **Mã nguồn dự án:** `MIT License` ([`LICENSE`](LICENSE)).
2. **Thư viện & Runtime:** PHP 8.2 (`PHP License 3.01`), PostgreSQL 16 (`PostgreSQL License`), React 19 & Vite & Tailwind CSS (`MIT`), FastAPI & `faster-whisper` (`MIT`), `sherpa-onnx` (`Apache-2.0`), DeepFilterNet3 (`MIT / Apache-2.0`).
3. **Trọng số mô hình ASR:** `sherpa-onnx-zipformer-vi-30M-int8` (`Apache-2.0`), `faster-whisper` (`MIT`).
4. **Dữ liệu kiểm thử:** Mozilla Common Voice tiếng Việt (`CC0-1.0`) và bản ghi tự thu có xác nhận đồng ý của Nhóm 16 (`CC0-1.0`).

---

## 6. Nhúng độc lập (`embed-demo/`) & Cấu trúc dự án

### 6.1 Nhúng ô tra cứu sang trang web độc lập
```html
<div id="nhom16-voice-widget" data-api-base="http://127.0.0.1:8000"></div>
<script src="http://127.0.0.1:8002/widget.js"></script>
```

### 6.2 Cấu trúc thư mục chính
```text
├── web-frontend/        # Giao diện S2T Studio (React 19 + TypeScript + Tailwind CSS)
├── web-php/             # Backend PHP 8.2 REST API, PostgreSQL PDO, Google OAuth & Calendar
├── asr-python/          # Dịch vụ FastAPI ASR (sherpa-onnx, faster-whisper, DeepFilterNet3, AI)
├── browser-extension/   # Tiện ích Chrome/Edge MV3 (Dual-Stream, bắt m3u8/audio, cửa sổ nổi)
├── embed-demo/          # Ứng dụng web nhúng tra cứu độc lập (:8002)
├── database/migrations/ # Khởi tạo lược đồ PostgreSQL (tsvector + unaccent)
├── scripts/             # Kịch bản cài đặt, chạy và kiểm thử tự động (Linux & Windows)
├── docs/                # API_CONTRACT.md, TEAM_SPLIT.md
└── docker-compose.yml   # Dựng trọn bộ 4 container chỉ với 1 lệnh
```

- **Hợp đồng API PHP ↔ Python:** [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)
- **Phân công chi tiết 3 thành viên:** [`docs/TEAM_SPLIT.md`](docs/TEAM_SPLIT.md)
- **Quy trình đóng góp & kiểm thử:** [`CONTRIBUTING.md`](CONTRIBUTING.md)
