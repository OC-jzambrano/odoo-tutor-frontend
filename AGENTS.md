# Workspace instructions

- Keep all code changes strictly within the frontend scope of this repository. Do not modify the backend repository or backend database from here.
- Whenever a completed task or feature requires both frontend and backend work, always end your final response with a detailed **Backend Work Required** section specifying the exact endpoints, payload/response schemas, permissions, and database/index changes needed in the backend repository for the feature to work end-to-end.
- After any CSS, XML, or UI change in `odoo_mentor/static/src/`, run `npm run test:visual` and inspect the generated screenshots in `test-results/visual/` before reporting done.
- After any other changes to  render and visually inspect the listing page locally instead.
- After making changes in this repository, rebuild and start the local Odoo container with `docker compose -f docker-compose.documents.yml up -d --build` before reporting done.
- Always design and apply fixes in a scalable, systemic way rather than one-off point patches: address the underlying root cause, shared pattern, or guardrail so the same class of error cannot recur in other scenarios.

## Production Deployment & PR Automation

- **Always follow the Git/PR/CI/CD flow for production changes:** never apply ad-hoc/manual changes directly to production servers out of band. Make every change on a feature branch, open a PR targeting the default branch (`20.0`), and let CI/CD deploy automatically upon merge.
- **Automated PR review & CodeRabbit gate:** on every PR, inspect CI checks and CodeRabbit review comments. Verify every **Major** finding against the real codebase, fix all valid issues (and note why if any finding is not applicable), push updates, and re-check until CI is green and valid Major findings are resolved.
- **NEVER auto-merge PRs:** the automated agent loop MUST stop once CI is 100% green and all valid **Major** CodeRabbit (and P1/P2 Codex) findings are resolved. Leave the PR open so the user can manually inspect functionality and code before merging.
