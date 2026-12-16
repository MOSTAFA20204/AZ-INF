'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { api, type Me } from '@/lib/api';
import { Icon } from './icons';

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);
export const can = (me: Me | null, p: string) => Boolean(me?.permissions.includes(p));

type CountKey = 'clients' | 'resources' | 'alerts';
interface NavItem { href: string; label: string; perm: string; icon: string; count?: CountKey }

const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Workspace',
    items: [
      { href: '/', label: 'Overview', perm: 'costs:read', icon: 'overview' },
      { href: '/clients', label: 'Clients', perm: 'clients:read', icon: 'clients', count: 'clients' },
      { href: '/projects', label: 'Projects', perm: 'projects:read', icon: 'projects' },
      { href: '/infrastructure', label: 'Infrastructure', perm: 'infra:read', icon: 'infra', count: 'resources' },
      { href: '/costs', label: 'Costs', perm: 'costs:read', icon: 'costs' },
      { href: '/allocation', label: 'Shared costs', perm: 'allocation:read', icon: 'allocation' },
      { href: '/profitability', label: 'Profitability', perm: 'profitability:read', icon: 'profit' },
      { href: '/alerts', label: 'Alerts', perm: 'alerts:read', icon: 'alerts', count: 'alerts' },
    ],
  },
  {
    title: 'Settings',
    items: [
      { href: '/providers', label: 'Providers', perm: 'providers:read', icon: 'providers' },
      { href: '/settings', label: 'Team & FX', perm: 'users:manage', icon: 'settings' },
    ],
  },
];

export function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [counts, setCounts] = useState<Partial<Record<CountKey, number>>>({});
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    api<Me>('/auth/me')
      .then((m) => {
        if (m.mfaEnrollmentRequired || (m.mfaEnabled && !m.mfaVerified)) router.replace('/login');
        else setMe(m);
      })
      .catch(() => router.replace('/login'));
  }, [router]);
  useEffect(() => {
    if (!me) return;
    const get = async (key: CountKey, perm: string, path: string, pick: (d: unknown) => number) => {
      if (!can(me, perm)) return;
      const d = await api(path).catch(() => null);
      if (d) setCounts((c) => ({ ...c, [key]: pick(d) }));
    };
    void get('clients', 'clients:read', '/clients?limit=200', (d) => (d as { data: unknown[] }).data.length);
    void get('resources', 'infra:read', '/resources', (d) => (d as unknown[]).length);
    void get('alerts', 'alerts:read', '/alerts?status=open&limit=200', (d) => (d as { data: unknown[] }).data.length);
  }, [me, path]);
  if (!me) return <div className="empty">Loading…</div>;
  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }
  return (
    <MeContext.Provider value={me}>
      <div className="frame">
        <div className="shell">
          <nav className="nav" aria-label="Main">
            <div className="brand">
              <span className="logo">AZ</span>
              <span>InfraOps<small>AZTEAC infrastructure & costs</small></span>
            </div>
            {SECTIONS.map((s) => {
              const items = s.items.filter((n) => can(me, n.perm));
              if (!items.length) return null;
              return (
                <div key={s.title}>
                  <div className="section">{s.title}</div>
                  {items.map((n) => {
                    const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
                    const count = n.count ? counts[n.count] : undefined;
                    return (
                      <Link key={n.href} href={n.href} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
                        <span style={{ display: 'inline-flex', gap: 9, alignItems: 'center' }}><Icon name={n.icon} />{n.label}</span>
                        {count !== undefined && count > 0 ? <span className={`count ${n.count === 'alerts' ? 'hot' : ''}`}>{count}</span> : null}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
            <div className="spacer" />
            <div className="who">
              <b>{me.name}</b>
              {me.roles.map((r) => r.replace('_', ' ')).join(', ')}
              <div style={{ marginTop: 8 }}><button className="secondary" onClick={logout}>Sign out</button></div>
            </div>
          </nav>
          <main>{children}</main>
        </div>
      </div>
    </MeContext.Provider>
  );
}
