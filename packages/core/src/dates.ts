/** Calendar dates are ISO strings (YYYY-MM-DD) interpreted in UTC, never local time. */
export type IsoDate = string;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function assertIsoDate(value: string): IsoDate {
  if (!ISO.test(value)) throw new RangeError(`Invalid ISO date: ${value}`);
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value) {
    throw new RangeError(`Invalid calendar date: ${value}`);
  }
  return value;
}

export function toEpochDay(date: IsoDate): number {
  return Date.parse(`${assertIsoDate(date)}T00:00:00Z`) / DAY_MS;
}

export function fromEpochDay(day: number): IsoDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromEpochDay(toEpochDay(date) + days);
}

export function compareDates(a: IsoDate, b: IsoDate): number {
  return toEpochDay(a) - toEpochDay(b);
}

/** Number of days from start to end, both inclusive. */
export function daysInclusive(start: IsoDate, end: IsoDate): number {
  const n = toEpochDay(end) - toEpochDay(start) + 1;
  if (n < 1) throw new RangeError(`End ${end} is before start ${start}`);
  return n;
}

export function* eachDay(start: IsoDate, end: IsoDate): Generator<IsoDate> {
  const last = toEpochDay(end);
  for (let day = toEpochDay(start); day <= last; day++) yield fromEpochDay(day);
}

export function daysInMonth(date: IsoDate): number {
  const [y, m] = assertIsoDate(date).split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(date: IsoDate): number {
  return isLeapYear(Number(assertIsoDate(date).slice(0, 4))) ? 366 : 365;
}

export function monthStart(date: IsoDate): IsoDate {
  return `${assertIsoDate(date).slice(0, 7)}-01`;
}

export function monthEnd(date: IsoDate): IsoDate {
  return `${date.slice(0, 7)}-${String(daysInMonth(date)).padStart(2, '0')}`;
}

/** Inclusive date range; `end` null means open-ended. */
export interface DateRange {
  start: IsoDate;
  end: IsoDate | null;
}

export function rangeContains(range: DateRange, date: IsoDate): boolean {
  return compareDates(date, range.start) >= 0 && (range.end === null || compareDates(date, range.end) <= 0);
}

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aEndsBeforeB = a.end !== null && compareDates(a.end, b.start) < 0;
  const bEndsBeforeA = b.end !== null && compareDates(b.end, a.start) < 0;
  return !aEndsBeforeB && !bEndsBeforeA;
}
