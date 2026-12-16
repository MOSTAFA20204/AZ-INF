import { Injectable } from '@nestjs/common';
import { type AllocationRule, type AllocationRuleShare, type InfrastructureResource, Prisma, type ResourceUsageSnapshot } from '@prisma/client';
import {
  addDays, allocate, AllocationError, type AllocationRuleInput, compareDates, d, type Dec, type IsoDate, MoneyDecimal, serialize, sum,
  type UsageMetric, USAGE_METRICS, ZERO,
} from '@infraops/core';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { toJson } from '../common/serialize.js';
import { fromDate, toDate } from '../common/validation.js';
import { CostsService, monthBounds } from '../costs/costs.service.js';

export interface RuleInput {
  method: AllocationRuleInput['method'];
  idlePolicy: 'spread' | 'overhead';
  weights?: Record<string, string> | null;
  effectiveFrom: IsoDate;
  shares: { environmentId: string; percent?: string | null; fixedAmount?: string | null }[];
}

type RuleWithShares = AllocationRule & { shares: AllocationRuleShare[] };

/** Measured usage wins over manual estimates when both exist for the same environment and metric. */
const SOURCE_PRIORITY: Record<string, number> = { provider_api: 3, agent: 2, invoice_import: 1, manual: 0, derived: 0 };

const CAPACITY_FIELD: Record<UsageMetric, keyof InfrastructureResource> = {
  cpu: 'capacityCpu',
  ram: 'capacityRamMb',
  storage: 'capacityDiskGb',
  bandwidth: 'capacityBwGb',
};

export function buildRuleInput(rule: RuleWithShares, resource: InfrastructureResource, usage: ResourceUsageSnapshot[], manualScale: Dec): AllocationRuleInput {
  const best = new Map<string, ResourceUsageSnapshot>();
  for (const u of usage) {
    const k = `${u.environmentId}/${u.metric}`;
    const cur = best.get(k);
    if (!cur || (SOURCE_PRIORITY[u.source] ?? 0) > (SOURCE_PRIORITY[cur.source] ?? 0)) best.set(k, u);
  }
  const capacity: Partial<Record<UsageMetric, string>> = {};
  for (const m of USAGE_METRICS) {
    const v = resource[CAPACITY_FIELD[m]];
    if (v !== null && v !== undefined) capacity[m] = String(v);
  }
  return {
    method: rule.method,
    idlePolicy: rule.idlePolicy,
    capacity,
    ...(rule.weights ? { weights: rule.weights as Record<string, string> } : {}),
    shares: rule.shares.map((s) => ({
      environmentId: s.environmentId,
      ...(s.percent !== null ? { percent: s.percent.toString() } : {}),
      ...(s.fixedAmount !== null ? { fixedAmount: d(s.fixedAmount.toString()).times(manualScale) } : {}),
      usage: Object.fromEntries(USAGE_METRICS.map((m) => [m, best.get(`${s.environmentId}/${m}`)?.value.toString() ?? '0'])),
    })),
  };
}

interface Line {
  environmentId: string | null;
  ruleId: string | null;
  amount: Dec;
  basis: Record<string, unknown>[];
}

@Injectable()
export class AllocationService {
  constructor(private readonly prisma: PrismaService, private readonly costs: CostsService, private readonly audit: AuditService) {}

  listRules(resourceId: string) {
    return this.prisma.allocationRule.findMany({ where: { resourceId }, include: { shares: { include: { environment: { include: { project: { select: { id: true, name: true, clientId: true } } } } } } }, orderBy: { version: 'desc' } });
  }

