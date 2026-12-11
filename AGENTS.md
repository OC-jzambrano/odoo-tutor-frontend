# Workspace instructions

- Keep all code changes strictly within the frontend scope of this repository. Do not modify the backend repository or backend database from here.
- Whenever a completed task or feature requires both frontend and backend work, always end your final response with a detailed **Backend Work Required** section specifying the exact endpoints, payload/response schemas, permissions, and database/index changes needed in the backend repository for the feature to work end-to-end.
- After any CSS, XML, or UI change in `odoo_mentor/static/src/`, run `npm run test:visual` and inspect the generated screenshots in `test-results/visual/` before reporting done.
- After any other changes to  render and visually inspect the listing page locally instead.
- After making changes in this repository, rebuild and start the local Odoo container with `docker compose -f docker-compose.documents.yml up -d --build` before reporting done.
- Always design and apply fixes in a scalable, systemic way rather than one-off point patches: address the underlying root cause, shared pattern, or guardrail so the same class of error cannot recur in other scenarios.

## Production Deployment & PR Automation

- **Always follow the Git/PR/CI flow for every change (local or production):** never modify production/demo servers directly and never treat a local-only code, OWL/JS, XML, manifest, or config change as complete without opening a PR. Make every change on a feature branch and open a PR targeting the appropriate CI-enabled base branch (`19.0` or `20.0`).
- **Mandatory PR completion gate (CI + CodeRabbit + Codex):** on every PR, inspect CI checks, CodeRabbit review comments, and Codex review comments before considering the job complete. Verify every **Major** CodeRabbit finding and every **P1/P2** Codex finding against the real codebase, fix all valid issues (and note why if any finding is not applicable), push updates, and re-check until CI is 100% green, valid **Major** CodeRabbit findings are `0`, and valid **P1/P2** Codex findings are `0`.
- **NEVER auto-merge PRs:** the automated agent loop MUST stop once CI is 100% green and all valid **Major** CodeRabbit and **P1/P2** Codex findings are resolved (`0` remaining). Leave the PR open so the user can manually inspect functionality and code before merging.
