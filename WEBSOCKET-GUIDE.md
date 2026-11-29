# LifeLink WebSocket update

This review ZIP expands native WebSockets across LifeLink's saved data. The browser uses its built-in `WebSocket`; Node uses the `ws` package. Socket.IO, Docker and GitHub Actions are not included. Nothing has been committed or pushed to your repository.

## Run the review copy

Extract the ZIP into a separate folder. Copy your current private `.env` into its `backend/` folder, keeping your working database and Gmail SMTP settings. Stop the old server, then run inside the extracted `backend/`:

```sh
npm ci
npm start
```

Open your usual website address, normally `http://localhost:3000`, and hard refresh. WebSockets need no API key, additional port or new database table. If upgrading directly from a version before Nodemailer, follow `EMAIL-GUIDE.md` and run `npm run db:migrate:email` first. Do not reset your database.

Your `.env` is excluded from this ZIP. Copying it preserves the sender settings you configured locally. Creating a separate Gmail account and revoking the old Gmail app password are still actions you perform in Google Account settings.

## What changes on the website?

Signed-in tabs connect to `/api/live` using the existing signed session cookie. Anonymous tabs use `/api/live/public`, which carries only a generic data-change signal. It cannot read a private inbox.

These displayed sections update automatically after saved changes:

- Blood request status and received units: approval changes Pending to Open without a manual refresh.
- Donor requests, offers, acceptance, collection history and eligibility.
- Admin review queues, collections, handoffs, summaries, account lists, stock, inventory, appeals and audit lists.
- Available medicine, medicine request status, donated batch history and appeals.
- Notifications, unread badges and community feed entries.
- Overview totals, public community totals and public blood-stock cards.
- Map pins and mapped request lists, preserving the current map centre, zoom and a still-existing selected pin.
- An already loaded QR batch's current quantity/details, without restarting the camera or scrolling the page.
- Account/email settings when the relevant form has no unsaved edits.

Only data regions reload; the website does not reload the whole document. New blood-request and medicine-donation drafts stay intact. A data region containing an unfinished form or expanded admin action waits until it is saved, cleared or closed. Applied filters and page numbers remain selected, except that a now-empty last page moves back to a valid page. Profile/location editing and a running scanner are protected from background replacement.

For example: keep the donor's Notifications page open, use a separate browser session to accept that donor's offer as admin, then watch the donor's inbox. The acceptance appears without clicking Refresh. Confirming physical collection produces the later completion message.

This feature updates the website while it is open. Nodemailer handles email delivery separately; a socket connection does not enable email preferences, verify an address or fix Gmail credentials. REST and Swagger remain the interface for registration, login, requests, donations and other actions.

## How it works

The DAL records which transaction changed business data. It signals the running server only after `commit()` succeeds; a rollback sends no signal. Successful standalone business writes also signal a change. Related writes are coalesced briefly, then WebSockets tell open pages to reread their existing authorized REST endpoints. Notification-only writes wake the private snapshot check without globally refreshing everyone's pages. Session persistence and email queue processing do not create refresh loops.

The server also checks committed notification totals and revalidates sessions every two seconds as a safety check. It shares the snapshot lookup between that user's connected tabs for the current check. Bulk SQL alerts inside the running API are included.

Private notification snapshots contain `type`, unread `count`, newest notification ID `latest`, and `total`. Generic data-change events contain only `type` and an opaque revision. Neither carries email addresses, session IDs, passwords, notification messages or patient details. The browser uses the existing authenticated REST endpoints to obtain private content. Clients cannot choose a user ID or subscribe to another user's data.

Changes normally appear promptly after the successful save; events are briefly coalesced to avoid duplicate requests. This is not a hard latency guarantee. Push signals cover writes made through this running API process. Direct changes in Workbench or writes handled by a different Node process do not share its in-memory revision; those need a refresh or a future shared event service. This student implementation has not been load-tested for large numbers of simultaneous users.

## Connections and security

