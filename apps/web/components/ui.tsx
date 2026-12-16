'use client';

import { type FormEvent, type ReactNode, useState } from 'react';
import { errorText } from '@/lib/api';
import { formData } from '@/lib/format';

export function Kind({ kind }: { kind: string }) {
  return <span className={`badge ${kind}`}>{kind}</span>;
}

export function Kpi({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {note ? <div className="note">{note}</div> : null}
    </div>
  );
}

export function Status({ error, loading }: { error?: string | null; loading?: boolean }) {
  if (error) return <div className="error">{error}</div>;
  if (loading) return <div className="muted">Loading…</div>;
  return null;
}

/** A form that posts its fields through `onSubmit`, then shows success or the API's problem detail. */
export function ActionForm({
  children,
  onSubmit,
  submit,
  className = 'stack',
  success,
}: {
  children: ReactNode;
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<unknown>;
  submit: string;
  className?: string;
  success?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await onSubmit(formData(form), form);
      if (success) setDone(success);
      form.reset();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={className} onSubmit={handle}>
      {children}
      <div>
        <button type="submit" disabled={busy}>{busy ? 'Working…' : submit}</button>
      </div>
      {error ? <div className="error">{error}</div> : null}
      {done ? <div className="ok">{done}</div> : null}
    </form>
  );
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <label>
      Month
      <input type="month" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  );
}
