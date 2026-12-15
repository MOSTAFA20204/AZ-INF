import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocate, AllocationError, d, sum } from '../src/index.js';

const four = (ram: [number, number, number, number]) => [
  { environmentId: 'env-a', usage: { ram: ram[0] } },
  { environmentId: 'env-b', usage: { ram: ram[1] } },
  { environmentId: 'env-c', usage: { ram: ram[2] } },
  { environmentId: 'env-d', usage: { ram: ram[3] } },
];

const amounts = (r: ReturnType<typeof allocate>) =>
  Object.fromEntries(r.lines.map((l) => [l.environmentId ?? 'unallocated', l.amount.toFixed(2)]));

describe('allocate: blueprint worked example ($40 VPS, 8 GB RAM)', () => {
  const shares = four([1.6, 0.8, 0.4, 0.2]);

  it('splits equally', () => {
    expect(amounts(allocate(40, { method: 'equal', shares }))).toEqual({ 'env-a': '10.00', 'env-b': '10.00', 'env-c': '10.00', 'env-d': '10.00' });
  });

  it('splits by RAM with idle spread', () => {
    expect(amounts(allocate(40, { method: 'ram', idlePolicy: 'spread', shares }))).toEqual({
      'env-a': '21.33', 'env-b': '10.67', 'env-c': '5.33', 'env-d': '2.67',
    });
  });

  it('sends idle RAM to the unallocated bucket', () => {
    const r = allocate(40, { method: 'ram', idlePolicy: 'overhead', capacity: { ram: 8 }, shares });
    expect(amounts(r)).toEqual({ 'env-a': '8.00', 'env-b': '4.00', 'env-c': '2.00', 'env-d': '1.00', unallocated: '25.00' });
  });

  it('weights 50% RAM and 50% equal', () => {
    const r = allocate(40, { method: 'weighted', weights: { ram: 0.5, equal: 0.5 }, shares });
    expect(amounts(r)).toEqual({ 'env-a': '15.67', 'env-b': '10.33', 'env-c': '7.67', 'env-d': '6.33' });
  });
});

describe('allocate: exact reconciliation', () => {
  it('gives the leftover millionth deterministically', () => {
    const r = allocate(10, { method: 'equal', shares: [{ environmentId: 'b' }, { environmentId: 'a' }, { environmentId: 'c' }] });
    const byEnv = Object.fromEntries(r.lines.map((l) => [l.environmentId, l.amount.toFixed(6)]));
    expect(byEnv).toEqual({ a: '3.333334', b: '3.333333', c: '3.333333' });
    expect(sum(r.lines.map((l) => l.amount)).toFixed(6)).toBe('10.000000');
  });

  it('handles credits (negative amounts)', () => {
    const r = allocate(-10, { method: 'equal', shares: [{ environmentId: 'a' }, { environmentId: 'b' }, { environmentId: 'c' }] });
    expect(sum(r.lines.map((l) => l.amount)).toFixed(6)).toBe('-10.000000');
    expect(r.lines.every((l) => l.amount.isNegative())).toBe(true);
  });

  it('always reconciles for random costs, usage and policies', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
        fc.array(fc.integer({ min: 0, max: 100_000 }), { minLength: 1, maxLength: 12 }),
        fc.constantFrom('spread' as const, 'overhead' as const),
        fc.integer({ min: 1, max: 2_000_000 }),
        (micros, usage, idlePolicy, capacity) => {
          const amount = d(micros).dividedBy(1_000_000);
          const r = allocate(amount, {
            method: 'cpu',
            idlePolicy,
            capacity: { cpu: capacity },
            shares: usage.map((u, i) => ({ environmentId: `e${String(i).padStart(2, '0')}`, usage: { cpu: u } })),
          });
          expect(sum(r.lines.map((l) => l.amount)).equals(amount)).toBe(true);
          for (const l of r.lines) expect(l.amount.decimalPlaces()).toBeLessThanOrEqual(6);
          expect(allocate(amount, {
            method: 'cpu', idlePolicy, capacity: { cpu: capacity },
            shares: usage.map((u, i) => ({ environmentId: `e${String(i).padStart(2, '0')}`, usage: { cpu: u } })),
          }).lines.map((l) => l.amount.toFixed(6))).toEqual(r.lines.map((l) => l.amount.toFixed(6)));
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe('allocate: other methods and guards', () => {
  it('leaves the rest of a fixed percentage unallocated', () => {
    const r = allocate(100, { method: 'fixed_percent', shares: [{ environmentId: 'a', percent: 60 }, { environmentId: 'b', percent: 30 }] });
    expect(amounts(r)).toEqual({ a: '60.00', b: '30.00', unallocated: '10.00' });
  });

  it('rejects percentages over 100', () => {
    expect(() => allocate(100, { method: 'fixed_percent', shares: [{ environmentId: 'a', percent: 70 }, { environmentId: 'b', percent: 40 }] })).toThrow(AllocationError);
  });

  it('applies manual amounts and rejects amounts above the cost', () => {
    expect(amounts(allocate(40, { method: 'manual', shares: [{ environmentId: 'a', fixedAmount: 25 }] }))).toEqual({ a: '25.00', unallocated: '15.00' });
    expect(() => allocate(40, { method: 'manual', shares: [{ environmentId: 'a', fixedAmount: 41 }] })).toThrow(AllocationError);
  });

  it('leaves cost unallocated with a warning when no usage was measured', () => {
    const r = allocate(40, { method: 'ram', shares: four([0, 0, 0, 0]) });
    expect(amounts(r)).toEqual({ 'env-a': '0.00', 'env-b': '0.00', 'env-c': '0.00', 'env-d': '0.00', unallocated: '40.00' });
    expect(r.warnings[0]).toMatch(/No ram usage/);
  });

  it('rejects duplicate environments and bad weights', () => {
    expect(() => allocate(1, { method: 'equal', shares: [{ environmentId: 'a' }, { environmentId: 'a' }] })).toThrow(/Duplicate/);
    expect(() => allocate(1, { method: 'weighted', weights: { ram: 0.5 }, shares: four([1, 1, 1, 1]) })).toThrow(/Weights/);
  });

  it('requires capacity for the overhead policy', () => {
    expect(() => allocate(1, { method: 'ram', idlePolicy: 'overhead', shares: four([1, 1, 1, 1]) })).toThrow(/capacity/);
  });
});
