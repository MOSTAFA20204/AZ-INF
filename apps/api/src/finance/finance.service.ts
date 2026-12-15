import { Injectable } from '@nestjs/common';
import type { RevenueLine } from '@prisma/client';
import { compareDates, d, type Dec, daysInclusive, type FxTable, profitability, serialize, sum, ZERO } from '@infraops/core';
import { PrismaService } from '../common/prisma.service.js';
import { fromDate, toDate } from '../common/validation.js';
import { monthBounds } from '../costs/costs.service.js';
import { FxService } from '../fx/fx.service.js';

const pct = (v: Dec | null) => (v === null ? null : v.toDecimalPlaces(2).toFixed(2));

/**
 * Revenue recognised in a month, in the line's currency.
 * recurring: the monthly amount, prorated by days for partial months; annual_prepaid: amortised by day over its year;
 * one_time / usage: recognised in the month the period starts.
 */
export function recognisedRevenue(line: Pick<RevenueLine, 'kind' | 'amount' | 'periodStart' | 'periodEnd'>, month: string): { recurring: Dec; oneTime: Dec } {
  const { start, end } = monthBounds(month);
  const ls = fromDate(line.periodStart);
  const le = line.periodEnd ? fromDate(line.periodEnd) : null;
  const amount = d(line.amount.toString());
  if (line.kind === 'one_time' || line.kind === 'usage') {
    return ls.slice(0, 7) === month ? { recurring: line.kind === 'usage' ? amount : ZERO, oneTime: line.kind === 'one_time' ? amount : ZERO } : { recurring: ZERO, oneTime: ZERO };
  }
  const os = compareDates(ls, start) > 0 ? ls : start;
  let oe = end;
  if (le && compareDates(le, oe) < 0) oe = le;
  if (line.kind === 'annual_prepaid') {
    const termEnd = le ?? fromDate(new Date(Date.UTC(line.periodStart.getUTCFullYear() + 1, line.periodStart.getUTCMonth(), line.periodStart.getUTCDate() - 1)));
    if (compareDates(termEnd, oe) < 0) oe = termEnd;
    if (compareDates(oe, os) < 0) return { recurring: ZERO, oneTime: ZERO };
    return { recurring: amount.times(daysInclusive(os, oe)).dividedBy(daysInclusive(ls, termEnd)), oneTime: ZERO };
  }
  if (compareDates(oe, os) < 0) return { recurring: ZERO, oneTime: ZERO };
  return { recurring: amount.times(daysInclusive(os, oe)).dividedBy(daysInclusive(start, end)), oneTime: ZERO };
}

