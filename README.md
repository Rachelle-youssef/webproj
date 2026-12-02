# LifeLink

LifeLink is a blood and medicine donation platform built for Web Programming I. Donors, patients, hospitals and administrators use separate workspaces to coordinate requests, review donations and record completed handoffs.

## Features

- Registration, login, profiles, password changes and server-side sessions stored in MySQL.
- Blood requests, compatible donor matching, offers, invitations, acceptance, collection and stock tracking.
- Medicine donations, appeals, batch review, QR labels, requests and dispensing.
- A current donor badge beside the profile name and a required pre-check for each blood offer or invitation acceptance, enforced by the API. See [donor features](docs/DONOR-FEATURES.md).
- A Lebanon request map with hospital name/city search and reusable hospital locations.
- Personal notifications, a community donation feed and administrative audit records.
- Native WebSockets for live request statuses, offers, review queues, stock, medicine availability, map pins and summaries. Drafts and active forms are protected during background updates.
- Nodemailer for email verification, password recovery and optional notification emails.
- Swagger API documentation, input validation, role checks, rate limiting and automated tests.
- ESLint, cached Swagger documentation and a GitHub CodeQL security-scanning workflow.
- Redesigned role workspaces, a command palette, notification drawer and visual blood/medicine inventories. See [REDESIGN-GUIDE.md](docs/REDESIGN-GUIDE.md) for details and display limits.

Accepting a blood offer arranges collection. Blood is counted only when an administrator records physical collection. Medicine becomes available after review, and stock decreases when dispensing is recorded.

## Technology and structure

The backend uses Node.js, Express 5 and MySQL. The frontend uses HTML, CSS and JavaScript and is served by the same Express application. WebSockets use the `ws` package on the server and the browser's native `WebSocket` API.

The project follows a three-tier architecture:

```text
Browser → PL → BLL → DAL → MySQL
```

| Folder | Purpose |
| --- | --- |
| `backend/src/PL/` | Routes, controllers, validation, authentication middleware and WebSocket transport |
| `backend/src/BLL/` | Business rules, permissions and feature coordination |
| `backend/src/DAL/` | Database access, prepared SQL, transactions and external service access |
| `backend/src/DTO/` | Objects carrying checked data between layers |
| `backend/database/schema.sql` | All table definitions, relationships, indexes and reference data |
| `backend/database/erd.md` | Entity-relationship diagram |
| `backend/scripts/` | Setup, upgrades, admin creation, demo data and mail tools |
| `backend/tests/` | Unit, API, database, session, security and architecture tests |
| `frontend/` | Website pages, styles, JavaScript and bundled assets |

The repository contains `backend/` and `frontend/` directly at its root. A project ZIP uses `LifeLink/` as its outer folder. The outer folder can be renamed while keeping these two folders together.

## Requirements

- Node.js **24.7 or later**, with npm.
- MySQL **8.4 LTS**, the database version used for integration checks.
- A modern browser and an internet connection for map tiles and hospital search.

## First installation

Clone the repository and install the backend dependencies:

```sh
git clone https://github.com/Rachelle-youssef/webproj.git
cd webproj/backend
npm ci
```

Copy `backend/.env.example` to `backend/.env`. In PowerShell, while inside `backend/`:

```powershell
Copy-Item .env.example .env
```

Fill in your private settings:

| Setting | Purpose |
| --- | --- |
| `SESSION_SECRET` | At least 32 random characters for signing session cookies |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | Your MySQL server and database |
| `DB_USER`, `DB_PASSWORD` | The application's separate database account; use a password of at least 12 characters |
| `DB_ROOT_USER`, `DB_ROOT_PASSWORD` | Database administrator credentials used by setup and upgrade scripts |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The initial administrator account |
| `PORT`, `APP_URL` | Application port and the exact website origin, normally `http://localhost:3000` |

Generate a session secret locally with:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Create the database and the initial administrator, then start the application:

```sh
npm run db:setup
npm run admin:create
npm start
```

After creating the administrator, remove `ADMIN_PASSWORD` from your local `.env`. To add optional demonstration accounts and records, run `npm run db:seed` before starting the server. Demo credentials are printed by that script.

Open:

