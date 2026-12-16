import { d, type Dec, type DecInput } from './money.js';

export interface VarianceThresholds {
  /** Fraction, default 0.05 (5%). */
  pct?: DecInput;
  /** Absolute amount in the cost currency, default 5. */
  abs?: DecInput;
}

export interface VarianceResult {
  variance: Dec;
  variancePct: Dec | null;
  isDiscrepancy: boolean;
}

/** A discrepancy needs both the percentage and the absolute threshold exceeded, so tiny bills don't page anyone. */
export function compareActualToEstimate(actual: DecInput, estimated: DecInput, t: VarianceThresholds = {}): VarianceResult {
  const a = d(actual);
  const e = d(estimated);
  const variance = a.minus(e);
  const variancePct = e.isZero() ? null : variance.dividedBy(e.abs());
  const overPct = variancePct === null ? !variance.isZero() : variancePct.abs().greaterThan(d(t.pct ?? '0.05'));
  const overAbs = variance.abs().greaterThan(d(t.abs ?? 5));
  return { variance, variancePct, isDiscrepancy: overPct && overAbs };
}
