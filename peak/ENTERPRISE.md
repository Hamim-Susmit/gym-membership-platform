# Operating Peak

This release runs on the feature branch. It is a portfolio implementation. Use synthetic records and test billing credentials only.

## Walkthrough

1. Start Node.js 24 with `DB_FILE=:memory: npm start`. Open [Discover](http://127.0.0.1:3000/discover). Search by amenity, compare plan prices and inspect the live schedule. Choose a location and accept the sample terms with a fictional email. Sign in with that account. Public reviews require a recorded visit and approval. The visitor catalog contains published coach names, anonymous reviews, schedules and club details.
2. In a separate browser profile, sign in as Owner. Open **Team** to limit the demo staff account to Harbor. Existing staff sessions are revoked. Sign in again as Staff and verify the restricted navigation. Use **Operations** to adjust stock, report an incident or answer a request. The owner can create shifts and set flat commission amounts. The scheduler prevents employee overlaps. It does not issue payroll.
3. In **Equipment**, place machines on the 6 × 6 grid, inspect availability and repair issues. Members must check in to claim a machine. Availability is reported by users. Blank cells are unassigned. Usage history begins with claims made after this upgrade.
4. As a Member, save a coach and class title, start a guided session, log it, then open **Progress**. Add two fictional readings to see the private trend charts. **Billing** includes referral codes, earned points and self-service vacation pauses for eligible offline memberships. Pausing releases future reservations, unused guest invites and passes, preserves expiry, and requires checkout first. An hourly process resumes eligible memberships. Pauses initiated at the desk require staff action.
5. In **Operations**, create a Family or Corporate pricing group and assign accounts. Members keep independent credentials and private journals. The group has a seat limit and an automatic desk discount. Payments are recorded per person. There is no consolidated group invoice. Group prices, one-time codes and reward discounts are mutually exclusive. Desk discounts never change Stripe subscriptions. Promo codes remain consumed after a refund.
6. Each positive, unreversed receipt earns 10 points. An invited registration earns its referrer 100 points once the new member has a qualifying receipt. At the desk, 100 points can reduce a payment over $5 by $5. Obtain consent before redemption. Reversals recalculate balances, including a possible negative balance after a referred payment is refunded. The app records sales and refunds, with no cash transfer.
7. **Executive** compares 7, 30 or 90 days with the preceding equal window. Filter by branch, inspect receipts, print to PDF or open the XML spreadsheet in Excel. **Insights** adds location comparisons, trial conversion, attendance peaks and a rule-based follow-up list. The two pages use different scopes. Report exports can contain names. Treat them as private.

## Data definitions

- MRR and ARR use online accounts marked active, an active paid membership and current list prices, allocated to the most recent receipt location. These are run-rate estimates. Discounts and historic price changes can cause differences from collected amounts. Past-due counts reflect failed invoice events for known subscriptions. They do not quantify balances owed.
- Net receipts remove reversed sales from their original period. Cash margin is receipts less logged expenses divided by receipts. For the acquisition-cost proxy, prefix marketing costs with `Marketing:`. Missing spend will understate cost. The denominator is members making their first recorded paid purchase. Repeat sales are a share of transactions.
- Cohorts use first unreversed purchase month in UTC. Branch filters select the acquisition location. Return visits count anywhere in the organization. The denominator changes by column as more members complete each 30-day observation window.
- Machine utilization divides reported claim time by 24-hour capacity using today's machine count. Trainer utilization uses class overlap with scheduled trainer shifts. Visit duration uses completed visits. Class occupancy counts reserved seats including absences. No-show rate uses marked attendance only.
- Monthly contractual churn, true renewal eligibility, audited margin and realized lifetime value require additional data. Offline model results are documented in [analytics](analytics/README.md). No synthetic score is presented as a member prediction.

## Organization hosting

Default mode serves one organization using SQLite or PostgreSQL. Managed hosting is an optional hostname registry for SQLite. Each host gets an independent database, sessions, owner, locations and catalog. One process serves the registered hosts. Provisioning is operator-managed. This is logical application isolation within a shared operating-system account.

Set DEMO=0 and DB_FILE to a dedicated, empty, private **directory**. Set PEAK_TENANTS to a JSON file outside the checkout with permissions limited to the service user. Supply real bootstrap credentials through a secret manager. Example structure only:

```json
{
  "north.example.test": {"OWNER_EMAIL": "owner@north.example.test", "OWNER_PASSWORD": "<generated independently>"},
  "south.example.test": {"OWNER_EMAIL": "owner@south.example.test", "OWNER_PASSWORD": "<generated independently>"}
}
```

Replace bootstrap entries with empty objects under the same keys after initial creation. Mount the directory persistently. Keep names stable because the filenames derive from the registry. Unknown hosts receive HTTP 421. Use a trusted TLS reverse proxy with a fixed upstream Host for each allowed domain and SECURE_COOKIE=1. Avoid wildcard routing. Keep this mode separate from the Next.js single-origin gateway. Stripe credentials are refused in managed hosting. Run independent private deployments with separate provider accounts when evaluating hosted billing.

In Team, staff default to network desk access. The owner can restrict a staff account to branch operations. That grants local equipment, tickets and stock, personal shifts, notifications and account settings. Member lookup, check-in, roster and financial tools require the network desk. Owners and trainers remain organization-wide within their role. Use the browser for restricted staff. The existing native client may show unauthorized desk buttons that the API denies. A club preference is a view selector, never a permission grant.

## Jobs, recovery and limitations

Private trial registration is off unless PUBLIC_TRIALS=1. The demo shares synthetic data and public passwords. Do not expose it. Private signup still needs identity verification and abuse prevention before public launch. Sample terms have no legal review. An hourly timer delivers in-app term reminders and expired-term prompts, deduplicated by member, message kind and expiry. The process must remain running. No email, SMS or external marketing provider is enabled.

For SQLite, set BACKUP_DIR to a dedicated protected location. Every 24 hours of uptime the server creates a verified copy per database. For an immediate snapshot or a recovery drill run from peak:

```sh
node recovery.js backup peak.sqlite snapshot.sqlite
node recovery.js restore snapshot.sqlite recovered.sqlite
```

Both commands require a new destination. Restoration clears sessions and passes. Stop the old service before switching DB_FILE to the restored file. Verify accounts, counts and external billing state before reopening access. Preserve the previous database and its sidecars for rollback. Encrypted, off-host storage, backup expiration and PostgreSQL recovery are operator responsibilities. Stored measurement, contact and account data are sensitive.

PEAK_LOG=1 writes JSON timing and status events to stdout. The health endpoint supports a simple probe. API throttling uses in-process counters per organization and socket peer, 600 requests per minute excluding webhooks. Login failures and registration attempts have a separate limit of ten per minute. A reverse proxy can group many users behind a single peer. Add edge controls before external use.

Run `npm test`, `node test/load.js` and the [browser checks](README.md) on disposable data. The load script exercises 250 authenticated reads with ten clients on localhost. It measures the sample fixture and does not establish production capacity. CI checks the private Docker image, browser workflows including keyboard trial registration, database adapters, mobile bundle exports and Next.js routing. No workflow deploys customer data.

## Remaining roadmap

| Area | Remaining work |
| --- | --- |
| Public and member experience | Licensed instructional videos, wallet passes, embedded location map, trainer biographies, careers and public contact routing |
| Administration and billing | Tenant self-provisioning, granular trainer and desk permissions, sponsor invoices, payroll settlement, provider-level proration, verified production payments |
| Intelligence and outreach | Real longitudinal validation, contractual churn history, consented campaign trials, evaluated retrieval assistant, email and SMS, birthdays and abandoned signup flows |
| Engineering | MFA, OAuth, recovery flows, full OpenAPI coverage, distributed queues and throttling, real-time updates, centralized monitoring and accessibility audit |
| Deployment | Production secrets, domain and infrastructure provisioning, signed mobile builds, physical watch testing, operational review and release approval |
