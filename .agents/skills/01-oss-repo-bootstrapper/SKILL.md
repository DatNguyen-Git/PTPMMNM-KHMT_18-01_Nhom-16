---
name: oss-repo-bootstrapper
description: >
  Scaffolds a standardized open-source repository structure with governance files,
  environment templates, and cross-platform scripts. Use when initializing an empty
  repo, reorganizing project directories, or setting up contribution templates.
---

# OSS Repo Bootstrapper

## Instructions
1. Inspect existing files in the repository root before creating or overwriting anything.
2. Create standard open-source governance files if missing: `README.md`, `LICENSE`, `CONTRIBUTING.md`, `THIRD_PARTY_LICENSES.md`, `.gitignore`, `.env.example`, and `.github/PULL_REQUEST_TEMPLATE.md`.
3. Separate source code, database migrations, automation scripts, sample datasets, and standalone reuse demos into dedicated top-level directories.
4. Populate `.gitignore` to block `.env`, `*.local`, `vendor/`, `.venv/`, `__pycache__/`, cache directories, and user-uploaded media.
5. Verify that `.env.example` contains every required environment variable with safe placeholder values.

## Guardrails
-











 Never generate real credentials, tokens, or machine-specific absolute paths.
- Ask the user to confirm the primary project license (MIT, Apache-2.0, GPL-3.0) if `LICENSE` is empty.