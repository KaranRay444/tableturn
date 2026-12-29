# TableTurn

QR table ordering and kitchen display (KOT) system for small restaurants.

A guest scans the QR code on their table, sees the menu, and orders from
their phone — no app install, no signup. The order appears on the kitchen
board in real time, moves through a strict lifecycle as staff work it, and
ends as a GST bill that can be paid online (Razorpay) or in cash. A day-end
summary reports orders, revenue, and top-selling items.

Built with Node.js, Express, TypeScript, PostgreSQL, and Socket.io.

**Live demo:** https://tableturn.karanrajbhar.in (also
https://tableturn-9ytc.onrender.com). Demo staff logins:
`admin|waiter|kitchen|cashier@tableturn.demo` / `demo1234`.

## Why this exists

Small restaurants and dhabas still run on paper KOTs and waiter memory.
Orders get missed, bills come out wrong, and peak hour turns chaotic.
TableTurn replaces the paper slip with one live order flow that the guest,
kitchen, waiter, and cashier all see at the same time.

## How it works

```
Guest phone ──QR token──▶ POST /guest/:qrToken/orders
                              │  (session reused or opened atomically)
                              ▼
                        Order: placed ──▶ accepted ──▶ preparing ──▶ ready ──▶ served
                              │  Socket.io: restaurant room + table room      │
                              ▼                                                ▼
                        Kitchen board (live)                     Cashier bills session
                                                                       │  GST split CGST/SGST
                                                                       ▼
                                              Razorpay checkout ──▶ webhook (verified)
                                                                       │  or cash at counter
                                                                       ▼
                                                              paid, session closed
```

### Roles

| Role    | Can do                                                                 |
|---------|------------------------------------------------------------------------|
| Guest   | View menu, place orders for their table (QR token, no account)         |
| Kitchen | Accept orders, mark preparing / ready (the KOT queue)                  |
| Waiter  | Mark orders served, cancel early orders                                |
| Cashier | Generate bills, start online payment, record cash, view day summary    |
| Admin   | Everything above, plus manage tables and menu                          |

### Anti-mischief (fake orders from another table)

Someone scanning a different table's QR cannot order on it:

1. **Session lock** — the first guest phone to order binds to the table
   session (device token in localStorage, SHA-256 hash server-side). A
   different phone gets "Table occupied — staff se confirm karo" and cannot
   see the session's orders/bill. Staff tap **Allow new device** on the
   floor view to approve family/friends (or open a 5-minute join window).
2. **First-order verify** — a session's first order is highlighted on the
   kitchen board with a big table number; waiter confirms the guest is
   really at that table before Accept fires it.
3. **Optional Table PIN mode** (admin toggle, default OFF) — staff open the
   table and tell the guest a 4-digit PIN; the guest enters it once to bind
   their phone. PIN regenerates every session and is never printed on the QR.
4. **Rate limit + duplicate guard** — max 10 orders/minute per phone per
   table, plus an idempotent `clientOrderId` so double-taps never double-order.
5. **Kick** — staff can close a fake session instantly; unpaid orders cancel,
   any unpaid bill is dropped, and the table frees up.

### Order lifecycle

`placed → accepted → preparing → ready → served → billed → paid`, with
`cancelled` reachable only from `placed`/`accepted`. Every transition is
validated against one state machine, and each transition is restricted to
the roles that should perform it. `billed` and `paid` are never set
directly by staff endpoints: billing a session moves its served orders to
`billed`, and a verified payment moves them to `paid`.

## Web UI

Vanilla JS pages served by the same Express app — no build step, no
framework (`public/`, one shared stylesheet). Mobile-first for guests,
tablet/desktop for staff.

- `/` — landing page with the order flow and demo entry points
- `/t/:qrToken` — guest page: searchable menu by category with veg/non-veg
  marks, spice and prep-time badges, veg-only filter, cart with per-item
  kitchen notes (persisted on the phone across refreshes), live order
  tracking over Socket.io, GST bill, and Razorpay checkout when payments
  are configured (a clean "pay at the counter" state when they are not)
- `/staff` — staff app with role-based views and landing: kitchen lands on
  the KOT board (columns by status, one-tap advance, new-order pulse,
  elapsed timers), waiter/cashier on the floor grid (table states, running
  totals, bill generation, cash/online collection), cashier/admin get the
  day summary (IST business day, cash/online split, GST totals, hourly
  revenue chart, item-wise sales), and admin gets printable PERMANENT table QR
  codes (SVG) with one-tap print, print-all A4 sheet, and manual QR rotation, menu price editing and
  availability toggles

