import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import type { AuditActor } from '../common/audit.service.js';
import { parseCsvObjects } from '../common/csv.js';
import { badRequest } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { currency, decimalString, isoDate, month, page, pagination, parse, toDate } from '../common/validation.js';
import { CostsService, monthBounds } from './costs.service.js';

const CATEGORIES = ['infrastructure', 'third_party', 'labor', 'overhead', 'one_time', 'credit'] as const;

const costBody = z.object({
  resourceId: z.string().uuid().nullish(),
  environmentId: z.string().uuid().nullish(),
  providerAccountId: z.string().uuid().nullish(),
  category: z.enum(CATEGORIES).default('infrastructure'),
  kind: z.enum(['actual', 'estimated']),
  periodStart: isoDate,
  periodEnd: isoDate,
  amount: decimalString,
  currency,
  description: z.string().max(500).nullish(),
  invoiceRef: z.string().max(200).nullish(),
  invoiceDate: isoDate.nullish(),
  quantity: decimalString.nullish(),
  unit: z.string().max(50).nullish(),
});

const listQuery = pagination.extend({
  month: month.optional(),
  kind: z.enum(['actual', 'estimated', 'forecast']).optional(),
  resourceId: z.string().uuid().optional(),
  environmentId: z.string().uuid().optional(),
  providerAccountId: z.string().uuid().optional(),
  includeSuperseded: z.enum(['true', 'false']).optional(),
});

const importBody = z.object({
  csv: z.string().min(1).max(5_000_000),
  providerAccountId: z.string().uuid().nullish(),
  currency: currency.optional(),
});

@Controller()
export class CostsController {
  constructor(private readonly costs: CostsService, private readonly prisma: PrismaService) {}

  @Get('costs')
  @RequirePermissions('costs:read')
  async list(@Query() query: unknown) {
    const q = parse(listQuery, query);
    const where: Prisma.CostEntryWhereInput = {
      ...(q.month ? { periodStart: { gte: toDate(monthBounds(q.month).start), lte: toDate(monthBounds(q.month).end) } } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.resourceId ? { resourceId: q.resourceId } : {}),
      ...(q.environmentId ? { environmentId: q.environmentId } : {}),
      ...(q.providerAccountId ? { providerAccountId: q.providerAccountId } : {}),
      ...(q.includeSuperseded === 'true' ? {} : { supersededById: null }),
    };
    return page(await this.costs.list(where, q.limit, q.cursor), q.limit);
  }

  /** Manual cost entry. Clients must send an Idempotency-Key header so a retried request never double-counts. */
  @Post('costs')
  @RequirePermissions('costs:write')
  async create(@Body() body: unknown, @Headers('idempotency-key') key: string | undefined, @Actor() actor: AuditActor) {
    if (!key || !/^[A-Za-z0-9_.:-]{8,100}$/.test(key)) throw badRequest('Send an Idempotency-Key header (8 to 100 characters)', 'idempotency_key_required');
    const v = parse(costBody, body);
    return this.costs.record({ ...v, source: 'manual', idempotencyKey: `manual:${key}` }, actor);
  }

  @Post('costs/import')
  @RequirePermissions('costs:write')
  async importCsv(@Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(importBody, body);
    const rows = parseCsvObjects(v.csv);
    if (rows.length === 0) throw badRequest('The CSV has no data rows');
    if (rows.length > 5000) throw badRequest('Import at most 5000 rows at a time');
    return this.costs.importCsv(rows, { providerAccountId: v.providerAccountId ?? null, ...(v.currency ? { currency: v.currency } : {}) }, actor);
  }

  @Post('costs/accrue')
  @RequirePermissions('costs:write')
  async accrue(@Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(z.object({ month }), body);
    return this.costs.accrueMonth(v.month, actor);
  }

  @Get('periods')
  @RequirePermissions('costs:read')
  periods() {
    return this.prisma.billingPeriod.findMany({ orderBy: { month: 'desc' } });
  }

  @Post('periods/:month/close')
  @RequirePermissions('periods:close')
  close(@Param('month') m: string, @Actor() actor: AuditActor) {
    return this.costs.closePeriod(parse(month, m), actor);
  }
}
