# Workspace instructions

- After any CSS, XML, or UI change in `odoo_mentor/static/src/`, run `npm run test:visual` and inspect the generated screenshots in `test-results/visual/` before reporting done.
- **Mandatory dual-language local Docker stack (`en` + `es` + `db`):** After making changes in this repository, always rebuild and start the local Odoo stack with `docker compose -f docker-compose.documents.yml up -d --build` before reporting done. Every Odoo version branch MUST run as a dedicated dual-language Compose project with separate `en` and `es` containers alongside `db` (never a legacy single-container `odoo` service):
  - `20.0` (`odoo-tutor-frontend-20`): `en` on `http://127.0.0.1:8071` (`odoo20_local`), `es` on `http://127.0.0.1:8072` (`odoo20_es`)
  - `19.0` (`odoo-tutor-frontend-19`): `en` on `http://127.0.0.1:8070` (`odoo19_en`), `es` on `http://127.0.0.1:8069` (`odoo19_es`, note `8069` is Spanish on `19.0`)
  - *Upgrading from the legacy single-container stack:* run `docker compose -p odoo-tutor-frontend -f docker-compose.documents.yml down` once before `up -d --build` so the legacy `odoo-tutor-frontend-odoo-1` container does not hold port `8069`.
  - *Session note:* `en` and `es` use isolated `/var/lib/odoo` volumes; to stay logged into both in the same browser simultaneously, open one on `http://127.0.0.1:<port>` and the other on `http://localhost:<port>` (or separate browser profiles) so browser `session_id` cookies do not collide across ports.
- Always design and apply fixes in a scalable, systemic way rather than one-off point patches: address the underlying root cause, shared pattern, or guardrail so the same class of error cannot recur in other scenarios.

## Production Deployment & PR Automation

- **Always follow the Git/PR/CI flow for every change (local or production):** never modify production/demo servers directly and never treat a local-only code, OWL/JS, XML, manifest, or config change as complete without opening a PR. Make every change on a feature branch and open a PR targeting the appropriate CI-enabled base branch (`19.0` or `20.0`).
- **Mandatory PR completion gate (CI + CodeRabbit + Codex):** on every PR, inspect CI checks, CodeRabbit review comments, and Codex review comments before considering the job complete. Verify every **Major** CodeRabbit finding and every **P1/P2** Codex finding against the real codebase, fix all valid issues (and note why if any finding is not applicable), push updates, and re-check until CI is 100% green, valid **Major** CodeRabbit findings are `0`, and valid **P1/P2** Codex findings are `0`.
- **NEVER auto-merge PRs:** the automated agent loop MUST stop once CI is 100% green and all valid **Major** CodeRabbit and **P1/P2** Codex findings are resolved (`0` remaining). Leave the PR open so the user can manually inspect functionality and code before merging.
