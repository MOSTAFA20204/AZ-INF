'use client';

import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { Status } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Alert { id: string; kind: string; severity: string; title: string; detail: string | null; status: string; createdAt: string }

export default function AlertsPage() {
  const me = useMe();
  const [status, setStatus] = useState('open');
  const { data, error, loading, reload } = useApi<Page<Alert>>(`/alerts?limit=200${status ? `&status=${status}` : ''}`);
  const act = async (id: string, action: 'ack' | 'resolve') => { await api(`/alerts/${id}/${action}`, { method: 'POST' }); await reload(); };
  return (
    <>
      <h1>Alerts</h1>
      <p className="sub">Renewals, billing that differs from estimates, and sync problems.</p>
      <div className="toolbar"><label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option><option value="">All</option></select></label></div>
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && data.data.length === 0 ? <div className="empty">No alerts.</div> : (
          <table>
            <thead><tr><th>Severity</th><th>Alert</th><th>Kind</th><th>Raised</th><th /></tr></thead>
            <tbody>
              {data?.data.map((a) => (
                <tr key={a.id}>
                  <td><span className={`badge ${a.severity}`}>{a.severity === 'critical' ? '!! ' : a.severity === 'warning' ? '! ' : ''}{a.severity}</span></td>
                  <td>{a.title}<div className="muted">{a.detail}</div></td>
                  <td className="muted">{a.kind}</td>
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