- Website: [http://localhost:3000](http://localhost:3000)
- Swagger: [http://localhost:3000/api/docs/](http://localhost:3000/api/docs/)

Use your configured port if different. The frontend runs through Express; it does not need a separate Live Server instance.

## Updating an existing installation

Keep your current private `.env` and database. Stop the running server, then run these commands from `backend/`:

```sh
npm ci
npm start
```

Hard-refresh the browser with **Ctrl+F5** after updating frontend files. When pulling changes from GitHub, run `git pull` from the repository before installing dependencies.

For an older database missing a feature's tables or columns, use the corresponding upgrade command:

| Feature | Command |
| --- | --- |
| Blood-offer acceptance stage | `npm run db:migrate:acceptance` |
| Required donation screening outcome and timestamp | `npm run db:migrate:screening` |
| MySQL session storage | `npm run db:migrate:sessions` |
| Explicit hospital request pins | `npm run db:migrate:hospital-pins` |
| Email preferences, tokens and outbox | `npm run db:migrate:email` |

These upgrades preserve existing accounts and records. A fresh `db:setup` already includes them. **Do not use `db:reset` to install an update:** that command deletes the application database.

## Email

The default `MAIL_MODE=preview` creates private HTML/JSON emails in `backend/.mail-preview/` and sends nothing to a real inbox. `MAIL_MODE=smtp` uses the SMTP provider configured in your private `.env`; `MAIL_MODE=off` pauses delivery.

Password recovery and email verification are available from the website. Notification emails require a verified address and the relevant preference enabled in **My account**. Urgent donor alerts have a separate preference. Email failure does not undo a saved request or donation.

See [EMAIL-GUIDE.md](docs/EMAIL-GUIDE.md) for SMTP configuration, local previews, preferences and delivery recovery commands.

## Live updates

Signed-in tabs connect to `/api/live` with their existing session. Public pages use `/api/live/public`, which carries only a generic data-change signal. Saved changes trigger updates to the relevant data sections; the website does not reload the entire page. WebSockets work alongside REST, Swagger and email.

Session checks protect private updates. The client reconnects after interruptions and retains REST, focus, manual and periodic fallback refresh. Deployments using HTTPS use `wss://` and must support WebSocket upgrades.

See [WEBSOCKET-GUIDE.md](docs/WEBSOCKET-GUIDE.md) for implementation files, supported updates, draft protection and deployment considerations.

## Map and hospital locations

Enter a hospital name and city, then press **Find hospital on map**. One match places the pin automatically; multiple matches require choosing an address. Manual selection remains available when a hospital is missing or the provider is unavailable. Hospital account locations can be reused for new requests.

The map shows approved open requests with explicit hospital pins inside Lebanon. Hospital search uses OpenStreetMap Nominatim on a button click, with attribution, caching, timeouts and a process-wide outbound request limit. Only the hospital name and city are sent to the search provider. Consult the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/) before changing this integration or scaling it beyond one application process.

## Code quality

Run `npm run lint` from `backend/` to check application JavaScript. Backend code, browser code and tests use separate globals. Swagger documentation is cached for ten minutes. The CodeQL workflow scans source code on GitHub; it does not run lint or the test suite.

See [QUALITY-GUIDE.md](docs/QUALITY-GUIDE.md) for the commands and checks.

## Tests

Tests use a separate database named `<DB_NAME>_test`. From `backend/`:

```sh
npm run db:setup:test
npm test
```

For an existing test database, apply the required feature upgrades using their `:test` commands. `db:reset:test` recreates only that dedicated test database and deletes its test records.

The suite covers feature rules, authentication, sessions, authorization, validation, transactions, stock, email, WebSockets and architecture boundaries. Browser workflow checks also exercise saved data, draft preservation, live updates and responsive layouts. The quality tests also check Swagger cache behaviour and isolation of lint environments. SMTP-provider delivery and physical webcam behaviour still need checking with your own account and equipment.

## Private configuration

Keep `.env`, local environment variants and generated email previews private. They are excluded by `.gitignore`. Only the placeholder `.env.example` belongs in Git. Each teammate supplies their own local settings; cloning this repository does not copy passwords or an existing database.