  /**
   * Adds a new rule version. The previous open rule is closed the day before, so history is never rewritten and
   * past allocation runs stay explainable.
   */
  async createRule(resourceId: string, input: RuleInput, actor: AuditActor) {
    const resource = await this.prisma.infrastructureResource.findUnique({ where: { id: resourceId } });
    if (!resource) throw notFound('Resource');
    if (await this.costs.isClosed(input.effectiveFrom.slice(0, 7))) throw conflict(`${input.effectiveFrom.slice(0, 7)} is closed; rules can start in an open month only`);
    if (input.shares.length === 0) throw badRequest('Add at least one environment');
    const envs = await this.prisma.environment.findMany({ where: { id: { in: input.shares.map((s) => s.environmentId) } } });
    if (envs.length !== new Set(input.shares.map((s) => s.environmentId)).size) throw notFound('Environment');
    if (input.method === 'fixed_percent' && input.shares.some((s) => s.percent == null)) throw badRequest('fixed_percent needs a percent for every environment');
    if (input.method === 'manual' && input.shares.some((s) => s.fixedAmount == null)) throw badRequest('manual needs a fixedAmount for every environment');
    if (input.method === 'weighted' && !input.weights) throw badRequest('weighted needs weights, e.g. {"ram":"0.5","equal":"0.5"}');
    if (input.idlePolicy === 'overhead' && ['cpu', 'ram', 'storage', 'bandwidth'].includes(input.method)) {
      const field = CAPACITY_FIELD[input.method as UsageMetric];
      if (resource[field] === null) throw badRequest(`idlePolicy overhead needs the resource's ${String(field)} capacity`);
    }
    // Validate shapes with a dry run (usage-based methods are validated at run time when usage exists).
    try {
      allocate('100', {
        method: input.method,
        idlePolicy: 'spread',
        ...(input.weights ? { weights: input.weights } : {}),
        shares: input.shares.map((s) => ({ environmentId: s.environmentId, ...(s.percent != null ? { percent: s.percent } : {}), ...(s.fixedAmount != null ? { fixedAmount: '0' } : {}), usage: { cpu: 1, ram: 1, storage: 1, bandwidth: 1 } })),
      });
    } catch (e) {
      if (e instanceof AllocationError) throw badRequest(e.message, 'invalid_rule');
      throw e;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const open = await tx.allocationRule.findFirst({ where: { resourceId, effectiveTo: null } });
      if (open) {
        if (compareDates(input.effectiveFrom, fromDate(open.effectiveFrom)) <= 0) throw conflict(`The new rule must start after the current rule (from ${fromDate(open.effectiveFrom)})`);
        await tx.allocationRule.update({ where: { id: open.id }, data: { effectiveTo: toDate(addDays(input.effectiveFrom, -1)) } });
      }
      const last = await tx.allocationRule.aggregate({ where: { resourceId }, _max: { version: true } });
      const rule = await tx.allocationRule.create({
        data: {
          resourceId,
          method: input.method,
          idlePolicy: input.idlePolicy,
          weights: input.weights ? (input.weights as Prisma.InputJsonValue) : Prisma.JsonNull,
          effectiveFrom: toDate(input.effectiveFrom),
          version: (last._max.version ?? 0) + 1,
          createdBy: actor.userId,
          shares: { create: input.shares.map((s) => ({ environmentId: s.environmentId, percent: s.percent ?? null, fixedAmount: s.fixedAmount ?? null })) },
        },
        include: { shares: true },
      });
      if (!resource.isShared && input.shares.length > 1) await tx.infrastructureResource.update({ where: { id: resourceId }, data: { isShared: true } });
      await this.audit.record(actor, 'allocation_rule.create', 'allocation_rule', rule.id, open, rule, tx);
      return rule;
    });
    return created;
  }

  async putUsage(resourceId: string, month: string, metric: UsageMetric, values: { environmentId: string; value: string }[], actor: AuditActor) {
    if (!(await this.prisma.infrastructureResource.findUnique({ where: { id: resourceId } }))) throw notFound('Resource');
    if (await this.costs.isClosed(month)) throw conflict(`${month} is closed`);
    await this.prisma.$transaction(
      values.map((v) =>
        this.prisma.resourceUsageSnapshot.upsert({
          where: { resourceId_environmentId_month_metric_source: { resourceId, environmentId: v.environmentId, month, metric, source: 'manual' } },
          create: { resourceId, environmentId: v.environmentId, month, metric, value: v.value, source: 'manual' },
          update: { value: v.value },
        }),
      ),
    );
    await this.audit.record(actor, 'usage.put', 'resource', resourceId, null, { month, metric, values });
    return this.prisma.resourceUsageSnapshot.findMany({ where: { resourceId, month }, orderBy: [{ metric: 'asc' }, { environmentId: 'asc' }] });
  }

  /**
   * Allocates every live cost entry of the month. Entries linked to an environment go there in full; resource
   * entries are split by the rule versions in force on each day; anything without a rule goes to the unallocated
   * bucket. All lines are written in one transaction and the database re-checks that each entry reconciles exactly.
   */
  async run(month: string, actor: AuditActor) {
    if (await this.costs.isClosed(month)) throw conflict(`${month} is closed`);
    const { start, end } = monthBounds(month);
    const entries = await this.prisma.costEntry.findMany({
      where: { supersededById: null, kind: { in: ['actual', 'estimated'] }, periodStart: { gte: toDate(start), lte: toDate(end) } },
      orderBy: { id: 'asc' },
    });
    const resourceIds = [...new Set(entries.map((e) => e.resourceId).filter((x): x is string => x !== null))];
    const [resources, rules, usage] = await Promise.all([
      this.prisma.infrastructureResource.findMany({ where: { id: { in: resourceIds } } }),
      this.prisma.allocationRule.findMany({
        where: { resourceId: { in: resourceIds }, effectiveFrom: { lte: toDate(end) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDate(start) } }] },
        include: { shares: true },
        orderBy: { effectiveFrom: 'asc' },
      }),
      this.prisma.resourceUsageSnapshot.findMany({ where: { resourceId: { in: resourceIds }, month } }),
    ]);
    const resourceById = new Map(resources.map((r) => [r.id, r]));
    const warnings: { costEntryId: string; message: string }[] = [];
    const plan: { entryId: string; total: Dec; lines: Line[] }[] = [];

    for (const e of entries) {
      const total = d(e.amountBase.toString());
      if (e.environmentId) {
        plan.push({ entryId: e.id, total, lines: [{ environmentId: e.environmentId, ruleId: null, amount: total, basis: [{ method: 'direct' }] }] });
        continue;
      }
      const resource = e.resourceId ? resourceById.get(e.resourceId) : undefined;
      const resRules = resource ? rules.filter((r) => r.resourceId === resource.id) : [];
      if (!resource || resRules.length === 0) {
        plan.push({ entryId: e.id, total, lines: [{ environmentId: null, ruleId: null, amount: total, basis: [{ method: 'unallocated', reason: resource ? 'no_rule' : 'no_resource' }] }] });
        continue;
      }
      // Split the entry's period by rule version, by days (exactly), then allocate each piece by its rule.
      const pStart = fromDate(e.periodStart);
      const pEnd = fromDate(e.periodEnd);
      const segments: { rule: RuleWithShares | null; days: number }[] = [];
      let cursor = pStart;
      while (compareDates(cursor, pEnd) <= 0) {
        const rule = resRules.find((r) => compareDates(fromDate(r.effectiveFrom), cursor) <= 0 && (!r.effectiveTo || compareDates(fromDate(r.effectiveTo), cursor) >= 0)) ?? null;
        let segEnd = pEnd;
        if (rule?.effectiveTo && compareDates(fromDate(rule.effectiveTo), segEnd) < 0) segEnd = fromDate(rule.effectiveTo);
        if (!rule) {
          const next = resRules.find((r) => compareDates(fromDate(r.effectiveFrom), cursor) > 0);
          if (next && compareDates(addDays(fromDate(next.effectiveFrom), -1), segEnd) < 0) segEnd = addDays(fromDate(next.effectiveFrom), -1);
        }
        const days = Math.round((Date.parse(`${segEnd}T00:00:00Z`) - Date.parse(`${cursor}T00:00:00Z`)) / 86_400_000) + 1;
        segments.push({ rule, days });
        cursor = addDays(segEnd, 1);
      }
      const pieceAmounts =
        segments.length === 1
          ? [total]
          : (() => {
              const r = allocate(total, { method: 'cpu', shares: segments.map((s, i) => ({ environmentId: String(i).padStart(4, '0'), usage: { cpu: s.days } })) });
              return segments.map((_s, i) => r.lines.find((l) => l.environmentId === String(i).padStart(4, '0'))!.amount);
            })();
      const lines = new Map<string, Line>();
      const add = (env: string | null, ruleId: string | null, amount: Dec, basis: Record<string, unknown>) => {
        const k = `${env ?? '-'}/${ruleId ?? '-'}`;
        const cur = lines.get(k);
        if (cur) {
          cur.amount = cur.amount.plus(amount);
          cur.basis.push(basis);
        } else lines.set(k, { environmentId: env, ruleId, amount, basis: [basis] });
      };
      for (const [i, seg] of segments.entries()) {
        const amount = pieceAmounts[i]!;
        if (!seg.rule) {
          add(null, null, amount, { method: 'unallocated', reason: 'no_rule_for_days', days: seg.days });
          continue;
        }
        try {
          // Manual fixed amounts are monthly base-currency figures; scale them to the share of the month covered.
          const scale = d(seg.days).dividedBy(daysOfMonth(month));
          const input = buildRuleInput(seg.rule, resource, usage.filter((u) => u.resourceId === resource.id), scale);
          const result = allocate(amount, input);
          for (const w of result.warnings) warnings.push({ costEntryId: e.id, message: w });
          for (const l of result.lines) add(l.environmentId, seg.rule.id, l.amount, { ...result.basis, ruleVersion: seg.rule.version, days: seg.days, share: l.share.toDecimalPlaces(12).toString() });
        } catch (err) {
          if (!(err instanceof AllocationError)) throw err;
          warnings.push({ costEntryId: e.id, message: err.message });
          add(null, seg.rule.id, amount, { method: 'unallocated', reason: 'rule_error', error: err.message, days: seg.days });
        }
      }
      plan.push({ entryId: e.id, total, lines: [...lines.values()] });
    }

    const run = await this.prisma.$transaction(
      async (tx) => {
        const r = await tx.allocationRun.create({ data: { month, triggeredBy: actor.userId, warnings: toJson(warnings) as Prisma.InputJsonValue } });
        const rows: Prisma.CostAllocationCreateManyInput[] = [];
        for (const p of plan) {
          if (!sum(p.lines.map((l) => l.amount)).equals(p.total)) throw new Error(`Allocation for ${p.entryId} does not reconcile`);
          for (const l of p.lines) {
            rows.push({
              allocationRunId: r.id,
              costEntryId: p.entryId,
              environmentId: l.environmentId,
              ruleId: l.ruleId,
              share: p.total.isZero() ? '0' : l.amount.dividedBy(p.total).toDecimalPlaces(12, MoneyDecimal.ROUND_HALF_EVEN).toString(),
              amountBase: serialize(l.amount),
              basis: toJson(l.basis.length === 1 ? l.basis[0] : { segments: l.basis }) as Prisma.InputJsonValue,
            });
          }
        }
        for (let i = 0; i < rows.length; i += 1000) await tx.costAllocation.createMany({ data: rows.slice(i, i + 1000) });
        const done = await tx.allocationRun.update({ where: { id: r.id }, data: { finishedAt: new Date() } });
        await this.audit.record(actor, 'allocation.run', 'allocation_run', r.id, null, { month, entries: plan.length, lines: rows.length, warnings: warnings.length }, tx);
        return done;
      },
      { timeout: 60_000 },
    );
    return { run, entries: plan.length, warnings };
  }

  /** The latest finished run for a month: the one every report reads. */
  latestRun(month: string) {
    return this.prisma.allocationRun.findFirst({ where: { month, finishedAt: { not: null } }, orderBy: { startedAt: 'desc' } });
  }

  async summary(runId: string) {
    const run = await this.prisma.allocationRun.findUnique({ where: { id: runId } });
    if (!run) throw notFound('Allocation run');
    const grouped = await this.prisma.costAllocation.groupBy({ by: ['environmentId'], where: { allocationRunId: runId }, _sum: { amountBase: true } });
    const envs = await this.prisma.environment.findMany({
      where: { id: { in: grouped.map((g) => g.environmentId).filter((x): x is string => x !== null) } },
      include: { project: { include: { client: { select: { id: true, code: true, companyName: true } } } } },
    });
    const byId = new Map(envs.map((e) => [e.id, e]));
    const lines = grouped
      .map((g) => {
        const env = g.environmentId ? byId.get(g.environmentId) : undefined;
        return {
          environmentId: g.environmentId,
          environment: env ? { id: env.id, name: env.name, kind: env.kind } : null,
          project: env ? { id: env.project.id, name: env.project.name } : null,
          client: env ? env.project.client : null,
          amountBase: serialize(g._sum.amountBase?.toString() ?? ZERO),
        };
      })
      .sort((a, b) => d(b.amountBase).comparedTo(d(a.amountBase)));
    return { run, total: serialize(sum(lines.map((l) => l.amountBase))), lines };
  }
}

function daysOfMonth(month: string): Dec {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return d(new Date(Date.UTC(y, m, 0)).getUTCDate());
}
