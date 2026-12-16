import { compareDates, type IsoDate, toEpochDay } from './dates.js';
import { d, type Dec, type DecInput } from './money.js';

export interface FxRate {
  base: string;
  quote: string;
  date: IsoDate;
  /** 1 unit of base = rate units of quote. */
  rate: DecInput;
  source: string;
}

export interface ResolvedRate {
  rate: Dec;
  rateDate: IsoDate;
  /** True when no rate existed for the exact date and an earlier one was used. */
  fallback: boolean;
  source: string;
}

export class FxError extends Error {
  override name = 'FxError';
}

/** Historical exchange-rate lookup. Uses the rate for the exact date, else the latest earlier rate within maxStaleDays. */
export class FxTable {
  private readonly byPair = new Map<string, FxRate[]>();

  constructor(rates: FxRate[], private readonly maxStaleDays = 7) {
    for (const r of rates) {
      if (!d(r.rate).isPositive()) throw new FxError(`Rate for ${r.base}/${r.quote} on ${r.date} must be positive`);
      const key = `${r.base}/${r.quote}`;
      const list = this.byPair.get(key) ?? [];
      list.push(r);
      this.byPair.set(key, list);
    }
    for (const list of this.byPair.values()) list.sort((a, b) => compareDates(a.date, b.date));
  }

  resolve(from: string, to: string, date: IsoDate): ResolvedRate {
    if (from === to) return { rate: d(1), rateDate: date, fallback: false, source: 'identity' };
    const direct = this.find(`${from}/${to}`, date);
    if (direct) return { rate: d(direct.rate), rateDate: direct.date, fallback: direct.date !== date, source: direct.source };
    const inverse = this.find(`${to}/${from}`, date);
    if (inverse) return { rate: d(1).dividedBy(d(inverse.rate)), rateDate: inverse.date, fallback: inverse.date !== date, source: inverse.source };
    throw new FxError(`No ${from}/${to} rate on or within ${this.maxStaleDays} days before ${date}`);
  }

  convert(amount: DecInput, from: string, to: string, date: IsoDate): { amount: Dec; rate: ResolvedRate } {
    const rate = this.resolve(from, to, date);
    return { amount: d(amount).times(rate.rate), rate };
  }

  private find(key: string, date: IsoDate): FxRate | undefined {
    const list = this.byPair.get(key);
    if (!list) return undefined;
    const target = toEpochDay(date);
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i]!;
      const day = toEpochDay(r.date);
      if (day <= target) return target - day <= this.maxStaleDays ? r : undefined;
    }
    return undefined;
  }
}
