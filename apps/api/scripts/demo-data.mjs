// Loads a small, clearly labelled DEMO data set through the public API, for trying the app locally.
// Every record is named "DEMO …" or coded DEMO-…, and none of it is real. Load it into a separate
// database (see docs/demo-data.md) so wiping it means dropping that database.
//
// Usage: API_URL=http://localhost:4000 DEMO_EMAIL=you@example.com DEMO_PASSWORD=… node scripts/demo-data.mjs
// The account must be able to sign in without an MFA code (DEV_SKIP_MFA=true on a local API).

const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
const email = process.env.DEMO_EMAIL;
const password = process.env.DEMO_PASSWORD;
if (!email || !password) {
  console.error('Set DEMO_EMAIL and DEMO_PASSWORD.');
  process.exit(1);
}

let cookie = '';
let seq = 0;
async function call(method, path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-requested-with': 'infraops', cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return data;
}
const post = (p, b, h) => call('POST', p, b, h);
const get = (p) => call('GET', p);

function monthsBetween(first, last) {
  const out = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m === 13) { m = 1; y += 1; }
  }
  return out;
}

const now = new Date();
const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
const firstMonth = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
const startDate = `${firstMonth}-01`;
const months = monthsBetween(firstMonth, thisMonth);
const lastFull = months[months.length - 2];

async function main() {
  const login = await post('/auth/login', { email, password });
  if (login.mfaRequired || login.mfaEnrollmentRequired) throw new Error('This account needs MFA. Run the API with DEV_SKIP_MFA=true to load demo data locally.');

  const existing = await get('/clients?limit=200');
  if (existing.data.some((c) => c.code.startsWith('DEMO-'))) {
    console.log('Demo data is already loaded; nothing to do.');
    return;
  }

  const providers = await get('/providers');
  const pid = (slug) => providers.find((p) => p.slug === slug)?.id;
  const hetzner = await post('/provider-accounts', { providerId: pid('hetzner-cloud'), label: 'DEMO Hetzner account' });
  const digitalocean = await post('/provider-accounts', { providerId: pid('digitalocean'), label: 'DEMO DigitalOcean account' });

  const clients = {};
  for (const [code, companyName, contactName] of [
    ['DEMO-NILE', 'DEMO Nile Retail', 'Demo contact'],
    ['DEMO-CLINIC', 'DEMO Cairo Clinics', 'Demo contact'],
    ['DEMO-DELTA', 'DEMO Delta Logistics', 'Demo contact'],
  ]) {
    clients[code] = await post('/clients', { code, companyName, contactName, status: 'active', notes: 'Demo data for trying the app. Not a real client.' });
  }

  const project = (clientId, name, projectType, envs) => post('/projects', { clientId, name, projectType, environments: envs.map(([kind, n]) => ({ kind, name: n })) });
  const shop = await project(clients['DEMO-NILE'].id, 'DEMO Online shop', 'ecommerce', [['production', 'production'], ['staging', 'staging']]);
  const booking = await project(clients['DEMO-CLINIC'].id, 'DEMO Booking app', 'web_app', [['production', 'production']]);
  const fleet = await project(clients['DEMO-DELTA'].id, 'DEMO Fleet API', 'automation_api', [['production', 'production'], ['staging', 'staging']]);
  const env = (p, name) => {
    const e = p.environments.find((x) => x.name === name);
    if (!e) throw new Error(`Environment ${name} missing on ${p.name}`);
    return e.id;
  };

  const monthly = (unitPrice) => ({ billingModel: 'fixed_monthly', currency: 'USD', effectiveFrom: startDate, unitPrice });
  const sharedVps = await post('/resources', {
    providerAccountId: hetzner.id, resourceType: 'vps', name: 'DEMO shared-vps-1', region: 'fsn1', isShared: true,
    capacityCpu: '8', capacityRamMb: '16384', capacityDiskGb: '240', activeFrom: startDate, pricing: monthly('28.90'),
  });
  const fleetDroplet = await post('/resources', {
    providerAccountId: digitalocean.id, resourceType: 'cloud_instance', name: 'DEMO fleet-api-droplet', region: 'fra1',
    capacityCpu: '4', capacityRamMb: '8192', capacityDiskGb: '160', activeFrom: startDate, pricing: monthly('48.00'),
  });
  const fleetDb = await post('/resources', {
    providerAccountId: digitalocean.id, resourceType: 'managed_database', name: 'DEMO fleet-postgres', region: 'fra1', isShared: true,
    activeFrom: startDate, pricing: monthly('15.00'),
  });

  // Shared VPS: fixed shares, the unused 15% stays as AZTEAC overhead.
  await post(`/resources/${sharedVps.id}/allocation-rules`, {
    method: 'fixed_percent', idlePolicy: 'overhead', effectiveFrom: startDate,
    shares: [
      { environmentId: env(shop, 'production'), percent: '45' },
      { environmentId: env(shop, 'staging'), percent: '10' },
      { environmentId: env(booking, 'production'), percent: '30' },
    ],
  });
  await post(`/resources/${fleetDroplet.id}/allocation-rules`, {
    method: 'fixed_percent', effectiveFrom: startDate, shares: [{ environmentId: env(fleet, 'production'), percent: '100' }],
  });
  await post(`/resources/${fleetDb.id}/allocation-rules`, {
    method: 'equal', effectiveFrom: startDate, shares: [{ environmentId: env(fleet, 'production') }, { environmentId: env(fleet, 'staging') }],
  });

  for (const [code, amount, p] of [['DEMO-NILE', '400', shop], ['DEMO-CLINIC', '250', booking], ['DEMO-DELTA', '600', fleet]]) {
    await post(`/clients/${clients[code].id}/revenue-lines`, { projectId: p.id, kind: 'recurring', description: 'DEMO monthly hosting and support', amount, currency: 'USD', periodStart: startDate });
  }

  for (const m of months) await post('/costs/accrue', { month: m });

  // One "real" bill for last month, slightly above the estimate, to show actual vs estimated.
  const [ly, lm] = lastFull.split('-').map(Number);
  const lastDay = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
  await post('/costs', {
    resourceId: sharedVps.id, providerAccountId: hetzner.id, kind: 'actual', periodStart: `${lastFull}-01`, periodEnd: `${lastFull}-${lastDay}`,
    amount: '29.47', currency: 'USD', description: 'DEMO Hetzner invoice (not real)', invoiceRef: `DEMO-${lastFull}`,
  }, { 'idempotency-key': `demo-bill-${lastFull}` });

  for (const m of months) await post('/allocation/runs', { month: m });
  seq = months.length;
  console.log(`Loaded demo data: 3 clients, 3 projects, 3 resources, ${seq} months of costs (${firstMonth} to ${thisMonth}), allocation runs for each month.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