<!-- Screenshots: add guest menu, kitchen board and floor grid captures here
     once deployed, e.g. docs/guest.png, docs/kitchen.png, docs/floor.png. -->

## API summary

Guest (authorised by table QR token):

- `GET /guest/:qrToken` — restaurant, table, menu, current session, orders,
  bill, and whether online payments are enabled
- `POST /guest/:qrToken/orders` — place an order
  `{ items: [{ menuItemId, quantity, note? }], deviceToken, pin?, clientOrderId? }`
  (session-lock refusals: `TABLE_OCCUPIED`, `PIN_REQUIRED`, `PIN_INVALID`,
  `TABLE_NOT_OPEN`, `SESSION_BILLED`)
- `POST /guest/:qrToken/bill/payment-order` — Razorpay order for the
  table's bill (the bill still confirms only via webhook)

Staff (JWT bearer token from `POST /staff/auth/login`):

- `GET /staff/tables` — tables with live floor state (session, orders,
  bill, running total), `POST /staff/tables` (admin)
- `GET /staff/tables/:id/qr.svg` — printable QR code for the guest page
- `POST /staff/tables/:id/rotate-qr` (admin) — manual-only revoke/reissue
  of a table QR (leaked/misused code). Printed QRs are permanent: paying a
  bill never rotates the token, so the table sticker keeps working
- `GET /staff/menu`, `POST /staff/menu` (admin),
  `PATCH /staff/menu/:id` (admin — price/description/badges),
  `PATCH /staff/menu/:id/availability` (admin)
- `GET /staff/kitchen/queue` — orders needing kitchen attention, oldest first
- `GET /staff/orders/active`
- `PATCH /staff/orders/:id/status` — `{ status }`, role- and state-checked
- `PATCH /staff/settings/pin-mode` (admin) — Table PIN mode on/off
- `POST /staff/tables/:id/open-session` — staff open table, returns session PIN
- `POST /staff/sessions/:id/allow-device` — approve waiting phone / join window
- `POST /staff/sessions/:id/regenerate-pin` — fresh session PIN
- `POST /staff/sessions/:id/close` — kick/close session, free the table
- `POST /staff/sessions/:id/bill` (cashier/admin) — idempotent per session
- `POST /staff/bills/:id/payment-order` (cashier/admin) — Razorpay order
- `POST /staff/bills/:id/pay-cash` (cashier/admin)
- `GET /staff/reports/day-summary?date=YYYY-MM-DD` (cashier/admin) — IST
  (Asia/Kolkata) business day: revenue, cash/online split, GST totals,
  average bill, item-wise sales, 24 hourly buckets

Payments:

- `POST /webhooks/razorpay` — signature-verified, idempotent

All errors share one shape: `{ "error": { "code": "...", "message": "..." } }`.

Real-time events over Socket.io: `order:created`, `order:updated`,
`bill:created`, `bill:paid`, `device:join-request`, `device:approved`,
`session:opened`, `session:closed`. Staff sockets join `restaurant:<id>` with
their JWT; guest sockets join `table:<id>` with the QR token.

## Running it

```bash
npm install
npm run dev        # or: npm run build && npm start
```

With no environment set, the server runs on an in-memory demo store and
seeds a demo restaurant: six tables (guest links printed in the log), a
menu, and staff logins `admin|waiter|kitchen|cashier@tableturn.demo` /
`demo1234`. Open `http://localhost:4000` for the landing page,
`http://localhost:4000/staff` for the staff app (one-tap demo logins), and
any printed `/t/<token>` link for a guest table.

For real persistence, set `DATABASE_URL` to a PostgreSQL database (Neon
works). The schema in `src/store/schema.sql` is applied idempotently on
boot. See `.env.example` for all settings.

Online payments need Razorpay **test-mode** keys
(`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
Without them, payment endpoints return a clean `503 PAYMENTS_NOT_CONFIGURED`
and cash billing still works. To enable them later: create a Razorpay
account, copy the test-mode Key ID/Secret from Settings → API Keys, add a
webhook pointing at `https://tableturn.karanrajbhar.in/webhooks/razorpay`
(event `payment.captured`) and copy its secret, then set all three env
vars on the host and redeploy. No code change needed.

In production (`NODE_ENV=production`) the server refuses to boot without
a real `JWT_SECRET` (16+ characters) — staff tokens must never be signed
with the public dev fallback.

## Deployment (Render)

TableTurn needs a long-lived server (Socket.io), so it deploys to Render,
not serverless. `render.yaml` is a Render Blueprint: free Node web service
(Singapore), build `npm ci --include=dev && npm run build`, start
`npm start`, health check `/health`, custom domain
`tableturn.karanrajbhar.in`.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/KaranRay444/tableturn)

