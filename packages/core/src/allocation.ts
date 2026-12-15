import { d, type Dec, type DecInput, MoneyDecimal, STORAGE_SCALE, sum, ZERO } from './money.js';

export type AllocationMethod = 'equal' | 'fixed_percent' | 'cpu' | 'ram' | 'storage' | 'bandwidth' | 'weighted' | 'manual';
export type IdlePolicy = 'spread' | 'overhead';
export type UsageMetric = 'cpu' | 'ram' | 'storage' | 'bandwidth';
export const USAGE_METRICS: readonly UsageMetric[] = ['cpu', 'ram', 'storage', 'bandwidth'];

export interface AllocationShareInput {
  environmentId: string;
  /** fixed_percent: 0–100 */
  percent?: DecInput;
  /** manual: fixed amount in the cost's currency */
  fixedAmount?: DecInput;
  /** Measured usage for metric-based methods (same unit across environments, e.g. average GB RAM). */
  usage?: Partial<Record<UsageMetric, DecInput>>;
}

export interface AllocationRuleInput {
  method: AllocationMethod;
  idlePolicy?: IdlePolicy;
  shares: AllocationShareInput[];
  /** Total capacity of the shared resource per metric; required for idlePolicy 'overhead'. */
  capacity?: Partial<Record<UsageMetric, DecInput>>;
  /** weighted: component weights that sum to 1, e.g. { ram: 0.5, equal: 0.5 }. */
  weights?: Partial<Record<UsageMetric | 'equal', DecInput>>;
}

export interface AllocationLine {
  /** null = AZTEAC unallocated / overhead bucket. */
  environmentId: string | null;
  share: Dec;
  amount: Dec;
}

export interface AllocationResult {
  lines: AllocationLine[];
  /** Explains every input used, stored with the run so any figure can be audited later. */
  basis: Record<string, unknown>;
  warnings: string[];
}

export class AllocationError extends Error {
  override name = 'AllocationError';
}

const UNIT = d(1).dividedBy(d(10).pow(STORAGE_SCALE)); // 0.000001

function metricShares(rule: AllocationRuleInput, metric: UsageMetric, warnings: string[]): Map<string, Dec> {
  const policy = rule.idlePolicy ?? 'spread';
  const usage = new Map(rule.shares.map((s) => [s.environmentId, d(s.usage?.[metric] ?? 0)]));
  for (const [env, u] of usage) if (u.isNegative()) throw new AllocationError(`Negative ${metric} usage for ${env}`);
  const used = sum(usage.values());
  let denominator = used;
  if (policy === 'overhead') {
    const cap = rule.capacity?.[metric];
    if (cap === undefined) throw new AllocationError(`idlePolicy 'overhead' needs capacity.${metric}`);
    denominator = d(cap);
    if (used.greaterThan(denominator)) {
      warnings.push(`Measured ${metric} (${used}) exceeds capacity (${denominator}); spreading over measured usage`);
      denominator = used;
    }
  }
  const out = new Map<string, Dec>();
  if (denominator.isZero()) {
    warnings.push(`No ${metric} usage measured; cost left unallocated`);
    for (const env of usage.keys()) out.set(env, ZERO);
    return out;
  }
  for (const [env, u] of usage) out.set(env, u.dividedBy(denominator));
  return out;
}

