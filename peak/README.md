# Peak Athletic Club

A multi-location membership system for a front desk, trainers, members and a club owner. The web client and HTTP API run in one Node.js 24 process. SQLite is the default. PostgreSQL through Prisma is optional. The base demo runs without optional services. See the [feature audit and integration guide](ROADMAP.md).

[Public onboarding, branch operations, executive metrics and recovery](ENTERPRISE.md) · [Model evaluation](analytics/README.md)

## Run locally

Install Node.js 24, open a terminal in this directory and run:

```sh
npm start
```

Open http://127.0.0.1:3000 and choose a role. No npm install, database service or API key is needed. Use a private window for a second role because tabs share a session. Demo passwords are public. Use synthetic information only.

| Role | Demo email | What to try |
| --- | --- | --- |
| Owner | owner@peak.test | Review check-ins, add trainers, set prices, refund a sale and export an audit log |
| Staff | staff@peak.test | Register a member, record an offline payment, scan a pass and check someone out |
| Trainer | trainer@peak.test | Schedule a class, view its roster, take attendance after it starts and assign workouts |
| Member | member@peak.test | Generate a pass, join a waitlist, view receipts and complete workouts |

The shared demo password is `PeakDemo24!`. Additional demo members use `user1@peak.test` through `user15@peak.test`. Demo records are generated relative to the first launch and persist across restarts. To start over, stop the server and move the demo.sqlite file and any matching -wal and -shm sidecars to a separate backup folder. For a disposable session on macOS or Linux run `DB_FILE=:memory: node server.js`.

## Five-minute walkthrough

1. As Owner, select **+ Member** and create a new account. Record a Plus payment. Check the receipt in Billing and find the new member in the directory. A new account starts unpaid.
2. In another browser session, select the demo Member. Open **My QR pass** and copy the code. In the owner window open **Scan pass**, paste it and check in. Check out in Visits. Reusing the same code fails. Camera scanning uses BarcodeDetector on supported browsers with permission and a secure context.
3. As the demo Member, join the full Power yoga class. As Owner, open its roster and remove one booked participant. Reopen the member’s Classes and Inbox to see promotion and the notification.
4. Switch to Trainer and assign Maya a workout. Complete it as the demo Member. The trainer can reopen Training to see the result.
5. Refund the new member’s first sale as Owner. The member returns to unpaid status. Check the audit log. No money moves in this application.

## How it works

- `server.js` serves only three frontend files and the JSON API. It issues HttpOnly SameSite cookies, limits failed login attempts by peer address and caps request sizes.
- `store.js` owns role checks, scrypt password verification, demo seeding and transactional changes. SQLite uses foreign keys and write-ahead logging. Pass and session secrets are stored as hashes. A write and its related records commit together or roll back.
- `schema.sql` defines normalized users, plans, sessions, passes, visits, classes, bookings, payments, workouts, notices and audit records. A partial unique index enforces one open visit per member.
- `public/` contains the responsive browser UI. Overview, Classes and Visits refresh every 15 seconds when visible with no open dialog. Other views refresh on navigation and writes.
- `test/` contains HTTP integration tests, boundary and persistence tests, a JavaScript rendering harness and an optional Playwright browser check. `vendor/` includes the QR encoder from qrcode-terminal 0.12.0. See its license and the MIT notice in the encoder.

## Business rules and measures

Prices are integer US cents. Plan terms are fixed 24-hour days. A renewal extends the active expiry and changes the plan label immediately. Pausing keeps the original expiry. Cancellation ends access immediately. Both release future reservations. Only the latest unrefunded receipt for a member can be reversed. Reversal restores the saved membership state and removes bookings no longer covered. It cannot restore seats already released. Checkout remains a front-desk action, even after a membership ends.

Capacity checks, waitlist insertion and promotion run under BEGIN IMMEDIATE. A free spot goes to the earliest eligible waiting member without a conflicting booking. Private sessions use capacity one and remain visible on the club schedule. Trainers cannot schedule overlapping sessions. Membership must be active now and cover the class start. Dates are stored as Unix milliseconds. The browser displays local time.

Active members have an active state and a future expiry. Occupancy counts visits without a checkout. Due to renew covers the next seven days. Net sales sum unrefunded payments originally recorded in the last 30 days, so later refunds restate the original period. This is not a cash-flow statement. A CSV export uses UTC timestamps and cents. Audit exports include the latest 250 entries.

## Verification

```sh
npm test
```

The automated checks run against isolated databases. The browser test requires a fresh disposable demo server on port 3000. In a second terminal run:

```sh
python -m pip install playwright pillow zxing-cpp
python -m playwright install chromium
python test/browser.py
```

The repository workflow runs these checks from the peak directory. PostgreSQL CI uses an isolated database. Never point PEAK_TEST_POSTGRES at a database with real records.

## Private local setup

Use DEMO=0 and a separate DB_FILE. On first startup supply OWNER_EMAIL and OWNER_PASSWORD (at least 10 characters) through your shell or secret manager. Remove the bootstrap credentials from the environment after initial creation. Default private file is peak.sqlite. The initial owner can add staff, trainers and members. Members can change their password under Account. An optional HTTPS relay delivers recovery codes.

