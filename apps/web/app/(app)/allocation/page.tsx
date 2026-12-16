'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { can, useMe } from '@/components/shell';
import { Flow } from '@/components/flow';
import { EmptyState, MonthPicker, PageHeader, Status } from '@/components/ui';
import { api, errorText, useApi } from '@/lib/api';
import { currentMonth, money } from '@/lib/format';

interface Run { id: string; month: string; startedAt: string; finishedAt: string | null; warnings: { costEntryId: string; message: string }[] }
interface Summary { run: Run; total: string; lines: { environmentId: string | null; environment: { name: string } | null; project: { name: string } | null; client: { id: string; companyName: string } | null; amountBase: string }[] }

export default function AllocationPage() {
  const me = useMe();
  const [month, setMonth] = useState(currentMonth());
  const runs = useApi<Run[]>(`/allocation/runs?month=${month}`);
  const latest = runs.data?.find((r) => r.finishedAt);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setSummary(null);
    if (latest) api<Summary>(`/allocation/runs/${latest.id}`).then(setSummary).catch((e) => setMsg(errorText(e)));
  }, [latest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title="Shared costs" sub="Each month’s costs split across environments by each resource’s rule. Every run adds up to the cent; the latest run feeds profitability.">
        {can(me, 'periods:close') && (
          <button className="secondary" onClick={async () => {
            if (!window.confirm(`Close ${month}? Costs in a closed month can only change through adjustments.`)) return;
            try { await api(`/periods/${month}/close`, { method: 'POST' }); setMsg(`${month} closed.`); } catch (e) { setMsg(errorText(e)); }
          }}>Close month</button>
        )}
        {can(me, 'allocation:write') && (
          <button onClick={async () => {
            setMsg(null);
            try {
              const r = await api<{ entries: number; warnings: unknown[] }>('/allocation/runs', { method: 'POST', body: { month } });
              setMsg(`Allocated ${r.entries} cost entries${r.warnings.length ? ` with ${r.warnings.length} warnings` : ''}.`);
              await runs.reload();
            } catch (e) { setMsg(errorText(e)); }
          }}>Run allocation</button>
        )}
      </PageHeader>
      <div className="toolbar"><MonthPicker value={month} onChange={setMonth} /></div>
      {msg && <div className="ok">{msg}</div>}
      <Status error={runs.error} loading={runs.loading && !runs.data} />
      {runs.data && !latest && (
        <EmptyState icon="allocation" title={`Shared costs for ${month} haven’t been split yet`} steps={[
          <>Add your servers with their monthly price on <Link href="/infrastructure">Infrastructure</Link>.</>,
          <>On a shared server, add a sharing rule that says which projects use it.</>,
          <>On <Link href="/costs">Costs</Link>, click <b>Estimate from price book</b> to fill in this month’s costs.</>,
          <>Come back here and click <b>Run allocation</b>.</>,
        ]}>
          This page shows how each month’s server bills are split between your clients and projects.
        </EmptyState>
      )}
      {summary && summary.lines.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><h2>Where {month}’s money went</h2><span className="muted">Latest run · {new Date(summary.run.startedAt).toLocaleString()}</span></div>
          <Flow
            ariaLabel={`${money(summary.total)} of costs split across ${summary.lines.length} destinations`}
            lanes={[
              { title: 'Costs', icon: 'costs', nodes: [{ id: 'total', title: `${month} costs`, meta: 'Actual and estimated, USD', figure: money(summary.total) }] },
              { title: 'Environments', icon: 'layers', nodes: summary.lines.map((l) => (l.environmentId ? { id: `env:${l.environmentId}`, title: `${l.project?.name} · ${l.environment?.name}`, meta: l.client?.companyName } : { id: 'env:none', title: 'No environment', meta: 'Idle capacity, costs without a rule' })) },
              {
                title: 'Clients',
                icon: 'user',
                nodes: [
                  ...[...new Map(summary.lines.filter((l) => l.client).map((l) => [l.client!.id, l.client!])).values()].map((c) => ({ id: `client:${c.id}`, title: c.companyName, figure: money(String(summary.lines.filter((l) => l.client?.id === c.id).reduce((a, l) => a + Number(l.amountBase), 0))) })),
                  ...(summary.lines.some((l) => !l.environmentId) ? [{ id: 'overhead', title: 'AZTEAC overhead', meta: 'Kept by AZTEAC', badge: 'Unallocated', figure: money(summary.lines.find((l) => !l.environmentId)!.amountBase) }] : []),
                ],
              },
            ]}
            links={[
              ...summary.lines.map((l) => ({ from: 'total', to: l.environmentId ? `env:${l.environmentId}` : 'env:none', label: money(l.amountBase) })),
              ...summary.lines.map((l) => (l.client ? { from: `env:${l.environmentId}`, to: `client:${l.client.id}` } : { from: 'env:none', to: 'overhead' })),
            ]}
          />
        </div>
      )}
      {summary && (
        <div className="grid cols-2">
          <div className="card">
            <h2>Allocation detail</h2>
            <table>
              <thead><tr><th>Client</th><th>Project · environment</th><th className="num">Allocated</th></tr></thead>
              <tbody>
                {summary.lines.map((l) => (
                  <tr key={l.environmentId ?? 'unallocated'}>
                    <td>{l.client?.companyName ?? <strong>AZTEAC overhead (unallocated)</strong>}</td>
                    <td>{l.project ? `${l.project.name} · ${l.environment?.name}` : <span className="muted">Idle capacity and costs without a rule</span>}</td>
                    <td className="num">{money(l.amountBase)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={2}>Total (equals the month’s costs)</td><td className="num">{money(summary.total)}</td></tr></tfoot>
            </table>
          </div>
          <div className="card">
            <h2>Warnings</h2>
            {summary.run.warnings.length === 0 ? <div className="empty">None.</div> : <ul>{summary.run.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>}
            <h2 style={{ marginTop: 16 }}>Run history</h2>
            <table><tbody>{runs.data?.map((r) => <tr key={r.id}><td>{new Date(r.startedAt).toLocaleString()}</td><td>{r.finishedAt ? 'finished' : 'running'}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}
    </>
  );
}
