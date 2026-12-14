---
name: linux-cleanroom-reproducer
description: >
  Builds and verifies clean-room Linux installation, empty-database initialization,
  and automated smoke tests via Shell scripts. Use when preparing cross-team handover,
  writing setup.sh/test.sh, or debugging environment portability issues.
---

# Linux Clean-Room Reproducer

## Instructions
1. Audit scripts and configs for OS-specific assumptions (Windows `C:\` paths, CRLF `\r\n` line endings, hardcoded user home directories).
2. Create executable Bash scripts (`chmod +x`) in `scripts/`: `setup.sh` (install deps, copy `.env.example`, migrate empty DB), `run.sh` (start services and poll healthchecks), and `test.sh` (run end-to-end integration tests).
3. Enforce LF line endings on all `.sh` files and validate a fresh clone workflow from an empty database.

## Guardrails
- Scripts must use `set -euo pipefail` and fail fast with clear error messages when prerequisites are missing.