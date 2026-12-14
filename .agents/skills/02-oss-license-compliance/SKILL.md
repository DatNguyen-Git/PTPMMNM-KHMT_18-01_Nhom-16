---
name: oss-license-compliance
description: >
  Audits open-source license compatibility across source code, third-party libraries,
  AI model weights, and datasets. Use when adding dependencies, importing datasets or
  pretrained weights, or preparing a release package.
---

# OSS License Compliance Auditor

## Instructions
1. Identify the project's primary license in `LICENSE`.
2. Scan dependency manifests (`composer.json`, `requirements.txt`, `package.json`, `pyproject.toml`), model references, and dataset folders.
3. Classify external assets into three tables in `THIRD_PARTY_LICENSES.md`: Libraries & Packages, AI Model Weights, and Datasets & Media (recording name, version/revision, URL, license, and consent/anonymization status).
4. Flag incompatibilities immediately (e.g., `AGPL-3.0`/`GPL-3.0` inside permissive projects, `CC BY-NC` restrictions, or missing redistribution rights).

## Guardrails
- Never guess or fabricate a license identifier; mark unknown licenses as `UNVERIFIED` and request confirmation.
'











@

$s["03-git-worktree-branch-flow"] = @'
---
name: git-worktree-branch-flow
description: >
  Enforces structured Git workflows from issue to branch/worktree isolation, atomic
  Conventional Commits, and pull request creation. Use when starting a new feature,
  fixing a bug, or preparing changes for review.
---

# Git Worktree & Branch Flow













## Instructions
1. Check `git status` and current branch; never commit directly to `main` or `master`.
2. Create a dedicated branch linked to the tracking issue: `feat/<issue-id>-<desc>`, `fix/<issue-id>-<desc>`, or `chore/<desc>`.
3. Keep commits atomic using Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
4. Run the project's test suite before opening a Pull Request and include `Closes #<issue-id>`, summary of changes, and verification logs.







## Guardrails
- Never execute `git push --force` on shared branches (`main`, `dev`) or rewrite published commit history.