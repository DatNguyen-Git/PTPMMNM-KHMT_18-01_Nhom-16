---
name: tdd-and-test-gap-hunter
description: >
  Enforces Test-Driven Development (RED-GREEN-REFACTOR) and identifies untested edge
  cases in existing codebases. Use when implementing core business logic, fixing bugs,
  or building end-to-end integration tests.
---

# TDD & Test Gap Hunter

## Instructions
1. For new features or bug fixes, follow RED-GREEN-REFACTOR: write a failing test first, implement minimal code to pass, then refactor cleanly.
2. For existing code, audit critical paths (state transitions, file uploads, external API calls, search indexing) and write automated tests covering happy path, malformed input, timeout/failure, retry without duplicate records, and post-edit state updates.
3. Output exact test execution commands and pass/fail summaries as verification evidence.

## Guardrails
- Never cla









im tests pass without actually executing the test runner and inspecting exit codes.
