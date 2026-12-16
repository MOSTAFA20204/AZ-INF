import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { generateSync } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './setup-db.js';

process.env.NODE_ENV = 'test';
process.env.KEK_BASE64 = Buffer.alloc(32, 7).toString('base64');

const ADMIN = { email: 'admin@example.test', password: 'correct horse battery staple' };
const H = { 'x-requested-with': 'infraops' };

let app: INestApplication;
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let http: ReturnType<typeof request.agent>;

async function makeAdmin() {
  const { PrismaClient } = await import('@prisma/client');
  const { hashPassword } = await import('../src/auth/auth.service.js');
  const prisma = new PrismaClient({ datasourceUrl: db.url });
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
  await prisma.user.create({ data: { email: ADMIN.email, name: 'Admin', passwordHash: await hashPassword(ADMIN.password), roles: { create: [{ roleId: role.id }] } } });
  await prisma.$disconnect();
}

beforeAll(async () => {
  db = await createTestDatabase();
  process.env.DATABASE_URL = db.url;
  const { AppModule } = await import('../src/app.module.js');
  const { configureApp } = await import('../src/setup.js');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  await makeAdmin();
  http = request.agent(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

const ids: Record<string, string> = {};

describe('auth and security', () => {
  it('health is public', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(200, { status: 'ok' });
  });

  it('rejects unauthenticated requests with problem details', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/clients').expect(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('rejects state-changing requests without the CSRF header', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/login').send(ADMIN).expect(403);
  });

  it('rejects a wrong password without revealing whether the email exists', async () => {
    const a = await request(app.getHttpServer()).post('/api/v1/auth/login').set(H).send({ ...ADMIN, password: 'wrong password here' }).expect(401);
    const b = await request(app.getHttpServer()).post('/api/v1/auth/login').set(H).send({ email: 'nobody@example.test', password: 'wrong password here' }).expect(401);
    expect(a.body.detail).toBe(b.body.detail);
  });

  it('requires MFA enrollment for a super admin before anything else', async () => {
    const login = await http.post('/api/v1/auth/login').set(H).send(ADMIN).expect(200);
    expect(login.body.mfaEnrollmentRequired).toBe(true);
    const cookie = String(login.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    await http.get('/api/v1/clients').expect(401);
    const enroll = await http.post('/api/v1/auth/mfa/enroll').set(H).expect(201);
    await http.post('/api/v1/auth/mfa/verify').set(H).send({ code: '000000' }).expect(401);
    const code = generateSync({ secret: enroll.body.secret });
    await http.post('/api/v1/auth/mfa/verify').set(H).send({ code }).expect(200);
    const me = await http.get('/api/v1/auth/me').expect(200);
    expect(me.body.mfaEnabled).toBe(true);
  });
});

describe('clients, projects and infrastructure', () => {
  it('creates two clients with projects and environments', async () => {
    const a = await http.post('/api/v1/clients').set(H).send({ code: 'ACME', companyName: 'Acme Logistics', billingCurrency: 'USD' }).expect(201);
    const b = await http.post('/api/v1/clients').set(H).send({ code: 'NILE', companyName: 'Nile Retail', billingCurrency: 'EGP' }).expect(201);
    ids.clientA = a.body.id;
    ids.clientB = b.body.id;
    const pa = await http.post('/api/v1/projects').set(H).send({ clientId: ids.clientA, name: 'Fleet app', projectType: 'web_app' }).expect(201);
    const pb = await http.post('/api/v1/projects').set(H).send({ clientId: ids.clientB, name: 'Storefront', projectType: 'ecommerce' }).expect(201);
    ids.envAProd = pa.body.environments.find((e: { kind: string }) => e.kind === 'production').id;
    ids.envBProd = pb.body.environments.find((e: { kind: string }) => e.kind === 'production').id;
    const st = await http.post(`/api/v1/projects/${pa.body.id}/environments`).set(H).send({ kind: 'staging', name: 'staging' }).expect(201);
    ids.envAStaging = st.body.id;
  });

  it('stores provider credentials write-only and never returns or logs them', async () => {
    const providers = await http.get('/api/v1/providers').expect(200);
    const hetzner = providers.body.find((p: { slug: string }) => p.slug === 'hetzner-cloud');
    expect(hetzner).toBeTruthy();
    const acct = await http.post('/api/v1/provider-accounts').set(H).send({ providerId: hetzner.id, label: 'Hetzner main' }).expect(201);
    ids.account = acct.body.id;
    await http.put(`/api/v1/provider-accounts/${ids.account}/credentials`).set(H).send({ secret: { token: 'SUPER-SECRET-TOKEN-123' }, scopes: ['read'] }).expect(204);
    const list = await http.get('/api/v1/provider-accounts').expect(200);
    expect(JSON.stringify(list.body)).not.toContain('SUPER-SECRET');
    expect(list.body[0].hasCredential).toBe(true);
    const audit = await http.get('/api/v1/audit-logs?entity=provider_account').expect(200);
    expect(JSON.stringify(audit.body)).not.toContain('SUPER-SECRET');
  });

  it('creates a $40/month shared VPS with an effective-dated price', async () => {
    const res = await http
      .post('/api/v1/resources')
      .set(H)
      .send({
        providerAccountId: ids.account, resourceType: 'vps', name: 'shared-vps-1', externalId: '9001', capacityRamMb: '8192', isShared: true, activeFrom: '2026-06-01',
        pricing: { billingModel: 'fixed_monthly', currency: 'USD', effectiveFrom: '2026-06-01', unitPrice: '40' },
      })
      .expect(201);
    ids.vps = res.body.id;
  });
});

describe('costs, allocation and profitability', () => {
  it('rejects a cost without an Idempotency-Key', async () => {
    await http.post('/api/v1/costs').set(H).send({ resourceId: ids.vps, kind: 'actual', periodStart: '2026-06-01', periodEnd: '2026-06-30', amount: '40', currency: 'USD' }).expect(400);
  });

  it('accrues a price-book estimate labelled as estimated', async () => {
    const res = await http.post('/api/v1/costs/accrue').set(H).send({ month: '2026-06' }).expect(201);
    expect(res.body.entries).toBe(1);
    const costs = await http.get('/api/v1/costs?month=2026-06').expect(200);
    expect(costs.body.data).toHaveLength(1);
    expect(costs.body.data[0]).toMatchObject({ kind: 'estimated', source: 'derived', amountBase: '40.000000' });
  });

  it('allocates RAM with idle capacity as overhead, reconciling exactly', async () => {
    await http
      .post(`/api/v1/resources/${ids.vps}/allocation-rules`)
      .set(H)
      .send({ method: 'ram', idlePolicy: 'overhead', effectiveFrom: '2026-06-01', shares: [{ environmentId: ids.envAProd }, { environmentId: ids.envAStaging }, { environmentId: ids.envBProd }] })
      .expect(201);
    await http
      .put(`/api/v1/resources/${ids.vps}/usage`)
      .set(H)
      .send({ month: '2026-06', metric: 'ram', values: [{ environmentId: ids.envAProd, value: '4096' }, { environmentId: ids.envAStaging, value: '1024' }, { environmentId: ids.envBProd, value: '1024' }] })
      .expect(200);
    const run = await http.post('/api/v1/allocation/runs').set(H).send({ month: '2026-06' }).expect(201);
    const summary = await http.get(`/api/v1/allocation/runs/${run.body.run.id}`).expect(200);
    const byEnv = Object.fromEntries(summary.body.lines.map((l: { environmentId: string | null; amountBase: string }) => [l.environmentId ?? 'unallocated', l.amountBase]));
    expect(byEnv).toEqual({ [ids.envAProd!]: '20.000000', [ids.envAStaging!]: '5.000000', [ids.envBProd!]: '5.000000', unallocated: '10.000000' });
    expect(summary.body.total).toBe('40.000000');
  });

  it('an actual supersedes the estimate and raises a discrepancy above 5% and $5', async () => {
    const body = { resourceId: ids.vps, kind: 'actual', periodStart: '2026-06-01', periodEnd: '2026-06-30', amount: '47', currency: 'USD', invoiceRef: 'INV-1' };
    const res = await http.post('/api/v1/costs').set(H).set('idempotency-key', 'test-actual-0001').send(body).expect(201);
    expect(res.body.discrepancies).toHaveLength(1);
    const dup = await http.post('/api/v1/costs').set(H).set('idempotency-key', 'test-actual-0001').send(body).expect(201);
    expect(dup.body.duplicate).toBe(true);
    const live = await http.get('/api/v1/costs?month=2026-06').expect(200);
    expect(live.body.data).toHaveLength(1);
    expect(live.body.data[0]).toMatchObject({ kind: 'actual', amountBase: '47.000000' });
    const alerts = await http.get('/api/v1/alerts?kind=discrepancy').expect(200);
    expect(alerts.body.data).toHaveLength(1);
  });

  it('re-accrual does not bring back an estimate the actual covers', async () => {
    const res = await http.post('/api/v1/costs/accrue').set(H).send({ month: '2026-06' }).expect(201);
    expect(res.body.entries).toBe(0);
  });

  it('imports invoice CSV rows and returns unmatched rows instead of guessing', async () => {
    const csv = 'resource,period_start,period_end,amount,currency,description\n9001,2026-06-01,2026-06-30,3.50,USD,Backups\nunknown-box,2026-06-01,2026-06-30,9.99,USD,Mystery\n';
    const res = await http.post('/api/v1/costs/import').set(H).send({ csv }).expect(201);
    expect(res.body).toMatchObject({ created: 1, unmatched: 1 });
  });

  it('computes gross profitability per client from the latest run', async () => {
    await http.post(`/api/v1/clients/${ids.clientA}/revenue-lines`).set(H).send({ kind: 'recurring', description: 'Hosting & support', amount: '100', currency: 'USD', periodStart: '2026-01-01' }).expect(201);
    await http.post('/api/v1/allocation/runs').set(H).send({ month: '2026-06' }).expect(201);
    const p = await http.get('/api/v1/finance/profitability?month=2026-06').expect(200);
    const a = p.body.clients.find((c: { clientId: string }) => c.clientId === ids.clientA);
    // 47 + 3.50 = 50.50; Acme uses 5120 of 8192 MB = 31.5625
    expect(a.cost.total).toBe('31.562500');
    expect(a.revenue).toBe('100.000000');
    expect(a.grossMarginPct).toBe('68.44');
    const b = p.body.clients.find((c: { clientId: string }) => c.clientId === ids.clientB);
    expect(b.grossMarginPct).toBeNull(); // no revenue: margin is not meaningful
    expect(p.body.unallocated).toBe('12.625000');
    const csv = await http.get('/api/v1/reports/profitability.csv?month=2026-06').expect(200);
    expect(csv.text.split('\n')[0]).toContain('gross_margin_pct');
  });

  it('closes a month only after allocation is current, then blocks edits', async () => {
    await http.post('/api/v1/costs').set(H).set('idempotency-key', 'test-actual-0002').send({ environmentId: ids.envBProd, category: 'third_party', kind: 'actual', periodStart: '2026-06-01', periodEnd: '2026-06-30', amount: '12', currency: 'USD' }).expect(201);
    await http.post('/api/v1/periods/2026-06/close').set(H).expect(409);
    await http.post('/api/v1/allocation/runs').set(H).send({ month: '2026-06' }).expect(201);
    await http.post('/api/v1/periods/2026-06/close').set(H).expect(201);
    await http.post('/api/v1/costs').set(H).set('idempotency-key', 'test-actual-0003').send({ resourceId: ids.vps, kind: 'actual', periodStart: '2026-06-10', periodEnd: '2026-06-10', amount: '1', currency: 'USD' }).expect(409);
    await http.post('/api/v1/allocation/runs').set(H).send({ month: '2026-06' }).expect(409);
  });
});

describe('scoped users', () => {
  it('a viewer sees only their clients and gets 404 for others', async () => {
    await http.post('/api/v1/users').set(H).send({ email: 'viewer@example.test', name: 'Viewer', password: 'viewer password 123', roles: ['viewer'], clientIds: [ids.clientA] }).expect(201);
    const viewer = request.agent(app.getHttpServer());
    await viewer.post('/api/v1/auth/login').set(H).send({ email: 'viewer@example.test', password: 'viewer password 123' }).expect(200);
    const list = await viewer.get('/api/v1/clients').expect(200);
    expect(list.body.data.map((c: { id: string }) => c.id)).toEqual([ids.clientA]);
    await viewer.get(`/api/v1/clients/${ids.clientB}`).expect(404);
    await viewer.get('/api/v1/finance/profitability?month=2026-06').expect(403);
    await viewer.post('/api/v1/clients').set(H).send({ code: 'X1', companyName: 'X' }).expect(403);
  });
});
