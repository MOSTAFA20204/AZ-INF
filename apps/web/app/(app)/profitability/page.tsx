'use client';

import Link from 'next/link';
import { useState } from 'react';
import { MonthPicker, PageHeader, Pill, Status } from '@/components/ui';
import { useApi } from '@/lib/api';
import { currentMonth, money, pct } from '@/lib/format';

interface Row { clientId: string; code: string; companyName: string; revenue: string; oneTimeRevenue: string; cost: { infrastructure: string; thirdParty: string; labor: string; other: string; total: string; clientPaid: string }; actualShare: string | null; grossProfit: string; grossMarginPct: string | null }
interface Result { month: string; currency: string; allocationRunId: string | null; unallocated: string; clients: Row[]; warnings: string[] }

export default function ProfitabilityPage() {
  const [month, setMonth] = useState(currentMonth());
  const { data, error, loading } = useApi<Result>(`/finance/profitability?month=${month}`);
  const c = data?.currency ?? 'USD';
  return (
    <>
      <PageHeader title="Profitability" sub="Gross profit = recognised revenue − attributed cost (not net profit). Infrastructure a client pays directly is shown but excluded." />
      <div className="toolbar">
        <MonthPicker value={month} onChange={setMonth} />
        <span className="grow" />
        <a href={`/api/v1/reports/profitability.csv?month=${month}`}><button className="ghost" type="button">Download CSV</button></a>
      </div>
      <Status error={error} loading={loading && !data} />
      {data?.warnings.map((w) => <div key={w} className="note-warn">{w}</div>)}
      {data && (
        <div className="card">
          <table>
            <thead><tr><th>Client</th><th className="num">Revenue</th><th className="num">Infra</th><th className="num">Third-party</th><th className="num">Labor</th><th className="num">Total cost</th><th className="num">Gross profit</th><th className="num">Margin</th><th className="num">Backed by bills</th><th className="num">Client-paid</th></tr></thead>
            <tbody>
              {data.clients.map((r) => (
                <tr key={r.clientId}>
                  <td className="id"><Link href={`/clients/${r.clientId}`}>{r.companyName}</Link></td>
                  <td className="num">{money(r.revenue, c)}</td>
                  <td className="num">{money(r.cost.infrastructure, c)}</td>
                  <td className="num">{money(r.cost.thirdParty, c)}</td>
                  <td className="num">{money(r.cost.labor, c)}</td>
                  <td className="num">{money(r.cost.total, c)}</td>
                  <td className="num" style={{ color: Number(r.grossProfit) < 0 ? 'var(--critical)' : undefined }}>{money(r.grossProfit, c)}</td>
                  <td className="num">{r.grossMarginPct === null ? <span className="muted" title="No revenue this month">n/a</span> : <Pill tone={Number(r.grossMarginPct) < 0 ? 'critical' : Number(r.grossMarginPct) < 30 ? 'warning' : 'good'} icon={Number(r.grossMarginPct) < 30 ? 'warn' : 'check'}>{pct(r.grossMarginPct)}</Pill>}</td>
                  <td className="num">{pct(r.actualShare)}</td>
                  <td className="num muted">{money(r.cost.clientPaid, c)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5}>AZTEAC overhead (unallocated)</td><td className="num">{money(data.unallocated, c)}</td><td colSpan={4} /></tr></tfoot>
          </table>
        </div>
      )}
    </>
  );
}
