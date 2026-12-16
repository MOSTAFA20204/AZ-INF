'use client';

import Link from 'next/link';
import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { ActionForm, EmptyState, PageHeader, Search, Status, StatusPill, Tabs } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Client { id: string; code: string; companyName: string; status: string; billingCurrency: string; contactName: string | null; _count: { projects: number } }
type Filter = 'all' | 'active' | 'prospect' | 'paused' | 'churned';

export default function ClientsPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi<Page<Client>>('/clients?limit=200');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Filter>('all');
  const rows = (data?.data ?? []).filter((c) => (tab === 'all' || c.status === tab) && (!q || `${c.code} ${c.companyName}`.toLowerCase().includes(q.toLowerCase())));
  const n = (s: Filter) => (data?.data ?? []).filter((c) => s === 'all' || c.status === s).length;

  return (
    <>
      <PageHeader title="Clients" sub="Every client AZTEAC hosts or builds for." action={can(me, 'clients:write') ? { label: 'Add client', onClick: () => setOpen(!open), open } : undefined} />
      {open && (
        <div className="panel">
          <ActionForm submit="Save client" success="Client added" onSubmit={async (v) => { await api('/clients', { method: 'POST', body: v }); await reload(); }}>
            <div className="row">
              <label>Code<input name="code" required placeholder="ACME" /></label>
              <label>Company name<input name="companyName" required /></label>
              <label>Billing currency<input name="billingCurrency" defaultValue="USD" pattern="[A-Z]{3}" /></label>
              <label>Status<select name="status" defaultValue="active"><option>prospect</option><option>active</option><option>paused</option><option>churned</option></select></label>
            </div>
            <div className="row">
              <label>Contact name<input name="contactName" /></label>
              <label>Contact email<input name="contactEmail" type="email" /></label>
              <label>Contract start<input name="startDate" type="date" /></label>
              <label>Contract reference<input name="contractRef" /></label>
            </div>
          </ActionForm>
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={(['all', 'active', 'prospect', 'paused', 'churned'] as Filter[]).map((t) => ({ value: t, label: `${t === 'all' ? 'All clients' : t[0]!.toUpperCase() + t.slice(1)} · ${n(t)}` }))} />
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search clients" /></div>
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && rows.length === 0 ? (
          data.data.length > 0 ? <div className="empty">No clients match your search.</div> : (
            <EmptyState icon="clients" title="No clients yet" actions={can(me, 'clients:write') ? <button onClick={() => setOpen(true)}>Add your first client</button> : undefined}>
              Start here. Add the companies you host or build for, then add their projects and servers.
            </EmptyState>
          )
        ) : (
          <table>
            <thead><tr><th>Code</th><th>Company</th><th>Status</th><th>Contact</th><th>Currency</th><th className="num">Projects</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="id">{c.code}</td>
                  <td><Link href={`/clients/${c.id}`}>{c.companyName}</Link></td>
                  <td><StatusPill value={c.status} /></td>
                  <td className="muted">{c.contactName ?? '—'}</td>
                  <td>{c.billingCurrency}</td>
                  <td className="num">{c._count.projects}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
