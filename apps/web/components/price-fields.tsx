export const BILLING_MODELS = ['fixed_monthly', 'annual', 'hourly', 'per_second', 'per_request', 'per_gb', 'per_transaction', 'tiered', 'usage'];

/** Price fields shared by "add resource" and "change price". Tiers are entered as JSON for now. */
export function PriceFields({ prefix = '' }: { prefix?: string }) {
  return (
    <>
      <div className="row">
        <label>Billing model<select name={`${prefix}billingModel`}>{BILLING_MODELS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Unit price<input name={`${prefix}unitPrice`} inputMode="decimal" placeholder="e.g. 5.49" /></label>
        <label>Currency<input name={`${prefix}currency`} defaultValue="USD" pattern="[A-Z]{3}" /></label>
      </div>
      <div className="row">
        <label>Effective from<input name={`${prefix}effectiveFrom`} type="date" /></label>
        <label>Monthly cap (hourly)<input name={`${prefix}monthlyCap`} inputMode="decimal" /></label>
        <label>Tax rate (0.14 = 14%)<input name={`${prefix}taxRate`} inputMode="decimal" /></label>
        <label>Discount rate<input name={`${prefix}discountRate`} inputMode="decimal" /></label>
      </div>
      <label>Evidence URL (provider pricing page or invoice)<input name={`${prefix}evidenceUrl`} type="url" /></label>
    </>
  );
}

export function pickPrice(v: Record<string, string>, prefix = ''): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const k of ['billingModel', 'unitPrice', 'currency', 'effectiveFrom', 'monthlyCap', 'taxRate', 'discountRate', 'evidenceUrl']) {
    const val = v[`${prefix}${k}`];
    if (val) out[k] = val;
  }
  return out.unitPrice ? out : undefined;
}
