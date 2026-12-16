import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { addDays, compareDates, validatePriceHistory } from '@infraops/core';
import { z } from 'zod';
import { Actor, CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthUser } from '../auth/permissions.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { resourceWhere } from '../common/scope.js';
import { currency, decimalString, fromDate, isoDate, nonNegativeDecimal, parse, toDate } from '../common/validation.js';
import { toPriceVersions } from './pricing.js';

export const RESOURCE_TYPES = [
  'vps', 'dedicated_server', 'cloud_instance', 'load_balancer', 'managed_database', 'object_storage', 'block_storage', 'cdn',
  'serverless', 'container_service', 'kubernetes', 'docker_container', 'compose_deployment', 'app_instance', 'reverse_proxy',
  'web_server', 'worker', 'queue', 'cache', 'domain', 'dns', 'ssl_certificate', 'email_service', 'sms_service', 'whatsapp_api',
  'payment_gateway', 'maps_api', 'ai_api', 'auth_service', 'backup_service', 'saas_subscription', 'other',
] as const;

const SERVER_TYPES = ['vps', 'dedicated_server', 'cloud_instance'];

const priceBody = z.object({
  billingModel: z.enum(['fixed_monthly', 'annual', 'hourly', 'per_second', 'per_request', 'per_gb', 'per_transaction', 'tiered', 'usage']),
  currency,
  effectiveFrom: isoDate,
  unitPrice: nonNegativeDecimal,
  unitSize: nonNegativeDecimal.optional(),
  unit: z.string().max(50).optional(),
  includedQuantity: nonNegativeDecimal.optional(),
  tiers: z.array(z.object({ upTo: decimalString.nullable(), unitPrice: nonNegativeDecimal })).max(20).optional(),
  monthlyCap: nonNegativeDecimal.nullish(),
  taxRate: nonNegativeDecimal.optional(),
  discountRate: nonNegativeDecimal.optional(),
  fixedFee: nonNegativeDecimal.optional(),
  evidenceUrl: z.string().url().nullish(),
});

const resourceBody = z.object({
  providerAccountId: z.string().uuid().nullish(),
  parentId: z.string().uuid().nullish(),
  resourceType: z.enum(RESOURCE_TYPES),
  name: z.string().min(1).max(200),
  externalId: z.string().max(200).nullish(),
  region: z.string().max(100).nullish(),
  status: z.enum(['active', 'stopped', 'retired']).default('active'),
  spec: z.record(z.unknown()).default({}),
  capacityCpu: nonNegativeDecimal.nullish(),
  capacityRamMb: nonNegativeDecimal.nullish(),
  capacityDiskGb: nonNegativeDecimal.nullish(),
  capacityBwGb: nonNegativeDecimal.nullish(),
  isShared: z.boolean().default(false),
  activeFrom: isoDate,
  activeTo: isoDate.nullish(),
  renewalDate: isoDate.nullish(),
  pricing: priceBody.optional(),
});

const listQuery = z.object({ type: z.string().optional(), providerAccountId: z.string().uuid().optional(), status: z.string().optional(), q: z.string().max(100).optional() });

