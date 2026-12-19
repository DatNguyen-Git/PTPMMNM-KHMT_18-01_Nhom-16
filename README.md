# Kho ghi âm có chép lời và tra cứu (Đề tài 10 — Nhóm 16)

Ứng dụng web mã nguồn mở (MIT) cho môn **Phát triển phần mềm mã nguồn mở — KHMT 18-01 (Nhóm 16)**, cho phép tải lên bản ghi âm ngắn, tự động chép lời tiếng Việt qua dịch vụ **Python ASR (HTTP/JSON)**, nghe và hiệu đính lời chép trên cùng màn hình, lập chỉ mục tìm kiếm tức thì trên **PostgreSQL (`tsvector` + `unaccent`)** (hỗ trợ dự phòng **SQLite** siêu nhẹ) và nhúng ô tra cứu sang trang web độc lập.

---

## 1. Tổng quan, Kiến trúc & Tham chiếu Mã nguồn mở (2024–2026)

### Đối tượng sử dụng & Chức năng chính
- **Người dùng:** Sinh viên, giảng viên, nhóm nghiên cứu cần lưu trữ bản ghi âm ngắn (bài giảng, phỏng vấn có đồng ý, ghi chú) và tra cứu nhanh theo từ khóa thay vì nghe lại từ đầu.
- **5 nhóm chức năng cốt lõi (đúng mục 4.1 Đề tài 10):**
  1. **Quản lý kho bản ghi:** Tạo chủ đề, lưu bản ghi (tên, ngày thu, nguồn, xác nhận đồng ý người nói), danh sách lọc chủ đề, trình phát `<audio>`, sửa thông tin và gỡ bản ghi theo quyền (`editor`/`admin`/`viewer`).
  2. **Tải tệp & tạo lời chép:** Kiểm tra định dạng thực tế phía server bằng `finfo_file()` và giới hạn độ dài (`MAX_AUDIO_DURATION_SEC=120`). Hiển thị trạng thái `chờ / đang xử lý / xong / lỗi`; khi Python ASR lỗi/timeout giữ nguyên tệp và cho **Thử lại** cập nhật đúng `recording.id` (**không tạo trùng bản ghi**) hoặc nhập thủ công.
  3. **Hiệu đính & lưu lời chép:** Màn hình nghe và sửa lời chép cùng lúc (có click-to-seek theo mốc thời gian), ghi `transcript_edited_at` và **cập nhật chỉ mục tìm kiếm ngay lập tức**.
  4. **Tìm & mở bản ghi:** Tìm theo từ/cụm từ (hỗ trợ cả có dấu và không dấu tiếng Việt), lọc chủ đề, làm nổi bật đoạn khớp bằng `<mark>`, bấm vào mở đúng âm thanh và bản lời mới nhất.
  5. **Quản lý đầu ra & tái sử dụng:** Sao chép lời chép, tải xuống `.TXT` / `.SRT`, trang mẫu độc lập `embed-demo/` có ô tra cứu dẫn về đúng bản ghi; khi gỡ bản ghi cả tệp âm thanh công khai (`/audio.php` trả `404`) và kết quả tìm kiếm đều cập nhật đồng bộ.

### Sơ đồ kiến trúc
```
[Trình duyệt / embed-demo (:8002)]
        │  HTTP / JSON (CORS)
        ▼
[PHP 8.2+ Web & REST API (:8000)] ──(HTTP multipart/JSON)──► [Python FastAPI ASR (:8001)]
        │                                                       └─ faster-whisper (CTranslate2 int8 CPU)
        │ SQL (PDO)                                                / PhoWhisper / Mock Demo
        ▼
[PostgreSQL 16 (tsvector + unaccent)]   +   [storage/audio/ (tệp âm thanh vật lý)]
   (hoặc SQLite dự phòng cho máy nhẹ)
```

