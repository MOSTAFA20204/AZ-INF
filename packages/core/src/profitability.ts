import { d, type Dec, type DecInput } from './money.js';

export interface ProfitabilityInput {
  revenue: DecInput;
  infrastructure: DecInput;
  thirdParty?: DecInput;
  labor?: DecInput;
  directOther?: DecInput;
  oneTime?: DecInput;
  includeOneTime?: boolean;
}

export interface ProfitabilityResult {
  revenue: Dec;
  totalAttributedCost: Dec;
  grossProfit: Dec;
  /** Percentage, or null when revenue is zero ("not meaningful"). */
  grossMarginPct: Dec | null;
}

/** Gross profit = revenue − total attributed cost; gross margin = gross profit ÷ revenue × 100. Not net profit. */
export function profitability(input: ProfitabilityInput): ProfitabilityResult {
  const revenue = d(input.revenue);
  let cost = d(input.infrastructure)
    .plus(d(input.thirdParty ?? 0))
    .plus(d(input.labor ?? 0))
    .plus(d(input.directOther ?? 0));
  if (input.includeOneTime) cost = cost.plus(d(input.oneTime ?? 0));
  const grossProfit = revenue.minus(cost);
  return {
    revenue,
    totalAttributedCost: cost,
    grossProfit,
    grossMarginPct: revenue.isZero() ? null : grossProfit.dividedBy(revenue).times(100),
  };
}
