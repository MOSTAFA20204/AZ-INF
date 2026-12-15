import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthUser } from '../auth/permissions.js';
import { AuditService, type AuditActor } from '../common/audit.service.js';
import { notFound } from '../common/errors.js';
import { PrismaService } from '../common/prisma.service.js';
import { assertClientInScope } from '../common/scope.js';
import { parse } from '../common/validation.js';

const envKind = z.enum(['development', 'staging', 'production', 'testing']);
const projectBody = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(1).max(200),
  projectType: z.enum(['saas', 'web_app', 'mobile_app', 'ecommerce', 'shopify', 'wordpress', 'ai_app', 'automation_api', 'bi_platform', 'other']),
  techStack: z.array(z.string().max(50)).max(30).default([]),
  repoUrl: z.string().url().nullish(),
  deploymentNotes: z.string().max(5000).nullish(),
  status: z.enum(['active', 'paused', 'archived']).default('active'),
  environments: z.array(z.object({ kind: envKind, name: z.string().min(1).max(50), domains: z.array(z.string().max(253)).default([]) })).optional(),
});
const envBody = z.object({ kind: envKind, name: z.string().min(1).max(50), domains: z.array(z.string().max(253)).default([]) });

@Controller('projects')
export class ProjectsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('projects:read')
  list(@CurrentUser() user: AuthUser, @Query('clientId') clientId?: string) {
    return this.prisma.project.findMany({
      where: {
        ...(clientId ? { clientId } : {}),
        ...(user.clientScope ? { clientId: { in: clientId ? user.clientScope.filter((c) => c === clientId) : user.clientScope } } : {}),
        client: { deletedAt: null },
      },
      include: { client: { select: { id: true, companyName: true, code: true } }, environments: true },
      orderBy: [{ client: { companyName: 'asc' } }, { name: 'asc' }],
    });
  }

  @Post()
  @RequirePermissions('projects:write')
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown, @Actor() actor: AuditActor) {
    const { environments, ...v } = parse(projectBody, body);
    assertClientInScope(user, v.clientId);
    const created = await this.prisma.project.create({
      data: {
        ...v,
        repoUrl: v.repoUrl ?? null,
        deploymentNotes: v.deploymentNotes ?? null,
        environments: { create: environments ?? [{ kind: 'production', name: 'production', domains: [] }] },
      },
      include: { environments: true },
    });
    await this.audit.record(actor, 'project.create', 'project', created.id, null, created);
    return created;
  }

  @Get(':id')
  @RequirePermissions('projects:read')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.project.findUnique({ where: { id }, include: { environments: true, client: { select: { id: true, companyName: true } } } });
    if (!p) throw notFound('Project');
    assertClientInScope(user, p.clientId);
    return p;
  }

  @Patch(':id')
  @RequirePermissions('projects:write')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const before = await this.prisma.project.findUnique({ where: { id } });
    if (!before) throw notFound('Project');
    assertClientInScope(user, before.clientId);
    const { environments: _e, clientId: _c, ...v } = parse(projectBody.partial(), body);
    const after = await this.prisma.project.update({ where: { id }, data: v });
    await this.audit.record(actor, 'project.update', 'project', id, before, after);
    return after;
  }

  @Post(':id/environments')
  @RequirePermissions('projects:write')
  async addEnv(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Actor() actor: AuditActor) {
    const p = await this.prisma.project.findUnique({ where: { id } });
    if (!p) throw notFound('Project');
    assertClientInScope(user, p.clientId);
    const env = await this.prisma.environment.create({ data: { ...parse(envBody, body), projectId: id } });
    await this.audit.record(actor, 'environment.create', 'environment', env.id, null, env);
    return env;
  }
}
