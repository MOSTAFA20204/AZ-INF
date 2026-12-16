import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { Actor, RequirePermissions } from '../auth/decorators.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { seal } from '../common/crypto.js';
import { notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { parse } from '../common/validation.js';

const accountBody = z.object({
  providerId: z.string().uuid(),
  label: z.string().min(1).max(200),
  externalAccountId: z.string().max(200).nullish(),
  paidBy: z.enum(['azteac', 'client']).default('azteac'),
  clientId: z.string().uuid().nullish(),
});
const credentialBody = z.object({
  /** Opaque secret material, e.g. {"token":"..."}; never returned by any endpoint. */
  secret: z.record(z.string().max(4096)).refine((o) => Object.keys(o).length > 0 && Object.keys(o).length <= 10),
  scopes: z.array(z.string().max(100)).max(50).default([]),
});

@Controller()
export class ProvidersController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('providers')
  @RequirePermissions('providers:read')
  providers() {
    return this.prisma.provider.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { accounts: true } } } });
  }

  @Get('provider-accounts')
  @RequirePermissions('providers:read')
  async accounts() {
    const rows = await this.prisma.providerAccount.findMany({
      include: { provider: true, client: { select: { id: true, companyName: true } }, credential: { select: { scopes: true, rotatedAt: true, kekVersion: true } }, _count: { select: { resources: true } } },
      orderBy: { label: 'asc' },
    });
    return rows.map(({ credential, ...r }) => ({ ...r, hasCredential: credential !== null, credentialScopes: credential?.scopes ?? [], credentialRotatedAt: credential?.rotatedAt ?? null }));
  }

  @Post('provider-accounts')
  @RequirePermissions('providers:write')
  async create(@Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(accountBody, body);
    const created = await this.prisma.providerAccount.create({ data: { ...v, externalAccountId: v.externalAccountId ?? null, clientId: v.clientId ?? null, status: 'manual' } });
    await this.audit.record(actor, 'provider_account.create', 'provider_account', created.id, null, created);
    return created;
  }

  @Patch('provider-accounts/:id')
  @RequirePermissions('providers:write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const before = await this.prisma.providerAccount.findUnique({ where: { id } });
    if (!before) throw notFound('Provider account');
    const { providerId: _p, ...v } = parse(accountBody.partial(), body);
    const after = await this.prisma.providerAccount.update({ where: { id }, data: v });
    await this.audit.record(actor, 'provider_account.update', 'provider_account', id, before, after);
    return after;
  }

  /** Write-only. The secret is sealed with envelope encryption; the audit log records only that it changed. */
  @Put('provider-accounts/:id/credentials')
  @HttpCode(204)
  @RequirePermissions('integrations:credentials')
  async setCredentials(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const v = parse(credentialBody, body);
    if (!(await this.prisma.providerAccount.findUnique({ where: { id } }))) throw notFound('Provider account');
    const s = seal(JSON.stringify(v.secret));
    const bytes = (b: Buffer) => new Uint8Array(b);
    const data = { ciphertext: bytes(s.ciphertext), iv: bytes(s.iv), authTag: bytes(s.authTag), wrappedDek: bytes(s.wrappedDek), kekVersion: s.kekVersion, scopes: v.scopes, rotatedAt: new Date() };
    await this.prisma.encryptedCredential.upsert({ where: { providerAccountId: id }, create: { providerAccountId: id, ...data }, update: data });
    // Connectors arrive in Phase 2; until then the account stays in manual tracking even with a stored credential.
    await this.audit.record(actor, 'provider_account.credentials_set', 'provider_account', id, null, { scopes: v.scopes });
  }
}
