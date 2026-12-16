'use client';

import Link from 'next/link';
import { can, useMe } from '@/components/shell';
import { ActionForm, Status } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';

interface Project { id: string; name: string; projectType: string; status: string; client: { id: string; companyName: string }; environments: { id: string; kind: string; name: string; domains: string[] }[] }
const TYPES = ['saas', 'web_app', 'mobile_app', 'ecommerce', 'shopify', 'wordpress', 'ai_app', 'automation_api', 'bi_platform', 'other'];

export default function ProjectsPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi<Project[]>('/projects');
  const clients = useApi<Page<{ id: string; companyName: string }>>('/clients?limit=200');
  const writable = can(me, 'projects:write');
  return (
    <>
      <h1>Projects</h1>
      <p className="sub">Each project has environments (production, staging…). Costs are attributed to environments.</p>
      <Status error={error} loading={loading && !data} />
      <div className="grid cols-2">
        <div className="card">
          {data && data.length === 0 ? <div className="empty">No projects yet.</div> : (
            <table>
              <thead><tr><th>Project</th><th>Client</th><th>Type</th><th>Environments</th></tr></thead>
              <tbody>
                {data?.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td><Link href={`/clients/${p.client.id}`}>{p.client.companyName}</Link></td>
                    <td className="muted">{p.projectType}</td>
                    <td>
                      {p.environments.map((e) => <span key={e.id} className="badge" title={e.domains.join(', ')} style={{ marginRight: 4 }}>{e.name}</span>)}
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
        {writable && (
          <div className="card">
            <h2>Add project</h2>
            <ActionForm submit="Add project" success="Project added with a production environment" onSubmit={async (v) => { await api('/projects', { method: 'POST', body: { ...v, techStack: v.techStack ? v.techStack.split(',').map((t) => t.trim()) : [] } }); await reload(); }}>
              <label>Client<select name="clientId" required>{clients.data?.data.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}</select></label>
              <div className="row">
                <label>Name<input name="name" required /></label>
                <label>Type<select name="projectType">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
              </div>
              <label>Tech stack<input name="techStack" placeholder="Next.js, NestJS, Postgres" /></label>
              <label>Repository URL<input name="repoUrl" type="url" /></label>
            </ActionForm>
          </div>
        )}
      </div>
    </>
  );
}