interface ClientRow {
  clientId: string;
  code: string;
  companyName: string;
  revenue: Dec;
  oneTimeRevenue: Dec;
  infrastructure: Dec;
  thirdParty: Dec;
  labor: Dec;
  other: Dec;
  oneTimeCost: Dec;
  actualCost: Dec;
  estimatedCost: Dec;
  clientPaid: Dec;
}

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService, private readonly fx: FxService) {}

  private convert(fx: FxTable, amount: Dec, currency: string, date: string, warnings: string[], what: string): Dec | null {
    try {
      return fx.convert(amount, currency, this.fx.base(), date).amount;
    } catch (e) {
      warnings.push(`${what}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Gross profitability per client for a month, from the latest allocation run. */
  async profitability(month: string, clientScope: string[] | null = null) {
    const { start, end } = monthBounds(month);
    const warnings: string[] = [];
    const fx = await this.fx.table(start, end);
    const clients = await this.prisma.client.findMany({ where: { deletedAt: null, ...(clientScope ? { id: { in: clientScope } } : {}) }, orderBy: { code: 'asc' } });
    const rows = new Map<string, ClientRow>(
      clients.map((c) => [c.id, { clientId: c.id, code: c.code, companyName: c.companyName, revenue: ZERO, oneTimeRevenue: ZERO, infrastructure: ZERO, thirdParty: ZERO, labor: ZERO, other: ZERO, oneTimeCost: ZERO, actualCost: ZERO, estimatedCost: ZERO, clientPaid: ZERO }]),
    );

    const revenue = await this.prisma.revenueLine.findMany({
      where: { clientId: { in: [...rows.keys()] }, periodStart: { lte: toDate(end) }, OR: [{ periodEnd: null }, { periodEnd: { gte: toDate(start) } }, { kind: 'annual_prepaid' }] },
    });
    for (const line of revenue) {
      const row = rows.get(line.clientId)!;
      const r = recognisedRevenue(line, month);
      const rec = this.convert(fx, r.recurring, line.currency, start, warnings, `Revenue ${line.id}`);
      const one = this.convert(fx, r.oneTime, line.currency, start, warnings, `Revenue ${line.id}`);
      if (rec) row.revenue = row.revenue.plus(rec);
      if (one) row.oneTimeRevenue = row.oneTimeRevenue.plus(one);
    }

    const run = await this.prisma.allocationRun.findFirst({ where: { month, finishedAt: { not: null } }, orderBy: { startedAt: 'desc' } });
    let unallocated = ZERO;
    if (!run) warnings.push(`No allocation run for ${month} yet; costs are not attributed to clients`);
    else {
      const allocations = await this.prisma.costAllocation.findMany({
        where: { allocationRunId: run.id },
        select: {
          amountBase: true,
          environmentId: true,
          environment: { select: { project: { select: { clientId: true } } } },
          costEntry: { select: { kind: true, category: true, providerAccount: { select: { paidBy: true } }, resource: { select: { providerAccount: { select: { paidBy: true } } } } } },
        },
      });
      for (const a of allocations) {
        const amount = d(a.amountBase.toString());
        if (!a.environment) {
          unallocated = unallocated.plus(amount);
          continue;
        }
        const row = rows.get(a.environment.project.clientId);
        if (!row) continue;
        const paidBy = a.costEntry.providerAccount?.paidBy ?? a.costEntry.resource?.providerAccount?.paidBy ?? 'azteac';
        if (paidBy === 'client') {
          row.clientPaid = row.clientPaid.plus(amount);
          continue;
        }
        if (a.costEntry.kind === 'actual') row.actualCost = row.actualCost.plus(amount);
        else row.estimatedCost = row.estimatedCost.plus(amount);
        switch (a.costEntry.category) {
          case 'infrastructure': row.infrastructure = row.infrastructure.plus(amount); break;
          case 'third_party': row.thirdParty = row.thirdParty.plus(amount); break;
          case 'labor': row.labor = row.labor.plus(amount); break;
          case 'one_time': row.oneTimeCost = row.oneTimeCost.plus(amount); break;
          default: row.other = row.other.plus(amount);
        }
      }
    }

    const out = [...rows.values()].map((r) => {
      const p = profitability({ revenue: r.revenue, infrastructure: r.infrastructure, thirdParty: r.thirdParty, labor: r.labor, directOther: r.other });
      const cost = p.totalAttributedCost;
      return {
        clientId: r.clientId,
        code: r.code,
        companyName: r.companyName,
        revenue: serialize(r.revenue),
        oneTimeRevenue: serialize(r.oneTimeRevenue),
        cost: {
          infrastructure: serialize(r.infrastructure),
          thirdParty: serialize(r.thirdParty),
          labor: serialize(r.labor),
          other: serialize(r.other),
          oneTime: serialize(r.oneTimeCost),
          total: serialize(cost),
          clientPaid: serialize(r.clientPaid),
        },
        actualShare: pct(cost.isZero() ? null : r.actualCost.dividedBy(r.actualCost.plus(r.estimatedCost)).times(100)),
        grossProfit: serialize(p.grossProfit),
        grossMarginPct: pct(p.grossMarginPct),
      };
    });
    return {
      month,
      currency: this.fx.base(),
      allocationRunId: run?.id ?? null,
      unallocated: serialize(unallocated),
      clients: out.sort((a, b) => d(a.grossProfit).comparedTo(d(b.grossProfit))),
      warnings,
    };
  }

  /** Executive overview KPIs for a month. Every figure says whether it is actual or estimated. */
  async overview(month: string) {
    const { start, end } = monthBounds(month);
    const entries = await this.prisma.costEntry.findMany({
      where: { supersededById: null, kind: { in: ['actual', 'estimated'] }, periodStart: { gte: toDate(start), lte: toDate(end) } },
      select: { amountBase: true, kind: true, resource: { select: { providerAccount: { select: { provider: { select: { slug: true, name: true } }, paidBy: true } } } }, providerAccount: { select: { provider: { select: { slug: true, name: true } }, paidBy: true } } },
    });
    let actual = ZERO;
    let estimated = ZERO;
    const byProvider = new Map<string, { slug: string; name: string; amount: Dec }>();
    for (const e of entries) {
      const acct = e.providerAccount ?? e.resource?.providerAccount ?? null;
      if (acct?.paidBy === 'client') continue;
      const amount = d(e.amountBase.toString());
      if (e.kind === 'actual') actual = actual.plus(amount);
      else estimated = estimated.plus(amount);
      const p = acct?.provider ?? { slug: 'unassigned', name: 'No provider' };
      const cur = byProvider.get(p.slug) ?? { ...p, amount: ZERO };
      cur.amount = cur.amount.plus(amount);
      byProvider.set(p.slug, cur);
    }
    const prof = await this.profitability(month);
    const revenue = sum(prof.clients.map((c) => c.revenue));
    const attributed = sum(prof.clients.map((c) => c.cost.total));
    const totalCost = actual.plus(estimated);
    const gp = revenue.minus(totalCost);
    const in30 = new Date(Date.now() + 30 * 86_400_000);
    const [renewals, openAlerts, servers, activeClients] = await Promise.all([
      this.prisma.infrastructureResource.findMany({
        where: { renewalDate: { gte: toDate(new Date().toISOString().slice(0, 10)), lte: in30 }, status: { not: 'retired' } },
        select: { id: true, name: true, resourceType: true, renewalDate: true },
        orderBy: { renewalDate: 'asc' },
        take: 20,
      }),
      this.prisma.alert.count({ where: { status: 'open' } }),
      this.prisma.infrastructureResource.count({ where: { resourceType: { in: ['vps', 'dedicated_server', 'cloud_instance'] }, status: { not: 'retired' } } }),
      this.prisma.client.count({ where: { deletedAt: null, status: 'active' } }),
    ]);
    return {
      month,
      currency: this.fx.base(),
      cost: { total: serialize(totalCost), actual: serialize(actual), estimated: serialize(estimated), actualSharePct: pct(totalCost.isZero() ? null : actual.dividedBy(totalCost).times(100)) },
      revenue: serialize(revenue),
      grossProfit: serialize(gp),
      grossMarginPct: pct(revenue.isZero() ? null : gp.dividedBy(revenue).times(100)),
      attributedCost: serialize(attributed),
      unallocated: serialize(prof.unallocated),
      allocationRunId: prof.allocationRunId,
      topClientsByCost: [...prof.clients].sort((a, b) => d(b.cost.total).comparedTo(d(a.cost.total))).slice(0, 5).map((c) => ({ clientId: c.clientId, companyName: c.companyName, cost: c.cost.total, grossMarginPct: c.grossMarginPct })),
      lowestMargin: prof.clients.filter((c) => c.grossMarginPct !== null).slice(0, 5).map((c) => ({ clientId: c.clientId, companyName: c.companyName, grossMarginPct: c.grossMarginPct, grossProfit: c.grossProfit })),
      byProvider: [...byProvider.values()].sort((a, b) => b.amount.comparedTo(a.amount)).map((p) => ({ slug: p.slug, name: p.name, amount: serialize(p.amount) })),
      renewals: renewals.map((r) => ({ ...r, renewalDate: r.renewalDate ? fromDate(r.renewalDate) : null })),
      counts: { openAlerts, servers, activeClients },
      warnings: prof.warnings,
    };
  }

  /** Monthly cost trend (live entries) for the last n months ending at `month`. */
  async trend(month: string, months: number) {
    const out: { month: string; actual: string; estimated: string }[] = [];
    let [y, m] = month.split('-').map(Number) as [number, number];
    const list: string[] = [];
    for (let i = 0; i < months; i++) {
      list.unshift(`${y}-${String(m).padStart(2, '0')}`);
      m--;
      if (m === 0) { m = 12; y--; }
    }
    const rows = await this.prisma.costEntry.groupBy({
      by: ['kind', 'periodStart'],
      where: { supersededById: null, kind: { in: ['actual', 'estimated'] }, periodStart: { gte: toDate(`${list[0]}-01`), lte: toDate(monthBounds(month).end) } },
      _sum: { amountBase: true },
    });
    for (const mo of list) {
      const inMonth = rows.filter((r) => fromDate(r.periodStart).startsWith(mo));
      out.push({
        month: mo,
        actual: serialize(sum(inMonth.filter((r) => r.kind === 'actual').map((r) => r._sum.amountBase?.toString() ?? '0'))),
        estimated: serialize(sum(inMonth.filter((r) => r.kind === 'estimated').map((r) => r._sum.amountBase?.toString() ?? '0'))),
      });
    }
    return { currency: this.fx.base(), months: out };
  }
}
