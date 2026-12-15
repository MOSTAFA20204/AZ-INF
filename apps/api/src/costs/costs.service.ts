import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { type CostCategory, type CostKind, Prisma } from '@prisma/client';
import { accrueResource, addDays, allocate, compareActualToEstimate, compareDates, d, daysInclusive, type IsoDate, monthEnd, serialize, sum, toStorage } from '@infraops/core';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { fromDate, toDate } from '../common/validation.js';
import { FxService } from '../fx/fx.service.js';
import { toPriceVersions } from '../resources/pricing.js';

export interface CostInput {
  resourceId?: string | null;
  environmentId?: string | null;
  providerAccountId?: string | null;
  category: CostCategory;
  kind: Extract<CostKind, 'actual' | 'estimated'>;
  source: 'manual' | 'invoice_import';
  periodStart: IsoDate;
  periodEnd: IsoDate;
  amount: string;
  currency: string;
  description?: string | null;
  invoiceRef?: string | null;
  invoiceDate?: IsoDate | null;
  quantity?: string | null;
  unit?: string | null;
  idempotencyKey: string;
}

export function monthBounds(month: string): { start: IsoDate; end: IsoDate } {
  const start = `${month}-01`;
  return { start, end: monthEnd(start) };
}

/** Splits [start, end] into calendar-month pieces with day counts. */
export function monthPieces(start: IsoDate, end: IsoDate): { start: IsoDate; end: IsoDate; days: number }[] {
  const out: { start: IsoDate; end: IsoDate; days: number }[] = [];
  let cursor = start;
  while (compareDates(cursor, end) <= 0) {
    const last = compareDates(monthEnd(cursor), end) <= 0 ? monthEnd(cursor) : end;
    out.push({ start: cursor, end: last, days: daysInclusive(cursor, last) });
    cursor = addDays(last, 1);
  }
  return out;
}

@Injectable()
export class CostsService {
  private readonly logger = new Logger('Costs');
  constructor(private readonly prisma: PrismaService, private readonly fx: FxService, private readonly audit: AuditService) {}

  async isClosed(month: string): Promise<boolean> {
    const p = await this.prisma.billingPeriod.findUnique({ where: { month } });
    return Boolean(p?.closedAt);
  }

  /**
   * Writes estimated cost entries for every priced resource in the month from the price book.
   * Idempotent: rerunning updates the same entries; entries made stale by a price edit are removed (open months only).
   */
  async accrueMonth(month: string, actor: AuditActor) {
    if (await this.isClosed(month)) throw conflict(`${month} is closed`);
    const { start, end } = monthBounds(month);
    const base = this.fx.base();
    const fx = await this.fx.table(start, end);
    const resources = await this.prisma.infrastructureResource.findMany({
      where: { activeFrom: { lte: toDate(end) }, OR: [{ activeTo: null }, { activeTo: { gte: toDate(start) } }], pricingPlans: { some: {} } },
      include: { pricingPlans: { include: { history: true } } },
    });
    const warnings: unknown[] = [];
    let written = 0;
    for (const r of resources) {
      const result = accrueResource(
        { id: r.id, activeFrom: fromDate(r.activeFrom), activeTo: r.activeTo ? fromDate(r.activeTo) : null, prices: toPriceVersions(r.pricingPlans) },
        start,
        end,
      );
      warnings.push(...result.warnings);
      const actuals = await this.prisma.costEntry.findMany({
        where: { resourceId: r.id, kind: 'actual', supersededById: null, periodStart: { lte: toDate(end) }, periodEnd: { gte: toDate(start) } },
      });
      const keys: string[] = [];
      for (const seg of result.segments) {
        // An actual charge already covers this period: the estimate is not needed.
        if (actuals.some((a) => compareDates(fromDate(a.periodStart), seg.periodStart) <= 0 && compareDates(fromDate(a.periodEnd), seg.periodEnd) >= 0)) continue;
        let conv;
        try {
          conv = fx.convert(seg.amount, seg.currency, base, seg.periodStart);
        } catch (e) {
          warnings.push({ resourceId: r.id, code: 'NO_FX_RATE', message: (e as Error).message });
          continue;
        }
        keys.push(seg.idempotencyKey);
        const data = {
          resourceId: r.id,
          providerAccountId: r.providerAccountId,
          category: 'infrastructure' as const,
          kind: 'estimated' as const,
          source: 'derived' as const,
          confidence: conv.rate.fallback ? '0.80' : '0.90',
          description: `Price book estimate (${seg.periodStart} to ${seg.periodEnd})`,
          periodStart: toDate(seg.periodStart),
          periodEnd: toDate(seg.periodEnd),
          amount: serialize(seg.amount),
          currency: seg.currency,
          fxRate: conv.rate.rate.toDecimalPlaces(10).toString(),
          fxFallback: conv.rate.fallback,
          amountBase: serialize(conv.amount),
          pricingHistoryId: seg.priceVersionId,
          idempotencyKey: seg.idempotencyKey,
        };
        await this.prisma.costEntry.upsert({ where: { idempotencyKey: seg.idempotencyKey }, create: data, update: data });
        written++;
      }
      const stale = await this.prisma.costEntry.findMany({
        where: { resourceId: r.id, source: 'derived', kind: 'estimated', supersededById: null, periodStart: { gte: toDate(start), lte: toDate(end) }, idempotencyKey: { notIn: keys } },
        select: { id: true },
      });
      if (stale.length) {
        const ids = stale.map((s) => s.id);
        await this.prisma.$transaction([this.prisma.costAllocation.deleteMany({ where: { costEntryId: { in: ids } } }), this.prisma.costEntry.deleteMany({ where: { id: { in: ids } } })]);
      }
    }
    await this.audit.record(actor, 'costs.accrue', 'billing_period', month, null, { written, warnings: warnings.length });
    return { month, resources: resources.length, entries: written, warnings };
  }

