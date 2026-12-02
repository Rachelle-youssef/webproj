# LifeLink frontend redesign — December 2, 2026

A full visual and interaction redesign of the frontend. The redesigned frontend uses the existing API, database, MySQL sessions and WebSockets. Integration preserves the current repository backend, security fixes, dependency lock, single SQL schema and regression tests. No database migration is needed. Keep your private `.env`, run `npm ci` after pulling, restart the server and press Ctrl+F5.

## What changed

| Area | What you get | Data source (existing API) |
|---|---|---|
| Design system | Medical red / midnight navy / soft white tokens, light + dark, glass surfaces, rounded components (`Styles/tokens.css`, `base.css`, `components.css`) | — |
| App shell | Floating grouped navigation dock, shared refresh control on desktop and mobile, search, account menu and connection status (Live / Syncing / Offline) | WebSocket state from `live.js` |
| Global search | Ctrl/⌘ K or `/`: jump to any page your role can open, search accounts, search the map by city, open a medicine batch by number | Existing list filters |
| Notifications | Sliding notification center, animated bell + counter, toasts for new items, red emergency toast for SOS alerts | `/notifications`, WebSocket count |
| Homepage | Hero with animated heartbeat line and interactive (tilt / press) blood drop, counters, urgent requests, 8 animated blood bags, compatibility explorer, donation journey, map preview drawn from the real Lebanon boundary, community activity | `/feed/stats`; signed-in: `/feed/map`, `/feed` |
| Admin command center | Bento grid: KPIs, 14-day activity chart, urgency donut, urgent requests, blood inventory + shortage alerts, medicine status bars, live audit timeline, notifications, quick actions | `/admin/stats`, `/blood-requests`, `/admin/audit-logs`, `/notifications`, `/medicines` |
| Blood inventory | 8 bags whose liquid level is the recorded units; critical/limited/available indicators; detail panel; 8×8 compatibility matrix; 30-day in/out chart; movement history | `/blood-stock`, `/blood-stock/movements` |
| Medicine inventory | Cards with category icons and stock bars, status totals, search/category/expiry/low-stock refinements, detail drawer with QR preview | `/medicines`, `/medicines/categories`, `/medicines/:id` |
| Request map | Split screen, urgency filters, animated pins (pulsing for SOS/urgent), clustering, demand layer by city, list ↔ map selection | `/feed/map` (now 100 per page) |
| QR scanner | Animated frame and laser, success/failure states, result card with stock meter | unchanged logic |
| Personal dashboards | Role hero; donors get an eligibility ring counting down the 56-day interval | same calls as before |
| Login / register | Split layout, role cards, password strength guide | unchanged endpoints |
| Forms everywhere | Inline, accessible validation (`aria-invalid`, messages linked with `aria-describedby`, focus on first problem) | browser rules; the server still validates |

Every list keeps its skeleton loader, live refresh and draft protection. All animation respects **prefers-reduced-motion**, and continuous animations pause off-screen.

## About GSAP, Chart.js, Lucide and Lottie

LifeLink's Content Security Policy allows scripts from this server only, so CDN builds would be blocked. These libraries also couldn't be downloaded in this build environment. The same jobs are done by small local modules in `Scripts/ui/`:

- `icons.js`: Lucide-style icon set
- `motion.js`: scroll reveals, counters, tilt
- `charts.js`: accessible SVG charts with hidden data tables
- `bloodBag.js`: the bag component and the compatibility table

To use the real libraries later, add their files under `frontend/Assets/` (as was done for Leaflet and jsQR) and import them locally.

No web fonts are loaded. LifeLink uses the operating system's interface font. The interactive map still requests OpenStreetMap tiles, and hospital search uses the existing search service.

## Honest limits (no invented data)

