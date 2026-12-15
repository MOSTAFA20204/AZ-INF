import { addDays, compareDates, daysInclusive, daysInMonth, eachDay, type IsoDate, rangeContains, rangesOverlap, toEpochDay } from './dates.js';
import { d, type Dec, type DecInput, ZERO } from './money.js';

export type BillingModel =
  | 'fixed_monthly'
  | 'annual'
  | 'hourly'
  | 'per_second'
  | 'per_request'
  | 'per_gb'
  | 'per_transaction'
  | 'tiered'
  | 'usage';

export const FIXED_MODELS: readonly BillingModel[] = ['fixed_monthly', 'annual'];
export const TIME_MODELS: readonly BillingModel[] = ['hourly', 'per_second'];
export const USAGE_MODELS: readonly BillingModel[] = ['per_request', 'per_gb', 'per_transaction', 'tiered', 'usage'];

export interface PriceTier {
  /** Upper bound of this tier in billable units (after the included allowance); null = unbounded. */
  upTo: DecInput | null;
  unitPrice: DecInput;
}

/** One effective-dated row of pricing_history. Rows for a plan never overlap. */
export interface PriceVersion {
  id: string;
  billingModel: BillingModel;
  currency: string;
  effectiveFrom: IsoDate;
  /** Inclusive end; null while current. */
  effectiveTo: IsoDate | null;
  /** fixed_monthly: price per month; annual: price per year; hourly: per hour; per_second: per second; usage models: per `unitSize` units. */
  unitPrice: DecInput;
  /** For usage models: the price applies per this many units (e.g. 1000 requests, 1 GB). Default 1. */
  unitSize?: DecInput;
  unit?: string;
  /** Quantity included free each month before usage pricing applies. */
  includedQuantity?: DecInput;
  tiers?: PriceTier[];
  /** For hourly/per_second plans with a monthly price cap (Hetzner, DigitalOcean, Vultr). */
  monthlyCap?: DecInput | null;
  /** Fraction, e.g. 0.14 for 14% VAT. */
  taxRate?: DecInput;
  /** Fraction, e.g. 0.1 for 10% off. */
  discountRate?: DecInput;
  /** Flat fee added once per billing cycle (fixed models) or once per month (usage models). */
  fixedFee?: DecInput;
  /** Annual plans: the date each yearly term starts (defaults to effectiveFrom). */
  termAnchor?: IsoDate;
}

export class PricingError extends Error {
  override name = 'PricingError';
}

export function validatePriceHistory(versions: PriceVersion[]): void {
  for (const v of versions) {
    if (v.effectiveTo !== null && compareDates(v.effectiveTo, v.effectiveFrom) < 0) {
      throw new PricingError(`Price ${v.id} ends before it starts`);
    }
    if (d(v.unitPrice).isNegative()) throw new PricingError(`Price ${v.id} has a negative unit price`);
  }
  for (let i = 0; i < versions.length; i++) {
    for (let j = i + 1; j < versions.length; j++) {
      const a = versions[i]!;
      const b = versions[j]!;
      if (rangesOverlap({ start: a.effectiveFrom, end: a.effectiveTo }, { start: b.effectiveFrom, end: b.effectiveTo })) {
        throw new PricingError(`Price versions ${a.id} and ${b.id} overlap`);
      }
    }
  }
}

export function priceForDate(versions: PriceVersion[], date: IsoDate): PriceVersion | null {
  return versions.find((v) => rangeContains({ start: v.effectiveFrom, end: v.effectiveTo }, date)) ?? null;
}

/** Applies discount, fixed fee and tax: (base × (1 − discount) + fee) × (1 + tax). */
export function applyAdjustments(base: Dec, version: PriceVersion, includeFee: boolean): Dec {
  const discount = d(version.discountRate ?? 0);
  const tax = d(version.taxRate ?? 0);
  const fee = includeFee ? d(version.fixedFee ?? 0) : ZERO;
  return base.times(d(1).minus(discount)).plus(fee).times(d(1).plus(tax));
}

