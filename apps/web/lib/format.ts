/** Amounts arrive as 6-dp strings and are only rounded for display. */
export function money(v: string | null | undefined, currency = 'USD'): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export function pct(v: string | null | undefined): string {
  return v === null || v === undefined ? 'n/a' : `${v}%`;
}

export function date(v: string | null | undefined): string {
  return v ? v.slice(0, 10) : '—';
}

export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function formData(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((v, k) => {
    if (typeof v === 'string' && v.trim() !== '') out[k] = v.trim();
  });
  return out;
}
