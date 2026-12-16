'use client';

import { can, useMe } from '@/components/shell';
import { useState } from 'react';
import { ActionForm, EmptyState, PageHeader, Pill, ProviderTag, Status, StatusPill } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Provider { id: string; slug: string; name: string; category: string; capabilities: Record<string, boolean>; docsUrl: string | null }
interface Account { id: string; label: string; paidBy: string; status: string; provider: Provider; client: { companyName: string } | null; hasCredential: boolean; credentialScopes: string[]; credentialRotatedAt: string | null; _count: { resources: number }; lastSyncedAt: string | null }

export default function ProvidersPage() {
  const me = useMe();
  const providers = useApi<Provider[]>('/providers');
  const accounts = useApi<Account[]>('/provider-accounts');
  const [open, setOpen] = useState(false);
  const clients = useApi<Page<{ id: string; companyName: string }>>('/clients?limit=200');
  return (
    <>
      <PageHeader title="Providers" sub="Accounts are tracked manually until their connector ships. Credentials are encrypted, write-only and never shown again." action={can(me, 'providers:write') ? { label: 'Add account', onClick: () => setOpen(!open), open } : undefined} />
      {open && can(me, 'providers:write') && (
        <div className="panel">
          <ActionForm submit="Save account" success="Account added" onSubmit={async (v) => { await api('/provider-accounts', { method: 'POST', body: v }); await accounts.reload(); }}>
            <div className="row">
              <label>Provider<select name="providerId" required>{providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>Label<input name="label" required placeholder="Hetzner – main project" /></label>
              <label>Paid by<select name="paidBy"><option value="azteac">AZTEAC</option><option value="client">The client directly</option></select></label>
              <label>Client (if paid by client)<select name="clientId"><option value="">—</option>{clients.data?.data.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}</select></label>
            </div>
          </ActionForm>
        </div>
      )}
      <Status error={accounts.error ?? providers.error} loading={accounts.loading && !accounts.data} />
      <div className="card">
        <h2>Accounts</h2>
        {accounts.data && accounts.data.length === 0 ? (
          <EmptyState icon="providers" title="No provider accounts yet" actions={can(me, 'providers:write') ? <button onClick={() => setOpen(true)}>Add an account</button> : undefined}>
            Add the hosting accounts you pay for, like DigitalOcean, Hetzner or Vultr. Your servers are then linked to them.
          </EmptyState>
        ) : (
          <table>
            <thead><tr><th>Account</th><th>Provider</th><th>Paid by</th><th>Status</th><th>Credential</th><th className="num">Resources</th></tr></thead>
            <tbody>
              {accounts.data?.map((a) => (
                <tr key={a.id}>
                  <td className="id">{a.label}</td>
                  <td><ProviderTag slug={a.provider.slug} name={a.provider.name} /></td>
                  <td>{a.paidBy === 'client' ? `client${a.client ? ` (${a.client.companyName})` : ''}` : 'AZTEAC'}</td>
                  <td><StatusPill value={a.status} /></td>
                  <td>
                    {a.hasCredential ? <Pill tone="good" icon="check">Stored{a.credentialScopes.length ? ` · ${a.credentialScopes.join(', ')}` : ''}</Pill> : <span className="muted">None</span>}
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
      <div style={{ marginTop: 14 }}>
        <div className="card">
          <h2>What each provider’s API offers</h2>
          <table>
            <thead><tr><th>Provider</th>{['inventory', 'billing', 'usage', 'metrics'].map((k) => <th key={k}>{k}</th>)}</tr></thead>
            <tbody>{providers.data?.map((p) => <tr key={p.id}><td>{p.docsUrl ? <a href={p.docsUrl} target="_blank" rel="noreferrer noopener"><ProviderTag slug={p.slug} name={p.name} /></a> : <ProviderTag slug={p.slug} name={p.name} />}</td>{['inventory', 'billing', 'usage', 'metrics'].map((k) => <td key={k}>{p.capabilities[k] ? <Pill tone="good" icon="check">API</Pill> : <span className="muted">Manual</span>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}
