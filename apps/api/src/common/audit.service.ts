import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { toJson } from './serialize.js';
import { PrismaService } from './prisma.service.js';

export interface AuditActor {
  userId: string | null;
  ip?: string | undefined;
  requestId?: string | undefined;
}

type Tx = Prisma.TransactionClient | PrismaService;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(actor: AuditActor, action: string, entity: string, entityId: string | null, before: unknown, after: unknown, tx?: Tx): Promise<void> {
    await (tx ?? this.prisma).auditLog.create({
      data: {
        actorId: actor.userId,
        action,
        entity,
        entityId,
        before: (before === null || before === undefined ? undefined : toJson(before)) as Prisma.InputJsonValue | undefined,
        after: (after === null || after === undefined ? undefined : toJson(after)) as Prisma.InputJsonValue | undefined,
        ip: actor.ip ?? null,
        requestId: actor.requestId ?? null,
      },
    });
  }
}
