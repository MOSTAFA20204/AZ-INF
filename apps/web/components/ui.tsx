'use client';

import { type FormEvent, type ReactNode, useState } from 'react';
import { errorText } from '@/lib/api';
import { formData } from '@/lib/format';
import { Icon } from './icons';

type Tone = 'good' | 'info' | 'warning' | 'critical' | 'neutral';

export function Pill({ tone = 'neutral', icon, children, title }: { tone?: Tone; icon?: string; children: ReactNode; title?: string }) {
  return <span className={`pill ${tone}`} title={title}>{icon ? <Icon name={icon} size={12} /> : null}{children}</span>;
}

/** Cost kind: billed money is green with a check; estimates are amber with a clock; forecasts neutral. */
export function Kind({ kind }: { kind: string }) {
  if (kind === 'actual') return <Pill tone="good" icon="check">Actual</Pill>;
  if (kind === 'estimated') return <Pill tone="warning" icon="clock">Estimated</Pill>;
  return <Pill icon="dot">{kind[0]?.toUpperCase()}{kind.slice(1)}</Pill>;
}

const STATUS: Record<string, [Tone, string]> = {
  active: ['good', 'check'], connected: ['good', 'check'], open: ['critical', 'warn'], resolved: ['good', 'check'],
  acknowledged: ['info', 'clock'], prospect: ['info', 'dot'], paused: ['warning', 'clock'], stopped: ['warning', 'clock'],
  churned: ['neutral', 'x'], retired: ['neutral', 'x'], manual: ['neutral', 'dot'], sync_failed: ['critical', 'warn'], auth_failed: ['critical', 'warn'],
  critical: ['critical', 'warn'], warning: ['warning', 'warn'], info: ['info', 'dot'],
};

export function StatusPill({ value }: { value: string }) {
  const [tone, icon] = STATUS[value] ?? ['neutral', 'dot'];
  return <Pill tone={tone} icon={icon}>{value.replace('_', ' ')}</Pill>;
}

const BRAND: Record<string, string> = { hetzner: '#d50c2d', digitalocean: '#0069ff', vultr: '#007bfc', aws: '#ff9900', gcp: '#4285f4', azure: '#0078d4', contabo: '#1e4d8c', hostinger: '#673de6', linode: '#00a95c', cloudflare: '#f38020' };
/** Provider chip, like a carrier logo: a small coloured monogram plus the name. */
export function ProviderTag({ slug, name }: { slug: string; name: string }) {
  const color = Object.entries(BRAND).find(([k]) => slug.startsWith(k))?.[1] ?? '#475467';
  return <span className="tag"><span className="mark" style={{ background: color }}>{name[0]}</span>{name}</span>;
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
  if (loading) return <div className="muted" style={{ padding: 12 }}>Loading…</div>;
  return null;
}

/** Title row with one orange primary action on the right, as in the reference layouts. */
export function PageHeader({ title, sub, action, children }: { title: string; sub?: string; action?: { label: string; onClick: () => void; open?: boolean }; children?: ReactNode }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {sub ? <p className="sub">{sub}</p> : null}
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          {children}
          {action ? <button onClick={action.onClick} aria-expanded={action.open}><Icon name={action.open ? 'x' : 'plus'} />{action.open ? 'Close' : action.label}</button> : null}
        </div>
      </div>
    </>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; icon?: string }[] }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>
          {t.icon ? <Icon name={t.icon} size={13} /> : null}{t.label}
        </button>
      ))}
    </div>
  );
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

/** Month filter styled as the dark date chip from the reference. */
export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <label className="chip-dark" aria-label="Month">
      <Icon name="clock" size={13} />
      <input type="month" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  );
}

export function Search({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <span className="search"><input type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-label={placeholder} /></span>;
}

/** Friendly empty state: what this page is for, and the next steps to fill it. */
export function EmptyState({ icon = 'dot', title, children, steps, actions }: { icon?: string; title: string; children?: ReactNode; steps?: ReactNode[]; actions?: ReactNode }) {
  return (
    <div className="empty-state" role="status">
      <div className="icon"><Icon name={icon} size={26} /></div>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {steps?.length ? (
        <ol className="steps">
          {steps.map((s, i) => <li key={i}><span className="n">{i + 1}</span><span>{s}</span></li>)}
        </ol>
      ) : null}
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}