@Controller('resources')
export class ResourcesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('infra:read')
  list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const q = parse(listQuery, query);
    return this.prisma.infrastructureResource.findMany({
      where: {
        AND: [
          resourceWhere(user),
          q.type === 'servers' ? { resourceType: { in: SERVER_TYPES } } : q.type ? { resourceType: q.type } : {},
          q.providerAccountId ? { providerAccountId: q.providerAccountId } : {},
          q.status ? { status: q.status } : {},
          q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {},
        ],
      },
      include: {
        providerAccount: { include: { provider: { select: { slug: true, name: true } } } },
        pricingPlans: { include: { history: { orderBy: { effectiveFrom: 'desc' }, take: 1 } } },
        allocationRules: { where: { effectiveTo: null }, include: { shares: { include: { environment: { include: { project: { include: { client: { select: { id: true, companyName: true } } } } } } } } } },
      },
      orderBy: [{ resourceType: 'asc' }, { name: 'asc' }],
    });
  }

  @Post()
  @RequirePermissions('infra:write')
  async create(@Body() body: unknown, @Actor() actor: AuditActor) {
    const { pricing, ...v } = parse(resourceBody, body);
    const created = await this.prisma.$transaction(async (tx) => {
      const r = await tx.infrastructureResource.create({
        data: {
          ...v,
          spec: v.spec as object,
          providerAccountId: v.providerAccountId ?? null,
          parentId: v.parentId ?? null,
          externalId: v.externalId ?? null,
          region: v.region ?? null,
          capacityCpu: v.capacityCpu ?? null,
          capacityRamMb: v.capacityRamMb ?? null,
          capacityDiskGb: v.capacityDiskGb ?? null,
          capacityBwGb: v.capacityBwGb ?? null,
          source: 'manual',
          activeFrom: toDate(v.activeFrom),
          activeTo: v.activeTo ? toDate(v.activeTo) : null,
          renewalDate: v.renewalDate ? toDate(v.renewalDate) : null,
        },
      });
      if (pricing) await this.addPriceTx(tx, r.id, pricing, actor.userId);
      return r;
    });
    await this.audit.record(actor, 'resource.create', 'resource', created.id, null, { ...created, pricing });
    return this.get({ clientScope: null } as AuthUser, created.id);
  }

  @Get(':id')
  @RequirePermissions('infra:read')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.infrastructureResource.findFirst({
      where: { AND: [{ id }, resourceWhere(user)] },
      include: {
        providerAccount: { include: { provider: true } },
        parent: { select: { id: true, name: true } },
        children: { select: { id: true, name: true, resourceType: true, status: true } },
        pricingPlans: { include: { history: { orderBy: { effectiveFrom: 'desc' } } } },
        allocationRules: { orderBy: { version: 'desc' }, include: { shares: { include: { environment: { include: { project: { include: { client: { select: { id: true, companyName: true } } } } } } } } } },
      },
    });
    if (!r) throw notFound('Resource');
    return r;
  }

  @Patch(':id')
  @RequirePermissions('infra:write')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const before = await this.prisma.infrastructureResource.findFirst({ where: { AND: [{ id }, resourceWhere(user)] } });
    if (!before) throw notFound('Resource');
    const { pricing: _p, ...v } = parse(resourceBody.partial(), body);
    const after = await this.prisma.infrastructureResource.update({
      where: { id },
      data: {
        ...v,
        spec: v.spec as object | undefined,
        activeFrom: v.activeFrom ? toDate(v.activeFrom) : undefined,
        activeTo: v.activeTo ? toDate(v.activeTo) : v.activeTo === null ? null : undefined,
        renewalDate: v.renewalDate ? toDate(v.renewalDate) : v.renewalDate === null ? null : undefined,
      },
    });
    await this.audit.record(actor, 'resource.update', 'resource', id, before, after);
    return after;
  }

  /**
   * Records a new effective-dated price. The current open price row is closed the day before; history is never
   * rewritten, so reports for earlier months keep the price that applied then.
   */
  @Post(':id/prices')
  @RequirePermissions('pricing:write')
  async addPrice(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(priceBody, body);
    if (!(await this.prisma.infrastructureResource.findUnique({ where: { id } }))) throw notFound('Resource');
    const row = await this.prisma.$transaction((tx) => this.addPriceTx(tx, id, v, actor.userId));
    await this.audit.record(actor, 'price.create', 'pricing_history', row.id, null, row);
    return row;
  }

  private async addPriceTx(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], resourceId: string, v: z.infer<typeof priceBody>, userId: string | null) {
    if (v.billingModel === 'tiered' && !v.tiers?.length) throw badRequest('Tiered pricing needs at least one tier');
    const plans = await tx.pricingPlan.findMany({ where: { resourceId }, include: { history: true } });
    const open = plans.flatMap((p) => p.history.filter((h) => h.effectiveTo === null).map((h) => ({ plan: p, h })));
    for (const { h } of open) {
      if (compareDates(fromDate(h.effectiveFrom), v.effectiveFrom) >= 0) {
        throw conflict(`A price already starts on ${fromDate(h.effectiveFrom)}; new prices must start after it`);
      }
      await tx.pricingHistory.update({ where: { id: h.id }, data: { effectiveTo: toDate(addDays(v.effectiveFrom, -1)) } });
    }
    let plan = plans.find((p) => p.billingModel === v.billingModel && p.currency === v.currency);
    plan ??= { ...(await tx.pricingPlan.create({ data: { resourceId, billingModel: v.billingModel, currency: v.currency } })), history: [] };
    const row = await tx.pricingHistory.create({
      data: {
        pricingPlanId: plan.id,
        effectiveFrom: toDate(v.effectiveFrom),
        unitPrice: v.unitPrice,
        unitSize: v.unitSize ?? '1',
        unit: v.unit ?? (v.billingModel === 'annual' ? 'year' : v.billingModel === 'hourly' ? 'hour' : 'month'),
        includedQuantity: v.includedQuantity ?? '0',
        tiers: v.tiers ?? undefined,
        monthlyCap: v.monthlyCap ?? null,
        taxRate: v.taxRate ?? '0',
        discountRate: v.discountRate ?? '0',
        fixedFee: v.fixedFee ?? '0',
        evidenceUrl: v.evidenceUrl ?? null,
        source: 'manual',
        createdBy: userId,
      },
    });
    // Cross-plan overlap check (the DB constraint covers rows within one plan).
    const all = await tx.pricingPlan.findMany({ where: { resourceId }, include: { history: true } });
    validatePriceHistory(toPriceVersions(all));
    return row;
  }
}
