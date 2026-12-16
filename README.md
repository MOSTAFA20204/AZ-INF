# AZTEAC InfraOps

Internal platform for knowing what AZTEAC's infrastructure costs, which client each dollar belongs to, and how profitable each client is.

The design (research, PRD, architecture, data model, UI) is in the approved blueprint. This repository holds the **Phase 1 MVP**.

## What works today

| Area | MVP scope |
|---|---|
| Clients & projects | Clients, projects, environments (production, staging…), revenue lines |
| Infrastructure | Registry of 32 resource types (servers, databases, domains, SaaS…), capacity, renewal dates, provider accounts |
| Pricing | Effective-dated price history per resource: monthly, annual, hourly with cap, per-second, usage, tiered, tax, discount |
| Costs | Price-book **estimates**, manual and CSV-imported **actuals**, idempotent entry, actuals supersede estimates, discrepancy alerts above 5% and $5, FX to USD (ECB daily + manual EGP) |
| Shared servers | Versioned allocation rules (equal, fixed %, CPU, RAM, storage, bandwidth, weighted, manual), idle capacity as spread or AZTEAC overhead, runs that reconcile to the cent |
| Finance | Executive overview, 12-month trend, per-client gross profit and margin, client-paid infrastructure excluded, month close |
| Alerts | Renewals at 30, 14 and 3 days; billing discrepancies |
| Security | Argon2 passwords, opaque HttpOnly SameSite=Strict sessions, TOTP MFA required for admin and manager roles, RBAC with client scoping (404 outside scope), CSRF header, envelope-encrypted write-only provider credentials, append-only audit log, rate limits |
| Reports | Monthly costs CSV and profitability CSV |

Every cost is labelled **actual**, **estimated** or **forecast**, with its source and confidence. Estimates are never shown as billed money.

### Not built yet (next phases)

- Provider connectors (DigitalOcean, Hetzner Cloud, Vultr first). Accounts and credentials can be stored now; nothing calls a provider API yet, so every account shows status `manual`.
- Monitoring agents and live server metrics. Usage for metric-based allocation is entered manually and labelled `manual`.
- Forecasting, budgets and the AI advisor. The advisor will be read-only by design: it may recommend, never change infrastructure.
- Adjustment entries for closed months (the database already blocks edits to closed months).

## Layout

```
packages/core   Pure domain logic: money, pricing, accrual, FX, allocation, profitability (no I/O, fully unit tested)
apps/api        NestJS API + background worker, Prisma/Postgres
apps/web        Next.js dashboard (dark UI)
deploy/         Docker Compose stack for one VPS (Postgres, API, worker, web, Caddy with automatic HTTPS)
```

## Local development

Requirements: Node 22, pnpm 10, Postgres 16 or 17.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env          # point DATABASE_URL at your local Postgres
pnpm --filter @infraops/core build
pnpm --filter @infraops/api exec prisma migrate deploy
read -rs ADMIN_PASSWORD; export ADMIN_PASSWORD   # 12+ characters
ADMIN_EMAIL=you@azteac.com ADMIN_NAME="Your Name" pnpm --filter @infraops/api db:seed
pnpm --filter @infraops/api dev                  # http://localhost:4000/api/v1
pnpm --filter @infraops/web dev                  # http://localhost:3000 (proxies /api to the API)
```

The API dev server compiles with `tsc --watch` and restarts on changes. It doesn't use tsx, because esbuild drops the decorator metadata that NestJS needs. The web dev server listens on 127.0.0.1 only.

The first sign-in asks the super admin to enrol an authenticator app.

## Tests

```bash
pnpm --filter @infraops/core test   # 35 tests, incl. a 2000-case property test that allocations always reconcile
pnpm --filter @infraops/api test    # 17 integration tests; creates and drops its own throwaway database
```

API tests need a Postgres user that can create databases. Set `TEST_DATABASE_URL` to the server's `postgres` database if it is not the local default.

## Deploying

See [docs/deployment.md](docs/deployment.md).
