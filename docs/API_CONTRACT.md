# Hợp đồng giao tiếp API (PHP ↔ Python ASR & Public Search API)

Tài liệu này mô tả đầy đủ cấu trúc yêu cầu (request), phản hồi (response), mã lỗi và cơ chế thử lại không trùng bản ghi giữa tầng **PHP Web** và dịch vụ **Python ASR**.

---

## 1. Python ASR Service (`http://127.0.0.1:8001`)

### 1.1 Kiểm tra sức khỏe — `GET /health`
**Response (`200 OK`):**
```json
{
  "status": "ok",
  "engine": "faster-whisper",
  "model": "tiny",
  "device": "cpu"
}
```

### 1.2 Nhận dạng giọng nói — `POST /transcribe`
- **Content-Type:** `multipart/form-data`
- **Các trường:**
  - `file` *(bắt buộc)*: Tệp âm thanh hợp lệ (`.wav`, `.mp3`, `.ogg`, `.flac`, `.m4a`, `.webm`).
  - `recording_id` *(tùy chọn)*: ID bản ghi từ PHP để đối chiếu log.
  - `language` *(tùy chọn, mặc định `"vi"`)*: Mã ngôn ngữ ISO-639-1.
  - `simulate_error` *(tùy chọn, chỉ dùng kiểm thử)*: `"timeout"` (trả `504`) hoặc `"fail"` (trả `500`).

**Ví dụ `curl`:**
```bash
curl -X POST http://127.0.0.1:8001/transcribe \
  -F "recording_id=1" \
  -F "language=vi" \
  -F "file=@samples/audio/demo_an_anh.wav"
```

**Response thành công (`200 OK`):**
```json
{
  "recording_id": "1",
  "status": "done",
  "text": "Xin chào, tôi tên là Anh, sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở.",
  "segments": [
    { "start": 0.0, "end": 1.1, "text": "Xin chào, tôi tên là Anh," },
    { "start": 1.1, "end": 2.2, "text": "sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở." }
  ],
  "language": "vi",
  "duration_sec": 2.2,
  "model": "mock-deterministic-vi",
  "latency_ms": 18
}
```

**Response lỗi (`400` / `500` / `504`):**
```json
{
  "detail": "ASR service timeout simulated"
}
```

### 1.3 Xử lý lỗi & Thử lại không tạo bản ghi trùng (Idempotent Retry)
1. Khi người dùng tải tệp lên `POST /api.php?action=upload`, PHP kiểm tra MIME (`finfo_file`) + thời lượng (`<= MAX_AUDIO_DURATION_SEC`), lưu tệp vào `storage/audio/`, chèn **duy nhất 1 bản ghi** (`status = 'pending'`), chuyển `status = 'processing'` rồi gọi Python ASR với `CURLOPT_TIMEOUT = ASR_TIMEOUT_SECONDS`.
2. Nếu Python ASR trả lỗi (`5xx`), hết thời gian chờ (`timeout`), hoặc không kết nối được:
   - PHP **giữ nguyên tệp âm thanh đã lưu** và cập nhật bản ghi hiện có thành `status = 'error'`, ghi `error_message`.
   - Giao diện hiển thị rõ trạng thái lỗi, nút **"Thử lại nhận dạng"** (`POST /api.php?action=retry&id=<id>`) và cho phép nhập/sửa lời chép thủ công.
3. Khi gọi `POST /api.php?action=retry&id=<id>`, PHP đọc lại `audio_path` của chính `recording.id` đó, gọi lại Python ASR và **`UPDATE recordings SET ... WHERE id = :id`** — tuyệt đối **không `INSERT`** bản ghi mới.

---

## 2. PHP Web & Public Search API (`http://127.0.0.1:8000/api.php`)

Tất cả các endpoint hỗ trợ CORS (`Access-Control-Allow-Origin: *`) để phục vụ trang nhúng độc lập `embed-demo/`.

| Endpoint | Method | Mô tả |
|---|---|---|
| `/api.php?action=health` | `GET` | Trạng thái DB (`pgsql`/`sqlite`) và cấu hình ASR |
| `/api.php?action=topics` | `GET` / `POST` | Liệt kê hoặc tạo chủ đề mới |
| `/api.php?action=recordings&topic_id=&q=` | `GET` | Danh sách bản ghi (kèm lọc chủ đề / tìm kiếm) |
| `/api.php?action=recording&id=N` | `GET` | Chi tiết bản ghi kèm mảng `segments` |
| `/api.php?action=upload` | `POST` | Tải tệp âm thanh + xác thực MIME/độ dài + gọi ASR |
| `/api.php?action=retry&id=N` | `POST` | Thử lại ASR trên đúng `id` hiện có (không tạo trùng) |
| `/api.php?action=update_transcript&id=N` | `POST` | Lưu lời chép đã hiệu đính, cập nhật `transcript_edited_at` & chỉ mục tìm kiếm |
| `/api.php?action=delete&id=N` | `POST` | Xóa đồng bộ bản ghi trong CSDL + tệp vật lý trong `storage/audio/` (yêu cầu quyền `editor`/`admin`) |
| `/api.php?action=search&q=&topic_id=` | `GET` | API tra cứu công khai trả về `snippet_html` có thẻ `<mark>`, `audio_url`, `detail_url` |
| `/api.php?action=export&id=N&format=txt\|srt` | `GET` | Tải xuống bản lời đã hiệu đính dạng `.txt` hoặc `.srt` |
| `/audio.php?id=N` | `GET` | Phát trực tuyến tệp âm thanh (trả `404` ngay khi bản ghi bị xóa) |

## 3. Endpoints AI mở rộng (v1.1)
- **`POST /analyze` (Python `:8001`)** & **`POST /api.php?action=analyze&id=N` (PHP `:8000`):** Sinh `summary`, `tags` (Smart Tags), `suggested_topic` qua Gemini Free API → Ollama → Offline Vietnamese NLP fallback.
- **`POST /semantic-search` (Python `:8001`)** & **`GET /api.php?action=search&mode=hybrid&sort=newest|oldest|duration_desc|duration_asc|title_asc&status=&tag=`:** Tìm kiếm lai từ khóa + ngữ nghĩa TF-IDF, lọc thẻ AI và sắp xếp đa tiêu chí.
- **MVSEP Denoise trên `POST /transcribe`:** Truyền thêm trường `denoise=1` để tách giọng nói qua MVSEP Free API (khi có `MVSEP_API_KEY`).
