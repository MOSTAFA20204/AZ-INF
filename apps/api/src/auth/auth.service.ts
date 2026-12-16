import { Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import { config } from '../config.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { hashToken, newToken, sealToString, unsealFromString } from '../common/crypto.js';
import { badRequest } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { type AuthUser, ROLES, resolveAccess } from './permissions.js';

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// A real hash computed once so unknown emails take as long as wrong passwords.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword('not-a-real-password-placeholder'));


export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export function validatePasswordPolicy(password: string): void {
  if (password.length < 12) throw badRequest('Password must be at least 12 characters', 'weak_password');
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async login(email: string, password: string, actor: AuditActor & { userAgent?: string }) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { roles: { include: { role: true } }, clientScopes: true } });
    const ok = await verify(user?.passwordHash ?? (await getDummyHash()), password).catch(() => false);
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid email or password');
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new UnauthorizedException('Account temporarily locked');
    if (!ok) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: failed >= MAX_FAILED ? 0 : failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
      });
      await this.audit.record({ ...actor, userId: user.id }, 'auth.login_failed', 'user', user.id, null, null);
      throw new UnauthorizedException('Invalid email or password');
    }
    const token = newToken();
    const access = resolveAccess(user.roles.map((r) => r.role), user.clientScopes.map((s) => s.clientId));
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } }),
      this.prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          mfaVerified: false,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent?.slice(0, 300) ?? null,
          expiresAt: new Date(Date.now() + config().SESSION_TTL_HOURS * 3_600_000),
        },
      }),
    ]);
    await this.audit.record({ ...actor, userId: user.id }, 'auth.login', 'user', user.id, null, null);
    return {
      token,
      mfaRequired: user.mfaEnabled,
      mfaEnrollmentRequired: !user.mfaEnabled && access.requiresMfa,
    };
  }

  async startEnrollment(user: AuthUser) {
    if (user.mfaEnabled) throw badRequest('MFA is already enabled', 'mfa_already_enabled');
    const secret = generateSecret();
    await this.prisma.user.update({ where: { id: user.id }, data: { mfaSecretEnc: sealToString(secret) } });
    return { otpauthUrl: generateURI({ issuer: 'AZTEAC InfraOps', label: user.email, secret }), secret };
  }

  async verifyMfa(user: AuthUser, code: string, actor: AuditActor) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!row.mfaSecretEnc) throw badRequest('Start MFA enrollment first', 'mfa_not_enrolled');
    const result = /^\d{6}$/.test(code) ? await verifyTotp({ secret: unsealFromString(row.mfaSecretEnc), token: code, epochTolerance: 30 }).catch(() => ({ valid: false })) : { valid: false };
    if (!result.valid) {
      await this.audit.record(actor, 'auth.mfa_failed', 'user', user.id, null, null);
      throw new UnauthorizedException('Invalid code');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } }),
      this.prisma.session.update({ where: { id: user.sessionId }, data: { mfaVerified: true } }),
    ]);
    await this.audit.record(actor, row.mfaEnabled ? 'auth.mfa_verified' : 'auth.mfa_enabled', 'user', user.id, null, null);
    return { ok: true };
  }

  async logout(user: AuthUser, actor: AuditActor) {
    await this.prisma.session.update({ where: { id: user.sessionId }, data: { revokedAt: new Date() } });
    await this.audit.record(actor, 'auth.logout', 'user', user.id, null, null);
  }

  me(user: AuthUser) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: user.roles,
      permissions: [...user.permissions].sort(),
      clientScope: user.clientScope,
      mfaEnabled: user.mfaEnabled,
      mfaVerified: user.mfaVerified,
      mfaEnrollmentRequired: user.requiresMfa && !user.mfaEnabled,
    };
  }

  /** Creates or refreshes the built-in roles; called by the seed and at boot. */
  async ensureRoles(): Promise<void> {
    for (const r of ROLES) {
      await this.prisma.role.upsert({ where: { key: r.key }, create: { key: r.key, name: r.name, permissions: r.permissions }, update: { name: r.name, permissions: r.permissions } });
    }
  }
}
