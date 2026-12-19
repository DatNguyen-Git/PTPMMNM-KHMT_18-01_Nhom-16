#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PYTHON_BIN="${REPO_ROOT}/asr-python/.venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="python3"
fi

export ASR_ENGINE="${ASR_ENGINE:-mock}"

PIDS=()
cleanup() {
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM

echo "==> Khởi chạy Python ASR (:8001) và PHP Web (:8000) cho kiểm thử E2E..."
PYTHONPATH="${REPO_ROOT}/asr-python" "$PYTHON_BIN" -m uvicorn app.main:app --host 127.0.0.1 --port 8001 >/tmp/nhom16_asr.log 2>&1 &
PIDS+=($!)
php -S 127.0.0.1:8000 -t "${REPO_ROOT}/web-php/public" >/tmp/nhom16_php.log 2>&1 &
PIDS+=($!)

for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8001/health >/dev/null 2>&1 && curl -fsS "http://127.0.0.1:8000/api.php?action=health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

echo "==> Chạy bộ kiểm thử tự động 4 ca bảo vệ (PHP <-> Python)..."
"$PYTHON_BIN" tests/e2e_test.py

echo "==> Chạy đánh giá WER trên bộ mẫu có đáp án chép tay..."
"$PYTHON_BIN" asr-python/eval_wer.py --url http://127.0.0.1:8001
