'use client';

import Link from 'next/link';
import { useState } from 'react';
import { can, useMe } from '@/components/shell';
import { TrendChart } from '@/components/trend-chart';
import { Kpi, MonthPicker, Status } from '@/components/ui';
import { useApi } from '@/lib/api';
import { currentMonth, date, money, pct } from '@/lib/format';

interface Overview {
  month: string;
  currency: string;
  cost: { total: string; actual: string; estimated: string; actualSharePct: string | null };
  revenue: string;
  grossProfit: string;
  grossMarginPct: string | null;
  unallocated: string;
  allocationRunId: string | null;
  topClientsByCost: { clientId: string; companyName: string; cost: string; grossMarginPct: string | null }[];
  lowestMargin: { clientId: string; companyName: string; grossMarginPct: string | null; grossProfit: string }[];
  byProvider: { slug: string; name: string; amount: string }[];
  renewals: { id: string; name: string; resourceType: string; renewalDate: string | null }[];
  counts: { openAlerts: number; servers: number; activeClients: number };
  warnings: string[];
}

export default function OverviewPage() {
  const me = useMe();
  const [month, setMonth] = useState(currentMonth());
  const allowed = can(me, 'costs:read');
  const { data, error, loading } = useApi<Overview>(allowed ? `/finance/overview?month=${month}` : null);
  const trend = useApi<{ currency: string; months: { month: string; actual: string; estimated: string }[] }>(allowed ? `/finance/trend?month=${month}&months=12` : null);
  if (!allowed) return <p>Go to <Link href="/clients">your clients</Link>.</p>;
  const c = data?.currency ?? 'USD';
  const maxProvider = Math.max(...(data?.byProvider.map((p) => Number(p.amount)) ?? [0]), 1);

  return (
    <>
      <h1>Executive overview</h1>
      <p className="sub">Costs are shown in {c}. Estimated figures come from the price book until an invoice or provider bill replaces them.</p>
      <div className="toolbar"><MonthPicker value={month} onChange={setMonth} /></div>
      <Status error={error} loading={loading && !data} />
      {data && (
        <>
          <div className="grid kpis">
            <Kpi label="Infrastructure cost" value={money(data.cost.total, c)} note={<>{money(data.cost.actual, c)} actual · {money(data.cost.estimated, c)} estimated</>} />
            <Kpi label="Share backed by actual bills" value={pct(data.cost.actualSharePct)} note="The rest is estimated" />
            <Kpi label="Revenue (recognised)" value={money(data.revenue, c)} />
            <Kpi label="Gross profit" value={money(data.grossProfit, c)} note={`Gross margin ${pct(data.grossMarginPct)}`} />
            <Kpi label="Unallocated / overhead" value={money(data.unallocated, c)} note={data.allocationRunId ? 'From the latest allocation run' : 'No allocation run yet'} />
            <Kpi label="Open alerts" value={data.counts.openAlerts} note={`${data.counts.servers} servers · ${data.counts.activeClients} active clients`} />
          </div>
          {data.warnings.map((w) => <div key={w} className="error">{w}</div>)}
          <div className="grid cols-2">
            <div className="card">
              <h2>Monthly cost, last 12 months</h2>
              {trend.data ? <TrendChart points={trend.data.months} currency={trend.data.currency} /> : <Status error={trend.error} loading />}
            </div>
            <div className="card">
              <h2>Cost by provider</h2>
              {data.byProvider.length === 0 ? <div className="empty">No costs recorded for {month}.</div> : (
                <table>
                  <tbody>
                    {data.byProvider.map((p) => (
                      <tr key={p.slug}>
                        <td style={{ width: '35%' }}>{p.name}</td>
                        <td><div style={{ height: 8, width: `${(Number(p.amount) / maxProvider) * 100}%`, background: 'var(--series-actual)', borderRadius: '0 4px 4px 0' }} /></td>
                        <td className="num">{money(p.amount, c)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="card">
              <h2>Top clients by attributed cost</h2>
              {data.topClientsByCost.length === 0 ? <div className="empty">No clients yet.</div> : (
                <table>
                  <thead><tr><th>Client</th><th className="num">Cost</th><th className="num">Gross margin</th></tr></thead>
                  <tbody>{data.topClientsByCost.map((t) => <tr key={t.clientId}><td><Link href={`/clients/${t.clientId}`}>{t.companyName}</Link></td><td className="num">{money(t.cost, c)}</td><td className="num">{pct(t.grossMarginPct)}</td></tr>)}</tbody>
                </table>
              )}
            </div>
            <div className="card">
              <h2>Renewals in the next 30 days</h2>
              {data.renewals.length === 0 ? <div className="empty">Nothing renews in the next 30 days.</div> : (
                <table>
                  <tbody>{data.renewals.map((r) => <tr key={r.id}><td><Link href={`/infrastructure/${r.id}`}>{r.name}</Link></td><td className="muted">{r.resourceType}</td><td className="num">{date(r.renewalDate)}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
