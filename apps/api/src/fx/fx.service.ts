import { Injectable, Logger } from '@nestjs/common';
import { addDays, FxTable, type IsoDate } from '@infraops/core';
import { config } from '../config.js';
import { PrismaService } from '../common/prisma.service.js';
import { fromDate, toDate } from '../common/validation.js';

const ECB_DAILY = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

@Injectable()
export class FxService {
  private readonly logger = new Logger('FX');
  constructor(private readonly prisma: PrismaService) {}

  /** Rates around a date range (with a week of look-back for fallbacks). Manual rates win over fetched ones. */
  async table(from: IsoDate, to: IsoDate): Promise<FxTable> {
    const rows = await this.prisma.exchangeRate.findMany({
      where: { rateDate: { gte: toDate(addDays(from, -7)), lte: toDate(to) } },
      orderBy: [{ rateDate: 'asc' }],
    });
    const best = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const key = `${r.base}/${r.quote}/${fromDate(r.rateDate)}`;
      if (!best.has(key) || r.source === 'manual') best.set(key, r);
    }
    return new FxTable([...best.values()].map((r) => ({ base: r.base, quote: r.quote, date: fromDate(r.rateDate), rate: r.rate.toString(), source: r.source })));
  }

  base(): string {
    return config().BASE_CURRENCY;
  }

  /**
   * Fetches the ECB reference rates (EUR base) and stores USD-based rates for each currency ECB publishes.
   * ECB does not publish EGP; EGP rates are entered manually (e.g. from the Central Bank of Egypt).
   */
  async fetchEcb(fetchImpl: typeof fetch = fetch): Promise<number> {
    const res = await fetchImpl(ECB_DAILY, { headers: { 'user-agent': 'infraops-fx/1.0' } });
    if (!res.ok) throw new Error(`ECB responded ${res.status}`);
    const xml = await res.text();
    const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
    if (!date) throw new Error('ECB response had no date');
    const eur: Record<string, string> = { EUR: '1' };
    for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) eur[m[1]!] = m[2]!;
    const usdPerEur = eur.USD;
    if (!usdPerEur) throw new Error('ECB response had no USD rate');
    let n = 0;
    for (const [code, perEur] of Object.entries(eur)) {
      if (code === 'USD') continue;
      // 1 USD = (perEur / usdPerEur) units of code
      const { Prisma } = await import('@prisma/client');
      const rate = new Prisma.Decimal(perEur).dividedBy(usdPerEur).toDecimalPlaces(10);
      await this.prisma.exchangeRate.upsert({
        where: { base_quote_rateDate_source: { base: 'USD', quote: code, rateDate: toDate(date), source: 'ecb' } },
        create: { base: 'USD', quote: code, rateDate: toDate(date), rate, source: 'ecb' },
        update: { rate },
      });
      n++;
    }
    this.logger.log(`Stored ${n} ECB rates for ${date}`);
    return n;
  }
}
