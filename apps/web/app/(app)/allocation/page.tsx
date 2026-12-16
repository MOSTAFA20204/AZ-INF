'use client';

import { useEffect, useState } from 'react';
import { can, useMe } from '@/components/shell';
import { MonthPicker, Status } from '@/components/ui';
import { api, errorText, useApi } from '@/lib/api';
import { currentMonth, money } from '@/lib/format';

interface Run { id: string; month: string; startedAt: string; finishedAt: string | null; warnings: { costEntryId: string; message: string }[] }
interface Summary { run: Run; total: string; lines: { environmentId: string | null; environment: { name: string } | null; project: { name: string } | null; client: { companyName: string } | null; amountBase: string }[] }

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
      <h1>Shared cost allocation</h1>
      <p className="sub">Splits each month’s costs across environments using each resource’s rule. Every run reconciles to the cent; the latest run feeds profitability.</p>
      <div className="toolbar">
        <MonthPicker value={month} onChange={setMonth} />
        {can(me, 'allocation:write') && (
          <button onClick={async () => {
            setMsg(null);
            try {
              const r = await api<{ entries: number; warnings: unknown[] }>('/allocation/runs', { method: 'POST', body: { month } });
              setMsg(`Allocated ${r.entries} cost entries${r.warnings.length ? ` with ${r.warnings.length} warnings` : ''}.`);
              await runs.reload();
            } catch (e) { setMsg(errorText(e)); }
          }}>Run allocation for {month}</button>
        )}
        {can(me, 'periods:close') && (
          <button className="secondary" onClick={async () => {
            if (!window.confirm(`Close ${month}? Costs in a closed month can only change through adjustments.`)) return;
            try { await api(`/periods/${month}/close`, { method: 'POST' }); setMsg(`${month} closed.`); } catch (e) { setMsg(errorText(e)); }
          }}>Close month</button>
        )}
      </div>
      {msg && <div className="ok">{msg}</div>}
      <Status error={runs.error} loading={runs.loading && !runs.data} />
      {runs.data && !latest && <div className="empty">No allocation run for {month} yet.</div>}
      {summary && (
        <div className="grid cols-2">
          <div className="card">
            <h2>Latest run · {new Date(summary.run.startedAt).toLocaleString()}</h2>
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
