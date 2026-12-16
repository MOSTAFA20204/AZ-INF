# Deploying InfraOps

The MVP runs on one VPS with Docker Compose (the blueprint recommends a Hetzner CX43: 8 vCPU, 16 GB RAM). Caddy terminates HTTPS with automatic Let's Encrypt certificates.

## 1. Server

- Ubuntu 24.04 with Docker Engine and the Compose plugin.
- A DNS A record for your chosen domain (e.g. `infraops.azteac.com`) pointing at the server.
- Firewall: allow 22 (SSH, ideally from your office IP only), 80 and 443. Nothing else.

## 2. Configure

```bash
git clone https://github.com/MOSTAFA20204/AZ-INF.git /opt/infraops
cd /opt/infraops/deploy
cp .env.example .env            # set DOMAIN and a long random POSTGRES_PASSWORD
mkdir -p secrets && head -c 32 /dev/urandom | base64 > secrets/kek && chmod 600 secrets/kek
```

`secrets/kek` is the key that encrypts provider credentials. **Back it up somewhere other than the database backups** (a password manager vault). Without it, stored credentials cannot be decrypted; with it and a database dump, they can.

## 3. Start

```bash
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
```

The `migrate` service applies database migrations before the API and worker start. Then create the first admin:

```bash
read -rs ADMIN_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env run --rm \
  -e ADMIN_EMAIL=you@azteac.com -e ADMIN_NAME="Your Name" -e ADMIN_PASSWORD="$ADMIN_PASSWORD" api node dist/seed.js
unset ADMIN_PASSWORD
```

Open `https://<DOMAIN>`, sign in, and enrol MFA.

## 4. Backups

```bash
crontab -e
15 3 * * * /opt/infraops/deploy/backup.sh >> /var/log/infraops-backup.log 2>&1
```

Dumps are kept 14 days in `deploy/backups/`. Copy them off the server (object storage or another machine). Test a restore before relying on it:

```bash
docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U infraops -d infraops --clean < backups/<file>.dump
```

## 5. Updates

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
```

## What runs

| Service | Role | Network |
|---|---|---|
| postgres | Postgres 17, data in the `pgdata` volume | internal only |
| migrate | Applies migrations, then exits | internal |
| api | REST API at `/api/v1` | internal only |
| worker | Nightly estimate refresh (02:00 Cairo), ECB rates (17:30 Berlin on working days), renewal alerts (08:00 Cairo) | internal + outbound |
| web | Next.js dashboard | internal |
| caddy | HTTPS, HSTS, routes `/api/*` to the API and the rest to the web app | public 80/443 |

The API and database have no route to the internet; only the worker (for ECB rates and, later, provider APIs) and Caddy do.
