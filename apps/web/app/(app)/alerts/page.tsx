'use client';

import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { EmptyState, PageHeader, Status, StatusPill, Tabs } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Alert { id: string; kind: string; severity: string; title: string; detail: string | null; status: string; createdAt: string }

export default function AlertsPage() {
  const me = useMe();
  const [status, setStatus] = useState<'open' | 'acknowledged' | 'resolved' | ''>('open');
  const { data, error, loading, reload } = useApi<Page<Alert>>(`/alerts?limit=200${status ? `&status=${status}` : ''}`);
  const act = async (id: string, action: 'ack' | 'resolve') => { await api(`/alerts/${id}/${action}`, { method: 'POST' }); await reload(); };
  return (
    <>
      <PageHeader title="Alerts" sub="Renewals, bills that differ from estimates, and sync problems." />
      <Tabs value={status} onChange={setStatus} tabs={[{ value: 'open', label: 'Open', icon: 'warn' }, { value: 'acknowledged', label: 'Acknowledged', icon: 'clock' }, { value: 'resolved', label: 'Resolved', icon: 'check' }, { value: '', label: 'All', icon: 'layers' }]} />
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && data.data.length === 0 ? (
          <EmptyState icon="check" title="All clear">
            Nothing needs your attention. Upcoming renewals and bills that differ from estimates show up here.
          </EmptyState>
        ) : (
          <table>
            <thead><tr><th>Severity</th><th>Alert</th><th>Kind</th><th>Raised</th><th /></tr></thead>
            <tbody>
              {data?.data.map((a) => (
                <tr key={a.id}>
                  <td><StatusPill value={a.severity} /></td>
                  <td><b>{a.title}</b><div className="muted">{a.detail}</div></td>
                  <td className="muted">{a.kind.replace('_', ' ')}</td>
                  <td>{new Date(a.createdAt).toLocaleDateString()}</td>
                  <td>{can(me, 'alerts:write') && a.status !== 'resolved' && (<div className="row">{a.status === 'open' && <button className="secondary" onClick={() => act(a.id, 'ack')}>Acknowledge</button>}<button className="secondary" onClick={() => act(a.id, 'resolve')}>Resolve</button></div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
