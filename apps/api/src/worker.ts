import 'reflect-metadata';
import { Injectable, Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Cron, ScheduleModule } from '@nestjs/schedule';
import { AlertsService } from './alerts/alerts.service.js';
import { SERVICES } from './app.module.js';
import { config } from './config.js';
import { CostsService } from './costs/costs.service.js';
import { FxService } from './fx/fx.service.js';

const SYSTEM = { userId: null, requestId: 'worker' };
const TZ = config().DEFAULT_TIMEZONE;

@Injectable()
class Jobs {
  private readonly logger = new Logger('Jobs');
  constructor(private readonly costs: CostsService, private readonly fx: FxService, private readonly alerts: AlertsService) {}

  /** Nightly: refresh price-book estimates for this month (and last month during its first week, while still open). */
  @Cron('0 2 * * *', { timeZone: TZ })
  async accrue(): Promise<void> {
    const now = new Date();
    const months = [now.toISOString().slice(0, 7)];
    if (now.getUTCDate() <= 7) months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7));
    for (const m of months) {
      if (await this.costs.isClosed(m)) continue;
      try {
        const r = await this.costs.accrueMonth(m, SYSTEM);
        this.logger.log(`Accrued ${m}: ${r.entries} estimates, ${r.warnings.length} warnings`);
      } catch (e) {
        this.logger.error(`Accrual for ${m} failed: ${(e as Error).message}`);
      }
    }
  }

  /** ECB reference rates are published around 16:00 CET on working days. */
  @Cron('30 17 * * 1-5', { timeZone: 'Europe/Berlin' })
  async ecb(): Promise<void> {
    try {
      this.logger.log(`Stored ${await this.fx.fetchEcb()} ECB rates`);
    } catch (e) {
      this.logger.error(`ECB fetch failed: ${(e as Error).message}`);
    }
  }

  @Cron('0 8 * * *', { timeZone: TZ })
  async renewals(): Promise<void> {
    this.logger.log(`Raised ${await this.alerts.renewalAlerts()} renewal alerts`);
  }
}

@Module({ imports: [ScheduleModule.forRoot()], providers: [...SERVICES, Jobs] })
class WorkerModule {}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ['error', 'warn', 'log'] });
  app.enableShutdownHooks();
  new Logger('Worker').log(`Started (timezone ${TZ})`);
}

void main();
