'use client';

import Link from 'next/link';
import { useState } from 'react';
import { pickPrice, PriceFields } from '@/components/price-fields';
import { can, useMe } from '@/components/shell';
import { ActionForm, EmptyState, PageHeader, ProviderTag, Search, Status, StatusPill, Tabs } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { date, money } from '@/lib/format';

interface Resource {
  id: string; name: string; resourceType: string; status: string; region: string | null; isShared: boolean; renewalDate: string | null; source: string;
  providerAccount: { label: string; provider: { name: string; slug: string } } | null;
  pricingPlans: { billingModel: string; currency: string; history: { unitPrice: string; effectiveFrom: string }[] }[];
  allocationRules: { method: string; shares: { environment: { name: string; project: { client: { companyName: string } } } }[] }[];
}
const TYPES = ['vps', 'dedicated_server', 'cloud_instance', 'load_balancer', 'managed_database', 'object_storage', 'block_storage', 'cdn', 'serverless', 'container_service', 'kubernetes', 'docker_container', 'compose_deployment', 'app_instance', 'reverse_proxy', 'web_server', 'worker', 'queue', 'cache', 'domain', 'dns', 'ssl_certificate', 'email_service', 'sms_service', 'whatsapp_api', 'payment_gateway', 'maps_api', 'ai_api', 'auth_service', 'backup_service', 'saas_subscription', 'other'];

export default function InfrastructurePage() {
  const me = useMe();
  const [type, setType] = useState('');
  const [tab, setTab] = useState<'all' | 'servers' | 'shared'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useApi<Resource[]>(`/resources${tab === 'servers' ? '?type=servers' : type ? `?type=${type}` : ''}`);
  const rows = (data ?? []).filter((r) => (tab !== 'shared' || r.isShared) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  const accounts = useApi<{ id: string; label: string; provider: { name: string } }[]>(can(me, 'providers:read') ? '/provider-accounts' : null);
  const FORM = (
<ActionForm submit="Add resource" success="Resource added" onSubmit={async (v) => {
            const body: Record<string, unknown> = { name: v.name, resourceType: v.resourceType, activeFrom: v.activeFrom, isShared: v.isShared === 'on' };
            for (const k of ['providerAccountId', 'externalId', 'region', 'renewalDate', 'capacityCpu', 'capacityRamMb', 'capacityDiskGb', 'capacityBwGb']) if (v[k]) body[k] = v[k];
            const price = pickPrice(v, 'p_');
            if (price) body.pricing = { ...price, effectiveFrom: price.effectiveFrom ?? v.activeFrom };
            await api('/resources', { method: 'POST', body });
            await reload();
          }}>
            <div className="row">
              <label>Name<input name="name" required /></label>
              <label>Type<select name="resourceType">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
              <label>Provider account<select name="providerAccountId"><option value="">None</option>{accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.provider.name} · {a.label}</option>)}</select></label>
            </div>
            <div className="row">
              <label>Provider resource ID<input name="externalId" /></label>
              <label>Region<input name="region" /></label>
              <label>Active from<input name="activeFrom" type="date" required /></label>
              <label>Renewal date<input name="renewalDate" type="date" /></label>
            </div>
            <div className="row">
              <label>vCPU<input name="capacityCpu" inputMode="decimal" /></label>
              <label>RAM (MB)<input name="capacityRamMb" inputMode="decimal" /></label>
              <label>Disk (GB)<input name="capacityDiskGb" inputMode="decimal" /></label>
              <label>Bandwidth (GB/month)<input name="capacityBwGb" inputMode="decimal" /></label>
            </div>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" name="isShared" /> Shared by several projects</label>
            <h2 style={{ margin: '8px 0 0' }}>Price (optional)</h2>
            <PriceFields prefix="p_" />
          </ActionForm>
  );
  return (
    <>
      <PageHeader title="Infrastructure" sub="Servers, services and subscriptions, with the price currently in force." action={can(me, 'infra:write') ? { label: 'Add resource', onClick: () => setOpen(!open), open } : undefined} />
      {open && can(me, 'infra:write') && <div className="panel">{FORM}</div>}
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'all', label: 'All resources', icon: 'layers' }, { value: 'servers', label: 'Servers', icon: 'server' }, { value: 'shared', label: 'Shared', icon: 'allocation' }]} />
      <div className="toolbar">
        <Search value={q} onChange={setQ} placeholder="Search by name" />
        {tab === 'all' && <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>}
      </div>
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && rows.length === 0 ? (
          (data ?? []).length > 0 ? <div className="empty">Nothing matches this filter.</div> : (
            <EmptyState icon="server" title="No servers or services yet" actions={can(me, 'infra:write') ? <button onClick={() => setOpen(true)}>Add a server</button> : undefined}>
              Add each server, database or subscription you pay for, with its monthly price. Add a <Link href="/providers">provider account</Link> first so you can say where it runs.
            </EmptyState>
          )
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Provider</th><th>Used by</th><th className="num">Current price</th><th>Renews</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const plan = r.pricingPlans.find((p) => p.history.length);
                const price = plan?.history[0];
                const users = [...new Set(r.allocationRules.flatMap((a) => a.shares.map((s) => s.environment.project.client.companyName)))];
                return (
                  <tr key={r.id}>
                    <td className="id"><Link href={`/infrastructure/${r.id}`}>{r.name}</Link>{r.isShared ? <span className="tag" style={{ marginLeft: 6 }}>shared</span> : null}</td>
                    <td className="muted">{r.resourceType}</td>
                    <td>{r.providerAccount ? <ProviderTag slug={r.providerAccount.provider.slug} name={r.providerAccount.provider.name} /> : <span className="muted">N/A</span>}</td>
                    <td>{users.length ? users.join(', ') : <span className="muted">Not allocated</span>}</td>
                    <td className="num">{price ? <>{money(price.unitPrice, plan!.currency)} <span className="muted">/{plan!.billingModel}</span></> : <span className="muted">No price</span>}</td>
                    <td>{date(r.renewalDate)}</td>
                    <td><StatusPill value={r.status} /> <span className="muted" title="Where this record came from" style={{ fontSize: 11.5 }}>{r.source}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
