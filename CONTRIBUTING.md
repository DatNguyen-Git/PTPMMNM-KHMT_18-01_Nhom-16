# Hướng dẫn đóng góp (Contributing Guide)

Cảm ơn bạn đã quan tâm đóng góp cho dự án **Kho ghi âm có chép lời và tra cứu (Đề tài 10 — Nhóm 16)**.

## 1. Quy trình làm việc (Issue → Branch → PR → Review → Release)
1. **Tạo Issue** mô tả rõ lỗi hoặc tính năng cần bổ sung (kèm bước tái hiện nếu là bug).
2. **Tạo nhánh từ `main`** theo quy ước tiền tố thành viên:
   - Việt Anh: `vietanhnv/<type>/<short-desc>`
   - Tấn Đạt: `tandatn/<type>/<short-desc>`
   - Tuấn Vũ: `tuanvun/<type>/<short-desc>`
   - Cộng tác viên ngoài: `feat/<short-desc>` hoặc `fix/<short-desc>`
   - **Tuyệt đối không push trực tiếp lên `main`.**
3. **Viết commit theo chuẩn Conventional Commits:**
   - `feat(asr): add faster-whisper int8 cpu support`
   - `fix(search): re-index transcript after edit`
   - `test(e2e): verify idempotent retry on timeout`
   - `docs(readme): add ubuntu clean-room setup guide`
4. **Chạy kiểm thử tự động trước khi mở PR:**
   - Linux/macOS: `./scripts/test.sh`
   - Windows: `python tests/e2e_test.py`
5. **Mở Pull Request** sử dụng mẫu `.github/PULL_REQUEST_TEMPLATE.md`, liên kết `Closes #<issue_id>` và chờ ít nhất 1 thành viên review trước khi merge.

## 2. Quy chuẩn kỹ thuật bắt buộc
- Tệp shell (`scripts/*.sh`) phải dùng xuống dòng **LF (`\n`)** và bắt đầu bằng `set -euo pipefail`.
- Mọi tính năng tải tệp âm thanh phải kiểm tra MIME bằng `finfo_file()` và giới hạn độ dài (`MAX_AUDIO_DURATION_SEC`).
- Khi thêm thư viện, mô hình AI hoặc bộ dữ liệu mới, bắt buộc cập nhật `THIRD_PARTY_LICENSES.md`.
