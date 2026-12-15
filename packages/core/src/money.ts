import { Decimal } from 'decimal.js';

/** Monetary values are computed at 28 significant digits and stored at 6 decimal places. */
export const MoneyDecimal = Decimal.clone({ precision: 28, rounding: Decimal.ROUND_HALF_EVEN });
export type Dec = InstanceType<typeof MoneyDecimal>;
export type DecInput = Dec | string | number;

export const STORAGE_SCALE = 6;
export const DISPLAY_SCALE = 2;

export function d(value: DecInput): Dec {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new RangeError(`Not a finite number: ${value}`);
  }
  return new MoneyDecimal(value);
}

export const ZERO = d(0);

/** Round to storage precision (6 dp) using banker's rounding. */
export function toStorage(value: DecInput): Dec {
  return d(value).toDecimalPlaces(STORAGE_SCALE, MoneyDecimal.ROUND_HALF_EVEN);
}

/** Round for display only (2 dp). Never feed the result back into calculations. */
export function toDisplay(value: DecInput): string {
  return d(value).toDecimalPlaces(DISPLAY_SCALE, MoneyDecimal.ROUND_HALF_EVEN).toFixed(DISPLAY_SCALE);
}

/** Serialize for APIs and the database: fixed 6 dp string. */
export function serialize(value: DecInput): string {
  return toStorage(value).toFixed(STORAGE_SCALE);
}

export function sum(values: Iterable<DecInput>): Dec {
  let total = ZERO;
  for (const v of values) total = total.plus(d(v));
  return total;
}

export interface Money {
  amount: Dec;
  currency: string;
}

export function assertCurrency(code: string): string {
  if (!/^[A-Z]{3}$/.test(code)) throw new RangeError(`Invalid ISO 4217 currency code: ${code}`);
  return code;
}
