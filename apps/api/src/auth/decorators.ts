import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthUser, Permission } from './permissions.js';

export const PERMISSIONS_KEY = 'infraops:permissions';
export const PUBLIC_KEY = 'infraops:public';
export const ALLOW_PENDING_MFA_KEY = 'infraops:allow-pending-mfa';

export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);
export const Public = () => SetMetadata(PUBLIC_KEY, true);
export const AllowPendingMfa = () => SetMetadata(ALLOW_PENDING_MFA_KEY, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});

export const Actor = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthUser; ip?: string; requestId?: string }>();
  return { userId: req.user?.id ?? null, ip: req.ip, requestId: req.requestId };
});
