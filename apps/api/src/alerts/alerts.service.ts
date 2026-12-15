import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service.js';
import { fromDate } from '../common/validation.js';

const THRESHOLDS = [30, 14, 3] as const;

@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Raises one alert per resource, renewal date and threshold (30, 14, 3 days). The dedup key makes the job
   * safe to run any number of times a day.
   */
  async renewalAlerts(today = new Date()): Promise<number> {
    const day0 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const horizon = new Date(day0.getTime() + THRESHOLDS[0] * 86_400_000);
    const due = await this.prisma.infrastructureResource.findMany({
      where: { renewalDate: { gte: day0, lte: horizon }, status: { not: 'retired' } },
      select: { id: true, name: true, resourceType: true, renewalDate: true },
    });
    let raised = 0;
    for (const r of due) {
      const days = Math.round((r.renewalDate!.getTime() - day0.getTime()) / 86_400_000);
      const threshold = [...THRESHOLDS].reverse().find((t) => days <= t);
      if (threshold === undefined) continue;
      const dedupKey = `renewal:${r.id}:${fromDate(r.renewalDate!)}:${threshold}`;
      const res = await this.prisma.alert.upsert({
        where: { dedupKey },
        create: {
          kind: 'renewal_due',
          severity: threshold === 3 ? 'critical' : 'warning',
          title: `${r.name} renews in ${days} day${days === 1 ? '' : 's'}`,
          detail: `${r.resourceType} renewal on ${fromDate(r.renewalDate!)}`,
          entity: 'resource',
          entityId: r.id,
          dedupKey,
        },
        update: {},
      });
      if (res.createdAt.getTime() > Date.now() - 60_000) raised++;
    }
    return raised;
  }
}
