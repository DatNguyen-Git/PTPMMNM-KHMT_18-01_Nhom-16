# Phân công công việc đều cho 3 thành viên — Nhóm 16 (Đề tài 10)

| Thành viên | Vai trò | GitHub | Tiền tố nhánh | Phạm vi phụ trách chính |
|---|---|---|---|---|
| **Ngô Việt Anh** | Nhóm trưởng | `@ngovanh190806` | `vietanhnv/*` | Dịch vụ Python ASR (`asr-python/`), bộ mẫu âm thanh & đáp án chép tay (`samples/`), script đánh giá WER (`eval_wer.py`), hợp đồng API (`docs/API_CONTRACT.md`), bộ hồ sơ OSS & 4 lớp giấy phép (`LICENSE`, `CONTRIBUTING.md`, `THIRD_PARTY_LICENSES.md`, PR template). |
| **Nguyễn Tấn Đạt** | Thành viên | `@DatNguyen-Git` | `tandatn/*` | Thiết kế CSDL PostgreSQL (`001_init.sql` với `tsvector` + `unaccent` trigger) & SQLite fallback (`001_init_sqlite.sql`), lõi PHP 8 backend (`web-php/src/*`), bảo mật tải tệp (`AudioValidator` dùng `finfo_file()` + thời lượng), cơ chế thử lại không trùng `recording.id` (`AsrClient`), API & xóa đồng bộ (`api.php`, `audio.php`). |
| **Nguyễn Tuấn Vũ** | Thành viên | `@Tuan-Vu-1801` | `tuanvun/*` | Giao diện responsive nghe & hiệu đính cùng màn hình + phím tắt (`web-php/views/`, `web-php/public/assets/`), trang nhúng tra cứu độc lập (`embed-demo/`), bộ kiểm thử tự động E2E 4 ca bảo vệ (`tests/e2e_test.py`), script cài tự động 1 lệnh Ubuntu/Windows/Docker/Skills (`scripts/*`, `docker-compose.yml`, `README.md`). |

## Hướng dẫn người khác / máy khác cài đặt & dùng lại dễ dàng
1. Clone repo: `git clone https://github.com/DatNguyen-Git/PTPMMNM-KHMT_18-01_Nhom-16.git`
2. Cài Agent Skills của nhóm (tùy chọn): `./scripts/install-skills.sh` (Linux/macOS) hoặc `.\scripts\install-skills.ps1` (Windows).
3. Chạy 1 lệnh dựng môi trường & khởi chạy:
   - Ubuntu Linux: `./scripts/setup.sh && ./scripts/run.sh`
   - Docker: `docker compose up --build`
   - Windows: `.\scripts\setup.ps1; .\scripts\run.ps1`
