'use client';

import Link from 'next/link';
import { use } from 'react';
import { can, useMe } from '@/components/shell';
import { ActionForm, PageHeader, Status, StatusPill } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { date, money } from '@/lib/format';

interface Detail {
  id: string; code: string; companyName: string; status: string; billingCurrency: string; contactName: string | null; contactEmail: string | null; contractRef: string | null; startDate: string | null; notes: string | null;
  projects: { id: string; name: string; projectType: string; status: string; environments: { id: string; kind: string; name: string }[] }[];
  revenueLines?: { id: string; kind: string; description: string; amount: string; currency: string; periodStart: string; periodEnd: string | null }[];
}

export default function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const { data, error, loading, reload } = useApi<Detail>(`/clients/${id}`);
  return (
    <>
      <Status error={error} loading={loading && !data} />
      {data && (
        <>
          <PageHeader title={data.companyName} sub={`${data.code} · bills in ${data.billingCurrency}${data.contactName ? ` · ${data.contactName}` : ''}${data.contactEmail ? ` <${data.contactEmail}>` : ''}`}>
            <StatusPill value={data.status} />
          </PageHeader>
          <div className="grid cols-2">
            <div className="card">
              <h2>Projects and environments</h2>
              {data.projects.length === 0 ? <div className="empty">No projects. <Link href="/projects">Add one</Link>.</div> : (
                <table>
                  <thead><tr><th>Project</th><th>Type</th><th>Environments</th></tr></thead>
                  <tbody>{data.projects.map((p) => <tr key={p.id}><td className="id">{p.name}</td><td className="muted">{p.projectType}</td><td><div className="row" style={{ gap: 4 }}>{p.environments.map((e) => <span key={e.id} className="tag">{e.name}</span>)}</div></td></tr>)}</tbody>
                </table>
              )}
            </div>
            {data.revenueLines && (
              <div className="card">
                <h2>Revenue</h2>
                {data.revenueLines.length === 0 ? <div className="empty">No revenue recorded. Profitability needs it.</div> : (
                  <table>
                    <thead><tr><th>Description</th><th>Kind</th><th>From</th><th>To</th><th className="num">Amount</th></tr></thead>
                    <tbody>{data.revenueLines.map((r) => <tr key={r.id}><td>{r.description}</td><td className="muted">{r.kind}</td><td>{date(r.periodStart)}</td><td>{date(r.periodEnd)}</td><td className="num">{money(r.amount, r.currency)}</td></tr>)}</tbody>
                  </table>
                )}
                {can(me, 'revenue:write') && (
                  <details>
                    <summary>Add revenue line</summary>
                    <ActionForm submit="Add revenue" success="Revenue added" onSubmit={async (v) => { await api(`/clients/${id}/revenue-lines`, { method: 'POST', body: v }); await reload(); }}>
                      <label>Description<input name="description" required placeholder="Monthly hosting & support" /></label>
                      <div className="row">
                        <label>Kind<select name="kind"><option value="recurring">Recurring (monthly)</option><option value="annual_prepaid">Annual prepaid</option><option value="one_time">One-time</option><option value="usage">Usage</option></select></label>
                        <label>Amount<input name="amount" required inputMode="decimal" /></label>
                        <label>Currency<input name="currency" defaultValue={data.billingCurrency} pattern="[A-Z]{3}" /></label>
                      </div>
                      <div className="row">
                        <label>From<input name="periodStart" type="date" required /></label>
                        <label>To (optional)<input name="periodEnd" type="date" /></label>
                      </div>
                    </ActionForm>
                  </details>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
