---
name: git-worktree-branch-flow
description: >
  Enforces structured Git workflows from issue to branch isolation,
  atomic Conventional Commits, and pull request creation.
---

# Git Worktree & Branch Flow

## Instructions
1. Check git status and never commit directly to main or master.
2. Create a branch linked to an issue: feat/<id>-<desc> or fix/<id>-<desc>.
3. Keep commits atomic using Conventional Commits (feat:, fix:, docs:, test:).
4. Run tests before opening a PR and include Closes #<id> in the description.

## Guardrails
- Never run git push --force on shared branches or rewrite main history.