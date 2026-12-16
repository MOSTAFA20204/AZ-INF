'use client';

import { can, useMe } from '@/components/shell';
import { ActionForm, Status } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Provider { id: string; slug: string; name: string; category: string; capabilities: Record<string, boolean>; docsUrl: string | null }
interface Account { id: string; label: string; paidBy: string; status: string; provider: Provider; client: { companyName: string } | null; hasCredential: boolean; credentialScopes: string[]; credentialRotatedAt: string | null; _count: { resources: number }; lastSyncedAt: string | null }

export default function ProvidersPage() {
  const me = useMe();
  const providers = useApi<Provider[]>('/providers');
  const accounts = useApi<Account[]>('/provider-accounts');
  const clients = useApi<Page<{ id: string; companyName: string }>>('/clients?limit=200');
  return (
    <>
      <h1>Providers</h1>
      <p className="sub">Accounts are tracked manually until their connector ships. Credentials are encrypted, write-only and never shown again.</p>
      <Status error={accounts.error ?? providers.error} loading={accounts.loading && !accounts.data} />
      <div className="card">
        <h2>Accounts</h2>
        {accounts.data && accounts.data.length === 0 ? <div className="empty">No provider accounts yet.</div> : (
          <table>
            <thead><tr><th>Account</th><th>Provider</th><th>Paid by</th><th>Status</th><th>Credential</th><th className="num">Resources</th></tr></thead>
            <tbody>
              {accounts.data?.map((a) => (
                <tr key={a.id}>
                  <td>{a.label}</td>
                  <td>{a.provider.name}</td>
                  <td>{a.paidBy === 'client' ? `client${a.client ? ` (${a.client.companyName})` : ''}` : 'AZTEAC'}</td>
                  <td><span className="badge">{a.status}</span></td>
                  <td>
                    {a.hasCredential ? <span className="badge good">stored · {a.credentialScopes.join(', ') || 'no scopes noted'}</span> : <span className="muted">none</span>}
                    {can(me, 'integrations:credentials') && (
                      <details>
                        <summary>{a.hasCredential ? 'Replace credential' : 'Add credential'}</summary>
                        <p className="muted">Use a read-only token where the provider offers one. Connectors that use it arrive in the next phase.</p>
                        <ActionForm submit="Store encrypted" success="Stored" onSubmit={async (v) => { await api(`/provider-accounts/${a.id}/credentials`, { method: 'PUT', body: { secret: { token: v.token }, scopes: v.scopes ? v.scopes.split(',').map((s) => s.trim()) : [] } }); await accounts.reload(); }}>
                          <label>API token<input name="token" type="password" autoComplete="off" required /></label>
                          <label>Scopes / permissions granted<input name="scopes" placeholder="read" /></label>
                        </ActionForm>
                      </details>
                    )}
                  </td>
                  <td className="num">{a._count.resources}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="grid cols-2" style={{ marginTop: 16 }}>
        {can(me, 'providers:write') && (
          <div className="card">
            <h2>Add provider account</h2>
            <ActionForm submit="Add account" success="Account added" onSubmit={async (v) => { await api('/provider-accounts', { method: 'POST', body: v }); await accounts.reload(); }}>
              <label>Provider<select name="providerId" required>{providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>Label<input name="label" required placeholder="Hetzner – main project" /></label>
              <div className="row">
                <label>Paid by<select name="paidBy"><option value="azteac">AZTEAC</option><option value="client">The client directly</option></select></label>
                <label>Client (if paid by client)<select name="clientId"><option value="">—</option>{clients.data?.data.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}</select></label>
              </div>
            </ActionForm>
          </div>
        )}
        <div className="card">
          <h2>What each provider’s API offers</h2>
          <table>
            <thead><tr><th>Provider</th>{['inventory', 'billing', 'usage', 'metrics'].map((k) => <th key={k}>{k}</th>)}</tr></thead>
            <tbody>{providers.data?.map((p) => <tr key={p.id}><td>{p.docsUrl ? <a href={p.docsUrl} target="_blank" rel="noreferrer noopener">{p.name}</a> : p.name}</td>{['inventory', 'billing', 'usage', 'metrics'].map((k) => <td key={k}>{p.capabilities[k] ? 'yes' : <span className="muted">no</span>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}
