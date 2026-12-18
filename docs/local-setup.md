# Run the platform locally

Install Node.js 24. From the repository root, run `npm start` and open [Peak](http://127.0.0.1:3000). The local demo uses SQLite and synthetic data. No services or account credentials are required. See [Peak setup](../peak/README.md) for private mode and PostgreSQL.

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Peak integration suite against isolated databases |
| `npm run test:load` | Exercise authenticated reads on a disposable loopback server |
| `npm run test:analytics` | Run the Python tests after installing the [analytics requirements](../peak/analytics/README.md) |
| `npm run smoke` | Register a test account on the Express API, sign in and check its identity |

## Optional Express and Next.js development

Use separate databases for Express and Peak. Express has independent accounts and sessions.

1. Run `make backend-setup` to install the locked dependencies and create a local environment file if missing. Set DATABASE_URL to a disposable development PostgreSQL database. Generate independent JWT_SECRET and JWT_REFRESH_SECRET values with `openssl rand -hex 32` twice.
2. Run `make generate` and `make migrate` to generate Prisma Client and apply checked-in migrations.
3. Run `make start-backend` to build and start Express on port 4000. In a second terminal, run `npm run smoke`. This creates an account, so use a test database.
4. Stop Peak on port 3000 before starting Next.js with `npm --prefix web-app ci` and `make start-web`. For the combined gateway, follow the [integration guide](../peak/README.md).

GitHub Actions runs the authentication check against a temporary PostgreSQL instance. An optional external smoke check uses SMOKE_API_URL on main pushes or manual runs. Configure it only for a test environment.
