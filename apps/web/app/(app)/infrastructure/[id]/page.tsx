'use client';

import { use, useState } from 'react';
import { pickPrice, PriceFields } from '@/components/price-fields';
import { can, useMe } from '@/components/shell';
import { Flow } from '@/components/flow';
import { ActionForm, Kind, PageHeader, ProviderTag, Status, StatusPill } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';
import { currentMonth, date, money } from '@/lib/format';

interface Env { id: string; name: string; project: { name: string; client: { companyName: string } } }
interface Detail {
  id: string; name: string; resourceType: string; status: string; region: string | null; externalId: string | null; source: string; isShared: boolean;
  capacityCpu: string | null; capacityRamMb: string | null; capacityDiskGb: string | null; capacityBwGb: string | null; activeFrom: string; renewalDate: string | null;
  providerAccount: { label: string; provider: { name: string; slug: string } } | null;
  pricingPlans: { id: string; billingModel: string; currency: string; history: { id: string; effectiveFrom: string; effectiveTo: string | null; unitPrice: string; taxRate: string; discountRate: string; monthlyCap: string | null; source: string; evidenceUrl: string | null }[] }[];
  allocationRules: { id: string; version: number; method: string; idlePolicy: string; effectiveFrom: string; effectiveTo: string | null; shares: { environmentId: string; percent: string | null; fixedAmount: string | null; environment: Env }[] }[];
}
const METHODS = ['equal', 'fixed_percent', 'cpu', 'ram', 'storage', 'bandwidth', 'weighted', 'manual'];