```sh
# With OWNER_EMAIL and OWNER_PASSWORD already exported
DEMO=0 node server.js
# Optional local container with a persistent data volume
docker build -t peak-club .
docker run --rm -p 127.0.0.1:3000:3000 -v peak-data:/data -e OWNER_EMAIL -e OWNER_PASSWORD peak-club
```

The container starts in private mode. Back up the SQLite file with the SQLite backup API or stop the server before copying the database and sidecars together. Test recovery against a separate copy. The process supports PORT, HOST, DB_FILE and SECURE_COOKIE=1 for HTTPS. Keep localhost binding for ordinary development.

## Multiple clubs and progress

Choose a club from the header before recording an entry, payment or class. The selected club filters class schedules and guest admission. All members have network-wide access. Staff may be restricted to one branch by the owner. Network staff, trainers and owners retain their organization-wide roles. Occupancy includes guests. Member checkout closes their guests’ open visits at that site. Guest passes expire within 24 hours or at the end of the membership, whichever comes first. Limit two non-revoked passes in 30 days.

The dashboard mixes network totals with explicitly labeled selected-club occupancy. Progress shows self-logged minutes, perceived effort and a rolling seven-day goal. Completing a coach assignment and logging a workout are separate actions.

## PostgreSQL and Next.js

Run from the repository root. Use an empty PostgreSQL database exclusively for Peak. Set DATABASE_URL to its connection string through your environment. The Prisma client uses parameterized SQL and the tables defined in peak/postgres.sql. The application creates missing tables during startup. A transaction advisory lock serializes membership, payment, entry and booking changes. The original Prisma entities, accounts and JWT sessions are independent. No existing data is imported.

```sh
(cd backend && npm install && npm run prisma:generate)
(cd peak && DB_FILE=postgres PORT=3900 PEAK_PREFIX=/peak npm start)
# In a second terminal
(cd web-app && npm install && PEAK_ORIGIN=http://127.0.0.1:3900 npm run dev)
```

Open http://localhost:3000/peak through Next.js. Omit PEAK_PREFIX when serving the Node UI directly. The commands above initialize demo data. Use a different empty database and DEMO=0 with owner credentials for private mode. The standalone Dockerfile supports SQLite only.

## Native client

From mobile-app run npm ci and then set EXPO_PUBLIC_PEAK_URL to the reachable HTTPS origin of the API, without a trailing slash. Start with npx expo start using an SDK 51 compatible build. Do not expose demo credentials to the internet. The original app is selected when the environment variable is absent. The native screen uses Expo SecureStore and Camera. It supports session refresh by pull-down, switching clubs, displaying and scanning passes, visit history, class registration, workouts and inbox. Additional management actions open the web UI with separate authentication. CI exports JavaScript bundles. Physical-device testing, signing, store review and release are separate tasks.

## Online payments

Leave Stripe unset for the offline ledger. In private mode set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and APP_URL on the server only. APP_URL is the trusted HTTPS return URL. Start with test keys and a dedicated Stripe account. Configure a portal for payment methods and cancellation. Enable duplicate subscription prevention. Keep plan switching off unless using the explicit [price mapping](ROADMAP.md#optional-service-configuration). Point a signed webhook at /api/webhook on the API origin. Subscribe to invoice.paid, invoice.payment_failed and customer.subscription.deleted.

An unpaid or expired member can select a plan in Billing. For Stripe, 30-day and 365-day plans use calendar months and years. Access changes only when a signed paid invoice arrives. The portal handles online cancellation. Previously paid access lasts through the recorded period. The offline refund button cannot reverse a Stripe payment. Provider refunds, disputes and prorated adjustments require manual reconciliation. The integration assumes one USD subscription and one recurring item per account. Test duplicate deliveries, checkout abandonment and cancellation before enabling live keys.

## Operational limits

Use one server instance for local SQLite. Role-scoped state responses load full histories and synchronous password hashing is intended for modest traffic. Review access controls, retention, backup recovery, front-proxy limits, HTTPS, password recovery and monitoring before onboarding real users. Email delivery requires a configured relay. See WELLNESS.md for phone-mediated device imports and ENTERPRISE.md for hostname isolation. The private browser sandbox stores fictional data in memory and resets on reload. It is independent of the persistent server.

## Member wellness and club operations

[Training, food data, calculations and watch setup](WELLNESS.md) explains the health permissions and limits. Open Training for the guided routines, Nutrition for portion-based logging, Progress for workout estimates and Devices for activity totals. Individual food, activity and self-logged workout details stay out of the team dashboard.

Under Equipment, a checked-in member can claim one machine. Checkout releases it. A report puts the machine out of service until staff resolve the ticket. This is member-reported availability. The Owner can add equipment, log expenses and print network Insights. Peak hour uses the viewer’s timezone. No-show rate uses marked attendance only. Balance subtracts logged expenses from receipts in the selected window, without asserting accounting profit. Follow-up rules are deterministic, not a trained churn model. Staff can start one seven-day trial for a new member through Manage. Trials do not create charges. Members can prioritize favorite instructors in Classes.

[Offline analytics](analytics/README.md) covers visit segmentation, retention cohorts, inactivity ranking, short-term sales and weekday demand. The included benchmark uses synthetic data and compares fitted models against simpler baselines.