function annualTermDays(version: PriceVersion, date: IsoDate): number {
  const anchor = version.termAnchor ?? version.effectiveFrom;
  const [, am, ad] = anchor.split('-').map(Number) as [number, number, number];
  const year = Number(date.slice(0, 4));
  const anniversary = (y: number): IsoDate => {
    // Clamp Feb 29 anchors to Feb 28 in non-leap years.
    const last = new Date(Date.UTC(y, am, 0)).getUTCDate();
    return `${y}-${String(am).padStart(2, '0')}-${String(Math.min(ad, last)).padStart(2, '0')}`;
  };
  let start = anniversary(year);
  if (compareDates(date, start) < 0) start = anniversary(year - 1);
  const next = anniversary(Number(start.slice(0, 4)) + 1);
  return toEpochDay(next) - toEpochDay(start);
}

/**
 * Cost of a fixed-price plan for the inclusive day range [start, end], which must lie inside one calendar month
 * and inside the version's effective range. Monthly plans are prorated by calendar day; annual plans are amortized
 * over the days of their yearly term.
 */
export function fixedCost(version: PriceVersion, start: IsoDate, end: IsoDate): Dec {
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new PricingError('fixedCost range must lie inside one month');
  const price = applyAdjustments(d(version.unitPrice), version, true);
  if (version.billingModel === 'fixed_monthly') {
    return price.times(daysInclusive(start, end)).dividedBy(daysInMonth(start));
  }
  if (version.billingModel === 'annual') {
    let total = d(0);
    for (const day of eachDay(start, end)) total = total.plus(price.dividedBy(annualTermDays(version, day)));
    return total;
  }
  throw new PricingError(`fixedCost does not support ${version.billingModel}`);
}

/**
 * Cost of an hourly or per-second plan running continuously over [start, end] (one month at most),
 * capped at the plan's monthly cap when one exists.
 */
export function timeBasedCost(version: PriceVersion, start: IsoDate, end: IsoDate, runningSeconds?: DecInput): Dec {
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new PricingError('timeBasedCost range must lie inside one month');
  const seconds = runningSeconds === undefined ? d(daysInclusive(start, end) * 86_400) : d(runningSeconds);
  const units = version.billingModel === 'hourly' ? seconds.dividedBy(3600) : seconds;
  let base = units.times(d(version.unitPrice));
  if (version.monthlyCap !== undefined && version.monthlyCap !== null) base = MinDec(base, d(version.monthlyCap));
  return applyAdjustments(base, version, false);
}

function MinDec(a: Dec, b: Dec): Dec {
  return a.lessThan(b) ? a : b;
}

/**
 * Cost of a usage quantity for one month: subtract the included allowance, convert to billing units,
 * then apply tiers (or the flat unit price). Adds the monthly fixed fee once.
 */
export function usageCost(version: PriceVersion, quantity: DecInput): Dec {
  const q = d(quantity);
  if (q.isNegative()) throw new PricingError('Usage quantity cannot be negative');
  const included = d(version.includedQuantity ?? 0);
  const unitSize = d(version.unitSize ?? 1);
  const billable = q.minus(included);
  const billableUnits = billable.isPositive() ? billable.dividedBy(unitSize) : d(0);
  let base = d(0);
  if (version.tiers && version.tiers.length > 0) {
    let lower = d(0);
    for (const tier of version.tiers) {
      const upper = tier.upTo === null ? null : d(tier.upTo).dividedBy(unitSize);
      if (billableUnits.lessThanOrEqualTo(lower)) break;
      const top = upper === null || billableUnits.lessThan(upper) ? billableUnits : upper;
      base = base.plus(top.minus(lower).times(d(tier.unitPrice)));
      if (upper === null) break;
      lower = upper;
    }
  } else {
    base = billableUnits.times(d(version.unitPrice));
  }
  return applyAdjustments(base, version, true);
}

export { addDays };