### Tham chiếu các dự án OSS mới nhất (2024–2026)
- **[faster-whisper](https://github.com/SYSTRAN/faster-whisper)** (MIT): CTranslate2 `int8` chạy mượt trên máy CPU-only (<500MB RAM với `tiny`/`base`), nhanh ~4x Whisper gốc.
- **[VinAI PhoWhisper](https://github.com/VinAIResearch/PhoWhisper)** (BSD-3-Clause): Mô hình Whisper tinh chỉnh riêng cho tiếng Việt.
- **[Scriberr](https://github.com/rishikanthc/Scriberr)** (MIT) & **[speaches](https://github.com/speaches-ai/speaches)** (MIT): Mẫu kiến trúc FastAPI ASR và UX đồng bộ phát âm thanh `click-to-seek`.

---

## 2. Cấu hình máy đã kiểm thử & Phiên bản phần mềm

| Môi trường | Phiên bản đã thử | Ghi chú |
|---|---|---|
| **Ubuntu Linux** (chuẩn bàn giao) | Ubuntu 22.04 / 24.04 LTS, RAM ≥ 2 GB, CPU-only | Chạy native PHP 8.2 + PostgreSQL 16 + Python 3.10+ |
| **Windows** | Windows 10 / 11 (PowerShell 5.1+) | Chạy 1 lệnh qua `scripts/setup.ps1` (SQLite mặc định) |
| **Docker** (mọi HĐH) | Docker Engine 24+ & Docker Compose v2 | 1 lệnh `docker compose up --build` |

---

## 3. Cài đặt tự động & Chạy chỉ bằng 1 lệnh

### Cách A — Ubuntu Linux (khuyến nghị cho bàn giao chéo từ CSDL rỗng)
```bash
git clone https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16.git
cd PTPMMNM-KHMT_18-01_Nhom-16

# 1) Cài tự động PHP, PostgreSQL, Python venv và khởi tạo CSDL rỗng:
./scripts/setup.sh
# (Thêm --with-whisper để cài thêm faster-whisper thật; thêm --sqlite nếu máy không dùng PostgreSQL)

# 2) Khởi chạy đồng thời PHP (:8000), Python ASR (:8001) và Embed Demo (:8002):
./scripts/run.sh
```

### Cách B — Docker Compose (1 lệnh trên mọi máy Linux / macOS / Windows)
```bash
docker compose up --build
```

### Cách C — Windows (không cần cài PostgreSQL hay Docker)
```powershell
.\scripts\setup.ps1
.\scripts\run.ps1
```

### Cài toàn bộ Agent Skills của nhóm sang máy khác (1 lệnh)
```bash
# Linux / macOS
./scripts/install-skills.sh
```
```powershell
# Windows PowerShell
.\scripts\install-skills.ps1
```

### Chạy bộ kiểm thử tự động & Đánh giá WER
```bash
# Chạy đủ 4 ca bảo vệ qua PHP <-> Python (An/Anh, MIME sai, Retry không trùng, Xóa đồng bộ)
./scripts/test.sh

# Đánh giá WER trên tập mẫu có đáp án chép tay
python3 asr-python/eval_wer.py --offline
```

---

## 4. Dữ liệu, Mô hình, Giấy phép & Kết quả thử nghiệm
- **Kiểm kê 4 lớp giấy phép:** Xem chi tiết tại [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) (Dự án MIT, Thư viện PHP/FastAPI/faster-whisper, Mô hình `Systran/faster-whisper` MIT & `vinai/PhoWhisper` BSD-3-Clause, Dữ liệu Mozilla Common Voice Vi `CC0-1.0` & mẫu tự thu `CC0-1.0`).
- **Nhật ký nguồn dữ liệu & đồng ý người nói:** Xem [`samples/consent_log.md`](samples/consent_log.md) và [`samples/ground_truth.json`](samples/ground_truth.json).
- **Hợp đồng API PHP ↔ Python:** Xem [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).
- **Kết quả đánh giá WER (1 ca đúng & 1 ca chưa đạt):** Xem [`samples/eval_report.md`](samples/eval_report.md):
  - **Ca ĐÚNG (`demo_common_voice_01`):** WER = `0.00%` trên câu tiếng Việt phổ thông.
  - **Ca CHƯA ĐẠT (`demo_an_anh` — Ca demo bảo vệ):** Mô hình nhận dạng tên riêng **"An"** thành **"Anh"**; sau khi hiệu đính trên web PHP và lưu, tra cứu từ **"An"** trả về ngay đúng bản ghi kèm làm nổi bật `<mark>An</mark>`.

---

## 5. Ví dụ dùng lại (Trang tra cứu độc lập — `embed-demo/`)
1. Mở trang độc lập tại `http://127.0.0.1:8002` (hoặc mở trực tiếp tệp [`embed-demo/index.html`](embed-demo/index.html)).
2. Trang nhúng tệp [`embed-demo/widget.js`](embed-demo/widget.js) trỏ tới API công khai `GET http://127.0.0.1:8000/api.php?action=search&q=...`.
3. Nhập từ vừa hiệu đính (VD: **`An`**) → hiển thị đoạn trích khớp và bấm vào tiêu đề để mở đúng bản ghi + âm thanh ở trang chính (`/?recording_id=<id>`).
4. Thử gỡ bản ghi ở trang chính → tra cứu lại ở `embed-demo/` sẽ lập tức không còn bản ghi đó và đường dẫn `/audio.php?id=<id>` trả `404`.

---

## 6. Phân công nhóm (3 thành viên)
Xem chi tiết phân chia công việc và nhánh Git tại [`docs/TEAM_SPLIT.md`](docs/TEAM_SPLIT.md).