export default function ResourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const { data, error, loading, reload } = useApi<Detail>(`/resources/${id}`);
  const projects = useApi<{ id: string; name: string; client: { companyName: string }; environments: { id: string; name: string }[] }[]>('/projects');
  const costs = useApi<Page<{ id: string; kind: string; source: string; periodStart: string; periodEnd: string; amount: string; currency: string; amountBase: string; description: string | null }>>(can(me, 'costs:read') ? `/costs?resourceId=${id}&limit=50` : null);
  const [method, setMethod] = useState('equal');
  const [usageMonth, setUsageMonth] = useState(currentMonth());
  const envs = projects.data?.flatMap((p) => p.environments.map((e) => ({ id: e.id, label: `${p.client.companyName} · ${p.name} · ${e.name}` }))) ?? [];
  const current = data?.allocationRules.find((r) => !r.effectiveTo);

  return (
    <>
      <Status error={error} loading={loading && !data} />
      {data && (
        <>
          <PageHeader title={data.name} sub={`${data.resourceType}${data.region ? ` · ${data.region}` : ''} · active from ${date(data.activeFrom)} · source: ${data.source}`}>
            {data.providerAccount ? <ProviderTag slug={data.providerAccount.provider.slug} name={`${data.providerAccount.provider.name} · ${data.providerAccount.label}`} /> : null}
            <StatusPill value={data.status} />
          </PageHeader>
          <div className="grid kpis">
            <div className="card kpi"><div className="label">vCPU</div><div className="value">{data.capacityCpu ? Number(data.capacityCpu) : '—'}</div></div>
            <div className="card kpi"><div className="label">RAM</div><div className="value">{data.capacityRamMb ? `${Number(data.capacityRamMb) / 1024} GB` : '—'}</div></div>
            <div className="card kpi"><div className="label">Disk</div><div className="value">{data.capacityDiskGb ? `${Number(data.capacityDiskGb)} GB` : '—'}</div></div>
            <div className="card kpi"><div className="label">Renews</div><div className="value">{date(data.renewalDate)}</div></div>
          </div>
          {current && (
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="card-head"><h2>Who uses this {data.isShared ? 'shared ' : ''}resource</h2><span className="muted">Rule v{current.version} · {current.method.replace('_', ' ')} · idle capacity: {current.idlePolicy === 'overhead' ? 'AZTEAC overhead' : 'spread'}</span></div>
              <Flow
                ariaLabel={`${data.name} is shared by ${current.shares.length} environments`}
                lanes={[
                  { title: 'Resource', icon: 'server', nodes: [{ id: 'res', title: data.name, meta: data.resourceType, badge: data.providerAccount?.provider.name, figure: (() => { const h = data.pricingPlans.flatMap((p) => p.history.map((x) => ({ ...x, cur: p.currency }))).find((x) => !x.effectiveTo); return h ? `${money(h.unitPrice, h.cur)} / month` : undefined; })() }] },
                  { title: 'Environments', icon: 'layers', nodes: current.shares.map((s) => ({ id: `env:${s.environmentId}`, title: `${s.environment.project.name} · ${s.environment.name}`, meta: s.environment.project.client.companyName })) },
                  { title: 'Clients', icon: 'user', nodes: [...new Set(current.shares.map((s) => s.environment.project.client.companyName))].map((c) => ({ id: `client:${c}`, title: c })) },
                ]}
                links={[
                  ...current.shares.map((s) => ({ from: 'res', to: `env:${s.environmentId}`, label: s.percent ? `${Number(s.percent)}%` : s.fixedAmount ? money(s.fixedAmount) : current.method === 'equal' ? `1/${current.shares.length}` : current.method.toUpperCase() })),
                  ...current.shares.map((s) => ({ from: `env:${s.environmentId}`, to: `client:${s.environment.project.client.companyName}` })),
                ]}
              />
            </div>
          )}
          <div className="grid cols-2">
            <div className="card">
              <h2>Price history</h2>
              <p className="muted">Each change starts a new row. Earlier months keep the price that applied then.</p>
              {data.pricingPlans.flatMap((p) => p.history.map((h) => ({ ...h, plan: p }))).length === 0 ? <div className="empty">No price recorded.</div> : (
                <table>
                  <thead><tr><th>From</th><th>To</th><th>Model</th><th className="num">Price</th><th>Source</th></tr></thead>
                  <tbody>
                    {data.pricingPlans.flatMap((p) => p.history.map((h) => (
                      <tr key={h.id}><td>{date(h.effectiveFrom)}</td><td>{h.effectiveTo ? date(h.effectiveTo) : 'current'}</td><td className="muted">{p.billingModel}</td><td className="num">{money(h.unitPrice, p.currency)}</td><td>{h.evidenceUrl ? <a href={h.evidenceUrl} target="_blank" rel="noreferrer noopener">{h.source}</a> : h.source}</td></tr>
                    )))}
                  </tbody>
                </table>
              )}
              {can(me, 'pricing:write') && (
                <details>
                  <summary>Record a price change</summary>
                  <ActionForm submit="Save price" success="Price recorded" onSubmit={async (v) => { const p = pickPrice(v); if (!p) throw new Error('Enter a unit price'); await api(`/resources/${id}/prices`, { method: 'POST', body: p }); await reload(); }}>
                    <PriceFields />
                  </ActionForm>
                </details>
              )}
            </div>

            <div className="card">
              <h2>Shared cost allocation</h2>
              {data.allocationRules.length === 0 ? <div className="empty">No rule. Its cost goes to AZTEAC unallocated overhead.</div> : (
                <table>
                  <thead><tr><th>v</th><th>Method</th><th>Period</th><th>Environments</th></tr></thead>
                  <tbody>
                    {data.allocationRules.map((r) => (
                      <tr key={r.id}>
                        <td>{r.version}</td>
                        <td>{r.method}<div className="muted">idle: {r.idlePolicy}</div></td>
                        <td>{date(r.effectiveFrom)} → {r.effectiveTo ? date(r.effectiveTo) : 'now'}</td>
                        <td>{r.shares.map((s) => <div key={s.environmentId}>{s.environment.project.client.companyName} · {s.environment.project.name} · {s.environment.name}{s.percent ? ` (${Number(s.percent)}%)` : ''}{s.fixedAmount ? ` (${money(s.fixedAmount)})` : ''}</div>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {can(me, 'allocation:write') && (
                <>
                  <details>
                    <summary>{current ? 'Change the rule (new version)' : 'Add an allocation rule'}</summary>
                    <ActionForm submit="Save rule" success="Rule saved. Re-run allocation for the affected months." onSubmit={async (v) => {
                      const shares = envs.filter((e) => v[`env_${e.id}`] === 'on').map((e) => ({ environmentId: e.id, ...(v[`pct_${e.id}`] ? { percent: v[`pct_${e.id}`] } : {}), ...(v[`amt_${e.id}`] ? { fixedAmount: v[`amt_${e.id}`] } : {}) }));
                      const weights = v.weights ? JSON.parse(v.weights) : undefined;
                      await api(`/resources/${id}/allocation-rules`, { method: 'POST', body: { method: v.method, idlePolicy: v.idlePolicy, effectiveFrom: v.effectiveFrom, shares, ...(weights ? { weights } : {}) } });
                      await reload();
                    }}>
                      <div className="row">
                        <label>Method<select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
                        <label>Idle capacity<select name="idlePolicy"><option value="spread">Spread over users</option><option value="overhead">Keep as AZTEAC overhead</option></select></label>
                        <label>Effective from<input name="effectiveFrom" type="date" required /></label>
                      </div>
                      {method === 'weighted' && <label>Weights (JSON, must add up to 1)<input name="weights" placeholder='{"ram":"0.5","equal":"0.5"}' /></label>}
                      <table>
                        <thead><tr><th /><th>Environment</th>{method === 'fixed_percent' && <th>%</th>}{method === 'manual' && <th>Monthly amount (USD)</th>}</tr></thead>
                        <tbody>
                          {envs.map((e) => (
                            <tr key={e.id}>
                              <td><input type="checkbox" name={`env_${e.id}`} defaultChecked={current?.shares.some((s) => s.environmentId === e.id)} /></td>
                              <td>{e.label}</td>
                              {method === 'fixed_percent' && <td><input name={`pct_${e.id}`} inputMode="decimal" size={6} /></td>}
                              {method === 'manual' && <td><input name={`amt_${e.id}`} inputMode="decimal" size={8} /></td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ActionForm>
                  </details>
                  {current && ['cpu', 'ram', 'storage', 'bandwidth', 'weighted'].includes(current.method) && (
                    <details>
                      <summary>Enter measured usage (manual until monitoring agents report it)</summary>
                      <ActionForm submit="Save usage" success="Usage saved (labelled manual)" onSubmit={async (v) => {
                        const values = current.shares.filter((s) => v[`u_${s.environmentId}`]).map((s) => ({ environmentId: s.environmentId, value: v[`u_${s.environmentId}`] }));
                        await api(`/resources/${id}/usage`, { method: 'PUT', body: { month: usageMonth, metric: v.metric, values } });
                      }}>
                        <div className="row">
                          <label>Month<input type="month" value={usageMonth} onChange={(e) => setUsageMonth(e.target.value)} /></label>
                          <label>Metric<select name="metric"><option value="ram">RAM (MB, average)</option><option value="cpu">CPU (cores, average)</option><option value="storage">Storage (GB)</option><option value="bandwidth">Bandwidth (GB)</option></select></label>
                        </div>
                        {current.shares.map((s) => <label key={s.environmentId}>{s.environment.project.client.companyName} · {s.environment.project.name} · {s.environment.name}<input name={`u_${s.environmentId}`} inputMode="decimal" /></label>)}
                      </ActionForm>
                    </details>
                  )}
                </>
              )}
            </div>
          </div>
          {costs.data && (
            <div className="card" style={{ marginTop: 16 }}>
              <h2>Cost entries</h2>
              {costs.data.data.length === 0 ? <div className="empty">No costs yet. Run accrual on the Costs page to estimate from the price.</div> : (
                <table>
                  <thead><tr><th>Period</th><th>Kind</th><th>Source</th><th>Description</th><th className="num">Amount</th><th className="num">USD</th></tr></thead>
                  <tbody>{costs.data.data.map((c) => <tr key={c.id}><td>{date(c.periodStart)} → {date(c.periodEnd)}</td><td><Kind kind={c.kind} /></td><td className="muted">{c.source}</td><td>{c.description ?? ''}</td><td className="num">{money(c.amount, c.currency)}</td><td className="num">{money(c.amountBase)}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
