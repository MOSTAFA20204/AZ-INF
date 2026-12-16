'use client';

import { can, useMe } from '@/components/shell';
import { ActionForm, PageHeader, Pill, Status } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';
import { date } from '@/lib/format';

interface User { id: string; email: string; name: string; isActive: boolean; mfaEnabled: boolean; lastLoginAt: string | null; roles: { role: { key: string; name: string } }[]; clientScopes: { clientId: string }[] }
interface Role { key: string; name: string; scoped: boolean }

export default function SettingsPage() {
  const me = useMe();
  const users = useApi<Page<User>>('/users?limit=200');
  const roles = useApi<Role[]>('/roles');
  const clients = useApi<Page<{ id: string; companyName: string }>>('/clients?limit=200');
  const fx = useApi<{ base: string; quote: string; rateDate: string; rate: string; source: string }[]>('/fx/rates');
  const audit = useApi<{ id: string; at: string; actorId: string | null; action: string; entity: string; entityId: string | null }[]>(can(me, 'audit:read') ? '/audit-logs?limit=100' : null);
  const name = (id: string | null) => users.data?.data.find((u) => u.id === id)?.email ?? (id ? id.slice(0, 8) : 'system');

  return (
    <>
      <PageHeader title="Team & FX" sub="Team access, exchange rates and the audit log." />
      <Status error={users.error} loading={users.loading && !users.data} />
      <div className="grid cols-2">
        <div className="card">
          <h2>Team</h2>
          <table>
            <thead><tr><th>User</th><th>Roles</th><th>MFA</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {users.data?.data.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}<div className="muted">{u.email}</div></td>
                  <td>{u.roles.map((r) => r.role.name).join(', ')}{u.clientScopes.length ? <div className="muted">{u.clientScopes.length} client(s)</div> : null}</td>
                  <td>{u.mfaEnabled ? <Pill tone="good" icon="check">On</Pill> : <Pill icon="x">Off</Pill>}</td>
                  <td>{date(u.lastLoginAt)}</td>
                  <td>{u.id !== me?.id && <button className="secondary" onClick={async () => { await api(`/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } }); await users.reload(); }}>{u.isActive ? 'Deactivate' : 'Activate'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>Invite a team member</summary>
            <ActionForm submit="Create user" success="User created. Share the temporary password privately." onSubmit={async (v, form) => {
              const selected = (name: string) => Array.from((form.elements.namedItem(name) as HTMLSelectElement).selectedOptions).map((o) => o.value);
              await api('/users', { method: 'POST', body: { email: v.email, name: v.name, password: v.password, roles: selected('roles'), clientIds: selected('clientIds') } });
              await users.reload();
            }}>
              <div className="row"><label>Name<input name="name" required /></label><label>Email<input name="email" type="email" required /></label></div>
              <label>Temporary password (12+ characters)<input name="password" type="password" minLength={12} autoComplete="new-password" required /></label>
              <div className="row">
                <label>Roles<select name="roles" multiple size={5}>{roles.data?.map((r) => <option key={r.key} value={r.key}>{r.name}{r.scoped ? ' (client-scoped)' : ''}</option>)}</select></label>
                <label>Clients (for scoped roles)<select name="clientIds" multiple size={5}>{clients.data?.data.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}</select></label>
              </div>
            </ActionForm>
          </details>
        </div>
        <div className="card">
          <h2>Exchange rates</h2>
          <p className="muted">ECB rates are fetched each working day. ECB does not publish EGP, so enter it manually (e.g. from the Central Bank of Egypt). Manual rates win for the same day.</p>
          {can(me, 'fx:write') && (
            <ActionForm className="inline" submit="Save rate" success="Saved" onSubmit={async (v) => { await api('/fx/rates', { method: 'POST', body: { ...v, base: v.base ?? 'USD' } }); await fx.reload(); }}>
              <label>1 USD =<input name="rate" inputMode="decimal" required size={10} /></label>
              <label>Currency<input name="quote" defaultValue="EGP" pattern="[A-Z]{3}" size={4} /></label>
              <label>Date<input name="rateDate" type="date" required /></label>
            </ActionForm>
          )}
          <table>
            <thead><tr><th>Date</th><th>Pair</th><th className="num">Rate</th><th>Source</th></tr></thead>
            <tbody>{fx.data?.slice(0, 30).map((r) => <tr key={`${r.base}${r.quote}${r.rateDate}${r.source}`}><td>{date(r.rateDate)}</td><td>{r.base}/{r.quote}</td><td className="num">{Number(r.rate).toFixed(4)}</td><td className="muted">{r.source}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
      {audit.data && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Audit log (latest 100)</h2>
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th></tr></thead>
            <tbody>{audit.data.map((a) => <tr key={a.id}><td>{new Date(a.at).toLocaleString()}</td><td>{name(a.actorId)}</td><td>{a.action}</td><td className="muted">{a.entity} {a.entityId?.slice(0, 8)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
