## Mô tả thay đổi
<!-- Mô tả ngắn gọn mục đích của Pull Request này -->

- Liên kết Issue: Closes #

## Loại thay đổi
- [ ] `feat`: Tính năng mới
- [ ] `fix`: Sửa lỗi
- [ ] `docs`: Cập nhật tài liệu / README / Giấy phép
- [ ] `test`: Bổ sung hoặc cập nhật kiểm thử
- [ ] `chore`: Cấu hình, script, CI/CD

## Danh mục kiểm tra bắt buộc (Đề tài 10 — Nhóm 16)
- [ ] Nhánh tuân thủ tiền tố thành viên (`vietanhnv/*`, `tandatn/*`, `tuanvun/*`) và không push trực tiếp lên `main`
- [ ] Đã chạy kiểm thử tự động (`./scripts/test.sh` hoặc `python tests/e2e_test.py`) và đạt 100%
- [ ] Không tạo bản ghi trùng khi thử lại nhận dạng (idempotent retry trên cùng `recording.id`)
- [ ] Đã kiểm tra bảo mật tệp âm thanh (`finfo_file()` + giới hạn độ dài) và xóa đồng bộ DB + tệp đĩa
- [ ] Các tệp shell (`scripts/*.sh`) dùng LF line endings và `set -euo pipefail`
- [ ] Đã cập nhật `THIRD_PARTY_LICENSES.md` nếu có thêm thư viện / mô hình / dữ liệu mới
