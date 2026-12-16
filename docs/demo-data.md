# Demo data (local only)

`pnpm --filter @infraops/api demo:load` loads a small, made-up data set through the API so you can try the app:
3 clients, 3 projects with environments, 2 provider accounts, a shared VPS, a droplet and a managed database
with monthly prices, recurring revenue, 4 months of estimated costs, one sample "actual" bill and an allocation run
for each month. Every record is named `DEMO …` or coded `DEMO-…`. None of it is real.

Load it into its own database so that removing it is just dropping that database:

```bash
createdb infraops_demo
cd apps/api
DATABASE_URL=postgresql://infraops:infraops@localhost:5432/infraops_demo pnpm exec prisma migrate deploy
read -rs ADMIN_PASSWORD; export ADMIN_PASSWORD
DATABASE_URL=postgresql://infraops:infraops@localhost:5432/infraops_demo ADMIN_EMAIL=you@example.com pnpm db:seed
DATABASE_URL=postgresql://infraops:infraops@localhost:5432/infraops_demo DEV_SKIP_MFA=true node dist/main.js &   # API on the demo DB
DEMO_EMAIL=you@example.com DEMO_PASSWORD="$ADMIN_PASSWORD" pnpm demo:load
```

Back to your real data: restart the API without the `DATABASE_URL` override. Remove the demo: `dropdb infraops_demo`.
