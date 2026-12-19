# Nhật ký nguồn dữ liệu & Xác nhận đồng ý người nói (Consent Log)

Tài liệu này ghi nhận nguồn gốc, phiên bản, quyền sử dụng và xác nhận đồng ý cho toàn bộ tệp âm thanh mẫu dùng trong phát triển, đánh giá WER và bảo vệ Đề tài 10.

## 1. Dữ liệu ngoài (Mozilla Common Voice — Tiếng Việt)
- **Nguồn:** Mozilla Common Voice (`vi`, phiên bản tham chiếu `common_voice_17_0` / Mozilla Data Collective — <https://datacollective.mozillafoundation.org>)
- **Giấy phép:** `CC0-1.0` (Public Domain Dedication)
- **Cách lấy:** Tải bộ `Common Voice Vietnamese` từ Mozilla Data Collective, chọn 3–5 mẫu ngắn (`< 15s`), định dạng `.wav`/`.mp3` để kiểm thử độc lập trên máy cài đặt. Để tránh phụ thuộc mạng khi chạy kiểm thử tự động trên Ubuntu sạch, kho mã nguồn đính kèm sẵn các tệp WAV mẫu nhẹ trong `samples/audio/`.

## 2. Danh mục tệp mẫu đi kèm kho mã nguồn (`samples/audio/`)

| Tệp | Nguồn | Đồng ý người nói | Thời lượng | Mục đích | Giấy phép |
|---|---|---|---:|---|---|
| `demo_an_anh.wav` | Mẫu tự tạo/tự thu Nhóm 16 | Có (`consent_confirmed = true`) | ~2.0s | Ca demo bảo vệ: ASR chép `"Anh"`, sửa thành `"An"` và tra cứu | CC0-1.0 |
| `demo_common_voice_01.wav` | Mẫu kiểm thử tiếng Việt chuẩn | Có (`consent_confirmed = true`) | ~2.0s | Ca đánh giá WER đạt 0% lỗi | CC0-1.0 |
| `demo_terms_postgres.wav` | Mẫu thuật ngữ kỹ thuật Nhóm 16 | Có (`consent_confirmed = true`) | ~2.0s | Kiểm thử tên riêng & thuật ngữ (`FastAPI`, `PostgreSQL`) | CC0-1.0 |
| `invalid_fake.wav` | Tệp văn bản đổi đuôi `.wav` | N/A | 0s | Ca kiểm thử bảo mật: kiểm tra PHP từ chối MIME sai định dạng | CC0-1.0 |

## 3. Chính sách an toàn tải lên trong ứng dụng
- Người dùng bắt buộc tick xác nhận có sự đồng ý của người nói (`consent_confirmed = 1`) khi tải bản ghi lên.
- Máy chủ PHP kiểm tra định dạng thực tế bằng `finfo_file()` (chỉ chấp nhận `audio/wav`, `audio/mpeg`, `audio/ogg`, `audio/flac`, `audio/mp4`, `audio/webm`) và giới hạn độ dài tối đa `MAX_AUDIO_DURATION_SEC` (mặc định `120` giây) và dung lượng `MAX_AUDIO_SIZE_MB` (mặc định `20 MB`).

## 4. Dữ liệu giọng người thật công khai (v5.0.0 — Không dùng AI TTS)

| Tệp | Nguồn & Dataset gốc | Thời lượng | Mục đích | Giấy phép |
|---|---|---:|---|---|
| `real_vi_fleurs_metro.wav` | Google FLEURS `vi_vn` (`vi_vn_0006.wav`, HuggingFace `FluidInference/fleurs-full`) | 22.56s | Mẫu giọng người thật Tiếng Việt chuẩn | CC-BY-4.0 |
| `real_vi_fleurs_history.wav` | Google FLEURS `vi_vn` (`vi_vn_0009.wav`, HuggingFace `FluidInference/fleurs-full`) | 16.38s | Mẫu giọng người thật Tiếng Việt lịch sử | CC-BY-4.0 |
| `real_en_fleurs_theories.wav` | Google FLEURS `en_us` (`en_us_0015.wav`, HuggingFace `FluidInference/fleurs-full`) | 15.56s | Mẫu giọng người thật Tiếng Anh học thuật | CC-BY-4.0 |
| `real_noisy_wind.wav` | Microsoft DNS-Challenge Interspeech 2020 (`clnsp205_wind_407027_1_snr1_tl-24_fileid_170.wav`) | 10.00s | Kiểm thử lọc tiếng gió mạnh bằng DeepFilterNet3 | CC-BY-4.0 |
| `real_noisy_fan.wav` | Microsoft DNS-Challenge Interspeech 2020 (`clnsp47_fan_out_83867_5_snr4_tl-34_fileid_277.wav`) | 10.00s | Kiểm thử lọc tiếng quạt nền bằng DeepFilterNet3 | CC-BY-4.0 |
| `real_noisy_cafe.wav` | Microsoft DNS-Challenge Real Recordings (`ms_realrec_headset_cafe_spk1_1.wav`) | 11.08s | Kiểm thử giọng họp thực tế tại quán cà phê | CC-BY-4.0 |
