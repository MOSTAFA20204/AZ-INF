import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import type { AuditActor } from '../common/audit.service.js';
import { notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { decimalString, isoDate, month, nonNegativeDecimal, parse } from '../common/validation.js';
import { AllocationService } from './allocation.service.js';

const ruleBody = z.object({
  method: z.enum(['equal', 'fixed_percent', 'cpu', 'ram', 'storage', 'bandwidth', 'weighted', 'manual']),
  idlePolicy: z.enum(['spread', 'overhead']).default('spread'),
  weights: z.record(z.enum(['equal', 'cpu', 'ram', 'storage', 'bandwidth']), decimalString).nullish(),
  effectiveFrom: isoDate,
  shares: z
    .array(z.object({ environmentId: z.string().uuid(), percent: nonNegativeDecimal.nullish(), fixedAmount: nonNegativeDecimal.nullish() }))
    .min(1)
    .max(200),
});

const usageBody = z.object({
  month,
  metric: z.enum(['cpu', 'ram', 'storage', 'bandwidth']),
  values: z.array(z.object({ environmentId: z.string().uuid(), value: nonNegativeDecimal })).min(1).max(200),
});

@Controller()
export class AllocationController {
  constructor(private readonly allocation: AllocationService, private readonly prisma: PrismaService) {}

  @Get('resources/:id/allocation-rules')
  @RequirePermissions('allocation:read')
  rules(@Param('id', ParseUUIDPipe) id: string) {
    return this.allocation.listRules(id);
  }

  @Post('resources/:id/allocation-rules')
  @RequirePermissions('allocation:write')
  createRule(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(ruleBody, body);
    return this.allocation.createRule(id, { ...v, weights: v.weights ?? null }, actor);
  }

  @Get('resources/:id/usage')
  @RequirePermissions('allocation:read')
  usage(@Param('id', ParseUUIDPipe) id: string, @Query('month') m?: string) {
    return this.prisma.resourceUsageSnapshot.findMany({ where: { resourceId: id, ...(m ? { month: parse(month, m) } : {}) }, orderBy: [{ month: 'desc' }, { metric: 'asc' }] });
  }

  /** Manually entered usage (labelled source=manual) for metric-based rules until monitoring agents report it. */
  @Put('resources/:id/usage')
  @RequirePermissions('allocation:write')
  putUsage(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(usageBody, body);
    return this.allocation.putUsage(id, v.month, v.metric, v.values, actor);
  }

  @Post('allocation/runs')
  @RequirePermissions('allocation:write')
  run(@Body() body: unknown, @Actor() actor: AuditActor) {
    return this.allocation.run(parse(z.object({ month }), body).month, actor);
  }

  @Get('allocation/runs')
  @RequirePermissions('allocation:read')
  runs(@Query('month') m?: string) {
    return this.prisma.allocationRun.findMany({ where: m ? { month: parse(month, m) } : {}, orderBy: { startedAt: 'desc' }, take: 100 });
  }

  @Get('allocation/runs/:id')
  @RequirePermissions('allocation:read')
  summary(@Param('id', ParseUUIDPipe) id: string) {
    return this.allocation.summary(id);
  }

  @Get('allocation/runs/:id/lines')
  @RequirePermissions('allocation:read')
  async lines(@Param('id', ParseUUIDPipe) id: string, @Query('environmentId') environmentId?: string) {
    if (!(await this.prisma.allocationRun.findUnique({ where: { id } }))) throw notFound('Allocation run');
    return this.prisma.costAllocation.findMany({
      where: { allocationRunId: id, ...(environmentId === 'unallocated' ? { environmentId: null } : environmentId ? { environmentId } : {}) },
      include: { costEntry: { select: { id: true, kind: true, category: true, description: true, periodStart: true, periodEnd: true, resourceId: true, amountBase: true } } },
      orderBy: { amountBase: 'desc' },
      take: 2000,
    });
  }
}
