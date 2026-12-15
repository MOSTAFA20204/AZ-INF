import { Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { page, pagination, parse } from '../common/validation.js';

const listQuery = pagination.extend({ status: z.enum(['open', 'acknowledged', 'resolved']).optional(), kind: z.string().max(50).optional() });

@Controller('alerts')
export class AlertsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('alerts:read')
  async list(@Query() query: unknown) {
    const q = parse(listQuery, query);
    const rows = await this.prisma.alert.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.kind ? { kind: q.kind } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    return page(rows, q.limit);
  }

  @Post(':id/ack')
  @RequirePermissions('alerts:write')
  async ack(@Param('id', ParseUUIDPipe) id: string, @Actor() actor: AuditActor) {
    return this.setStatus(id, 'acknowledged', actor);
  }

  @Post(':id/resolve')
  @RequirePermissions('alerts:write')
  async resolve(@Param('id', ParseUUIDPipe) id: string, @Actor() actor: AuditActor) {
    return this.setStatus(id, 'resolved', actor);
  }

  private async setStatus(id: string, status: 'acknowledged' | 'resolved', actor: AuditActor) {
    const before = await this.prisma.alert.findUnique({ where: { id } });
    if (!before) throw notFound('Alert');
    const after = await this.prisma.alert.update({ where: { id }, data: { status, ackedAt: before.ackedAt ?? new Date(), ackedBy: before.ackedBy ?? actor.userId } });
    await this.audit.record(actor, `alert.${status}`, 'alert', id, before, after);
    return after;
  }
}
