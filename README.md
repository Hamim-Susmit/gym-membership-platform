# Peak Athletic Club

A full-stack gym platform with independent organization databases, branch permissions, public trial onboarding, QR entry, billing, coaching, nutrition, phone-mediated activity imports and executive reporting. Run the club locally with Node.js 24. No database service or external account is needed for the demo.

```sh
npm start
```

Open http://127.0.0.1:3000 and choose a demo role. For two concurrent roles use separate browser profiles. All example names, visits, payments and clubs are synthetic.

Explore [public onboarding](http://127.0.0.1:3000/discover) locally. See [the operations guide and remaining work](peak/ENTERPRISE.md) and [synthetic model benchmarks](peak/analytics/README.md).

| Role | Try it |
| --- | --- |
| Owner | Add a club and trainer, edit plans, review occupancy and reconcile sales |
| Staff | Register a member, record payment, admit a guest and process a QR pass |
| Trainer | Schedule a class, take attendance and assign a workout |
| Member | Join a waitlist, track a goal and generate a one-time digital pass |

[Walkthrough and deployment](peak/README.md) · [Health and nutrition](peak/WELLNESS.md) · [HTTP contract](peak/API.md) · [CI runs](https://github.com/Hamim-Susmit/gym-membership-platform/actions/workflows/check.yml)

## Repository guide

| Directory | Responsibility |
| --- | --- |
| peak | Shared business rules, HTTP server, web dashboard, SQLite and PostgreSQL adapters, tests |
| backend | Original Express app and Prisma client used by Peak in PostgreSQL mode |
| web-app | Next.js home and optional same-origin gateway to Peak |
| mobile-app | React Native / Expo client with secure native sign-in, QR generation and camera scanning |

Peak keeps its own member records and sessions. Enabling it does not migrate existing customers or overwrite the older applications. Production billing and native distribution require separate provider configuration.

## Feature coverage

[Feature audit, configuration, tests and release limits](peak/ROADMAP.md)

## Test coverage

Run `npm test` from the repository root. See [local setup](docs/local-setup.md) for optional services and [architecture](docs/architecture.md) for application boundaries.

The Peak workflow runs integration tests against SQLite and PostgreSQL, exercises all four web roles in Chromium, checks Next.js routing, type-checks the new native screen and exports iOS and Android JavaScript bundles. The Stripe fixture uses a simulated provider and signed test events.
