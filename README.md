# Peak Athletic Club

[![Peak tests](https://github.com/Hamim-Susmit/gym-membership-platform/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/Hamim-Susmit/gym-membership-platform/actions/workflows/check.yml)
[![CI](https://github.com/Hamim-Susmit/gym-membership-platform/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Hamim-Susmit/gym-membership-platform/actions/workflows/ci.yml)

Peak is a full-stack membership platform for gyms with multiple locations. Members book classes, check in with a single-use QR pass and track training and nutrition. Staff manage visits and payments, trainers coach members, and owners compare attendance, revenue and retention across branches.

**[Run the demo](#quick-start) · [Try the waitlist](#walkthrough-from-waitlist-to-booked) · [Architecture](#architecture) · [Model evaluation](#analytics-and-model-evaluation) · [Test commands](#testing) · [Feature audit](peak/ROADMAP.md)**

![Peak owner dashboard showing active memberships, club occupancy, upcoming renewals, net sales, weekly check-ins and class capacity](docs/images/peak-owner-overview.png)

*Owner dashboard with synthetic data. The occupancy card follows the selected club, while active memberships and net sales cover the whole organization.*

## Quick start

Install **Node.js 24** with npm and Git. The default demo uses Node's built-in SQLite support and runs without an install step, a separate database server or API keys.

```sh
git clone https://github.com/Hamim-Susmit/gym-membership-platform.git
cd gym-membership-platform
npm start
```

| Local page | What to do |
| --- | --- |
| [Role chooser](http://127.0.0.1:3000/) | Select **Member**, **Staff**, **Trainer** or **Owner** to enter the seeded club. |
| [Public website](http://127.0.0.1:3000/discover) | Search by location or amenity, compare plans, inspect class availability and start a seven-day trial. |
| [Health check](http://127.0.0.1:3000/health) | Confirm that the server is running and `demo` is `true`. |
| [OpenAPI JSON](http://127.0.0.1:3000/openapi.json) | Inspect the route inventory and common request fields. See the [HTTP guide](peak/API.md) for examples and role restrictions. |

The first launch creates `peak/demo.sqlite`. Changes persist across restarts. For a fresh session that disappears when the server stops, use `DB_FILE=:memory: npm start` in a POSIX shell. Stop the running server with **Ctrl+C** before restarting it.

> [!IMPORTANT]
> Demo passwords are public. Keep the demo on localhost and use fictional information. The demo records simulated payments and disables external account, wallet and messaging providers.

## Walkthrough from waitlist to booked

This scenario covers two roles, one full class and the booking rule that prevents overbooking. Start with fresh demo data. Use a regular window and a private window so the roles have independent sessions.

1. **Member** — Open **Classes** at Peak Central. Find **Power yoga**, which starts with four of four seats taken. Select **Join waitlist** and look for **Waiting**.
2. **Owner** — In the other window, open **Classes → Power yoga → Roster**. Select **Remove** beside a **Booked** participant. Leave the waiting member in place.
3. **Member** — Reopen **Classes**. The status changes to **Booked** and capacity stays at four. Check **Inbox** for the promotion notice.

When a seat opens, Peak checks the queue in order. The next member must have valid access through the class start and no conflicting reservation. The seat release and promotion happen in the same transaction.

### Other workflows to try

The role buttons fill in the demo credentials. For manual sign-in, all four accounts use `PeakDemo24!`.

| Role | Demo email | Suggested workflow |
| --- | --- | --- |
| Member | `member@peak.test` | Generate **My QR pass**, start a guided routine in **Training**, log a food portion in **Nutrition** and review **Progress**. |
| Staff | `staff@peak.test` | Use **Scan pass** to enter the member's code within two minutes. Verify the visit, check the member out and review branch requests in **Operations**. |
| Trainer | `trainer@peak.test` | Assign a workout to Maya Brooks. Complete it in the Member window, then reopen **Training** to verify completion. |
| Owner | `owner@peak.test` | Compare two branches in **Executive**, inspect the underlying receipts and export the report. Use **Team** to limit a staff account to one branch. |

## Product capabilities

| Area | What the application handles |
| --- | --- |
| Public site | Club search, map and directions, amenities, class seats, coach profiles, trial agreements, verified reviews, job openings, inquiries and FAQ search. |
| Membership | Individual accounts, family and corporate discounts, vacation pauses, guest passes, favorite classes and coaches, referrals, loyalty points and birthday rewards. |
| Club operations | Branch permissions, employee shifts, trainer commissions, equipment floor plans, machine claims, maintenance reports, inventory movements, expenses, incidents and support tickets. |
| Billing | Offline sales and reversals, discount codes, receipts, optional Stripe Checkout, subscription portal, signed payment events and failed-payment follow-up. |
| Training and nutrition | Exercise instructions and demonstration links, timed routines, workout streaks, body measurements, food search, portion-based macros, hydration and estimated workout energy. |
| Mobile and wearables | Expo sign-in, QR generation and scanning, plus permission-based imports of daily steps and active energy through Apple Health or Android Health Connect. |
| Communications | In-app notices, renewal reminders, opt-in return campaigns, requested trial reminders and an optional email and SMS relay. |

**Health data has distinct sources.** A workout estimate, a watch's active energy and food energy are displayed separately. The native client lets members preview and import selected days from their phone. Direct watch pairing and continuous background sync are outside this flow. See [training, food data and device setup](peak/WELLNESS.md).

## Architecture

The root commands run [Peak](peak/README.md). Its Node.js server serves the browser client and JSON API. The mobile client and optional Next.js gateway can use the same API.

```mermaid
flowchart TD
    Web["Peak browser UI"] --> API["Peak HTTP API"]
    Mobile["React Native / Expo"] --> API
    Next["Optional Next.js gateway"] --> API
    API --> Rules["Membership, booking and billing rules"]
    API --> Cache["Optional Redis public catalog"]
    Rules --> DB{"Database adapter"}
    DB --> SQLite["SQLite · local or per organization"]
    DB --> PG["PostgreSQL · dedicated database"]
    Rules --> Stripe["Optional Stripe integration"]
```

| Path | Responsibility |
| --- | --- |
| [peak/server.js](peak/server.js) | HTTP routing, tenant selection, session transport, request limits, scheduled work and metrics. |
| [peak/store.js](peak/store.js) and [peak/database.js](peak/database.js) | Role-specific data, transactional membership changes, visits, bookings and database access. |
| [peak/enterprise.js](peak/enterprise.js) and [peak/community.js](peak/community.js) | Branch operations, groups, rewards, public inquiries, account recovery and campaigns. |
| [peak/public](peak/public/) and [peak/wellness.js](peak/wellness.js) | Browser dashboards, member journals and activity imports. |
| [peak/analytics](peak/analytics/) | Offline Python experiments, benchmark fixtures and evaluation tests. |
| [mobile-app](mobile-app/) | React Native screens, Expo configuration and native health adapters. |
| [web-app](web-app/) | Next.js home page and optional same-origin proxy under `/peak`. |
| [backend](backend/) | Separate Express and TypeScript service with Prisma and JWT authentication. Peak's PostgreSQL adapter also uses the generated Prisma client. |

**Keep the two services separate.** Peak and Express have independent accounts, sessions and database schemas. Running Peak does not import existing Express users. Use a dedicated database for each service. See [local development](docs/local-setup.md) and [application boundaries](docs/architecture.md).

### Engineering decisions

- **Concurrent bookings.** SQLite uses `BEGIN IMMEDIATE`. PostgreSQL uses a transaction-scoped advisory lock to serialize competing writes. This favors predictable seat allocation at the cost of write concurrency.
- **Branch and tenant access.** Managed hosting routes configured hostnames to separate SQLite files. Inside a club organization, the owner can restrict staff to a branch. The server applies scope before returning data or processing changes.
- **Payment consistency.** Checkout retries use an idempotency key derived from the request and UTC day. The webhook handler checks signatures, tracks processed events and ignores a late failure for an already-paid invoice.
- **Live availability.** Optional WebSockets tell the client to refresh its authorized state. Polling remains available. Redis caches the public catalog for ten seconds when configured.
- **Entry credentials.** A member pass expires after two minutes and can be redeemed once. Optional wallet cards link back to Peak for a fresh code.

## Analytics and model evaluation

The **Executive** dashboard compares 7-, 30- and 90-day windows with the preceding period. Filter by location, drill into receipts, inspect cohort retention or export Excel XML and print to PDF. **Insights** shows peak attendance, trial conversion, branch performance and members who may need follow-up.

| Metric | How to interpret it |
| --- | --- |
| MRR and ARR | Run-rate estimates from active online subscriptions at current list prices. Offline receipts are tracked separately. |
| Paid churn and retention | Compare members with paid coverage at the start and end of the window. A transfer can count as churn for an individual branch. |
| Cash margin | Uses recorded receipts and expenses. Missing expenses can overstate the result. |
| Lifetime receipts per payer | Historical payments observed in the system. The offline model below estimates future receipts separately. |

### Offline benchmarks

The Python suite compares models with simple baselines using **synthetic data**. These results demonstrate the evaluation process. They do not establish performance on real gyms or drive automated decisions in the app.

| Prediction target | Model | Baseline | Evaluation metric |
| --- | ---: | ---: | --- |
| Cancellation next month | 0.738 | 0.729 | ROC AUC, higher is better |
| Remaining gross receipts over up to 24 months | $425.05 | $543.67 | Mean absolute error, lower is better |
| Daily peak simultaneous visitors | 5.48 | 8.32 | Mean absolute error in visitors |
| Daily equipment claims | 5.84 | 8.04 | Mean absolute error in claims |
| Daily gross revenue | $85.43 | $121.33 | Mean absolute error in USD |

The cancellation experiment compares logistic regression with a recency ranking. The revenue and demand forecasts use ridge regression and compare against the previous week. In a separate inactivity experiment, the recency baseline outperformed the fitted model. The [analytics guide](peak/analytics/README.md) explains the holdouts, segmentation, campaign uplift and limits of each experiment.

## Testing

Run these commands from the repository root. The standard suite uses disposable databases. The load test starts its own local server and issues 250 authenticated reads with ten concurrent clients.

```sh
npm test
npm run test:load
```

To include optional service tests, install the locked Peak dependencies first. Set `REDIS_URL` to a development Redis instance to exercise the cache.

```sh
npm --prefix peak ci --ignore-scripts
node --test peak/test/services.cjs
```

To reproduce the offline experiments, use Python 3.11 or later in a virtual environment.

```sh
python -m pip install -r peak/analytics/requirements.txt
npm run test:analytics
python peak/analytics/benchmarks.py
```

The [Peak workflow](.github/workflows/check.yml) runs SQLite and PostgreSQL checks, Redis and WebSocket tests, browser workflows, axe accessibility scans, a Docker smoke test, Next.js routing checks and mobile bundle exports. The [test guide](peak/ROADMAP.md#repeat-the-checks) covers local browser setup. The original Express service has [separate booking and authorization tests](backend/tests/booking.mjs).

## Configuration and release status

**The local demo runs independently of live providers.** Use a separate database and `DEMO=0` for private instances. Supply `OWNER_EMAIL` and `OWNER_PASSWORD` through the environment on first launch. Keep secrets, personal data and database backups out of Git.

| Goal | Setup guide |
| --- | --- |
| Run a private instance, Docker or PostgreSQL | [Runtime and database setup](peak/README.md#private-local-setup) |
| Configure Google sign-in, wallet issuers, email, SMS, Redis or monitoring | [Optional services](peak/ROADMAP.md#optional-service-configuration) |
| Configure subscriptions and signed webhooks | [Stripe setup](peak/README.md#online-payments) |
| Configure organizations and restore SQLite backups | [Operations and recovery](peak/ENTERPRISE.md) |
| Review implementation status and remaining work | [Feature audit](peak/ROADMAP.md) |

The [staging workflow](.github/workflows/peak-release.yml) requires an explicit dispatch, successful checks and a configured deployment receiver. Live payments, provider delivery, wallet acceptance and physical watch imports require separate validation before release.

## Consolidated legacy functionality

Peak is the canonical fitness project, replacing the separate `new-gym` and
`Fitness-Platform` Supabase prototypes. Their schemas and parallel auth stack
are not runtime dependencies. The native Training screen supports a secure,
account-scoped offline workout queue and idempotent synchronization; the browser
Progress screen supports explicitly shared club workout completions. See
[wellness scope and limitations](peak/WELLNESS.md#offline-workout-journal-and-club-celebrations).
