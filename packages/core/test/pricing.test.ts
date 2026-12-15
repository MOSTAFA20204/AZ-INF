import { describe, expect, it } from 'vitest';
import { accrueResource, fixedCost, type PriceVersion, PricingError, sum, timeBasedCost, usageCost, validatePriceHistory } from '../src/index.js';

const monthly = (over: Partial<PriceVersion> = {}): PriceVersion => ({
  id: 'p1', billingModel: 'fixed_monthly', currency: 'USD', effectiveFrom: '2026-01-01', effectiveTo: null, unitPrice: 40, ...over,
});

describe('fixed monthly proration', () => {
  it('charges a full month exactly', () => {
    expect(fixedCost(monthly(), '2026-02-01', '2026-02-28').toFixed(6)).toBe('40.000000');
    expect(fixedCost(monthly(), '2026-03-01', '2026-03-31').toFixed(6)).toBe('40.000000');
  });

  it('prorates by calendar day', () => {
    expect(fixedCost(monthly({ unitPrice: 31 }), '2026-03-01', '2026-03-10').toFixed(6)).toBe('10.000000');
  });

  it('applies discount, fee and tax in order', () => {
    // (100 × 0.9 + 10) × 1.14 = 114
    const v = monthly({ unitPrice: 100, discountRate: 0.1, fixedFee: 10, taxRate: 0.14 });
    expect(fixedCost(v, '2026-04-01', '2026-04-30').toFixed(6)).toBe('114.000000');
  });
});

describe('price history', () => {
  const before = monthly({ id: 'old', currency: 'EUR', unitPrice: '3.99', effectiveTo: '2026-06-14' });
  const after = monthly({ id: 'new', currency: 'EUR', unitPrice: '5.49', effectiveFrom: '2026-06-15' });

  it('splits a month at a mid-month price change (Hetzner CX23, June 2026)', () => {
    const { segments } = accrueResource({ id: 'srv', activeFrom: '2026-01-01', activeTo: null, prices: [before, after] }, '2026-06-01', '2026-06-30');
    expect(segments.map((s) => [s.priceVersionId, s.periodStart, s.periodEnd, s.amount.toFixed(6)])).toEqual([
      ['old', '2026-06-01', '2026-06-14', '1.862000'],
      ['new', '2026-06-15', '2026-06-30', '2.928000'],
    ]);
  });

  it('rejects overlapping versions', () => {
    expect(() => validatePriceHistory([before, monthly({ id: 'x', effectiveFrom: '2026-06-10' })])).toThrow(PricingError);
  });

  it('warns instead of inventing a price for uncovered days', () => {
    const r = accrueResource({ id: 'srv', activeFrom: '2026-05-01', activeTo: null, prices: [after] }, '2026-06-01', '2026-06-30');
    expect(r.warnings[0]?.code).toBe('NO_PRICE');
    expect(r.segments).toHaveLength(1);
    expect(r.segments[0]?.periodStart).toBe('2026-06-15');
  });

  it('stops at the resource end date and is idempotent by key', () => {
    const r = accrueResource({ id: 'srv', activeFrom: '2026-01-15', activeTo: '2026-03-10', prices: [monthly()] }, '2026-01-01', '2026-12-31');
    expect(r.segments.map((s) => `${s.periodStart}..${s.periodEnd}`)).toEqual(['2026-01-15..2026-01-31', '2026-02-01..2026-02-28', '2026-03-01..2026-03-10']);
    expect(new Set(r.segments.map((s) => s.idempotencyKey)).size).toBe(3);
  });

  it('sums a full year of monthly segments to 12 × price', () => {
    const r = accrueResource({ id: 'srv', activeFrom: '2026-01-01', activeTo: null, prices: [monthly()] }, '2026-01-01', '2026-12-31');
    expect(sum(r.segments.map((s) => s.amount)).toFixed(6)).toBe('480.000000');
  });
});

describe('annual plans', () => {
  it('amortizes a $15 domain over its 365-day term', () => {
    const v: PriceVersion = { ...monthly({ billingModel: 'annual', unitPrice: 15, effectiveFrom: '2026-03-10' }) };
    const r = accrueResource({ id: 'dom', activeFrom: '2026-03-10', activeTo: null, prices: [v] }, '2026-03-10', '2027-03-09');
    expect(sum(r.segments.map((s) => s.amount)).toDecimalPlaces(6).toFixed(6)).toBe('15.000000');
  });
});

describe('time-based plans with a monthly cap', () => {
  const hourly: PriceVersion = monthly({ billingModel: 'hourly', unitPrice: '0.0088', monthlyCap: '5.49' });

  it('charges hours until the cap', () => {
    expect(timeBasedCost(hourly, '2026-07-01', '2026-07-10').toFixed(6)).toBe('2.112000');
  });

  it('never exceeds the cap for a full month', () => {
    expect(timeBasedCost(hourly, '2026-07-01', '2026-07-31').toFixed(6)).toBe('5.490000');
  });
});

describe('usage pricing', () => {
  it('charges egress above the included allowance (25 TB with 20 TB included at $1/TB)', () => {
    const v = monthly({ billingModel: 'per_gb', unitPrice: 1, unitSize: 1000, includedQuantity: 20000 });
    expect(usageCost(v, 25000).toFixed(6)).toBe('5.000000');
  });

  it('applies graduated tiers', () => {
    // first 1000 units at 0.01, next 9000 at 0.008, rest at 0.005 → 10 + 72 + 25 = 107
    const v = monthly({ billingModel: 'tiered', unitPrice: 0, tiers: [{ upTo: 1000, unitPrice: '0.01' }, { upTo: 10000, unitPrice: '0.008' }, { upTo: null, unitPrice: '0.005' }] });
    expect(usageCost(v, 15000).toFixed(6)).toBe('107.000000');
    expect(usageCost(v, 500).toFixed(6)).toBe('5.000000');
  });

  it('prices per 1M AI tokens', () => {
    const v = monthly({ billingModel: 'usage', unitPrice: 4, unitSize: 1_000_000, unit: 'input_token' });
    expect(usageCost(v, 9_000_000).toFixed(6)).toBe('36.000000');
  });
});
