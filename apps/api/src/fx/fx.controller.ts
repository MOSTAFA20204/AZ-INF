import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { badRequest } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { currency, isoDate, nonNegativeDecimal, parse, toDate } from '../common/validation.js';

const rateBody = z.object({ base: currency, quote: currency, rateDate: isoDate, rate: nonNegativeDecimal });

@Controller('fx/rates')
export class FxController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('costs:read')
  list(@Query('quote') quote?: string) {
    return this.prisma.exchangeRate.findMany({ where: quote ? { quote } : {}, orderBy: [{ rateDate: 'desc' }], take: 200 });
  }

  @Post()
  @RequirePermissions('fx:write')
  async create(@Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(rateBody, body);
    if (v.base === v.quote) throw badRequest('Base and quote must differ');
    if (Number(v.rate) <= 0) throw badRequest('Rate must be positive');
    const key = { base: v.base, quote: v.quote, rateDate: toDate(v.rateDate), source: 'manual' };
    const row = await this.prisma.exchangeRate.upsert({ where: { base_quote_rateDate_source: key }, create: { ...key, rate: v.rate }, update: { rate: v.rate } });
    await this.audit.record(actor, 'fx.set', 'exchange_rate', `${v.base}/${v.quote}/${v.rateDate}`, null, row);
    return row;
  }
}
