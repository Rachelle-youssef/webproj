# LifeLink code quality guide

LifeLink includes ESLint, Swagger HTTP caching and a CodeQL workflow. These tools complement the existing automated tests.

| Tool | Purpose | Location |
| --- | --- | --- |
| ESLint | Find common JavaScript mistakes | `backend/eslint.config.js` |
| Documentation caching | Reuse unchanged Swagger documents and assets | `backend/src/PL/docs/swagger.js` |
| CodeQL | Scan source code for security issues on GitHub | `.github/workflows/codeql.yml` |

## Install and run

Keep your private `.env`. From `backend/`:

```sh
npm ci
npm run lint
```

ESLint is a development dependency; it does not run inside the application server. A zero exit code with no lint errors means the checked files passed. A successful lint run does not prove that every workflow is correct, so run `npm test` against the dedicated test database too.

## Separate JavaScript environments

The lint command runs from the project root with an explicit configuration file. Its file patterns separate three environments:

- `backend/**/*.js` uses Node globals such as `require`, `process` and `__dirname`.
- `backend/tests/**/*.js` additionally allows Jest globals such as `test`, `expect` and `describe`.
- `frontend/Scripts/**/*.js` uses browser globals such as `window` and `document`, without Node or Jest globals.

The legacy browser copies `backend/scripts/heroScene.js` and `backend/scripts/landing.js` use the browser settings and are excluded from the Node settings. Bundled third-party assets are not linted.

Rules include recommended JavaScript checks, undefined and unused variables, strict equality, `no-var` and `prefer-const`. The Node settings do not apply to frontend files, so browser files cannot silently inherit server globals.

`backend/tests/lintConfig.test.js` runs the actual ESLint CLI against small in-memory examples. It verifies that valid browser, server and test code passes, while browser `require`/`process` calls and production Jest globals are reported. These checks do not change project source files.

## Swagger caching

Documentation responses under `/api/docs` and `/api/openapi.json` use:

```http
Cache-Control: public, max-age=600
```

While a cached response is fresh, a browser may reuse it without contacting the server. When it revalidates with an `If-None-Match` header and the content is unchanged, Express can return `304 Not Modified` using the response ETag.

The documentation is public and contains no user-specific session data. This middleware does not cache the blood, medicine, account or other business API responses. Swagger's interactive requests still use the current session.

`backend/tests/docsCache.test.js` checks documentation headers, ETags, revalidation and separation from other routes. After changing the API description and restarting the server, use Ctrl+F5 to bypass a previously cached copy.

## CodeQL

The workflow analyzes JavaScript/TypeScript source on pushes and pull requests to `main` or `master`, on its configured weekly schedule, or through **Run workflow** in GitHub Actions. It ignores bundled libraries in `frontend/Assets/`.

Keep `.github/` at the repository root beside `backend/` and `frontend/`. After publishing the workflow, check its run in **Actions** and its findings under **Security → Code scanning**. A local review of the workflow is not evidence of a successful GitHub run.

This workflow runs CodeQL analysis only. It does not run `npm run lint` or `npm test`; run those locally unless a separate CI job is explicitly added.

## Project and secret files

The project folder is `LifeLink/`, containing `backend/` and `frontend/`. All SQL table definitions remain in `backend/database/schema.sql`; migration scripts reuse that file.

`.env`, `.env.*` and private mail-preview directories are ignored by Git. The placeholder `.env.example` is allowed. Do not commit actual database passwords, SMTP credentials, session secrets or generated verification/reset links.

## Validation

The dependency lockfile uses `cross-spawn` 7.1.2, a compatible update from 7.0.6. The December 1, 2026 audit reports **zero critical findings** and **zero production dependency findings** after this update. Eighteen moderate findings remain in development-tool dependencies. No major dependency upgrade or forced audit fix was applied.

For an existing copy, run `npm update cross-spawn` in `backend/`, then `npm run lint`. Use `npm audit` to inspect all dependency findings and `npm audit --omit=dev` to inspect production dependencies only.

On December 1, 2026, `npm run lint` passed and all **412 tests across 28 suites** passed against an isolated MySQL database. This includes the seven lint-environment regression cases and the Swagger cache tests. Fresh setup and repeated session/email migrations also passed using the single schema file. CodeQL is configured for GitHub; it was not executed on GitHub during this local validation.