On first creation the Dashboard prompts for the `sync: false` variables:
`DATABASE_URL` (a Neon Postgres connection string; leave blank to run the
in-memory demo store, which resets on restart) and the optional Razorpay
keys. `JWT_SECRET` is generated by Render. The demo restaurant seeds on
first boot (`SEED_DEMO=true`), so the demo logins above work immediately.

The free tier sleeps when idle — the first request after a quiet spell
takes ~30–60 seconds to wake the service.

## Tests

```bash
npm test
```

71 tests cover the order state machine, GST bill math (including rounding),
webhook signature verification and duplicate delivery, role gating, the
full guest → kitchen → bill → paid flow, the UI-facing endpoints (floor
state, availability toggle, QR SVG, guest payment order, page routes),
rate limiting, QR permanence after payment + manual rotation, IST day-boundary
and day-summary math, menu editing, seed backfill, and production
JWT-secret fail-fast, against the in-memory store. PostgreSQL integration
tests run when `DATABASE_URL` is set and skip cleanly otherwise.

## Design decisions

**One session per table, enforced atomically.** Several guests scanning the
same QR code must land in one table session with separate orders, never in
duplicate sessions. In Postgres this is a transaction that locks the table
row (`SELECT ... FOR UPDATE`) before reusing or opening a session, backed
by a partial unique index (`one_open_session_per_table`) so the database
itself rejects duplicates. The in-memory store uses a per-table mutex for
the same guarantee. A table with a bill pending payment rejects new orders
with `409` instead of silently merging them into a billed session.

**Payments are confirmed by webhook, never by the browser.** After Razorpay
checkout, the browser saying "payment done" proves nothing. A bill is
marked paid only when a signature-verified webhook arrives (or the cashier
records cash). Webhook delivery is at-least-once, so handling is idempotent
twice over: the event id is recorded with `ON CONFLICT DO NOTHING`, and
`markBillPaid` itself no-ops on an already-paid bill under a row lock.
Duplicate deliveries are acknowledged and dropped.

**Money is integer paise everywhere.** Menu prices, order snapshots, and
bills are all paise; floats never touch a bill. GST is split into CGST and
SGST halves, each rounded half-up independently, and the total is defined
as subtotal + CGST + SGST so the printed invoice always adds up. Order
items snapshot name and price at order time, so later menu edits never
rewrite history.

**Store interface with two implementations.** All persistence sits behind
one `Store` interface: `PgStore` for production and `MemoryStore` for demo
mode and tests. That is what lets the full API test suite run without a
database, and it keeps SQL out of the route handlers. Atomic operations
(place order, bill session, mark paid) are single store methods so each
implementation can guard them its own way.

**Guest auth is the QR token.** Table ordering cannot ask guests to sign
up. Each table has a 128-bit random token; it exposes only that table's
menu and session. Staff use JWTs with role claims, and every staff query
is scoped to the staff member's restaurant.

**Printed QR tokens are permanent.** A real restaurant prints the QR once
and sticks it on the table; rotating it after every paid bill would make
the sticker useless. So payment never rotates the token — the same code
opens a fresh session for the next party. The token is still a 128-bit
random value, guest ordering is rate-limited, a billed-but-unpaid table
rejects new orders, and an admin can rotate any table's code manually
(Admin tab → Rotate QR) if it is leaked or misused; the old link then
returns 404 immediately and only that table needs a reprint.

**Rate limits where abuse is cheap.** Staff login is throttled per
IP+email (10 tries / 15 min), guest ordering per IP+table token
(30 / 5 min), menu reads and payment-order creation likewise. Limits
return `429 RATE_LIMITED` with `Retry-After`. The limiter is in-process,
which matches the single-instance deployment.

**The business day is IST.** Day-summary dates, hourly buckets, and the
default report date all use Asia/Kolkata, so a 00:30 IST order lands on
the right date instead of yesterday-in-UTC. IST has no DST, so the offset
math is exact; both stores share one pure summary function so they cannot
disagree.

## Known limits / next steps

- No inventory/stock tracking; menu items are available or not.
- Razorpay is wired but unconfigured on the live demo (pay-at-counter);
  adding test keys + webhook registration turns it on (see above).
- Rate limiting is in-process; horizontal scaling would move it to a
  shared store.
