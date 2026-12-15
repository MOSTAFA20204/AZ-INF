import type { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/permissions.js';
import { notFound } from './errors.js';

/** Prisma filter limiting clients to the user's scope. */
export function clientWhere(user: AuthUser): Prisma.ClientWhereInput {
  return user.clientScope === null ? {} : { id: { in: user.clientScope } };
}

export function assertClientInScope(user: AuthUser, clientId: string): void {
  // 404, not 403, so out-of-scope records are indistinguishable from missing ones.
  if (user.clientScope !== null && !user.clientScope.includes(clientId)) throw notFound('Client');
}

/**
 * Resources visible to a scoped user: those owned by a provider account linked to an in-scope client, or shared
 * through an allocation rule with an in-scope client's environment.
 */
export function resourceWhere(user: AuthUser): Prisma.InfrastructureResourceWhereInput {
  if (user.clientScope === null) return {};
  return {
    OR: [
      { providerAccount: { clientId: { in: user.clientScope } } },
      { allocationRules: { some: { shares: { some: { environment: { project: { clientId: { in: user.clientScope } } } } } } } },
    ],
  };
}
