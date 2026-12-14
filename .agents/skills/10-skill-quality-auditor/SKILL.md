---
name: skill-quality-auditor
description: >
  Audits installed SKILL.md files for valid YAML frontmatter, trigger
  clarity, concise line budgets, and zero hardcoded paths.
---

# Skill Quality Auditor

## Instructions
1. Locate all SKILL.md files under .agents/skills/ or custom skill folders.
2. Check valid YAML frontmatter (name matches folder, clear description).
3. Verify body is under 200 lines with numbered steps and guardrails.
4. Output an audit table with pass/fail status and refactoring tips.

## Guardrails
- Keep SKILL.md concise; extract bulky templates into references/ or assets/.