- The handshake validates Origin and the existing signed session cookie. The cookie remains scoped to `/api`; no token is put into the WebSocket URL.
- The server checks session expiry, logout, password/session-version changes and account deactivation before each push. Invalid sessions close with code `4001`. The browser rechecks its current cookie before returning to login, because another tab may have renewed the shared session. Password changes briefly pause the current tab's socket, then reconnect using its renewed session; other independent sessions remain revoked.
- One browser tab keeps one socket across route changes. Separate tabs/sessions remain independent. Logout disconnects the current tab.
- The client reconnects after interruptions with an increasing delay, capped at 30 seconds. A fresh snapshot catches up with changes missed during disconnection.
- If WebSockets are unavailable, REST, focus refresh, manual refresh and a sixty-second data-refresh fallback remain available. Periodic fallback polling is skipped while the live connection is open.
- The server uses ping/pong heartbeats to clear dead connections. Client messages are not commands: sending one closes the connection. Incoming payloads are limited to 1 KB, buffered outgoing data is bounded, each session is limited to ten simultaneous connections, and each server process limits upgrade attempts to thirty per IP per minute and one thousand active connections.

For an HTTPS deployment, the browser automatically uses `wss://`. The hosting server or reverse proxy must support WebSocket upgrades on `/api/live` and forward the Upgrade/Connection headers. WebSockets share the same application port. A public deployment was not performed for this review.

## Find the code

| Purpose | File |
| --- | --- |
| WebSocket upgrade, authentication wiring, heartbeat and delivery | `backend/src/PL/live.js` |
| Session-owner checks and notification lookup delegation | `backend/src/BLL/live.bll.js` |
| Owner-scoped committed totals | `backend/src/DAL/notifications.dal.js` → `liveSnapshot` |
| Signal business/notification writes only after commit | `backend/src/DAL/db.js` |
| Process-local change signal and revision | `backend/src/shared/liveChanges.js` |
| Start and stop the transport | `backend/src/server.js` |
| Allow the same-host WebSocket connection in CSP | `backend/src/PL/middleware/security.js` |
| Native client, reconnect and account lifecycle | `frontend/Scripts/live.js` |
| Connect client to the badge and sign-in/sign-out state | `frontend/Scripts/app.js` |
| Reload the open inbox when a live update arrives | `frontend/Scripts/notifications.js` |
| Reusable data-region refresh and draft protection | `frontend/Scripts/liveRefresh.js` |
| Refresh each workspace's saved records | `frontend/Scripts/requester.js`, `donor.js`, `medicineDonations.js`, `admin.js`, `adminManagement.js`, `overview.js`, `requestMap.js`, `feed.js` |
| Automated WebSocket integration tests | `backend/tests/live.test.js` |

The PL → BLL → DAL structure is preserved. Business writes still go through the existing controllers and BLL rules.

## Tests and a quick manual check

Run the normal backend suite with `npm test`, using only a dedicated test database. The new tests use a real HTTP/WebSocket server and MySQL to check missing/forged sessions, foreign origins, user isolation, multiple sessions, read synchronization, rollbacks, revocation, invalid frames, unchanged snapshots and connection limits.

Review results on November 28, 2026: **401 backend tests across 26 suites passed**, including eighteen WebSocket/invalidation tests. **91 browser groups passed**: twelve live-data workflows, nine email workflows and seventy existing profile/request/map/community/medicine/QR/admin workflows. The live-data checks verify Pending → Open, offers and collection, medicine review and dispensing, stock and public totals, feed and map updates, QR quantities, draft preservation and map position. Background profile refresh no longer disables the password button during a click; the affected profile/password regression passed after the fix. Testing used isolated databases, local substitute map tiles where appropriate, preview emails and a local SMTP fixture. Real email-provider delivery, physical webcam operation, large-scale load and public deployment were not tested.

To see the connection yourself, open browser Developer Tools → Network → WS after login. Select `/api/live` and inspect Messages. Its handshake should be `101 Switching Protocols`. Change a notification from another session and watch a small JSON snapshot arrive; the inbox then reads the content through REST. Swagger remains available at `/api/docs/`.

Protocol reference: [the official ws project documentation](https://github.com/websockets/ws/blob/master/doc/ws.md).
