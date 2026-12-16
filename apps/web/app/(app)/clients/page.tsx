'use client';

import Link from 'next/link';
import { can, useMe } from '@/components/shell';
import { ActionForm, Status } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Client { id: string; code: string; companyName: string; status: string; billingCurrency: string; contactName: string | null; _count: { projects: number } }

export default function ClientsPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi<Page<Client>>('/clients?limit=200');
  return (
    <>
      <h1>Clients</h1>
      <p className="sub">Every client AZTEAC hosts or builds for.</p>
      <Status error={error} loading={loading && !data} />
      <div className="grid cols-2">
        <div className="card">
          {data && data.data.length === 0 ? <div className="empty">No clients yet.</div> : (
            <table>
              <thead><tr><th>Code</th><th>Company</th><th>Status</th><th>Currency</th><th className="num">Projects</th></tr></thead>
              <tbody>
                {data?.data.map((c) => (
                  <tr key={c.id}>
                    <td>{c.code}</td>
                    <td><Link href={`/clients/${c.id}`}>{c.companyName}</Link></td>
                    <td><span className={`badge ${c.status === 'active' ? 'good' : ''}`}>{c.status}</span></td>
                    <td>{c.billingCurrency}</td>
                    <td className="num">{c._count.projects}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {can(me, 'clients:write') && (
          <div className="card">
            <h2>Add client</h2>
            <ActionForm submit="Add client" success="Client added" onSubmit={async (v) => { await api('/clients', { method: 'POST', body: v }); await reload(); }}>
              <div className="row">
                <label>Code<input name="code" required placeholder="ACME" /></label>
                <label>Company name<input name="companyName" required /></label>
              </div>
              <div className="row">
                <label>Billing currency<input name="billingCurrency" defaultValue="USD" pattern="[A-Z]{3}" /></label>
                <label>Status<select name="status" defaultValue="active"><option>prospect</option><option>active</option><option>paused</option><option>churned</option></select></label>
              </div>
              <div className="row">
                <label>Contact name<input name="contactName" /></label>
                <label>Contact email<input name="contactEmail" type="email" /></label>
              </div>
              <div className="row">
                <label>Contract start<input name="startDate" type="date" /></label>
                <label>Contract reference<input name="contractRef" /></label>
              </div>
            </ActionForm>
          </div>
        )}
      </div>
    </>
  );
}
