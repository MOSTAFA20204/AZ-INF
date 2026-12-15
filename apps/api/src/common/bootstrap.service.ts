import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuthService } from '../auth/auth.service.js';
import { PROVIDERS } from '../providers/catalog.js';
import { PrismaService } from './prisma.service.js';

/** Keeps the built-in roles and the provider catalogue in sync with the code at every start. */
@Injectable()
export class BootstrapService implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.auth.ensureRoles();
    for (const p of PROVIDERS) {
      const data = { name: p.name, category: p.category, capabilities: p.capabilities as unknown as Prisma.InputJsonValue, docsUrl: p.docsUrl ?? null };
      await this.prisma.provider.upsert({ where: { slug: p.slug }, create: { slug: p.slug, ...data }, update: data });
    }
  }
}
