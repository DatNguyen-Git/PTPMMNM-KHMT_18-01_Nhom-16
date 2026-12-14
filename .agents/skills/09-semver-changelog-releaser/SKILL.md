---
name: semver-changelog-releaser
description: >
  Generates human-readable CHANGELOG entries from Git history, runs pre-release
  verification gates, and creates annotated Semantic Versioning release tags. Use
  when cutting a release (v1.0.0) or preparing final project handover.
---

# SemVer Changelog & Releaser

## Instructions
1. Verify pre-release gates: clean working tree on `main`, passing `scripts/test.sh`, and up-to-date `README.md`, `LICENSE`, and `THIRD_PARTY_LICENSES.md`.
2. Collect commit history via `git log --oneline` and update `CHANGELOG.md` grouped by `Added`, `Changed`, `Fixed`, and `Known Issues`.
3. Create an annotated SemVer tag (`git tag -a v1.0.0 -m "Release v1.0.0"`) and draft release notes with merged PR references.

## Guardrails
- Never tag a release with failing tests, tracked `.env` files, or unresolved `[BLOCKER]` review issues.
'










@

$s["10-skill-quality-auditor"] = @'
---
name: skill-quality-auditor
description: >
  Audits installed SKILL.md files for valid YAML frontmatter, trigger clarity, line
  budgets (under 200 lines), progressive disclosure, and absence of hardcoded paths.
  Use when creating, refactoring, or validating AI agent skills in a repository.
---

# Skill Quality Auditor

#












# Instructions
1. Locate all `SKILL.md` files under `.agents/skills/` or custom skill directories.
2. Validate each skill: valid YAML frontmatter (`name` matching folder, third-person `description` with trigger conditions), body under 200 lines, numbered actionable steps, explicit guardrails, and zero hardcoded paths or secrets.
3. Output a markdown audit table with pass/fail status and refactoring recommendations.

## Guardrails
-





 Keep `SKILL.md` concise; extract bulky templates or reference matrices into `references/` or `assets/`.