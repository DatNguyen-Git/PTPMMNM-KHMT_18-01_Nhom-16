---
name: secrets-supply-chain-guard
description: >
  Scans repositories for leaked credentials, tracked .env files, unredacted personal
  data (PII), and risky dependencies. Use before committing code, publishing sample
  datasets, or creating a public release.
---

# Secrets & Supply-Chain Guard

## Instructions
1. Check `git ls-files` to ensure `.env`, private keys (`*.pem`, `*.key`), and credential files are not tracked.
2





. Scan tracked files for API key prefixes (`sk-`, `AKIA`, `ghp_`), hardcoded passwords, and connection strings.
3. Inspect sample datasets (`samples/`, fixtures, SQL dumps) to verify PII is anonymized and media files have documented consent or open licenses.
4. Move any discovered secrets to `.env.example` placeholders and unstage sensitive files.

## Guardrails
- Never print full discovered secret values in logs or summaries; mask all but the first 4 characters.