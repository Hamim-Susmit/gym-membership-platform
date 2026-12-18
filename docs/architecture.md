# Platform architecture

The primary application lives in [peak](../peak/README.md). The root start and test commands delegate to that package. Its Node.js server serves the browser client and JSON API. The Expo client selects Peak when EXPO_PUBLIC_PEAK_URL is configured. Next.js can proxy Peak under /peak using PEAK_ORIGIN.

| Component | Responsibility |
| --- | --- |
| peak/server.js | Static routes, hostname routing, session transport, request limits and scheduled jobs |
| peak/store.js | Membership, billing ledger, check-in, class allocation and role-specific state |
| peak/enterprise.js | Branch permissions, shifts, inventory, support, membership groups and rewards |
| peak/database.js | SQLite by default or an independent PostgreSQL database via Prisma |
| peak/wellness.js | Private workout and nutrition journals and daily activity imports |
| peak/analytics | Offline Python evaluations with labeled synthetic benchmarks |

The Express service in backend uses its own Prisma schema and JWTs. The original web and mobile screens still depend on it. The PostgreSQL adapter in Peak also uses the generated Prisma client. Keep each service's accounts, sessions and database separate.

See [organization boundaries and recovery](../peak/ENTERPRISE.md), [health imports](../peak/WELLNESS.md) and the [API contract](../peak/API.md).
