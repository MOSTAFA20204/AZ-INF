import type { PricingHistory, PricingPlan } from '@prisma/client';
import type { PriceVersion } from '@infraops/core';
import { fromDate } from '../common/validation.js';

export function toPriceVersions(plans: (PricingPlan & { history: PricingHistory[] })[]): PriceVersion[] {
  return plans.flatMap((plan) =>
    plan.history.map((h) => ({
      id: h.id,
      billingModel: plan.billingModel,
      currency: plan.currency,
      effectiveFrom: fromDate(h.effectiveFrom),
      effectiveTo: h.effectiveTo ? fromDate(h.effectiveTo) : null,
      unitPrice: h.unitPrice.toString(),
      unitSize: h.unitSize.toString(),
      unit: h.unit,
      includedQuantity: h.includedQuantity.toString(),
      tiers: (h.tiers as unknown as PriceVersion['tiers']) ?? undefined,
      monthlyCap: h.monthlyCap?.toString() ?? null,
      taxRate: h.taxRate.toString(),
      discountRate: h.discountRate.toString(),
      fixedFee: h.fixedFee.toString(),
    })),
  );
}
