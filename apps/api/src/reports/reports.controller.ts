import { Controller, Get, Header, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthUser } from '../auth/permissions.js';
import { toCsv } from '../common/csv.js';
import { PrismaService } from '../common/prisma.service.js';
import { fromDate, month, parse, toDate } from '../common/validation.js';
import { monthBounds } from '../costs/costs.service.js';
import { FinanceService } from '../finance/finance.service.js';

@Controller('reports')
export class ReportsController {
  constructor(private readonly prisma: PrismaService, private readonly finance: FinanceService) {}

  /** Every live cost entry of the month with its kind, source and confidence, so estimates are never read as actuals. */
  @Get('costs.csv')
  @RequirePermissions('reports:read', 'costs:read')
  @Header('content-type', 'text/csv; charset=utf-8')
  async costs(@Query('month') m: string) {
    const mo = parse(month, m);
    const { start, end } = monthBounds(mo);
    const rows = await this.prisma.costEntry.findMany({
      where: { supersededById: null, periodStart: { gte: toDate(start), lte: toDate(end) } },
      include: { resource: { select: { name: true, resourceType: true } }, providerAccount: { select: { label: true } } },
      orderBy: [{ periodStart: 'asc' }, { id: 'asc' }],
    });
    return toCsv(
      ['id', 'period_start', 'period_end', 'kind', 'source', 'confidence', 'category', 'resource', 'resource_type', 'provider_account', 'description', 'invoice_ref', 'amount', 'currency', 'fx_rate', 'fx_fallback', 'amount_base'],
      rows.map((r) => [r.id, fromDate(r.periodStart), fromDate(r.periodEnd), r.kind, r.source, r.confidence.toString(), r.category, r.resource?.name ?? '', r.resource?.resourceType ?? '', r.providerAccount?.label ?? '', r.description ?? '', r.invoiceRef ?? '', r.amount.toFixed(6), r.currency, r.fxRate.toString(), r.fxFallback, r.amountBase.toFixed(6)]),
    );
  }

  @Get('profitability.csv')
  @RequirePermissions('reports:read', 'profitability:read')
  @Header('content-type', 'text/csv; charset=utf-8')
  async profitability(@CurrentUser() user: AuthUser, @Query('month') m: string) {
    const p = await this.finance.profitability(parse(month, m), user.clientScope);
    return toCsv(
      ['client_code', 'client', 'currency', 'revenue', 'infrastructure', 'third_party', 'labor', 'other', 'total_cost', 'gross_profit', 'gross_margin_pct', 'actual_share_pct', 'client_paid_excluded', 'one_time_revenue', 'one_time_cost'],
      p.clients.map((c) => [c.code, c.companyName, p.currency, c.revenue, c.cost.infrastructure, c.cost.thirdParty, c.cost.labor, c.cost.other, c.cost.total, c.grossProfit, c.grossMarginPct ?? 'n/a', c.actualShare ?? 'n/a', c.cost.clientPaid, c.oneTimeRevenue, c.cost.oneTime]),
    );
  }
}
