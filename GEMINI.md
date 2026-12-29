# Gemini Agent Rules — Mandatory Adversarial Reviewer Gate

CodeRabbit is retired in this repository and replaced by a mandatory **Adversarial Reviewer** subagent gate on every PR.

## Mandatory Adversarial Reviewer Policy

Before considering any PR complete, you **MUST** launch an independent adversarial review subagent (`invoke_subagent` with `TypeName: "research"` or a dedicated read-only reviewer role) against the **full PR diff against the target branch** (e.g., `git diff origin/<target>...HEAD` or `gh pr diff`, including newly added files) and relevant codebase files.

### Model Selection (`High` vs `XHigh`) — Mandatory

Choose the reviewer model tier strictly based on the risk and complexity of the change (never use `Low`, `Medium`, or `Flash` for the adversarial review gate):

- **`High` (`Gemini Neon (High)`)** — mandatory for standard, well-scoped changes:
  - Localized UI/CSS/QWeb template/i18n (`es.po`) updates (excluding security/ACL XML)
  - Unit/visual tests, documentation, or non-security/non-CI config tweaks
  - Small, isolated bug fixes with low blast radius
- **`XHigh` (`Gemini Neon (XHigh)`)** — mandatory for high-risk or complex changes:
  - Authentication, security, permissions, ACLs (`security/*.xml`, `ir.model.access.csv`), credentials, origin validation, or `/odoo/ws-ticket` / proxy flows
  - Python controllers, JSON-RPC / HTTP routes, ORM models/DB migrations, `__manifest__.py`, `Dockerfile`, or `package.json` dependency changes
  - Core WebSocket protocol, state transitions, recorder, AI Exercise Creator, or proactive friction logic
  - Multi-file architectural refactors, concurrency/race-condition fixes, or CI/CD / deployment workflows
  - Production-critical fixes or conflict-resolved / code-adapted cross-version (`20.0` ↔ `19.0`) backports
- **Mixed-PR rule:** the **highest-risk file or change in the PR** determines the tier — any single `XHigh` trigger forces `XHigh` for the entire PR.
- **Escalation rule:** whenever there is any doubt between `High` and `XHigh`, **always choose `XHigh`**.
- **Runtime fallback rule:** if a runtime/tool uses different model aliases or does not expose a `High`/`XHigh` selector, never silently downgrade to `Low`/`Medium`/`Flash`; report the tier actually available and escalate to the user.

### Adversarial Review Checklist & Severity Gate

Instruct the Adversarial Reviewer to actively try to break the change and report concrete, file-and-line findings classified as:
- **P0 (Critical):** security vulnerabilities, data loss, crashes, broken auth/ACL, or broken production flows
- **P1 (High):** logic bugs, race conditions, regressions, broken edge cases, or missing contract validation
- **P2 (Major):** systemic maintainability flaws, missing regression guards, i18n/accessibility gaps, or fragile assumptions
- **P3 (Minor / Nit):** non-blocking polish

### Resolution & Stop Conditions

1. Verify every **P0 / P1 / P2** Adversarial Reviewer and Codex finding against the real codebase.
2. Fix all valid **P0 / P1 / P2** findings, push updates, and re-run the Adversarial Reviewer on the updated diff after any code, logic, security, or workflow fix (only skippable for trivial typo/formatting-only edits) so the final `HEAD` commit passes with `0` valid **P0 / P1 / P2** findings.
3. Repeat until **CI is 100% green** and valid **P0 / P1 / P2** Adversarial Reviewer and Codex findings are **`0`** (`P3` nits are non-blocking; document briefly why if any reported finding is a false positive / not applicable).
4. **NEVER auto-merge PRs:** stop as soon as CI is 100% green and valid **P0 / P1 / P2** Adversarial Reviewer and Codex findings are `0`, leaving the PR open for manual user inspection and merge.
