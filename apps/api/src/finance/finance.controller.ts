import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthUser } from '../auth/permissions.js';
import { month, parse } from '../common/validation.js';
import { FinanceService } from './finance.service.js';

const currentMonth = () => new Date().toISOString().slice(0, 7);

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('overview')
  @RequirePermissions('costs:read')
  overview(@Query('month') m?: string) {
    return this.finance.overview(parse(month, m ?? currentMonth()));
  }

  @Get('profitability')
  @RequirePermissions('profitability:read')
  profitability(@CurrentUser() user: AuthUser, @Query('month') m?: string) {
    return this.finance.profitability(parse(month, m ?? currentMonth()), user.clientScope);
  }

  @Get('trend')
  @RequirePermissions('costs:read')
  trend(@Query() query: unknown) {
    const q = parse(z.object({ month: month.default(currentMonth()), months: z.coerce.number().int().min(1).max(36).default(12) }), query);
    return this.finance.trend(q.month, q.months);
  }
}
