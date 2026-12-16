import { describe, expect, it } from 'vitest';
import { compareActualToEstimate, FxError, FxTable, profitability, toDisplay } from '../src/index.js';

describe('profitability', () => {
  it('matches the PRD example: $500 revenue, $180 cost', () => {
    const r = profitability({ revenue: 500, infrastructure: 100, thirdParty: 35, labor: 45 });
    expect(toDisplay(r.grossProfit)).toBe('320.00');
    expect(toDisplay(r.grossMarginPct!)).toBe('64.00');
  });

  it('reports margin as not meaningful when revenue is zero', () => {
    expect(profitability({ revenue: 0, infrastructure: 10 }).grossMarginPct).toBeNull();
  });

  it('excludes one-time costs unless asked', () => {
    expect(toDisplay(profitability({ revenue: 100, infrastructure: 10, oneTime: 50 }).grossProfit)).toBe('90.00');
    expect(toDisplay(profitability({ revenue: 100, infrastructure: 10, oneTime: 50, includeOneTime: true }).grossProfit)).toBe('40.00');
  });
});

describe('reconciliation', () => {
  it('flags a 12% variance above $5', () => {
    expect(compareActualToEstimate(112, 100).isDiscrepancy).toBe(true);
  });
  it('ignores small absolute differences', () => {
    expect(compareActualToEstimate('11.2', 10).isDiscrepancy).toBe(false);
  });
});

describe('FX', () => {
  const table = new FxTable([
    { base: 'USD', quote: 'EGP', date: '2026-11-02', rate: '48.50', source: 'cbe' },
    { base: 'USD', quote: 'EGP', date: '2026-11-03', rate: '48.70', source: 'cbe' },
  ]);

  it('uses the rate for the cost date', () => {
    expect(table.convert(970, 'EGP', 'USD', '2026-11-02').amount.toFixed(6)).toBe('20.000000');
  });

  it('falls back to the previous rate and flags it', () => {
    const r = table.resolve('USD', 'EGP', '2026-11-05');
    expect(r.rate.toFixed(2)).toBe('48.70');
    expect(r.fallback).toBe(true);
  });

  it('refuses stale rates', () => {
    expect(() => table.resolve('USD', 'EGP', '2026-12-01')).toThrow(FxError);
  });
});
