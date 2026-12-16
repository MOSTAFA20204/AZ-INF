'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { api, type Me } from '@/lib/api';

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);
export const can = (me: Me | null, p: string) => Boolean(me?.permissions.includes(p));

const NAV: { href: string; label: string; perm: string }[] = [
  { href: '/', label: 'Overview', perm: 'costs:read' },
  { href: '/clients', label: 'Clients', perm: 'clients:read' },
  { href: '/projects', label: 'Projects', perm: 'projects:read' },
  { href: '/infrastructure', label: 'Infrastructure', perm: 'infra:read' },
  { href: '/costs', label: 'Costs', perm: 'costs:read' },
  { href: '/allocation', label: 'Shared cost allocation', perm: 'allocation:read' },
  { href: '/profitability', label: 'Profitability', perm: 'profitability:read' },
  { href: '/alerts', label: 'Alerts', perm: 'alerts:read' },
  { href: '/providers', label: 'Providers', perm: 'providers:read' },
  { href: '/settings', label: 'Settings', perm: 'users:manage' },
];

export function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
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
  if (!me) return <div className="empty">Loading…</div>;
  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }
  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <nav className="nav" aria-label="Main">
          <div className="brand">
            AZTEAC InfraOps
            <small>Infrastructure & cost intelligence</small>
          </div>
          {NAV.filter((n) => can(me, n.perm)).map((n) => (
            <Link key={n.href} href={n.href} className={(n.href === '/' ? path === '/' : path.startsWith(n.href)) ? 'active' : ''}>
              {n.label}
            </Link>
          ))}
          <div className="spacer" />
          <div className="who">
            {me.name}
            <br />
            {me.roles.join(', ')}
          </div>
          <button className="secondary" onClick={logout}>Sign out</button>
        </nav>
        <main>{children}</main>
      </div>
    </MeContext.Provider>
  );
}
