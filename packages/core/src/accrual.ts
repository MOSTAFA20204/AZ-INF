import { addDays, compareDates, type IsoDate, monthEnd, monthStart } from './dates.js';
import { FIXED_MODELS, fixedCost, PricingError, type PriceVersion, TIME_MODELS, timeBasedCost, validatePriceHistory } from './pricing.js';
import { type Dec } from './money.js';

export type CostKind = 'actual' | 'estimated' | 'forecast';
export type DataSource = 'provider_api' | 'invoice_import' | 'manual' | 'agent' | 'derived';

export interface AccruableResource {
  id: string;
  activeFrom: IsoDate;
  /** Inclusive; null while active. */
  activeTo: IsoDate | null;
  prices: PriceVersion[];
}

export interface AccruedSegment {
  resourceId: string;
  priceVersionId: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  amount: Dec;
  currency: string;
  kind: 'estimated';
  source: 'derived';
  /** Stable key so re-running accrual for the same period never creates duplicates. */
  idempotencyKey: string;
}

export interface AccrualWarning {
  resourceId: string;
  date: IsoDate;
  code: 'NO_PRICE' | 'USAGE_PRICED';
  message: string;
}

export interface AccrualResult {
  segments: AccruedSegment[];
  warnings: AccrualWarning[];
}

function maxDate(a: IsoDate, b: IsoDate): IsoDate {
  return compareDates(a, b) >= 0 ? a : b;
}
function minDate(a: IsoDate, b: IsoDate): IsoDate {
  return compareDates(a, b) <= 0 ? a : b;
}

/**
 * Estimates the time-based cost of a resource over [from, to]: one segment per (calendar month × price version).
 * Usage-priced versions are skipped with a warning, since they need a measured quantity (see usageCost).
 * Days with no price produce a NO_PRICE warning rather than a silent zero.
 */
export function accrueResource(resource: AccruableResource, from: IsoDate, to: IsoDate): AccrualResult {
  validatePriceHistory(resource.prices);
  const segments: AccruedSegment[] = [];
  const warnings: AccrualWarning[] = [];
  const start = maxDate(from, resource.activeFrom);
  const end = resource.activeTo === null ? to : minDate(to, resource.activeTo);
  if (compareDates(end, start) < 0) return { segments, warnings };

  let cursor = start;
  while (compareDates(cursor, end) <= 0) {
    const monthLast = minDate(monthEnd(cursor), end);
    const version = resource.prices.find(
      (v) => compareDates(cursor, v.effectiveFrom) >= 0 && (v.effectiveTo === null || compareDates(cursor, v.effectiveTo) <= 0),
    );
    if (!version) {
      // Advance to the next day that has a price (or month end) and warn once for the gap.
      const next = resource.prices
        .map((v) => v.effectiveFrom)
        .filter((f) => compareDates(f, cursor) > 0 && compareDates(f, monthLast) <= 0)
        .sort(compareDates)[0];
      warnings.push({ resourceId: resource.id, date: cursor, code: 'NO_PRICE', message: `No price for ${resource.id} from ${cursor}` });
      cursor = next ?? addDays(monthLast, 1);
      continue;
    }
    const segEnd = version.effectiveTo === null ? monthLast : minDate(monthLast, version.effectiveTo);
    let amount: Dec | null = null;
    if (FIXED_MODELS.includes(version.billingModel)) amount = fixedCost(version, cursor, segEnd);
    else if (TIME_MODELS.includes(version.billingModel)) amount = timeBasedCost(version, cursor, segEnd);
    else
      warnings.push({
        resourceId: resource.id,
        date: cursor,
        code: 'USAGE_PRICED',
        message: `${resource.id} is usage-priced (${version.billingModel}); needs a measured quantity`,
      });
    if (amount !== null) {
      segments.push({
        resourceId: resource.id,
        priceVersionId: version.id,
        periodStart: cursor,
        periodEnd: segEnd,
        amount,
        currency: version.currency,
        kind: 'estimated',
        source: 'derived',
        idempotencyKey: `accrual:${resource.id}:${version.id}:${cursor}:${segEnd}`,
      });
    }
    cursor = addDays(segEnd, 1);
  }
  return { segments, warnings };
}

export function assertMonth(month: string): { start: IsoDate; end: IsoDate } {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new PricingError(`Invalid month ${month}`);
  const start = monthStart(`${month}-01`);
  return { start, end: monthEnd(start) };
}
