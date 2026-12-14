---
name: readme-architecture-writer
description: >
  Generates accurate, verifiable README documentation with Mermaid architecture
  diagrams, API contracts, setup commands, and benchmark evaluations grounded strictly
  in repository facts. Use when writing or updating README.md.
---

# README & Architecture Writer

## Instructions
1. Inspect actual project configs, schemas, routes, and test outputs before writing documentation.
2. Include in `README.md`: Overview & Roles, Mermaid Architecture Diagram (`flowchart LR`), Tested Environment (OS, CPU/RAM, runtime/DB versions), Quickstart from empty DB, API & Standalone Reuse Example, and Evaluation metrics plus at least one concrete failure case.
3. Cross-check every CLI command and file path against the repository tree.

## Guardrails
- Never invent benchmark scores, hardware specs, or CLI flags not present in









 the codebase.