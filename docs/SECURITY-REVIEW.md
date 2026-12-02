# Security review

Reviewed on 1 December 2026 against the five GitHub CodeQL findings.

## Changes

- Public pages, assets, map boundaries and Swagger documentation now pass through a separate rate limiter before files are read. The existing stricter API and authentication limits remain in place.
- Error logging uses a constant format string. Request paths are separate values, so text such as `%s` in a URL cannot become a formatting instruction.
- Session cookie flags are explicit in `backend/src/PL/session.js`: HttpOnly, SameSite=Strict and Secure in production. Development keeps support for HTTP on localhost. Deployments must use `NODE_ENV=production` and HTTPS.
- The existing custom-header CSRF check now also rejects an untrusted browser Origin, even if the custom header is present. Exact same-origin addresses and the explicit CORS allow-list are permitted. Command-line clients without an Origin still need `X-Requested-With: LifeLink`.

## Custom CSRF protection

LifeLink is an AJAX API. Every state-changing API request must include the custom header `X-Requested-With: LifeLink`; safe methods do not change application data. An unrelated website cannot add that header without a CORS preflight, and the server permits only explicitly trusted origins. The session cookie also uses SameSite=Strict. The new Origin check adds another layer.

CodeQL's `js/missing-token-validation` query recognises selected middleware libraries and session properties used for CSRF tokens. It does not recognise this custom-header check. If this finding remains after scanning, its review must cite these controls and the regression tests; it should not be described as a missing security feature. No CodeQL rules are disabled or excluded.

This is custom-header protection, not a synchronizer-token implementation. The fixed header value is not a secret. Its protection relies on browser preflight rules, the strict CORS allow-list and the Origin check.

## Verification

`backend/tests/securityAlerts.test.js` covers rate-limit headers on the public page, map boundary file and documentation; safe logging; missing CSRF headers; untrusted, null and lookalike origins; and valid same-origin / allowed-origin requests.

`backend/tests/sessionCookie.test.js` checks both production and development settings and the resulting serialized cookie flags. Existing security, authentication and session tests cover API limits, session persistence, account roles and sign-out behavior.

Run from `backend`:

```powershell
npm run lint
npm test
```

Tests use the separate test database. Never reset the working database to test security changes.

## References

- [OWASP: custom headers for AJAX APIs and Origin checks](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [CodeQL CSRF query implementation](https://github.com/github/codeql/blob/main/javascript/ql/src/Security/CWE-352/MissingCsrfMiddleware.ql)
- [CodeQL: rate limiting](https://codeql.github.com/codeql-query-help/javascript/js-missing-rate-limiting/)
- [CodeQL: secure cookie transport](https://codeql.github.com/codeql-query-help/javascript/js-clear-text-cookie/)