- One restaurant per deployment in practice (data model is multi-tenant,
  but there is no restaurant signup flow).

## Owner dashboard + production operations (29 Dec 2026)

`/owner` is the super-admin dashboard (Karan only): onboard a restaurant
(name, GST %, table count, admin login, plan status), enable/disable a
restaurant (disabled = guest orders + staff logins refused), reset staff
passwords, add staff, and see every restaurant's today orders/sale.
Login comes from env only — set `OWNER_EMAIL` + `OWNER_PASSWORD` on
Render; unset means owner login is disabled (503), never a default
password. Staff tokens cannot open the owner API and owner tokens
cannot act as staff (token `kind` check).

Menu items carry a photo (`imageUrl`): staff upload (auto-compressed
JPEG data URL) or an https URL from the Admin tab; guests see the photo,
falling back to the dish illustration. After a bill is paid, the guest
phone that paid and the staff billing screen get the receipt-print
experience (printer slot → print → tear) plus real thermal printing
(58mm/80mm/A4 browser print, only the receipt prints).

**Deploy (Render, manual):** push `main` to GitHub (excluding
`.github/workflows/*` — the connector app has no workflows permission),
then Render Dashboard → tableturn → Manual Deploy → Deploy latest
commit. Schema changes apply idempotently on boot
(`src/store/schema.sql`). Verify `/health`, then `/`, `/staff`,
`/owner`, and one guest QR link.

**Database backup (Neon):** Neon keeps point-in-time restore on the
project (Console → project → Restore). Before a risky change, create a
branch in the Neon console as a snapshot; to roll back, restore/branch
from the timestamp before the change and point `DATABASE_URL` at it.
Never test against the production database.

**Demo vs real restaurants:** the demo restaurant is a separate tenant
(`planStatus: demo`); demo logins can only touch demo data. Real
restaurants get their own admin credentials from the owner dashboard —
never the demo password. Staff page demo buttons show only with
`?demo=1`; the staff APK ships with no prefilled credentials. Set
`SEED_DEMO=false` once demo seeding is no longer wanted (existing demo
data stays until removed manually).

**Keep-alive:** UptimeRobot pings `/health` (verified running 29 Dec
2026, weekly report 20–26 Dec: 100% uptime). Render free tier still
sleeps between pings if the monitor pauses — check the monitor first
when the site feels slow to wake.

## Batch A — functional gaps (29 Dec 2026)

1. **Open/closed toggle + timing note** — restaurant admin (Admin tab)
   closes the restaurant for the day with an optional timing note
   ("11 AM – 11 PM"). Closed: guest QR shows a friendly closed message
   (EN/हिं/Hinglish) with the timing, no new orders/sessions; existing
   sessions still bill, pay and see receipts; staff login and existing
   tables keep working. Open guest pages flip live via the
   `restaurant:status` socket event. Owner dashboard shows Open/Closed
   per restaurant. (`restaurants.is_open` + `opening_hours_note`,
   idempotent migration.)
2. **Admin staff management** — the restaurant admin lists/adds/removes
   their own waiter/kitchen/cashier logins and resets their passwords
   from the Admin tab (confirm/modal dialogs). Creating, removing or
   password-resetting an admin (incl. self) from here is impossible —
   owner only.
3. **Owner modal forms** — subscription set (amount/status/renewal),
   subscription paid mark (method note/dates), onboard restaurant,
   password reset, staff add, plan change and enable/disable are proper
   cream/black modal forms with in-form validation. No browser
   `prompt()`/`confirm()` left in `owner.js`.
4. **PWA** — `manifest.webmanifest` (TableTurn, cream `#FAF5EC`,
   standalone), 192/512 PNG icons drawn in code (`src/pwa/icon.ts`,
   served at `/icons/icon-*.png` — binary PNGs cannot ride the GitHub
   snapshot push, so the server generates them; SVG twin at
   `/img/icon.svg`), service worker caching the static shell only
   (network-first; API, socket.io, non-GET and authorised requests are
   never cached), trilingual offline page. Installable from guest,
   staff and owner pages.
5. **Day summary completeness** — payment method split table
   (UPI/cash/card/online totals + bill counts) with a reconcile line
   (split = revenue), cancelled-orders section with reason, and a
   subscription due banner for the restaurant admin when renewal is
   within 3 days or overdue (dismissible per day, never a lock).

Tests: 142 passing (25 new in `tests/batch-a.test.ts`), 2 pg tests
skipped without `DATABASE_URL`.
