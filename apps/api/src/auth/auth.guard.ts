import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { config } from '../config.js';
import { hashToken } from '../common/crypto.js';
import { PrismaService } from '../common/prisma.service.js';
import { ALLOW_PENDING_MFA_KEY, PERMISSIONS_KEY, PUBLIC_KEY } from './decorators.js';
import { type AuthUser, resolveAccess } from './permissions.js';

export const SESSION_COOKIE = 'infraops_session';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const targets = [ctx.getHandler(), ctx.getClass()];

    // CSRF defence in depth (cookies are SameSite=Strict): state-changing requests must carry a custom header
    // that browsers never attach cross-site without CORS approval.
    if (!SAFE_METHODS.has(req.method) && req.header('x-requested-with') !== 'infraops' && !req.path.startsWith('/api/v1/webhooks/')) {
      throw new ForbiddenException('Missing X-Requested-With header');
    }
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE] ?? req.header('authorization')?.replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('Not signed in');

    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { roles: { include: { role: true } }, clientScopes: true } } },
    });
    const now = new Date();
    const idleLimit = new Date(now.getTime() - config().SESSION_IDLE_MINUTES * 60_000);
    if (!session || session.revokedAt || session.expiresAt < now || session.lastSeenAt < idleLimit || !session.user.isActive) {
      throw new UnauthorizedException('Session expired');
    }
    const access = resolveAccess(
      session.user.roles.map((r) => r.role),
      session.user.clientScopes.map((s) => s.clientId),
    );
    const user: AuthUser = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      roles: session.user.roles.map((r) => r.role.key),
      permissions: access.permissions,
      clientScope: access.clientScope,
      requiresMfa: access.requiresMfa,
      mfaEnabled: session.user.mfaEnabled,
      sessionId: session.id,
      mfaVerified: session.mfaVerified,
    };
    req.user = user;

    const mfaSatisfied = session.mfaVerified || (!user.requiresMfa && !user.mfaEnabled);
    if (!mfaSatisfied && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_MFA_KEY, targets)) {
      throw new UnauthorizedException(user.mfaEnabled ? 'MFA verification required' : 'MFA enrollment required');
    }

    if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    }

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets) ?? [];
    if (!required.every((p) => user.permissions.has(p))) throw new ForbiddenException('Missing permission');
    return true;
  }
}
