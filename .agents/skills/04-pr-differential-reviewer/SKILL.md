---
name: pr-differential-reviewer
description: >
  Performs structured code review on Git diffs, checking logic regressions, error
  handling, security boundaries, and test evidence. Use when reviewing a pull request,
  auditing branch changes before merge, or validating a bug fix.
---

# PR Differential Reviewer

## Instructions
1. Run `git diff main...HEAD` and list all modified files and behavioral changes.
2. Check four dimensions: Correctness & Edge Cases (validation, timeouts, idempotent retries), Interface Contracts (JSON/SQL compatibility), Security & Privacy (parameterized SQL, MIME checks, XSS, secrets), and Test Evidence.
3. Report findings grouped by `[BLOCKER]`, `[MAJOR]`, `[MINOR]`, `[NIT]` with file paths, line numbers, and concrete fixes.

## Guardrails
- Do not approve a PR if automated tests fail or if a bug fix lacks a regression test.