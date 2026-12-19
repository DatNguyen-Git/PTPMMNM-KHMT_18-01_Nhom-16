#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PYTHON_BIN="${REPO_ROOT}/asr-python/.venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="python3"
fi

PIDS=()
cleanup() {
  echo ""
  echo "==> Đang dừng tất cả dịch vụ..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM

echo "==> Khởi chạy Python ASR service tại http://127.0.0.1:8001 ..."
PYTHONPATH="${REPO_ROOT}/asr-python" "$PYTHON_BIN" -m uvicorn app.main:app --host 127.0.0.1 --port 8001 &
PIDS+=($!)

echo "==> Khởi chạy PHP Web app tại http://127.0.0.1:8000 ..."
php -S 127.0.0.1:8000 -t "${REPO_ROOT}/web-php/public" &
PIDS+=($!)

echo "==> Khởi chạy Embed Demo (trang độc lập) tại http://127.0.0.1:8002 ..."
"$PYTHON_BIN" -m http.server 8002 --directory "${REPO_ROOT}/embed-demo" &
PIDS+=($!)

echo ""
echo "=========================================================="
echo "  Ứng dụng chính : http://127.0.0.1:8000"
echo "  Python ASR API : http://127.0.0.1:8001/health"
echo "  Embed Demo     : http://127.0.0.1:8002"
echo "  Nhấn Ctrl+C để dừng toàn bộ."
echo "=========================================================="
wait
