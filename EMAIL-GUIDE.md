# LifeLink email upgrade

This full project is a review copy based on repository commit `d76be158b4b3e41d0ff3e12cef107421288b1bf9`. Nothing was committed or pushed. The existing `backend/` and `frontend/` structure is preserved. Docker, Socket.IO and GitHub Actions are not included.

## Update an existing installation

1. Extract the ZIP into a separate folder so you can review it first.
2. Copy your existing private `.env` into the extracted `backend/` folder. Do not upload it to GitHub.
3. Stop the previous LifeLink server. In a terminal inside the extracted `backend/`, run:

```sh
npm ci
npm run db:migrate:email
npm start
```

Use Node.js 24.7 or later. The migration uses your existing `DB_ROOT_USER` and `DB_ROOT_PASSWORD` to add three email tables. It preserves accounts, requests and other existing data and can be rerun. **Do not run `db:reset`.** If the migration reports access denied, check those administrator credentials in your private `.env`.

Open `http://localhost:3000` and hard refresh the browser. Use your configured port if different. New installations follow the original README setup; the fresh schema already contains the email tables.

## Try it without an email provider

The default is `MAIL_MODE=preview`. Nodemailer creates private `.html` and `.json` files in `backend/.mail-preview/`. It does not send real emails in this mode. The running server checks the queue every five seconds.

Register a new account, or log in and use **My account → Email preferences → Send verification email**. Open the newest HTML file in `.mail-preview/` and follow its verification link. Confirm on the website, then enable notification emails. Donors can separately enable urgent SOS emails.

The login page has **Forgot password?**. Enter your account email, open the latest reset email preview, and follow its link to choose and confirm a new password. Resetting a password signs out all existing sessions for that account. Normal login and the in-app notification inbox continue to work for unverified accounts.

Preview files contain private verification/reset links. Do not share or commit them. Both preview directories are ignored by Git; neither is included in this ZIP.

## Send real emails

Configure an SMTP account with your chosen email provider, then add its settings to your private `backend/.env`:

```dotenv
MAIL_MODE=smtp
APP_URL=http://localhost:3000
MAIL_FROM="LifeLink <your-verified-sender@example.com>"
SMTP_HOST=smtp.your-provider.example
SMTP_PORT=587
SMTP_SECURE=false
SMTP_REQUIRE_TLS=true
SMTP_USER=your-provider-username
SMTP_PASSWORD=your-provider-password
```

Replace all example values with the provider's settings. Some providers require an app password or SMTP-specific credentials. For implicit TLS on port 465, use `SMTP_PORT=465` and `SMTP_SECURE=true`. Restart the server after changing settings. `APP_URL` must be the exact website origin, without a route or query; use your public HTTPS origin when deployed. Production requires HTTPS.

Run `npm run mail:check` to check configuration and the SMTP connection. This does not send a message or prove inbox delivery. Test a real verification message afterward and check the recipient's inbox/spam folder. Real provider delivery still needs your private SMTP configuration; no provider account was used during review.

## Which notifications are emailed?

Email alerts require an active account, verified address and the relevant preference enabled. General alerts cover requests, invitations, responses, blood donation updates, medicine updates, account updates and completed blood donation acknowledgements. Compatible urgent SOS calls use the donor's separate SOS preference. Enabling preferences starts with new notifications, not the account's old inbox history.

An accepted blood offer is an arrangement for collection. Its email does not claim the donor has already donated. A later collection confirmation generates the completion update. The existing in-app inbox continues to work when email is disabled or unavailable.

## Delivery and recovery

Emails are stored in a MySQL outbox. Saving a request or donation does not wait for an SMTP connection. A mail outage does not undo the saved action. Failed sends retry with increasing delays, up to five attempts. A job interrupted while processing can be recovered after its ten-minute lease expires. SMTP acceptance followed by a lost connection can occasionally cause a duplicate; delivery is not guaranteed exactly once.

From `backend/`:

```sh
npm run mail:status
npm run mail:run
npm run mail:retry
```

`status` shows queue counts. `run` processes one batch. `retry` requeues failed jobs and processes a batch. The running server normally handles processing automatically. `MAIL_MODE=off` pauses processing; notification preferences and the in-app inbox remain available.

Verification links expire after 24 hours; reset links expire after 30 minutes. Links are single use, token lookups use SHA-256 hashes, and reset tokens are tied to the account's session version. Repeated link requests have a one-minute cooldown. Forgot-password responses do not disclose whether an email belongs to an account. Completed authentication jobs have their stored link bodies cleared.

## Find the code

| Purpose | File |
| --- | --- |
| Mail settings | `backend/src/config/email.js` |
| Additive database migration | `backend/scripts/migrate-email.js`, `backend/database/schema.sql` |
| Routes and validation | `backend/src/PL/routes/email.routes.js`, `backend/src/PL/validators/email.validators.js` |
| HTTP controllers | `backend/src/PL/controllers/email.controller.js` |
| Templates, tokens, preferences and worker logic | `backend/src/BLL/email.bll.js` |
| Database operations and queue locking | `backend/src/DAL/email.dal.js` |
| Nodemailer SMTP and preview delivery | `backend/src/DAL/emailTransport.dal.js` |
| Account email settings | `frontend/Scripts/emailPreferences.js` |
| Verification and password recovery pages | `frontend/Scripts/emailAuth.js` |
| Email page styling | `frontend/Styles/email.css` |

Swagger documents the six new operations under `/api/v1/auth`. Sessions remain stored in MySQL using the project's existing session system.

## Automated checks

For an existing dedicated test database, run `npm run db:migrate:email:test` before `npm test`. Never point the test suite at your working project database. A fresh `npm run db:setup:test` already includes these tables.

The new tests cover verification, token reuse/expiry, password recovery and session revocation, preference permissions, notification recipients, queue retries, cancellation, HTML escaping, and local SMTP success/rejection. Browser checks exercise the real API/database and the generated preview links. Existing workflow regression checks are also run on an isolated database. A small test-only compatibility adjustment accepts both MySQL names for the same foreign-key error; application behavior is unchanged.

Review results on November 28, 2026: **383 backend tests in 25 suites passed**, **9 email browser groups passed**, and **70 existing workflow browser groups passed**. The production dependency audit reported zero known vulnerabilities at that time. Browser coverage includes authentication, role access, blood requests and collection, medicine appeals and dispensing, QR workflows, hospital pin search, notifications, feed, account settings, admin stock/matching/audit and responsive light/dark layouts. Hospital-search failure cases use controlled provider responses, so they do not guarantee the external provider's availability.

Automated camera checks simulate permissions and a video source. Physical webcam behavior and real email-provider delivery still require checking on your own equipment/account.
