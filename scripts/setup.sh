#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

USE_SQLITE=0
INSTALL_WHISPER=0
for arg in "$@"; do
  case "$arg" in
    --sqlite) USE_SQLITE=1 ;;
    --with-whisper) INSTALL_WHISPER=1 ;;
  esac
done

echo "==> [1/5] Kiểm tra & cài đặt phụ thuộc hệ thống (Ubuntu/Debian)..."
if command -v apt-get >/dev/null 2>&1; then
  MISSING=()
  command -v php >/dev/null 2>&1 || MISSING+=(php php-cli php-pgsql php-sqlite3 php-curl php-mbstring php-xml)
  command -v python3 >/dev/null 2>&1 || MISSING+=(python3 python3-venv python3-pip)
  if [ "$USE_SQLITE" -eq 0 ] && ! command -v psql >/dev/null 2>&1; then
    MISSING+=(postgresql postgresql-contrib)
  fi
  if [ "${#MISSING[@]}" -gt 0 ]; then
    sudo apt-get update -y
    sudo apt-get install -y "${MISSING[@]}"
  fi
fi

echo "==> [2/5] Tạo tệp cấu hình .env từ .env.example..."
if [ ! -f .env ]; then
  cp .env.example .env
fi
if [ "$USE_SQLITE" -eq 1 ]; then
  sed -i 's/^DB_CONNECTION=.*/DB_CONNECTION=sqlite/' .env
fi

mkdir -p storage/audio

echo "==> [3/5] Khởi tạo CSDL từ trạng thái rỗng..."
if grep -q '^DB_CONNECTION=sqlite' .env; then
  rm -f storage/voice_archive.sqlite
  python3 -c "import sqlite3, pathlib; c=sqlite3.connect('storage/voice_archive.sqlite'); c.executescript(pathlib.Path('database/migrations/001_init_sqlite.sql').read_text(encoding='utf-8')); c.close()"
  echo "    SQLite initialized at storage/voice_archive.sqlite"
else
  sudo service postgresql start || true
  sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='voice_user'" | grep -q 1 ||     sudo -u postgres psql -c "CREATE USER voice_user WITH PASSWORD 'voice_pass';"
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='voice_archive'" | grep -q 1 ||     sudo -u postgres psql -c "CREATE DATABASE voice_archive OWNER voice_user;"
  sudo -u postgres psql -d voice_archive -f database/migrations/001_init.sql
  sudo -u postgres psql -d voice_archive -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO voice_user; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO voice_user;"
  echo "    PostgreSQL database 'voice_archive' initialized cleanly."
fi

echo "==> [4/5] Tạo môi trường ảo Python ASR (asr-python/.venv)..."
python3 -m venv asr-python/.venv
asr-python/.venv/bin/pip install --upgrade pip >/dev/null
asr-python/.venv/bin/pip install -r asr-python/requirements.txt
if [ "$INSTALL_WHISPER" -eq 1 ]; then
  echo "    Đang cài đặt faster-whisper (CTranslate2 CPU int8)..."
  asr-python/.venv/bin/pip install -r asr-python/requirements-whisper.txt
fi

echo "==> [5/5] Hoàn tất cài đặt! Chạy ứng dụng bằng: ./scripts/run.sh hoặc kiểm thử: ./scripts/test.sh"