function shareMap(rule: AllocationRuleInput, total: Dec, warnings: string[]): Map<string, Dec> {
  const envs = rule.shares.map((s) => s.environmentId);
  if (new Set(envs).size !== envs.length) throw new AllocationError('Duplicate environment in allocation rule');
  if (envs.length === 0) return new Map();
  switch (rule.method) {
    case 'equal':
      return new Map(envs.map((e) => [e, d(1).dividedBy(envs.length)]));
    case 'fixed_percent': {
      const m = new Map(rule.shares.map((s) => [s.environmentId, d(s.percent ?? 0).dividedBy(100)]));
      const t = sum(m.values());
      if ([...m.values()].some((v) => v.isNegative())) throw new AllocationError('Percentages cannot be negative');
      if (t.greaterThan(1)) throw new AllocationError(`Percentages add up to ${t.times(100)}%, more than 100%`);
      return m;
    }
    case 'cpu':
    case 'ram':
    case 'storage':
    case 'bandwidth':
      return metricShares(rule, rule.method, warnings);
    case 'weighted': {
      const weights = rule.weights ?? {};
      const wTotal = sum(Object.values(weights).map((w) => d(w ?? 0)));
      if (!wTotal.equals(1)) throw new AllocationError(`Weights must add up to 1 (got ${wTotal})`);
      const out = new Map(envs.map((e) => [e, ZERO]));
      for (const [component, w] of Object.entries(weights)) {
        const weight = d(w ?? 0);
        if (weight.isZero()) continue;
        const part =
          component === 'equal'
            ? new Map(envs.map((e) => [e, d(1).dividedBy(envs.length)]))
            : metricShares(rule, component as UsageMetric, warnings);
        for (const e of envs) out.set(e, out.get(e)!.plus(weight.times(part.get(e) ?? ZERO)));
      }
      return out;
    }
    case 'manual': {
      if (total.isZero()) return new Map(envs.map((e) => [e, ZERO]));
      const amounts = new Map(rule.shares.map((s) => [s.environmentId, d(s.fixedAmount ?? 0)]));
      if ([...amounts.values()].some((v) => v.isNegative())) throw new AllocationError('Manual amounts cannot be negative');
      const t = sum(amounts.values());
      if (t.greaterThan(total.abs())) throw new AllocationError(`Manual amounts (${t}) exceed the cost (${total.abs()})`);
      return new Map([...amounts].map(([e, a]) => [e, a.dividedBy(total.abs())]));
    }
    default:
      throw new AllocationError(`Unknown method ${(rule as { method: string }).method}`);
  }
}

/**
 * Splits `amount` across environments by the rule. The returned lines always sum exactly to `amount` at 6 dp:
 * amounts are floored to 0.000001 and the leftover millionths go to the largest fractional parts (Hamilton method),
 * ties broken by environment id with the unallocated bucket last, so reruns are deterministic.
 */
export function allocate(amountInput: DecInput, rule: AllocationRuleInput): AllocationResult {
  const amount = d(amountInput).toDecimalPlaces(STORAGE_SCALE, MoneyDecimal.ROUND_HALF_EVEN);
  const warnings: string[] = [];
  const shares = shareMap(rule, amount, warnings);
  const assigned = sum(shares.values());
  if (assigned.greaterThan(d(1).plus(d('1e-20')))) throw new AllocationError(`Shares add up to ${assigned}, more than 1`);

  const entries: { key: string | null; share: Dec }[] = [...shares].map(([key, share]) => ({ key, share }));
  const unallocatedShare = d(1).minus(assigned);
  if (unallocatedShare.isPositive()) entries.push({ key: null, share: unallocatedShare });

  const sign = amount.isNegative() ? -1 : 1;
  const magnitude = amount.abs();
  const raw = entries.map((e) => {
    const exact = magnitude.times(e.share);
    const floored = exact.dividedBy(UNIT).floor().times(UNIT);
    return { ...e, floored, remainder: exact.minus(floored) };
  });
  let leftoverUnits = magnitude.minus(sum(raw.map((r) => r.floored))).dividedBy(UNIT).round().toNumber();
  const order = [...raw].sort((a, b) => {
    const c = b.remainder.comparedTo(a.remainder);
    if (c !== 0) return c;
    if (a.key === null) return 1;
    if (b.key === null) return -1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  for (const r of order) {
    if (leftoverUnits <= 0) break;
    r.floored = r.floored.plus(UNIT);
    leftoverUnits--;
  }
  const lines: AllocationLine[] = raw
    .map((r) => ({ environmentId: r.key, share: r.share, amount: r.floored.times(sign) }))
    .filter((l) => !(l.environmentId === null && l.amount.isZero()));

  const check = sum(lines.map((l) => l.amount));
  if (!check.equals(amount)) throw new AllocationError(`Reconciliation failed: ${check} != ${amount}`);

  return {
    lines,
    basis: {
      method: rule.method,
      idlePolicy: rule.idlePolicy ?? 'spread',
      capacity: rule.capacity ?? null,
      weights: rule.weights ?? null,
      shares: rule.shares,
    },
    warnings,
  };
}
