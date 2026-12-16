'use client';

import Link from 'next/link';
import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { ActionForm, EmptyState, PageHeader, Search, Status, StatusPill } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Project { id: string; name: string; projectType: string; status: string; client: { id: string; companyName: string }; environments: { id: string; kind: string; name: string; domains: string[] }[] }
const TYPES = ['saas', 'web_app', 'mobile_app', 'ecommerce', 'shopify', 'wordpress', 'ai_app', 'automation_api', 'bi_platform', 'other'];

export default function ProjectsPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi<Project[]>('/projects');
  const clients = useApi<Page<{ id: string; companyName: string }>>('/clients?limit=200');
  const writable = can(me, 'projects:write');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const rows = (data ?? []).filter((p) => !q || `${p.name} ${p.client.companyName}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title="Projects" sub="Each project has environments (production, staging…). Costs are attributed to environments." action={writable ? { label: 'Add project', onClick: () => setOpen(!open), open } : undefined} />
      {open && writable && (
        <div className="panel">
          <ActionForm submit="Save project" success="Project added with a production environment" onSubmit={async (v) => { await api('/projects', { method: 'POST', body: { ...v, techStack: v.techStack ? v.techStack.split(',').map((t) => t.trim()) : [] } }); await reload(); }}>
            <div className="row">
              <label>Client<select name="clientId" required>{clients.data?.data.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}</select></label>
              <label>Name<input name="name" required /></label>
              <label>Type<select name="projectType">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            </div>
            <div className="row">
              <label>Tech stack<input name="techStack" placeholder="Next.js, NestJS, Postgres" /></label>
              <label>Repository URL<input name="repoUrl" type="url" /></label>
            </div>
          </ActionForm>
        </div>
      )}
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search projects" /></div>
      <Status error={error} loading={loading && !data} />
      <div>
        <div className="card">
          {data && rows.length === 0 ? (
            data.length > 0 ? <div className="empty">No projects match your search.</div> : (
              <EmptyState icon="projects" title="No projects yet" actions={writable ? <button onClick={() => setOpen(true)}>Add a project</button> : undefined}>
                A project is the work you do for a client, like a website or an app. Add a <Link href="/clients">client</Link> first, then add their projects here.
              </EmptyState>
            )
          ) : (
            <table>
              <thead><tr><th>Project</th><th>Client</th><th>Type</th><th>Status</th><th>Environments</th></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="id">{p.name}</td>
                    <td><Link href={`/clients/${p.client.id}`}>{p.client.companyName}</Link></td>
                    <td className="muted">{p.projectType}</td>
                    <td><StatusPill value={p.status} /></td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>{p.environments.map((e) => <span key={e.id} className="tag" title={e.domains.join(', ')}>{e.name}</span>)}</div>
                      {writable && (
                        <details>
                          <summary>Add environment</summary>
                          <ActionForm className="inline" submit="Add" onSubmit={async (v) => { await api(`/projects/${p.id}/environments`, { method: 'POST', body: { kind: v.kind, name: v.name, domains: v.domains ? v.domains.split(',').map((d) => d.trim()) : [] } }); await reload(); }}>
                            <label>Kind<select name="kind"><option>staging</option><option>development</option><option>testing</option><option>production</option></select></label>
                            <label>Name<input name="name" required /></label>
                            <label>Domains<input name="domains" placeholder="a.com, b.com" /></label>
                          </ActionForm>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
