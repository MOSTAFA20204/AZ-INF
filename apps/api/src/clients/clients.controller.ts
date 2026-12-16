import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthUser } from '../auth/permissions.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { conflict, notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { assertClientInScope, clientWhere } from '../common/scope.js';
import { currency, isoDate, nonNegativeDecimal, page, pagination, parse, toDate } from '../common/validation.js';

const clientBody = z.object({
  code: z.string().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/),
  companyName: z.string().min(1).max(200),
  status: z.enum(['prospect', 'active', 'paused', 'churned']).default('active'),
  billingCurrency: currency.default('USD'),
  contactName: z.string().max(200).nullish(),
  contactEmail: z.string().email().nullish(),
  contactPhone: z.string().max(50).nullish(),
  contractRef: z.string().max(200).nullish(),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  notes: z.string().max(5000).nullish(),
});

const revenueBody = z.object({
  projectId: z.string().uuid().nullish(),
  kind: z.enum(['recurring', 'one_time', 'annual_prepaid', 'usage']),
  description: z.string().min(1).max(300),
  amount: nonNegativeDecimal,
  currency,
  periodStart: isoDate,
  periodEnd: isoDate.nullish(),
});

const listQuery = pagination.extend({ status: z.enum(['prospect', 'active', 'paused', 'churned']).optional(), q: z.string().max(100).optional() });

function dates<T extends { startDate?: string | null; endDate?: string | null }>(v: T) {
  return {
    ...v,
    startDate: v.startDate ? toDate(v.startDate) : v.startDate === null ? null : undefined,
    endDate: v.endDate ? toDate(v.endDate) : v.endDate === null ? null : undefined,
  };
}

@Controller('clients')
export class ClientsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('clients:read')
  async list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const q = parse(listQuery, query);
    const rows = await this.prisma.client.findMany({
      where: {
        AND: [clientWhere(user), { deletedAt: null }, q.status ? { status: q.status } : {}, q.q ? { OR: [{ companyName: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] } : {}],
      },
      include: { _count: { select: { projects: true } } },
      orderBy: { id: 'asc' },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return page(rows, q.limit);
  }

  @Post()
  @RequirePermissions('clients:write')
  async create(@Body() body: unknown, @Actor() actor: AuditActor) {
    const data = dates(parse(clientBody, body));
    const created = await this.prisma.client.create({ data });
    await this.audit.record(actor, 'client.create', 'client', created.id, null, created);
    return created;
  }

  @Get(':id')
  @RequirePermissions('clients:read')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    assertClientInScope(user, id);
    const client = await this.prisma.client.findFirst({
      where: { id, deletedAt: null },
      include: { projects: { include: { environments: true } }, ...(user.permissions.has('revenue:read') ? { revenueLines: { orderBy: { periodStart: 'desc' } } } : {}) },
    });
    if (!client) throw notFound('Client');
    return client;
  }

  @Patch(':id')
  @RequirePermissions('clients:write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const before = await this.prisma.client.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound('Client');
    const after = await this.prisma.client.update({ where: { id }, data: dates(parse(clientBody.partial(), body)) });
    await this.audit.record(actor, 'client.update', 'client', id, before, after);
    return after;
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('clients:write')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Actor() actor: AuditActor) {
    const before = await this.prisma.client.findFirst({ where: { id, deletedAt: null }, include: { _count: { select: { projects: true } } } });
    if (!before) throw notFound('Client');
    if (before._count.projects > 0) throw conflict('Move or delete the client’s projects first, or set the client to churned');
    await this.prisma.client.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record(actor, 'client.delete', 'client', id, before, null);
  }

  @Get(':id/revenue-lines')
  @RequirePermissions('revenue:read')
  async revenue(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.revenueLine.findMany({ where: { clientId: id }, orderBy: { periodStart: 'desc' } });
  }

  @Post(':id/revenue-lines')
  @RequirePermissions('revenue:write')
  async addRevenue(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(revenueBody, body);
    if (!(await this.prisma.client.findFirst({ where: { id, deletedAt: null } }))) throw notFound('Client');
    if (v.projectId && !(await this.prisma.project.findFirst({ where: { id: v.projectId, clientId: id } }))) throw notFound('Project');
    const created = await this.prisma.revenueLine.create({
      data: { ...v, clientId: id, projectId: v.projectId ?? null, periodStart: toDate(v.periodStart), periodEnd: v.periodEnd ? toDate(v.periodEnd) : null },
    });
    await this.audit.record(actor, 'revenue.create', 'revenue_line', created.id, null, created);
    return created;
  }

  @Delete(':id/revenue-lines/:lineId')
  @HttpCode(204)
  @RequirePermissions('revenue:write')
  async removeRevenue(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Actor() actor: AuditActor) {
    const before = await this.prisma.revenueLine.findFirst({ where: { id: lineId, clientId: id } });
    if (!before) throw notFound('Revenue line');
    await this.prisma.revenueLine.delete({ where: { id: lineId } });
    await this.audit.record(actor, 'revenue.delete', 'revenue_line', lineId, before, null);
  }
}
