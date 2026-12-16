'use client';

import Link from 'next/link';
import { useState } from 'react';
import { pickPrice, PriceFields } from '@/components/price-fields';
import { can, useMe } from '@/components/shell';
import { ActionForm, Status } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { date, money } from '@/lib/format';

interface Resource {
  id: string; name: string; resourceType: string; status: string; region: string | null; isShared: boolean; renewalDate: string | null; source: string;
  providerAccount: { label: string; provider: { name: string } } | null;
  pricingPlans: { billingModel: string; currency: string; history: { unitPrice: string; effectiveFrom: string }[] }[];
  allocationRules: { method: string; shares: { environment: { name: string; project: { client: { companyName: string } } } }[] }[];
}
const TYPES = ['vps', 'dedicated_server', 'cloud_instance', 'load_balancer', 'managed_database', 'object_storage', 'block_storage', 'cdn', 'serverless', 'container_service', 'kubernetes', 'docker_container', 'compose_deployment', 'app_instance', 'reverse_proxy', 'web_server', 'worker', 'queue', 'cache', 'domain', 'dns', 'ssl_certificate', 'email_service', 'sms_service', 'whatsapp_api', 'payment_gateway', 'maps_api', 'ai_api', 'auth_service', 'backup_service', 'saas_subscription', 'other'];

export default function InfrastructurePage() {
  const me = useMe();
  const [type, setType] = useState('');
  const { data, error, loading, reload } = useApi<Resource[]>(`/resources${type ? `?type=${type}` : ''}`);
  const accounts = useApi<{ id: string; label: string; provider: { name: string } }[]>(can(me, 'providers:read') ? '/provider-accounts' : null);
  return (
    <>
      <h1>Infrastructure</h1>
      <p className="sub">Servers, services and subscriptions, with the price currently in force.</p>
      <div className="toolbar">
        <label>Type<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="servers">Servers only</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
      </div>
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && data.length === 0 ? <div className="empty">No resources yet.</div> : (
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Provider</th><th>Used by</th><th className="num">Current price</th><th>Renews</th><th>Status</th></tr></thead>
            <tbody>
              {data?.map((r) => {
                const plan = r.pricingPlans.find((p) => p.history.length);
                const price = plan?.history[0];
                const users = [...new Set(r.allocationRules.flatMap((a) => a.shares.map((s) => s.environment.project.client.companyName)))];
                return (
                  <tr key={r.id}>
                    <td><Link href={`/infrastructure/${r.id}`}>{r.name}</Link>{r.isShared ? <span className="badge" style={{ marginLeft: 6 }}>shared</span> : null}</td>
                    <td className="muted">{r.resourceType}</td>
                    <td>{r.providerAccount ? `${r.providerAccount.provider.name} · ${r.providerAccount.label}` : <span className="muted">—</span>}</td>
                    <td>{users.length ? users.join(', ') : <span className="muted">Not allocated</span>}</td>
                    <td className="num">{price ? <>{money(price.unitPrice, plan!.currency)} <span className="muted">/{plan!.billingModel}</span></> : <span className="muted">No price</span>}</td>
                    <td>{date(r.renewalDate)}</td>
                    <td><span className="badge">{r.status}</span> <span className="badge" title="Where this record came from">{r.source}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {can(me, 'infra:write') && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Add resource</h2>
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
            <h2 style={{ marginTop: 8 }}>Price (optional)</h2>
            <PriceFields prefix="p_" />
          </ActionForm>
        </div>
      )}
    </>
  );
}