  /**
   * Records a manual or imported cost. Multi-month periods are split per month (exactly, by days).
   * An actual for a resource supersedes that resource's estimates in the same months and checks the variance.
   */
  async record(input: CostInput, actor: AuditActor) {
    if (compareDates(input.periodEnd, input.periodStart) < 0) throw badRequest('periodEnd is before periodStart');
    if (!input.resourceId && !input.environmentId && !input.providerAccountId) throw badRequest('Link the cost to a resource, an environment or a provider account');
    if (input.resourceId && !(await this.prisma.infrastructureResource.findUnique({ where: { id: input.resourceId } }))) throw notFound('Resource');
    if (input.environmentId && !(await this.prisma.environment.findUnique({ where: { id: input.environmentId } }))) throw notFound('Environment');

    const existing = await this.prisma.costEntry.findFirst({ where: { idempotencyKey: { startsWith: `${input.idempotencyKey}#` } } });
    if (existing) return { duplicate: true, entries: await this.prisma.costEntry.findMany({ where: { idempotencyKey: { startsWith: `${input.idempotencyKey}#` } } }), discrepancies: [] };

    const pieces = monthPieces(input.periodStart, input.periodEnd);
    for (const p of pieces) if (await this.isClosed(p.start.slice(0, 7))) throw conflict(`${p.start.slice(0, 7)} is closed; record an adjustment instead`);

    const split = pieces.length === 1
      ? [d(input.amount)]
      : (() => {
          const r = allocate(input.amount, { method: 'cpu', shares: pieces.map((p, i) => ({ environmentId: String(i).padStart(4, '0'), usage: { cpu: p.days } })) });
          return pieces.map((_p, i) => r.lines.find((l) => l.environmentId === String(i).padStart(4, '0'))!.amount);
        })();

    const base = this.fx.base();
    const fx = await this.fx.table(input.periodStart, input.invoiceDate ?? input.periodEnd);
    const discrepancies: unknown[] = [];
    const entries = await this.prisma.$transaction(async (tx) => {
      const created = [];
      for (const [i, p] of pieces.entries()) {
        const amount = split[i]!;
        const rateDate = input.kind === 'actual' ? (input.invoiceDate ?? input.periodEnd) : p.start;
        const conv = fx.convert(amount, input.currency, base, rateDate);
        const entry = await tx.costEntry.create({
          data: {
            resourceId: input.resourceId ?? null,
            environmentId: input.environmentId ?? null,
            providerAccountId: input.providerAccountId ?? null,
            category: input.category,
            kind: input.kind,
            source: input.source,
            confidence: input.kind === 'actual' ? '1.00' : '0.70',
            description: input.description ?? null,
            invoiceRef: input.invoiceRef ?? null,
            periodStart: toDate(p.start),
            periodEnd: toDate(p.end),
            quantity: input.quantity ?? null,
            unit: input.unit ?? null,
            amount: serialize(amount),
            currency: input.currency,
            fxRate: conv.rate.rate.toDecimalPlaces(10).toString(),
            fxFallback: conv.rate.fallback,
            amountBase: serialize(conv.amount),
            idempotencyKey: `${input.idempotencyKey}#${i}`,
            createdBy: actor.userId,
          },
        });
        created.push(entry);
        if (input.kind === 'actual' && input.resourceId) {
          const estimates = await tx.costEntry.findMany({
            where: { resourceId: input.resourceId, kind: 'estimated', supersededById: null, periodStart: { gte: toDate(p.start) }, periodEnd: { lte: toDate(p.end) } },
          });
          if (estimates.length) {
            await tx.costEntry.updateMany({ where: { id: { in: estimates.map((e) => e.id) } }, data: { supersededById: entry.id } });
            const estimated = sum(estimates.map((e) => e.amountBase.toString()));
            const v = compareActualToEstimate(conv.amount, estimated);
            if (v.isDiscrepancy) {
              const detail = `Actual ${toStorage(conv.amount).toFixed(2)} vs estimate ${estimated.toFixed(2)} ${base} for ${p.start} to ${p.end}`;
              discrepancies.push({ entryId: entry.id, variance: serialize(v.variance), detail });
              await tx.alert.upsert({
                where: { dedupKey: `discrepancy:${entry.id}` },
                create: { kind: 'discrepancy', severity: 'warning', title: 'Billing differs from estimate', detail, entity: 'cost_entry', entityId: entry.id, dedupKey: `discrepancy:${entry.id}` },
                update: {},
              });
            }
          }
        }
      }
      return created;
    });
    await this.audit.record(actor, 'cost.create', 'cost_entry', entries[0]?.id ?? null, null, { input, entries: entries.map((e) => e.id) });
    return { duplicate: false, entries, discrepancies };
  }

