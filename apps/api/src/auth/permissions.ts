import { config } from '../config.js';
export const PERMISSIONS = [
  'users:manage',
  'clients:read', 'clients:write',
  'revenue:read', 'revenue:write',
  'projects:read', 'projects:write',
  'providers:read', 'providers:write', 'integrations:credentials',
  'infra:read', 'infra:write',
  'pricing:write',
  'costs:read', 'costs:write',
  'allocation:read', 'allocation:write',
  'profitability:read',
  'periods:close',
  'fx:write',
  'alerts:read', 'alerts:write',
  'reports:read',
  'audit:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface RoleDefinition {
  key: string;
  name: string;
  permissions: Permission[];
  /** Scoped roles see only clients listed in user_client_scopes. */
  scoped: boolean;
  /** Roles that must use MFA before any other request is allowed. */
  requiresMfa: boolean;
}

export const ROLES: RoleDefinition[] = [
  { key: 'super_admin', name: 'Super Admin', permissions: [...PERMISSIONS], scoped: false, requiresMfa: true },
  {
    key: 'infra_manager',
    name: 'Infrastructure Manager',
    permissions: ['clients:read', 'projects:read', 'projects:write', 'providers:read', 'providers:write', 'integrations:credentials', 'infra:read', 'infra:write', 'pricing:write', 'costs:read', 'costs:write', 'allocation:read', 'allocation:write', 'alerts:read', 'alerts:write', 'reports:read'],
    scoped: false,
    requiresMfa: true,
  },
  {
    key: 'finance_manager',
    name: 'Finance Manager',
    permissions: ['clients:read', 'clients:write', 'revenue:read', 'revenue:write', 'projects:read', 'providers:read', 'infra:read', 'pricing:write', 'costs:read', 'costs:write', 'allocation:read', 'profitability:read', 'periods:close', 'fx:write', 'alerts:read', 'reports:read', 'audit:read'],
    scoped: false,
    requiresMfa: true,
  },
  { key: 'technical', name: 'Technical Team', permissions: ['clients:read', 'projects:read', 'infra:read', 'infra:write', 'alerts:read'], scoped: true, requiresMfa: false },
  { key: 'viewer', name: 'Read-only Viewer', permissions: ['clients:read', 'projects:read', 'infra:read'], scoped: true, requiresMfa: false },
];

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roles: string[];
  permissions: Set<string>;
  /** null = all clients; otherwise the only client ids this user may see. */
  clientScope: string[] | null;
  requiresMfa: boolean;
  mfaEnabled: boolean;
  sessionId: string;
  mfaVerified: boolean;
}

export function resolveAccess(roleRows: { key: string; permissions: string[] }[], scopes: string[]) {
  const permissions = new Set(roleRows.flatMap((r) => r.permissions));
  const defs = roleRows.map((r) => ROLES.find((d) => d.key === r.key));
  const unscoped = defs.some((d) => d && !d.scoped);
  return {
    permissions,
    clientScope: unscoped ? null : scopes,
    requiresMfa: !config().DEV_SKIP_MFA && defs.some((d) => d?.requiresMfa),
  };
}