- The public homepage cannot show live urgent requests or map pins, because `/feed/map` requires sign-in. Signed-out visitors see a "members only" panel and the real Lebanon outline with no pins.
- Medicine search/category/expiry/low-stock refinements apply to the batches loaded on the current page (up to 24). The page says so.
- The stock history chart uses the latest 100 movements (the API maximum per page), and its caption says how many it covers.
- Blood-bag fill is relative to the best-stocked type (minimum 20 units). There is no "capacity" in the database.
- The compatibility matrix is a frontend copy of the 27 pairs in `backend/database/schema.sql`.

## Proposed backend additions (not implemented — need your approval)

1. **Public, anonymized urgent-request summary** (for example `GET /feed/public-needs`: blood type, urgency, city, units outstanding; no hospital or requester). This would let signed-out visitors see live needs and map pins.
2. **Server-side medicine filters** on `GET /medicines`: `q` (name), `category_id`, `expires_before`, `low_stock`. These would replace the page-only refinements.
3. **Stock history aggregate** (for example `GET /blood-stock/history?days=30&blood_type_id=`), returning daily in/out totals, so the chart covers the full period.
4. **Compatibility endpoint** that reads `blood_compatibility`, so the frontend stops mirroring it.
5. **Optional per-type target levels** (a `target_units` column on `blood_stock`), so bag levels and shortage thresholds can be configured per type.
6. **WebSocket notification payload**: send the new notification's type and message with the count, which saves one request per toast.

## Files

- New: `Scripts/ui/*`, `Scripts/commandCenter.js`, `Scripts/bloodInventory.js`, `Scripts/medicineInventory.js`, and `Styles/tokens.css`, `base.css`, `components.css`, `shell.css`, `dashboard.css`, `inventory.css`.
- Rewritten: `Views/index.html`, `Scripts/landing.js`, `overview.js`, `requestMap.js`, and the `home`, `map`, `scanner`, `community` and `workspace` stylesheets.
- Edited (templates and hooks only): `app.js`, `adminManagement.js`, `medicineScanner.js`, `feedback.js`, and page headers in `admin.js`, `donor.js`, `requester.js`, `medicineDonations.js`, `profile.js`, `notifications.js`, `feed.js`.
- Removed (replaced by the new design system): `lifelink.css`, `theme.css`, `polish.css`, `profile.css`, `password.css`, `network.css`, `email.css`.
- No longer loaded: `Scripts/heroScene.js` and `Assets/three/` (the homepage no longer downloads three.js). They are kept in case you want them back.

## Integration validation

Compared with the original step 1/step 4 archives and the current Git version (`a0a7f38`). The uploaded archive contained an older backend; integration keeps the current backend security fixes, SQL setup, dependencies and tests instead of restoring those older files.

Validation used the real Express API and an isolated native MySQL instance, with mail delivery disabled. All 428 existing tests passed. A new regression test checks that all 27 frontend compatibility pairs match the SQL schema. ESLint passed.

All 14 browser workflow checks passed: registration, separate role sessions, blood requests, live approval, offers and collection, medicine review/request/dispensing, QR image scanning, map popups in both themes, notifications, account/password changes, desktop routes, mobile layouts and logout/role restrictions. Seven additional browser checks passed for inline validation, API-backed command-center totals, command-palette navigation, blood stock displays, medicine details, notification read controls and 360px layouts in both themes. No JavaScript errors or missing local assets were observed.

Integration fixes keep refresh visible on mobile, restore the drawer's mark-all control after reading one notification, describe the donor waiting period without implying medical clearance, and allow only known URL filters in admin views. A focused browser check confirmed normal account filters reach the API while injected prototype/unknown keys are ignored. Camera hardware, real outgoing email and external map/search availability still require checks in the final operating environment.

Two previously identified backend audit issues remain outside this frontend change: simultaneous request creation can exceed the active-request limit, and request creation accepts coordinates outside Lebanon. This redesign does not resolve them.

Run `npm run lint` and `npm test` in `backend/` to repeat the automated checks.