  /** Imports invoice lines from CSV. Rows that match no resource are returned for review instead of guessed. */
  async importCsv(rows: Record<string, string>[], defaults: { providerAccountId?: string | null; currency?: string }, actor: AuditActor) {
    const results: { row: number; status: 'created' | 'duplicate' | 'unmatched' | 'error'; message?: string; entryIds?: string[] }[] = [];
    for (const [i, row] of rows.entries()) {
      const line = i + 2;
      try {
        const ref = row.resource ?? row.resource_id ?? row.external_id ?? row.server_id ?? '';
        let resourceId: string | null = null;
        if (ref) {
          const r = await this.prisma.infrastructureResource.findFirst({
            where: {
              OR: [
                ...(/^[0-9a-f-]{36}$/i.test(ref) ? [{ id: ref }] : []),
                { externalId: ref, ...(defaults.providerAccountId ? { providerAccountId: defaults.providerAccountId } : {}) },
                { name: ref },
              ],
            },
          });
          resourceId = r?.id ?? null;
        }
        if (!resourceId && !defaults.providerAccountId) {
          results.push({ row: line, status: 'unmatched', message: `No resource matches "${ref}"` });
          continue;
        }
        const amount = (row.amount ?? '').replace(/,/g, '');
        if (!/^-?\d+(\.\d+)?$/.test(amount)) throw badRequest(`Invalid amount "${row.amount}"`);
        const cur = (row.currency || defaults.currency || '').toUpperCase();
        if (!/^[A-Z]{3}$/.test(cur)) throw badRequest('Missing currency');
        const periodStart = row.period_start ?? '';
        const periodEnd = row.period_end || periodStart;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) throw badRequest('Dates must be YYYY-MM-DD');
        const category = (row.category || 'infrastructure') as CostCategory;
        const key = createHash('sha256').update(JSON.stringify([defaults.providerAccountId ?? '', row.invoice_ref ?? '', ref, periodStart, periodEnd, amount, cur, row.description ?? ''])).digest('hex');
        const res = await this.record(
          {
            resourceId,
            providerAccountId: defaults.providerAccountId ?? null,
            category,
            kind: 'actual',
            source: 'invoice_import',
            periodStart,
            periodEnd,
            amount,
            currency: cur,
            description: row.description || null,
            invoiceRef: row.invoice_ref || null,
            invoiceDate: row.invoice_date || null,
            idempotencyKey: `import:${key}`,
          },
          actor,
        );
        results.push({ row: line, status: res.duplicate ? 'duplicate' : 'created', entryIds: res.entries.map((e) => e.id) });
      } catch (e) {
        results.push({ row: line, status: 'error', message: e instanceof Error ? e.message : 'Unknown error' });
      }
    }
    return {
      created: results.filter((r) => r.status === 'created').length,
      duplicates: results.filter((r) => r.status === 'duplicate').length,
      unmatched: results.filter((r) => r.status === 'unmatched').length,
      errors: results.filter((r) => r.status === 'error').length,
      results,
    };
  }

  async closePeriod(month: string, actor: AuditActor) {
    if (await this.isClosed(month)) throw conflict(`${month} is already closed`);
    const { start, end } = monthBounds(month);
    const lastChange = await this.prisma.costEntry.aggregate({ _max: { createdAt: true }, where: { periodStart: { gte: toDate(start), lte: toDate(end) } } });
    const lastRun = await this.prisma.allocationRun.findFirst({ where: { month, finishedAt: { not: null } }, orderBy: { startedAt: 'desc' } });
    if (lastChange._max.createdAt && (!lastRun || lastRun.startedAt < lastChange._max.createdAt)) {
      throw conflict('Costs changed after the last allocation run; run allocation before closing');
    }
    const p = await this.prisma.billingPeriod.upsert({ where: { month }, create: { month, closedAt: new Date(), closedBy: actor.userId }, update: { closedAt: new Date(), closedBy: actor.userId } });
    await this.audit.record(actor, 'period.close', 'billing_period', month, null, p);
    return p;
  }

  list(where: Prisma.CostEntryWhereInput, take: number, cursor?: string) {
    return this.prisma.costEntry.findMany({
      where,
      include: { resource: { select: { id: true, name: true, resourceType: true } }, providerAccount: { select: { id: true, label: true } } },
      orderBy: [{ periodStart: 'desc' }, { id: 'asc' }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
  }
}
