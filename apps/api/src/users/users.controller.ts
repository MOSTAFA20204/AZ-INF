import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import { hashPassword, validatePasswordPolicy } from '../auth/auth.service.js';
import { ROLES } from '../auth/permissions.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { badRequest, notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { page, pagination, parse } from '../common/validation.js';

const roleKey = z.enum(ROLES.map((r) => r.key) as [string, ...string[]]);
const userBody = z.object({
  email: z.string().email().transform((v) => v.toLowerCase()),
  name: z.string().min(1).max(200),
  password: z.string().min(12).max(200),
  roles: z.array(roleKey).min(1),
  clientIds: z.array(z.string().uuid()).default([]),
});
const updateBody = z.object({
  name: z.string().min(1).max(200).optional(),
  isActive: z.boolean().optional(),
  roles: z.array(roleKey).min(1).optional(),
  clientIds: z.array(z.string().uuid()).optional(),
  password: z.string().min(12).max(200).optional(),
  resetMfa: z.boolean().optional(),
});

const publicUser = { id: true, email: true, name: true, isActive: true, mfaEnabled: true, lastLoginAt: true, createdAt: true, roles: { select: { role: { select: { key: true, name: true } } } }, clientScopes: { select: { clientId: true } } } as const;

@Controller()
export class UsersController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('roles')
  @RequirePermissions('users:manage')
  roles() {
    return ROLES.map((r) => ({ key: r.key, name: r.name, permissions: r.permissions, scoped: r.scoped, requiresMfa: r.requiresMfa }));
  }

  @Get('users')
  @RequirePermissions('users:manage')
  async list(@Query() query: unknown) {
    const q = parse(pagination, query);
    const rows = await this.prisma.user.findMany({ select: publicUser, orderBy: { id: 'asc' }, take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}) });
    return page(rows, q.limit);
  }

  @Post('users')
  @RequirePermissions('users:manage')
  async create(@Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(userBody, body);
    validatePasswordPolicy(v.password);
    const roles = await this.prisma.role.findMany({ where: { key: { in: v.roles } } });
    if (roles.length !== v.roles.length) throw badRequest('Unknown role');
    const user = await this.prisma.user.create({
      data: {
        email: v.email,
        name: v.name,
        passwordHash: await hashPassword(v.password),
        roles: { create: roles.map((r) => ({ roleId: r.id })) },
        clientScopes: { create: v.clientIds.map((clientId) => ({ clientId })) },
      },
      select: publicUser,
    });
    await this.audit.record(actor, 'user.create', 'user', user.id, null, user);
    return user;
  }

  @Patch('users/:id')
  @RequirePermissions('users:manage')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(updateBody, body);
    const before = await this.prisma.user.findUnique({ where: { id }, select: publicUser });
    if (!before) throw notFound('User');
    if (v.password) validatePasswordPolicy(v.password);
    const roles = v.roles ? await this.prisma.role.findMany({ where: { key: { in: v.roles } } }) : null;
    const after = await this.prisma.$transaction(async (tx) => {
      if (roles) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
      }
      if (v.clientIds) {
        await tx.userClientScope.deleteMany({ where: { userId: id } });
        await tx.userClientScope.createMany({ data: v.clientIds.map((clientId) => ({ userId: id, clientId })) });
      }
      const u = await tx.user.update({
        where: { id },
        data: {
          ...(v.name ? { name: v.name } : {}),
          ...(v.isActive !== undefined ? { isActive: v.isActive } : {}),
          ...(v.password ? { passwordHash: await hashPassword(v.password) } : {}),
          ...(v.resetMfa ? { mfaEnabled: false, mfaSecretEnc: null } : {}),
        },
        select: publicUser,
      });
      // Access changes take effect immediately: end the user's sessions.
      if (roles || v.clientIds || v.isActive === false || v.password || v.resetMfa) await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      return u;
    });
    await this.audit.record(actor, 'user.update', 'user', id, before, { ...after, passwordChanged: Boolean(v.password), mfaReset: Boolean(v.resetMfa) });
    return after;
  }

  @Get('audit-logs')
  @RequirePermissions('audit:read')
  async auditLogs(@Query() query: unknown) {
    const q = parse(z.object({ entity: z.string().max(50).optional(), entityId: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(200).default(100), before: z.coerce.number().int().optional() }), query);
    const rows = await this.prisma.auditLog.findMany({
      where: { ...(q.entity ? { entity: q.entity } : {}), ...(q.entityId ? { entityId: q.entityId } : {}), ...(q.before ? { id: { lt: BigInt(q.before) } } : {}) },
      orderBy: { id: 'desc' },
      take: q.limit,
    });
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }
}
