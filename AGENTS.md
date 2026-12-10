# Workspace instructions

- Keep all code changes strictly within the frontend scope of this repository. Do not modify the backend repository or backend database from here.
- Whenever a completed task or feature requires both frontend and backend work, always end your final response with a detailed **Backend Work Required** section specifying the exact endpoints, payload/response schemas, permissions, and database/index changes needed in the backend repository for the feature to work end-to-end.
- After any CSS, XML, or UI change in `odoo_mentor/static/src/`, verify the visual output via Playwright: either locally with `npm run test:visual` or via the cost-optimized `.github/workflows/playwright.yml` workflow (which runs `visual-check` automatically on UI PR diffs and uploads `playwright-visual-screenshots`). Download and inspect the generated PNGs (`gh run download <run_id> -n playwright-visual-screenshots`) before reporting done.
- For live Odoo webclient E2E smoke verification (Postgres 16 + official `odoo:19.0`/`20.0` + Chromium headless), apply the `run-e2e` label to the PR or trigger `.github/workflows/playwright.yml` via `workflow_dispatch` (`run_e2e=true`) so full E2E runs only when needed and stays well within GitHub Actions free-tier minutes.
- After any other changes to  render and visually inspect the listing page locally instead.
- After making changes in this repository, rebuild and start the local Odoo container with `docker compose -f docker-compose.documents.yml up -d --build` before reporting done.
- Always design and apply fixes in a scalable, systemic way rather than one-off point patches: address the underlying root cause, shared pattern, or guardrail so the same class of error cannot recur in other scenarios.

## Production Deployment & PR Automation

- **Always follow the Git/PR/CI/CD flow for production changes:** never apply ad-hoc/manual changes directly to production servers out of band. Make every change on a feature branch, open a PR targeting the default branch. 
- **Automated PR review & CodeRabbit gate:** on every PR, inspect CI checks and CodeRabbit review comments. Verify every **Major** finding against the real codebase, fix all valid issues (and note why if any finding is not applicable), push updates, and re-check until CI is green and valid Major findings are resolved.
- **NEVER auto-merge PRs:** the automated agent loop MUST stop once CI is 100% green and all valid **Major** CodeRabbit (and P1/P2 Codex) findings are resolved. Leave the PR open so the user can manually inspect functionality and code before merging.