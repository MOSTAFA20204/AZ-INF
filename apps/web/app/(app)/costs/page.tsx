'use client';

import Link from 'next/link';
import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { ActionForm, EmptyState, Kind, MonthPicker, PageHeader, Status, Tabs } from '@/components/ui';
import { api, type Page, useApi } from '@/lib/api';
import { currentMonth, date, money } from '@/lib/format';

interface Entry { id: string; kind: string; source: string; confidence: string; category: string; description: string | null; invoiceRef: string | null; periodStart: string; periodEnd: string; amount: string; currency: string; amountBase: string; fxFallback: boolean; resource: { id: string; name: string } | null; providerAccount: { label: string } | null }
interface ImportResult { created: number; duplicates: number; unmatched: number; errors: number; results: { row: number; status: string; message?: string }[] }

export default function CostsPage() {
  const me = useMe();
  const [month, setMonth] = useState(currentMonth());
  const [kind, setKind] = useState<'' | 'actual' | 'estimated'>('');
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useApi<Page<Entry>>(`/costs?month=${month}&limit=200${kind ? `&kind=${kind}` : ''}`);
  const resources = useApi<{ id: string; name: string }[]>('/resources');
  const projects = useApi<{ name: string; client: { companyName: string }; environments: { id: string; name: string }[] }[]>('/projects');
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [accrual, setAccrual] = useState<string | null>(null);
  const writable = can(me, 'costs:write');
  const total = data?.data.reduce((a, e) => a + Number(e.amountBase), 0) ?? 0;

  const FORMS = (
    <>
<div className="card">
            <h2>Record a cost</h2>
            <ActionForm submit="Save cost" success="Cost recorded" onSubmit={async (v) => {
              const key = crypto.randomUUID();
              const body: Record<string, string> = { kind: v.kind!, category: v.category!, periodStart: v.periodStart!, periodEnd: v.periodEnd!, amount: v.amount!, currency: v.currency! };
              for (const k of ['resourceId', 'environmentId', 'description', 'invoiceRef', 'invoiceDate']) if (v[k]) body[k] = v[k]!;
              await api('/costs', { method: 'POST', body, headers: { 'idempotency-key': key } });
              await reload();
            }}>
              <div className="row">
                <label>Kind<select name="kind"><option value="actual">Actual (from a bill)</option><option value="estimated">Estimated</option></select></label>
                <label>Category<select name="category"><option>infrastructure</option><option>third_party</option><option>labor</option><option>overhead</option><option>one_time</option><option>credit</option></select></label>
              </div>
              <div className="row">
                <label>Resource<select name="resourceId"><option value="">—</option>{resources.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>…or directly to an environment<select name="environmentId"><option value="">—</option>{projects.data?.flatMap((p) => p.environments.map((e) => <option key={e.id} value={e.id}>{p.client.companyName} · {p.name} · {e.name}</option>))}</select></label>
              </div>
              <div className="row">
                <label>From<input name="periodStart" type="date" required /></label>
                <label>To<input name="periodEnd" type="date" required /></label>
                <label>Invoice date<input name="invoiceDate" type="date" /></label>
              </div>
              <div className="row">
                <label>Amount<input name="amount" required inputMode="decimal" /></label>
                <label>Currency<input name="currency" defaultValue="USD" pattern="[A-Z]{3}" /></label>
                <label>Invoice ref<input name="invoiceRef" /></label>
              </div>
              <label>Description<input name="description" /></label>
            </ActionForm>
          </div>
          <div className="card">
            <h2>Import invoice lines (CSV)</h2>
            <p className="muted">Columns: resource (name, provider ID or InfraOps ID), period_start, period_end, amount, currency, description, invoice_ref, invoice_date, category. Rows that match nothing are listed, not guessed. Re-importing the same file creates no duplicates.</p>
            <ActionForm submit="Import" onSubmit={async (v, form) => {
              const file = (form.elements.namedItem('file') as HTMLInputElement).files?.[0];
              const csv = file ? await file.text() : v.csv;
              if (!csv) throw new Error('Choose a file or paste CSV');
              setImported(await api<ImportResult>('/costs/import', { method: 'POST', body: { csv, ...(v.currency ? { currency: v.currency } : {}) } }));
              await reload();
            }}>
              <input type="file" name="file" accept=".csv,text/csv" />
              <textarea name="csv" placeholder="…or paste CSV here" />
              <label>Default currency<input name="currency" pattern="[A-Z]{3}" placeholder="USD" /></label>
            </ActionForm>
            {imported && (
              <>
                <div className="ok">{imported.created} created · {imported.duplicates} duplicates skipped · {imported.unmatched} unmatched · {imported.errors} errors</div>
                <table><tbody>{imported.results.filter((r) => r.status !== 'created').map((r) => <tr key={r.row}><td>Row {r.row}</td><td>{r.status}</td><td>{r.message}</td></tr>)}</tbody></table>
              </>
            )}
          </div>
    </>
  );
  return (
    <>
      <PageHeader title="Costs" sub="Every entry is actual (billed) or estimated (price book). An actual replaces the estimates for its period." action={writable ? { label: 'Record cost', onClick: () => setOpen(!open), open } : undefined}>
        {writable && (
          <button className="secondary" onClick={async () => {
            try {
              const r = await api<{ entries: number; warnings: unknown[] }>('/costs/accrue', { method: 'POST', body: { month } });
              setAccrual(`Estimated ${r.entries} entries from the price book${r.warnings.length ? `, ${r.warnings.length} warnings` : ''}.`);
              await reload();
            } catch (e) { setAccrual((e as Error).message); }
          }}>Estimate from price book</button>
        )}
      </PageHeader>
      {open && writable && <div className="grid cols-2" style={{ marginBottom: 14 }}>{FORMS}</div>}
      <Tabs value={kind} onChange={setKind} tabs={[{ value: '', label: 'All entries', icon: 'layers' }, { value: 'actual', label: 'Actual', icon: 'check' }, { value: 'estimated', label: 'Estimated', icon: 'clock' }]} />
      <div className="toolbar">
        <MonthPicker value={month} onChange={setMonth} />
        <span className="grow" />
        <a href={`/api/v1/reports/costs.csv?month=${month}`}><button className="ghost" type="button">Download CSV</button></a>
      </div>
      {accrual && <div className="ok">{accrual}</div>}
      <Status error={error} loading={loading && !data} />
      <div className="card">
        {data && data.data.length === 0 ? (
          kind ? <div className="empty">No {kind} costs for {month}.</div> : (
            <EmptyState icon="costs" title={`No costs for ${month} yet`} steps={[
              <>Add servers with their monthly price on <Link href="/infrastructure">Infrastructure</Link>.</>,
              <>Click <b>Estimate from price book</b> above to fill in this month’s estimated costs.</>,
              <>When the bill arrives, click <b>Record cost</b> to enter the actual amount.</>,
            ]}>
              Costs are what you pay providers each month. They come from server prices or from real bills.
            </EmptyState>
          )
        ) : (
          <table>
            <thead><tr><th>Period</th><th>Kind</th><th>Source</th><th>Resource / account</th><th>Category</th><th>Description</th><th className="num">Amount</th><th className="num">USD</th></tr></thead>
            <tbody>
              {data?.data.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{date(e.periodStart)} → {date(e.periodEnd)}</td>
                  <td><Kind kind={e.kind} /></td>
                  <td className="muted" title={`confidence ${e.confidence}`}>{e.source}</td>
                  <td>{e.resource?.name ?? e.providerAccount?.label ?? <span className="muted">direct</span>}</td>
                  <td className="muted">{e.category}</td>
                  <td>{e.description}{e.invoiceRef ? <span className="muted"> · {e.invoiceRef}</span> : null}</td>
                  <td className="num">{money(e.amount, e.currency)}</td>
                  <td className="num">{money(e.amountBase)}{e.fxFallback ? <span className="pill warning" style={{ marginLeft: 4 }} title="Used the latest earlier FX rate">fx</span> : null}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={7}>Total</td><td className="num">{money(String(total))}</td></tr></tfoot>
          </table>
        )}
      </div>
    </>
  );
}
