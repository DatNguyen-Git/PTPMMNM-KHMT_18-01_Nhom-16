#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${REPO_ROOT}/.agents/skills"
DEST="${HOME}/.agents/skills"

mkdir -p "$DEST"
cp -R "${SRC}/." "$DEST/"
echo "==> Đã cài đặt toàn bộ Agent Skills Nhóm 16 vào ${DEST}"
