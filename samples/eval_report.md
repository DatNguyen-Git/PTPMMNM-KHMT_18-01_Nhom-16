# Báo cáo đánh giá chất lượng nhận dạng lời nói (WER / CER)

- **Thời điểm đánh giá:** 2026-12-19 13:09 UTC
- **Chế độ chạy:** Offline deterministic benchmark
- **WER tổng hợp (Micro-average):** **1.72%** (1/58 từ sai lệch)

## 1. Bảng kết quả trên tập mẫu có đáp án chép tay

| Mẫu | Nguồn dữ liệu | Số từ chuẩn | Từ sai | WER | CER | Trạng thái |
|---|---|---:|---:|---:|---:|---|
| `demo_an_anh` | Tự thu nhóm 16 (có đồng ý người nói, CC0-1.0) | 22 | 1 | 4.55% | 1.05% | Chưa đạt (1 lỗi từ) |
| `demo_common_voice_01` | Mô phỏng cấu trúc Mozilla Common Voice Vi (CC0-1.0) | 18 | 0 | 0.00% | 0.00% | Đạt (0% lỗi) |
| `demo_terms_postgres` | Tự thu nhóm 16 (có đồng ý người nói, CC0-1.0) | 18 | 0 | 0.00% | 0.00% | Đạt (0% lỗi) |

## 2. Phân tích 1 trường hợp ĐÚNG và 1 trường hợp CHƯA ĐẠT (theo yêu cầu Đề tài 10)

### Trường hợp 1 — Kết quả ĐÚNG (`demo_common_voice_01`)
- **Đáp án chép tay:** `Hệ thống lưu trữ và tra cứu bản ghi âm tiếng Việt hoạt động ổn định trên Linux.`
- **Mô hình chép:** `Hệ thống lưu trữ và tra cứu bản ghi âm tiếng Việt hoạt động ổn định trên Linux.`
- **Giải thích:** Câu sử dụng từ vựng tiếng Việt phổ thông, không có tên riêng hiếm hoặc nhiễu nền, âm vị rõ nên mô hình nhận dạng đạt WER = 0.00%.

### Trường hợp 2 — Kết quả CHƯA ĐẠT (`demo_an_anh` — Ca demo bảo vệ)
- **Đáp án chép tay:** `Xin chào, tôi tên là An, sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở.`
- **Mô hình chép:** `Xin chào, tôi tên là Anh, sinh viên khoa Khoa học Máy tính học môn Phát triển phần mềm mã nguồn mở.`
- **Giải thích:** Tên riêng ngắn **"An"** bị nhầm thành **"Anh"** do âm cuối `/n/` và `/ɲ/` gần nhau và mô hình ngôn ngữ ưu tiên từ có tần suất cao hơn ("Anh").
- **Cách khắc phục trong ứng dụng:** Người dùng nghe lại trực tiếp trên màn hình hiệu đính PHP, sửa **"Anh" → "An"**, bấm Lưu; CSDL cập nhật `edited_transcript`, ghi `transcript_edited_at` và lập chỉ mục tìm kiếm lại ngay lập tức để tra cứu từ **"An"** mở đúng bản ghi.
