# Peak Athletic Club

A single-club membership system for a front desk, trainers, members and a club owner. The web client and HTTP API run in one Node.js 24 process. SQLite persists the data. All runtime code ships in this folder.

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
python -m pip install playwright
python -m playwright install chromium
python test/browser.py
```

The GitHub Actions workflow runs both suites when this folder is the repository root. If using a monorepo subdirectory, place the workflow under the root .github/workflows directory and set the working directory accordingly.

## Private local setup

Use DEMO=0 and a separate DB_FILE. On first startup supply OWNER_EMAIL and OWNER_PASSWORD (at least 10 characters) through your shell or secret manager. Remove the bootstrap credentials from the environment after initial creation. Default private file is peak.sqlite. The initial owner can add staff, trainers and members. Members can change their password under Account. There is no email delivery or self-service password reset.

```sh
# With OWNER_EMAIL and OWNER_PASSWORD already exported
DEMO=0 node server.js
# Optional local container with a persistent data volume
docker build -t peak-club .
docker run --rm -p 127.0.0.1:3000:3000 -v peak-data:/data -e OWNER_EMAIL -e OWNER_PASSWORD peak-club
```

The container starts in private mode. Back up the SQLite file with the SQLite backup API or stop the server before copying the database and sidecars together. Test recovery against a separate copy. The process supports PORT, HOST, DB_FILE and SECURE_COOKIE=1 for HTTPS. Keep localhost binding for ordinary development.

## Scope and repository fit

This is a standalone portfolio implementation of the workflows outlined in [gym-membership-platform](https://github.com/Hamim-Susmit/gym-membership-platform), [Fitness-Platform](https://github.com/Hamim-Susmit/Fitness-Platform) and [new-gym](https://github.com/Hamim-Susmit/new-gym). It has its own accounts, database and API. It does not share sessions or synchronize with Prisma, Supabase, Next.js or Expo. It can run alongside those projects on a different port.

Designed for one club and small data volumes. The API returns whole role-scoped snapshots. Password hashing is synchronous. The ledger records offline transactions only. Native mobile releases, multi-location separation, card processing, scheduled billing, email delivery, password recovery and public hosting are outside this build. Before using personal data, review permissions, retention, backups, HTTPS, account recovery, logging, rate limits behind proxies and deployment security. See [API.md](API.md) for request contracts.
